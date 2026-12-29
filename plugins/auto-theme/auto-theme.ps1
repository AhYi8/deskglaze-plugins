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

function Get-ThemeSchedule([DateTimeOffset]$now, [TimeZoneInfo]$zone, [TimeSpan]$lightAt, [TimeSpan]$darkAt) {
    $today = [TimeZoneInfo]::ConvertTime($now, $zone).Date
    $times = @($lightAt, $darkAt) | Sort-Object
    $changes = @{}
    foreach ($day in -1, 0, 1) {
        foreach ($time in $times) {
            $wall = $today.AddDays($day) + $time
            # 跳过的时间顺延到首个有效分钟；重复的时间取较大的 UTC 偏移，即第一次。
            while ($zone.IsInvalidTime($wall)) { $wall = $wall.AddMinutes(1) }
            $offset = if ($zone.IsAmbiguousTime($wall)) {
                $zone.GetAmbiguousTimeOffsets($wall) | Sort-Object -Descending | Select-Object -First 1
            } else { $zone.GetUtcOffset($wall) }
            $at = [DateTimeOffset]::new($wall, $offset)
            # 两个时间落在同一瞬间时，以原定时间较晚的模式为准。
            $changes[$at.ToUnixTimeSeconds()] = @{ At = $at; Dark = $time -eq $darkAt }
        }
    }
    foreach ($stamp in ($changes.Keys | Sort-Object)) {
        $change = $changes[$stamp]
        if ($change.At -gt $now) {
            return @{ Dark = $current.Dark; Next = $change.At; NextDark = $change.Dark }
        }
        $current = $change
    }
}

function Send-ThemeChange {
    $api = Add-Type -PassThru -Namespace AutoTheme -Name Settings -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
public static extern IntPtr SendMessageTimeoutW(IntPtr hwnd, uint msg, UIntPtr wp,
    string lp, uint flags, uint timeout, ref UIntPtr result);
'@
    # HWND_BROADCAST / WM_SETTINGCHANGE。SMTO_ABORTIFHUNG，每个窗口最多等待 200 毫秒。
    $result = [UIntPtr]::Zero
    $sent = $api::SendMessageTimeoutW([IntPtr]0xffff, 0x001a, [UIntPtr]::Zero,
        'ImmersiveColorSet', 2, 200, [ref]$result)
    return $sent -ne [IntPtr]::Zero
}

function Set-ColorMode([int]$light) {
    $pending = Join-Path $env:DESKGLAZE_DATA 'notify.pending'
    $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Microsoft\Windows\CurrentVersion\Themes\Personalize')
    try {
        $names = @('SystemUsesLightTheme', 'AppsUseLightTheme') | Where-Object { $key.GetValue($_) -ne $light }
        if (!$names -and ![IO.File]::Exists($pending)) { return }
        # 广播失败或进程中断时，即使注册表已经更新，下次仍会补发通知。
        [IO.File]::WriteAllText($pending, '')
        foreach ($name in $names) { $key.SetValue($name, $light, [Microsoft.Win32.RegistryValueKind]::DWord) }
    } finally { $key.Dispose() }
    if (!(Send-ThemeChange)) { throw 'ThemeNotificationFailed' }
    [IO.File]::Delete($pending)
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

$now = [DateTimeOffset]::Now
$schedule = Get-ThemeSchedule $now ([TimeZoneInfo]::Local) $light $dark
$next = $schedule.Next
$wake = $next.ToUnixTimeSeconds()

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
    $night = if ($mode -eq 'auto') { $schedule.Dark } else { $mode -eq 'dark' }
    Set-ColorMode ([int](!$night))
} catch {
    ' | icon=E7BA color=#FF9F0A'
    '==='
    "title $title"
    if ($_.Exception.Message -eq 'ThemeNotificationFailed') {
        Localize 'text 配色已写入，窗口通知失败，将自动重试。' 'text Theme saved. Window notification failed. Will retry.'
    } else {
        Localize 'text 未能完成配色切换，将自动重试。' 'text Could not finish applying the theme. Will retry.'
    }
    Localize 'button 重试 | act=retry' 'button Retry | act=retry'
    "wake $([Math]::Min($wake, [DateTimeOffset]::Now.AddMinutes(5).ToUnixTimeSeconds()))"
    exit
}

$dayLabel = Localize '浅色' 'Light'
$nightLabel = Localize '深色' 'Dark'
$autoLabel = Localize '自动' 'Auto'
$status = if ($mode -eq 'auto') { $autoLabel } else { Localize '临时' 'Temporary' }
$current = if ($night) { $nightLabel } else { $dayLabel }
$upcoming = if ($schedule.NextDark) { $nightLabel } else { $dayLabel }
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
