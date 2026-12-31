# Windows PowerShell 5.1. No network or running Argus instance required.
$ErrorActionPreference = 'Stop'
$plugins = Join-Path $PSScriptRoot '..\plugins'
$argus = Get-Content -LiteralPath (Join-Path $plugins 'argus\reattach.ps1') -Raw -Encoding UTF8
# Compile just the probe, never run the plugin's reattachment or restart logic.
$null = [scriptblock]::Create($argus)
if ($argus -notmatch '(?s)Add-Type -TypeDefinition @"\r?\n(.+?)\r?\n"@') { throw 'Argus probe not found' }
Add-Type -TypeDefinition $Matches[1]
if ([DgSlotProbe]::ImagePath($PID) -ne (Get-Process -Id $PID).Path) { throw 'Wrong image path' }
if ([DgSlotProbe]::ImagePath(0)) { throw 'Invalid PID resolved' }
if ([DgSlotProbe]::RequestRefresh($PID)) { throw 'Not a monitor process' }
if ([DgSlotProbe]::RequestRefresh(0)) { throw 'Invalid owner' }

# Give this test process a hidden control window, without installing Argus.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TestMonitor {
    private const string Class = "ArgusTaskbarMonitorControl";
    private delegate IntPtr Proc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct WndClass {
        public uint style;
        public Proc proc;
        public int clsExtra, wndExtra;
        public IntPtr instance, icon, cursor, background;
        public string menu, name;
    }
    [DllImport("user32.dll")] private static extern IntPtr DefWindowProcW(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern ushort RegisterClassW(ref WndClass wc);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern bool UnregisterClassW(string c, IntPtr instance);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern IntPtr CreateWindowExW(uint ex, string c, string name, uint style,
        int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] private static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern uint RegisterWindowMessageW(string name);
    [DllImport("user32.dll")] private static extern bool PeekMessageW(IntPtr msg, IntPtr h, uint min, uint max, uint remove);
    [DllImport("kernel32.dll")] private static extern IntPtr GetModuleHandleW(IntPtr name);
    private static readonly IntPtr instance = GetModuleHandleW(IntPtr.Zero);
    private static readonly Proc procedure = DefWindowProcW;
    public static IntPtr Create() {
        var wc = new WndClass { name = Class, proc = procedure, instance = instance };
        if (RegisterClassW(ref wc) == 0) throw new Exception("RegisterClass failed");
        return CreateWindowExW(0, Class, "Argus", 0x80000000, 0, 0, 1, 1, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
    }
    public static bool Received(IntPtr window) {
        uint msg = RegisterWindowMessageW("TaskbarCreated");
        IntPtr buffer = Marshal.AllocHGlobal(64);
        try { return msg != 0 && PeekMessageW(buffer, window, msg, msg, 1); }
        finally { Marshal.FreeHGlobal(buffer); }
    }
    public static void Close(IntPtr window) {
        DestroyWindow(window);
        UnregisterClassW(Class, instance);
    }
}
'@
$window = [TestMonitor]::Create()
try {
    if ($window -eq [IntPtr]::Zero) { throw 'Failed to create hidden test monitor' }
    if ([DgSlotProbe]::RequestRefresh([uint32]::MaxValue) -or [TestMonitor]::Received($window)) { throw 'Wrong owner' }
    if (![DgSlotProbe]::RequestRefresh($PID) -or ![TestMonitor]::Received($window)) { throw 'Monitor did not receive TaskbarCreated' }
} finally { [TestMonitor]::Close($window) }

function Invoke-RestMethod($Uri, $TimeoutSec) {
    if ($Uri.StartsWith('https://geocoding-api.open-meteo.com/')) {
        $name = [Uri]::UnescapeDataString($Uri.Split('=')[-1])
        $cities.Add($name)
        if ($name -eq '武汉市') { return @{} }
        if ($name -ne '武汉') { throw "Unexpected city $name" }
        return @{ results = @(@{ name = $name; latitude = 30.58; longitude = 114.26 }) }
    }
    if (!$Uri.StartsWith('https://api.open-meteo.com/v1/forecast?latitude=30.58&longitude=114.26&')) { throw "Unexpected URL $Uri" }
    return @{
        current = @{ time = '2026-12-30T00:00'; temperature_2m = 10; apparent_temperature = 9; weather_code = $mockCode; is_day = $mockDay; wind_speed_10m = 1; relative_humidity_2m = 80 }
        hourly = @{ time = @('2026-12-30T00:00') * 24; temperature_2m = @(10) * 24 }
        daily = @{ time = @('2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03','2027-01-04')
            weather_code = @(0) * 6; sunset = @('2026-12-30T18:10'); temperature_2m_min = @(-1) * 6; temperature_2m_max = @(13) * 6 }
    }
}

$original = $env:DESKGLAZE_DATA, $env:DESKGLAZE_LANG
$dir = Join-Path ([IO.Path]::GetTempPath()) ('dg-weather-' + [guid]::NewGuid())
$env:DESKGLAZE_DATA = (New-Item -ItemType Directory -Path $dir).FullName
try {
    foreach ($lang in 'zh', 'en') {
        $env:DESKGLAZE_LANG = $lang
        $cities = New-Object 'System.Collections.Generic.List[string]'
        $weather = Join-Path $plugins 'weather\weather.ps1'
        $mockCode = 0
        $mockDay = 0
        $result = @(& $weather '武汉市')
        if ($result[0] -ne '🌙10°C') { throw "Incorrect night icon $($result[0])" }
        $rows = @($result | Where-Object { $_ -match '^cell .*cols=3 ' })
        if ($rows.Count -ne 6 -or $rows[0] -notmatch '(今天|Today)  12/30 ' -or $rows[1] -notmatch '(明天|Tomorrow)  12/31 ' -or $rows[2] -notmatch '(周五|Fri)  1/1 ') { throw "Incorrect dates $rows" }
        $mockDay = 1
        $result = @(& $weather '武汉市' 'F')
        if ($result[0] -ne '☀️10°F') { throw "Incorrect day icon or unit $($result[0])" }
        $result = @(& $weather '武汉市' 'C' 'text')
        if ($result[0] -notmatch '^10°C (晴|Clear)$') { throw "Incorrect description $($result[0])" }
        foreach ($case in @(@(63,'🌧️'), @(75,'❄️'), @(95,'⛈️'), @(45,'🌫️'))) {
            $mockCode = $case[0]
            $result = @(& $weather '武汉市')
            if ($result[0] -ne "$($case[1])10°C") { throw "Incorrect icon for $mockCode" }
        }
        if (($cities -join ',') -ne '武汉市,武汉') { throw "Wrong lookup or cache $cities" }
    }
} finally {
    $env:DESKGLAZE_DATA, $env:DESKGLAZE_LANG = $original
    $cache = Join-Path $dir 'place.json'
    if (Test-Path -LiteralPath $cache) { Remove-Item -LiteralPath $cache }
    Remove-Item -LiteralPath $dir
}
'Weather and Argus checks passed'
