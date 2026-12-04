<#
.SYNOPSIS
Measure LightSound's memory on Windows: sample a running app, grouped by process type.

.DESCRIPTION
Memory is the private working set (WorkingSetPrivate from
Win32_PerfFormattedData_PerfProc_Process), the same figure as Task Manager's "Memory (private
working set)" column, summed over the app's process tree: LightSound.exe and the WebView2
processes (msedgewebview2.exe) it starts. It is the Windows counterpart of the private memory
(USS) that tools/measure-memory.py reports on Linux. PSS doesn't exist on Windows.

Processes are grouped like the Linux script: the app's own exe is `main`, the WebView2 browser
process (no --type flag) is `webview-browser`, and the others take their --type (`renderer`,
`gpu-process` as `gpu`, `utility` by its --utility-sub-type: `network`, `storage`,
`widevine-cdm`, `audio`, or `utility:<sub-type>`).

Each run also reports CPU time (TotalProcessorTime) used between the first and the last sample,
per type (`cpu_seconds`) and in total. A process that starts during the window counts all of its
CPU time.

The app has to be running already; the script leaves it running. Set up the state first
(signed in; idle or playing, 60 s settle; or the browse steps), then:

    powershell -ExecutionPolicy Bypass -File tools\measure-memory.ps1 -Label idle

    Browse: open Liked Songs (or a playlist with 1,000+ songs), scroll to the very bottom, open
    three album pages and go back to Home. Then:
        powershell -ExecutionPolicy Bypass -File tools\measure-memory.ps1 -Label browse

    Hidden CPU: start playback, close the window to the tray, wait 30 s. Then:
        powershell -ExecutionPolicy Bypass -File tools\measure-memory.ps1 -Label hidden -Samples 12

Prints one JSON object per run, with the same keys as measure-memory.py. Windows PowerShell 5.1;
needs no modules.

.PARAMETER ProcessId
The app's main process. Default: the oldest process named -Name.

.PARAMETER Name
The app's process name, without .exe (default: LightSound).

.PARAMETER Label
Name stored in the output (default: run).

.PARAMETER Samples
Samples per run, averaged (default: 6).

.PARAMETER Interval
Seconds between samples (default: 5).

.PARAMETER Settle
Seconds to wait before the first sample (default: 0).
#>
param(
    [int]$ProcessId = 0,
    [string]$Name = "LightSound",
    [string]$Label = "run",
    [int]$Samples = 6,
    [int]$Interval = 5,
    [int]$Settle = 0
)

$ErrorActionPreference = "Stop"

$Utility = @{
    "network.mojom.NetworkService"   = "network"
    "storage.mojom.StorageService"   = "storage"
    "media.mojom.CdmServiceBroker"   = "widevine-cdm"
    "audio.mojom.AudioService"       = "audio"
}

function Get-Flag([string]$CommandLine, [string]$Flag) {
    if ($CommandLine -match ("(?:^|\s)" + [regex]::Escape($Flag) + "=(`"[^`"]*`"|\S+)")) {
        return $Matches[1].Trim('"')
    }
    return ""
}

function Get-Kind($Proc, [int]$Root) {
    if ($Proc.ProcessId -eq $Root) { return "main" }
    if ($Proc.Name -ne "msedgewebview2.exe") { return [IO.Path]::GetFileNameWithoutExtension($Proc.Name) }
    $type = Get-Flag $Proc.CommandLine "--type"
    if ($type -eq "") { return "webview-browser" }
    if ($type -eq "gpu-process") { return "gpu" }
    if ($type -eq "utility") {
        $sub = Get-Flag $Proc.CommandLine "--utility-sub-type"
        if ($Utility.ContainsKey($sub)) { return $Utility[$sub] }
        return "utility:" + $sub
    }
    return $type
}

function Get-Tree([int]$Root) {
    $all = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CommandLine, CreationDate)
    $byParent = @{}
    foreach ($p in $all) {
        $k = [int]$p.ParentProcessId
        if (-not $byParent.ContainsKey($k)) { $byParent[$k] = New-Object System.Collections.ArrayList }
        [void]$byParent[$k].Add($p)
    }
    $rootProc = $all | Where-Object { $_.ProcessId -eq $Root } | Select-Object -First 1
    if ($null -eq $rootProc) { return @() }
    $out = New-Object System.Collections.ArrayList
    $todo = New-Object System.Collections.Stack
    $todo.Push($rootProc)
    while ($todo.Count -gt 0) {
        $p = $todo.Pop()
        [void]$out.Add($p)
        if ($byParent.ContainsKey([int]$p.ProcessId)) {
            # Windows reuses pids: a process whose parent died may name a newer process as its
            # parent. A real child never started before its parent.
            foreach ($c in $byParent[[int]$p.ProcessId]) {
                if ($c.ProcessId -ne $p.ProcessId -and $c.CreationDate -ge $p.CreationDate) { $todo.Push($c) }
            }
        }
    }
    return $out
}

if ($ProcessId -eq 0) {
    $main = Get-Process -Name $Name -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1
    if ($null -eq $main) { Write-Error "no running process named $Name; start the app or give -ProcessId"; exit 1 }
    $ProcessId = $main.Id
} elseif ($null -eq (Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)) {
    Write-Error "no process $ProcessId"; exit 1
}

if ($Settle -gt 0) { Start-Sleep -Seconds $Settle }

$private = @{}; $counts = @{}; $first = @{}; $last = @{}; $kinds = @{}
for ($i = 0; $i -lt $Samples; $i++) {
    $perf = @{}
    foreach ($c in Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property IDProcess, WorkingSetPrivate) {
        $perf[[int]$c.IDProcess] = [double]$c.WorkingSetPrivate
    }
    foreach ($p in Get-Tree $ProcessId) {
        $id = [int]$p.ProcessId
        if (-not $perf.ContainsKey($id)) { continue }
        $t = Get-Kind $p $ProcessId
        $private[$t] = $private[$t] + $perf[$id]
        $counts[$t] = $counts[$t] + 1
        $gp = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($null -ne $gp -and $null -ne $gp.TotalProcessorTime) {
            $secs = $gp.TotalProcessorTime.TotalSeconds
            if ($i -eq 0) { $first[$id] = $secs }
            if ($i + 1 -eq $Samples) { $last[$id] = $secs; $kinds[$id] = $t }
        }
    }
    if ($i + 1 -lt $Samples) { Start-Sleep -Seconds $Interval }
}

$cpu = @{}
foreach ($id in $last.Keys) {
    $used = $last[$id]
    if ($first.ContainsKey($id)) { $used = $last[$id] - $first[$id] }
    $cpu[$kinds[$id]] = $cpu[$kinds[$id]] + [Math]::Max($used, 0)
}

function MB([double]$bytes) { return [Math]::Round($bytes / $Samples / 1MB, 1) }

$byType = [ordered]@{}
foreach ($t in ($private.Keys | Sort-Object { - $private[$_] })) {
    $byType[$t] = [ordered]@{
        private_mb  = MB $private[$t]
        processes   = [int][Math]::Floor($counts[$t] / $Samples)
        cpu_seconds = [Math]::Round([double]$cpu[$t], 2)
    }
}
$total = 0.0; foreach ($v in $private.Values) { $total += $v }
$cpuTotal = 0.0; foreach ($v in $cpu.Values) { $cpuTotal += $v }

[ordered]@{
    pid              = $ProcessId
    total_private_mb = MB $total
    cpu_seconds      = [Math]::Round($cpuTotal, 2)
    by_type          = $byType
    label            = $Label
    run              = 1
} | ConvertTo-Json -Compress -Depth 4
