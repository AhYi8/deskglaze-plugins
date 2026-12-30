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
        current = @{ time = '2026-12-30T00:00'; temperature_2m = 10; apparent_temperature = 9; weather_code = 0; is_day = 0; wind_speed_10m = 1; relative_humidity_2m = 80 }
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
        $rows = @(& $weather '武汉市' | Where-Object { $_ -match '^cell .*cols=3 ' })
        if ($rows.Count -ne 6 -or $rows[0] -notmatch '(今天|Today)  12/30 ' -or $rows[1] -notmatch '(明天|Tomorrow)  12/31 ' -or $rows[2] -notmatch '(周五|Fri)  1/1 ') { throw "Incorrect dates $rows" }
        $null = & $weather '武汉市'
        if (($cities -join ',') -ne '武汉市,武汉') { throw "Wrong lookup or cache $cities" }
    }
} finally {
    $env:DESKGLAZE_DATA, $env:DESKGLAZE_LANG = $original
    $cache = Join-Path $dir 'place.json'
    if (Test-Path -LiteralPath $cache) { Remove-Item -LiteralPath $cache }
    Remove-Item -LiteralPath $dir
}
'Weather and Argus checks passed'
