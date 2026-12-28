#Requires -Version 5.1
<#
Runs local, explicitly requested tests against the installed r6 app. No policy
changes, network downloads, microphone, camera, screen capture or desktop input.
-Setup with -ExpectedSha256 opens interactive per-user Setup in a clean location.
-Launch opens only an isolated practice renderer and exits after its check.
-VisualDecision runs native image decoding and the play language on generated frames.
-CompileHelper compiles the packaged C# helper without running it.
-HelperStartup launches the installed Windows helper in version-only mode.
-VisionModel and -Arena request the optional local model and practice checks.
-VoiceDirectory and -Video use local files and an existing FFmpeg on PATH.
#>
[CmdletBinding()]
param(
    [string]$Setup,
    [ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedSha256,
    [switch]$Launch,
    [switch]$VisualDecision,
    [switch]$CompileHelper,
    [switch]$HelperStartup,
    [switch]$VisionModel,
    [switch]$Arena,
    [string]$VoiceDirectory,
    [ValidateSet('quick','precise')][string]$VoiceModel = 'quick',
    [string]$Video
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([Environment]::OSVersion.Platform -ne 'Win32NT' -or -not [Environment]::Is64BitProcess -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'Run from 64-bit PowerShell on x64 Windows.'
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if (([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Use a normal Windows session without elevation.'
}
$root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\GlintMotionLab-r6'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Glint Motion Lab (r6).lnk'
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GlintMotionLab-r6'
$exe = Join-Path $root 'glint-motion-lab.exe'
$core = Join-Path $root 'resources\app'
$checks = Join-Path $core 'practice'
$run = Join-Path ([IO.Path]::GetTempPath()) ('Glint-r6-report-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($run)
Write-Host "Diagnostic folder $run"
$report = [ordered]@{
    utc = [DateTime]::UtcNow.ToString('o')
    os = [Environment]::OSVersion.VersionString
    processor = $env:PROCESSOR_ARCHITECTURE
    installedByThisRun = $false
    results = @()
    status = 'incomplete'
}
function Invoke-GlintDiagnostic {
    param([string]$Name,[string[]]$Parts,[int]$Seconds = 90,[switch]$Gui)
    $cmd = foreach ($item in $Parts) {
        if ($item.Contains('"')) { throw 'Unexpected quote in an argument.' }
        '"' + $item.TrimEnd('\') + '"'
    }
    $out = Join-Path $run "$Name.json"
    $err = Join-Path $run "$Name.stderr.txt"
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $exe
    $start.WorkingDirectory = $core
    $start.Arguments = $cmd -join ' '
    $start.UseShellExecute = $false
    $start.CreateNoWindow = -not $Gui
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.StandardOutputEncoding = [Text.Encoding]::UTF8
    $start.StandardErrorEncoding = [Text.Encoding]::UTF8
    $null = $start.EnvironmentVariables.Remove('NODE_OPTIONS')
    $null = $start.EnvironmentVariables.Remove('NODE_PATH')
    if ($Gui) {
        $start.EnvironmentVariables['GLINT_DIAGNOSTIC_ID'] = $run.Substring($run.Length - 32)
        $null = $start.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
    } else {
        $start.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
    }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $proc = [Diagnostics.Process]::Start($start)
    $stdout = $proc.StandardOutput.ReadToEndAsync()
    $stderr = $proc.StandardError.ReadToEndAsync()
    if (-not $proc.WaitForExit($Seconds * 1000)) {
        throw "Timeout in $Name. Inspect the diagnostic child before retrying."
    }
    if (-not $stdout.Wait(10000) -or -not $stderr.Wait(10000)) { throw "Incomplete output in $Name." }
    $utf8 = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText($out, $stdout.Result, $utf8)
    [IO.File]::WriteAllText($err, $stderr.Result, $utf8)
    $timer.Stop()
    $report.results += [ordered]@{check=$Name; exitCode=$proc.ExitCode; elapsedMs=$timer.ElapsedMilliseconds}
    if ($proc.ExitCode -ne 0) { throw "Check failed in $Name. See $err." }
    if (-not $Gui) {
        $json = Get-Content -LiteralPath $out -Raw -Encoding UTF8
        if ([string]::IsNullOrWhiteSpace($json)) { throw "No result for $Name." }
        $null = ConvertFrom-Json -InputObject $json
    }
    Write-Host "Passed $Name"
}
try {
    if ($Setup) {
        if (-not $ExpectedSha256) { throw 'Provide -ExpectedSha256 from your trusted checksum file.' }
        if ((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $reg) -or (Test-Path -LiteralPath $menu)) {
            throw 'An r6 path, entry or shortcut exists. The clean installation check will not modify it.'
        }
        $file = Get-Item -LiteralPath $Setup
        if ($file.Name -ne 'Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe') { throw 'Unexpected installer name.' }
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
        if ($hash -ne $ExpectedSha256) { throw 'Unexpected installer SHA-256.' }
        $report['setupSha256'] = $hash
        $proc = Start-Process -FilePath $file.FullName -PassThru -Wait
        if ($proc.ExitCode -ne 0) { throw 'Setup canceled or failed.' }
        $report.installedByThisRun = $true
    } elseif ($ExpectedSha256) { throw 'Use -ExpectedSha256 with -Setup.' }
    $entry = Get-ItemProperty -LiteralPath $reg
    if ($entry.InstallLocation -ne $root -or $entry.DisplayVersion -ne '0.14.1-r6') { throw 'Unexpected installation record.' }
    foreach ($p in @($menu,$exe,(Join-Path $root 'Uninstall.exe'))) {
        if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { throw "Missing $p" }
    }
    if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected redirected installation.' }
    Invoke-GlintDiagnostic 'runtime' @((Join-Path $checks 'verify.cjs'),$core)
    if ($VisionModel) { Invoke-GlintDiagnostic 'vision-model' @((Join-Path $checks 'check-vision.cjs')) }
    if ($Arena) { Invoke-GlintDiagnostic 'arena' @((Join-Path $checks 'arena-pilot.js')) }
    if ($Launch) { Invoke-GlintDiagnostic 'practice-window' @('--glint-verify-window') -Gui }
    if ($VisualDecision) {
        Invoke-GlintDiagnostic 'visual-decision' @('--glint-verify-decision') -Gui
        $metrics = Get-Content -LiteralPath (Join-Path $run 'decision-result.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($metrics.ok -ne $true -or $metrics.platform -ne 'win32' -or $metrics.nativePng -ne $true) { throw 'Visual decision verification failed.' }
    }
    if ($CompileHelper) {
        $psExe = Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\v1.0\powershell.exe'
        $timer = [Diagnostics.Stopwatch]::StartNew()
        & $psExe -NoProfile -NonInteractive -File (Join-Path $checks 'check-compile.ps1')
        $code = $LASTEXITCODE
        $timer.Stop()
        $report.results += [ordered]@{check='compile-helper'; exitCode=$code; elapsedMs=$timer.ElapsedMilliseconds}
        if ($code -ne 0) { throw 'C# helper compiler check failed.' }
        Write-Host 'Passed compile-helper'
    }
    if ($HelperStartup) {
        Invoke-GlintDiagnostic 'helper-startup' @((Join-Path $checks 'check-helper.cjs'))
        $startup = Get-Content -LiteralPath (Join-Path $run 'helper-startup.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($startup.ok -ne $true -or $startup.platform -ne 'win32' -or $startup.mode -ne 'version') {
            throw 'Windows helper version check failed.'
        }
    }
    if ($Video -or $VoiceDirectory) { $null = Get-Command ffmpeg.exe -CommandType Application }
    if ($Video) {
        Invoke-GlintDiagnostic 'video' @((Join-Path $checks 'video-model.js'),(Get-Item -LiteralPath $Video).FullName,$core) -Seconds 180
    }
    if ($VoiceDirectory) {
        Invoke-GlintDiagnostic 'voice' @((Join-Path $checks 'voice-native.js'),(Get-Item -LiteralPath $VoiceDirectory).FullName,$VoiceModel) -Seconds 420
        Invoke-GlintDiagnostic 'voice-audit' @((Join-Path $checks 'voice-native-audit.js'),(Join-Path $run 'voice.json'))
    }
    $report.status = 'requested checks passed'
} finally {
    $report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $run 'summary.json') -Encoding UTF8
}
