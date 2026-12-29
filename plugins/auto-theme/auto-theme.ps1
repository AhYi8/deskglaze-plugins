param([string]$lightStart, [string]$darkStart)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
if (!$env:DESKGLAZE_DATA) { exit 1 }
$zh = !$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh'
$inv = [Globalization.CultureInfo]::InvariantCulture
function Localize($cn, $en) { if ($zh) { $cn } else { $en } }

function Read-TimeOfDay([string]$value) {
    $t = [datetime]::MinValue
    if ([datetime]::TryParseExact($value.Trim().Replace('：', ':'), 'H:mm', $inv, 'None', [ref]$t)) {
        $t.TimeOfDay
    }
}

function Set-ColorMode([int]$light) {
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\Themes\Personalize')
    try {
        $names = @('SystemUsesLightTheme', 'AppsUseLightTheme') | Where-Object { $key.GetValue($_) -ne $light }
        if (!$names) { return }
        $api = Add-Type -PassThru -Namespace AutoTheme -Name Settings -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)]
public static extern bool SendNotifyMessage(IntPtr hwnd, uint msg, UIntPtr wp, string lp);
'@
        foreach ($name in $names) { $key.SetValue($name, $light, [Microsoft.Win32.RegistryValueKind]::DWord) }
        # 通知各窗口重新读取配色。无需重启资源管理器。
        [void]$api::SendNotifyMessage([IntPtr]0xffff, 0x001a, [UIntPtr]::Zero, 'ImmersiveColorSet')
    } finally { $key.Dispose() }
}

$title = Localize '日夜模式' 'Auto Theme'
$light = Read-TimeOfDay $lightStart
$dark = Read-TimeOfDay $darkStart
if ($null -eq $light -or $null -eq $dark -or $light -eq $dark) {
    ' | icon=E7BA color=#FF9F0A'
    '==='
    "title $title"
    Localize 'text 请设置两个不同的时间，例如 07:00 和 19:00。' 'text Enter two different times, e.g. 07:00 and 19:00.'
    exit
}

# 哪种模式先开始，当前就处于另一种模式。用本地日期计算跨午夜的下一次切换。
$now = [datetime]::Now
$nextLight = $now.Date + $light
$nextDark = $now.Date + $dark
if ($nextLight -le $now) { $nextLight = $nextLight.AddDays(1) }
if ($nextDark -le $now) { $nextDark = $nextDark.AddDays(1) }
$scheduledDark = $nextLight -lt $nextDark
$next = if ($scheduledDark) { $nextLight } else { $nextDark }
$wake = ([DateTimeOffset]$next).ToUnixTimeSeconds()

try {
    # 打开面板也会重新运行。仅在时间表和下一次切换时刻都相同时保留手动选择。
    $file = Join-Path $env:DESKGLAZE_DATA 'override.txt'
    $period = "$light/$dark/$wake"
    $mode = 'auto'
    if ($env:DESKGLAZE_ACTION -in 'light', 'dark', 'auto') {
        $mode = $env:DESKGLAZE_ACTION
        [IO.File]::WriteAllText($file, "$period $mode")
    } elseif ([IO.File]::Exists($file)) {
        $saved = [IO.File]::ReadAllText($file)
        if ($saved -eq "$period dark") { $mode = 'dark' }
        if ($saved -eq "$period light") { $mode = 'light' }
    }
    $night = if ($mode -eq 'auto') { $scheduledDark } else { $mode -eq 'dark' }
    Set-ColorMode ([int](!$night))
} catch {
    ' | icon=E7BA color=#FF9F0A'
    '==='
    "title $title"
    Localize 'text 未能应用配色，请检查当前用户的写入权限。' 'text Could not apply theme. Check write permissions.'
    Localize 'button 重试 | act=retry' 'button Retry | act=retry'
    "wake $([Math]::Min($wake, [DateTimeOffset]::Now.AddMinutes(5).ToUnixTimeSeconds()))"
    exit
}

$dayLabel = Localize '浅色' 'Light'
$nightLabel = Localize '深色' 'Dark'
$autoLabel = Localize '自动' 'Auto'
$status = if ($mode -eq 'auto') { $autoLabel } else { Localize '临时' 'Temporary' }
$current = if ($night) { $nightLabel } else { $dayLabel }
$upcoming = if ($scheduledDark) { $dayLabel } else { $nightLabel }
$when = $next.ToString('HH:mm', $inv)
if ($next.Date -gt $now.Date) { $when = (Localize '明天 ' 'Tomorrow ') + $when }

if ($night) { ' | icon=E708' } else { ' | icon=E706' }
'---'
"$dayLabel | icon=E706 act=light"
"$nightLabel | icon=E708 act=dark"
"$autoLabel | icon=E72C act=auto"
'==='
"wake $wake"
"title $title | right=$status"
"text $current | bold size=20"
Localize "text $when 自动应用$upcoming | dim" "text $when · $upcoming (auto) | dim"
'gap'
"button $dayLabel | icon=E706 act=light"
"button $nightLabel | icon=E708 act=dark"
"button $autoLabel | icon=E72C act=auto"
'gap'
"row $(Localize '浅色开始' 'Light starts') | icon=E706 right=$($light.ToString('hh\:mm', $inv))"
"row $(Localize '深色开始' 'Dark starts') | icon=E708 right=$($dark.ToString('hh\:mm', $inv))"
