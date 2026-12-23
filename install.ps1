#Requires -Version 5.1
<#
.SYNOPSIS
    Builds and installs Skyforge3D for the current Windows user (no Administrator rights required).
.DESCRIPTION
    1. Verifies Node.js, npm, .NET 8 SDK, and Microsoft Edge WebView2 Runtime prerequisites.
    2. Builds the offline TypeScript + Three.js game bundle in /game/dist.
    3. Publishes the native .NET 8 WebView2 launcher (Release, win-x64) to a staging folder.
    4. Stops any running Skyforge3D.exe, installs into %LocalAppData%\Programs\Skyforge3D,
       copies uninstall.ps1, and creates Start Menu + Desktop shortcuts.
.PARAMETER InstallDir
    Custom per-user installation directory. Defaults to $env:LOCALAPPDATA\Programs\Skyforge3D.
.PARAMETER NoDesktopShortcut
    Skip creating the Desktop shortcut (Start Menu shortcut is still created).
.PARAMETER SkipLaunch
    Skip the interactive prompt to launch Skyforge3D.exe after installation completes.
#>
[CmdletBinding()]
param(
    [string]$InstallDir,
    [switch]$NoDesktopShortcut,
    [switch]$SkipLaunch
)

$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$GameDir = Join-Path $RootDir 'game'
$GameDistDir = Join-Path $GameDir 'dist'
$LauncherDir = Join-Path $RootDir 'launcher'
$LauncherWwwDir = Join-Path $LauncherDir 'www'
$StagingDir = Join-Path $RootDir 'release\Skyforge3D'
$UninstallSource = Join-Path $RootDir 'uninstall.ps1'

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    $LocalAppDataBase = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }
    $InstallDir = Join-Path $LocalAppDataBase 'Programs\Skyforge3D'
}

function Write-Step {
    param([string]$StepLabel, [string]$Message)
    Write-Host ''
    Write-Host "[$StepLabel] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "  [OK] $Message" -ForegroundColor Green
}

function Write-WarnLine {
    param([string]$Message)
    Write-Host "  [!]  $Message" -ForegroundColor Yellow
}

function Write-FailLine {
    param([string]$Message)
    Write-Host "  [X]  $Message" -ForegroundColor Red
}

function Test-WebView2Runtime {
    $wv2Guid = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    $regPaths = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$wv2Guid",
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$wv2Guid",
        "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$wv2Guid"
    )

    foreach ($path in $regPaths) {
        if (Test-Path -LiteralPath $path) {
            try {
                $props = Get-ItemProperty -LiteralPath $path -ErrorAction Stop
                if ($props.pv -and $props.pv -ne '0.0.0.0') {
                    return $props.pv
                }
            }
            catch {
                # Continue checking remaining hives
            }
        }
    }
    return $null
}

function Stop-RunningSkyforge {
    $procs = @(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue)
    if ($procs.Count -eq 0) {
        return
    }

    Write-WarnLine "Found $($procs.Count) running Skyforge3D process(es). Closing cleanly..."
    foreach ($proc in $procs) {
        try {
            if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {
                $null = $proc.CloseMainWindow()
            }
        }
        catch {
            # Ignore if process already exited
        }
    }

    $deadline = (Get-Date).AddSeconds(4)
    while ((Get-Date) -lt $deadline) {
        $remaining = @(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue)
        if ($remaining.Count -eq 0) {
            Write-Ok 'Closed running Skyforge3D instance cleanly.'
            return
        }
        Start-Sleep -Milliseconds 200
    }

    $stillRunning = @(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue)
    foreach ($proc in $stillRunning) {
        try {
            Stop-Process -Id $proc.Id -Force -ErrorAction Stop
        }
        catch {
            # Ignore if process exited concurrently
        }
    }
    Start-Sleep -Milliseconds 400
    Write-Ok 'Stopped running Skyforge3D process(es).'
}

function New-WindowsShortcut {
    param(
        [Parameter(Mandatory)][string]$ShortcutPath,
        [Parameter(Mandatory)][string]$TargetPath,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$IconLocation,
        [string]$Description = 'Skyforge3D'
    )

    $parentDir = Split-Path -Parent $ShortcutPath
    if (-not (Test-Path -LiteralPath $parentDir)) {
        New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
    }

    $wshShell = $null
    try {
        $wshShell = New-Object -ComObject WScript.Shell
        $shortcut = $wshShell.CreateShortcut($ShortcutPath)
        $shortcut.TargetPath = $TargetPath
        $shortcut.WorkingDirectory = $WorkingDirectory
        $shortcut.IconLocation = $IconLocation
        $shortcut.Description = $Description
        $shortcut.Save()
    }
    finally {
        if ($null -ne $wshShell) {
            [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wshShell)
        }
    }
}

Write-Host '======================================================' -ForegroundColor Blue
Write-Host '          Skyforge3D Per-User Windows Installer       ' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Blue

# ---------------------------------------------------------------------------
# Step 1: Prerequisite Checks
# ---------------------------------------------------------------------------
Write-Step '1/5' 'Checking required prerequisites...'

$missingDeps = New-Object System.Collections.Generic.List[object]

# Check Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeVer = (& node -v 2>&1).ToString().Trim()
    Write-Ok "Node.js found ($nodeVer)"
}
else {
    Write-FailLine 'Node.js is not installed or not on PATH.'
    $missingDeps.Add([PSCustomObject]@{
        Name     = 'Node.js (LTS)'
        Winget   = 'winget install --id OpenJS.NodeJS.LTS -e'
        Download = 'https://nodejs.org/'
    })
}

# Check npm
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if ($npmCmd) {
    $npmVer = (& npm -v 2>&1).ToString().Trim()
    Write-Ok "npm found (v$npmVer)"
}
else {
    Write-FailLine 'npm is not installed or not on PATH.'
    $missingDeps.Add([PSCustomObject]@{
        Name     = 'npm (included with Node.js LTS)'
        Winget   = 'winget install --id OpenJS.NodeJS.LTS -e'
        Download = 'https://nodejs.org/'
    })
}

# Check .NET 8 SDK
$dotnetCmd = Get-Command dotnet -ErrorAction SilentlyContinue
if ($dotnetCmd) {
    $sdkLines = @(& dotnet --list-sdks 2>&1)
    $net8Sdks = @($sdkLines | Where-Object { $_ -match '^8\.' })
    if ($net8Sdks.Count -gt 0) {
        $detectedSdk = ($net8Sdks[-1] -split '\s+')[0]
        Write-Ok ".NET 8 SDK found (v$detectedSdk)"
    }
    else {
        Write-FailLine '.NET 8 SDK was not found in `dotnet --list-sdks`.'
        $missingDeps.Add([PSCustomObject]@{
            Name     = '.NET 8 SDK (x64)'
            Winget   = 'winget install --id Microsoft.DotNet.SDK.8 -e'
            Download = 'https://dotnet.microsoft.com/en-us/download/dotnet/8.0'
        })
    }
}
else {
    Write-FailLine '.NET CLI (dotnet) is not installed or not on PATH.'
    $missingDeps.Add([PSCustomObject]@{
        Name     = '.NET 8 SDK (x64)'
        Winget   = 'winget install --id Microsoft.DotNet.SDK.8 -e'
        Download = 'https://dotnet.microsoft.com/en-us/download/dotnet/8.0'
    })
}

# Check Microsoft Edge WebView2 Runtime registry key
$wv2Version = Test-WebView2Runtime
if ($wv2Version) {
    Write-Ok "Microsoft Edge WebView2 Runtime found (v$wv2Version)"
}
else {
    Write-FailLine 'Microsoft Edge WebView2 Runtime registry key was not detected.'
    $missingDeps.Add([PSCustomObject]@{
        Name     = 'Microsoft Edge WebView2 Evergreen Runtime'
        Winget   = 'winget install --id Microsoft.EdgeWebView2Runtime -e'
        Download = 'https://developer.microsoft.com/en-us/microsoft-edge/webview2/'
    })
}

if ($missingDeps.Count -gt 0) {
    Write-Host ''
    Write-Host 'Installation halted because one or more required dependencies are missing:' -ForegroundColor Red
    foreach ($dep in $missingDeps) {
        Write-Host ''
        Write-Host "  * $($dep.Name)" -ForegroundColor Yellow
        Write-Host "      winget:   $($dep.Winget)" -ForegroundColor White
        Write-Host "      Download: $($dep.Download)" -ForegroundColor Gray
    }
    Write-Host ''
    Write-Host 'Install the missing prerequisite(s), restart PowerShell, and re-run install.ps1.' -ForegroundColor Yellow
    exit 1
}

# ---------------------------------------------------------------------------
# Step 2: Build Offline Game Bundle (/game)
# ---------------------------------------------------------------------------
Write-Step '2/5' 'Building Skyforge3D game engine (/game)...'

if (-not (Test-Path -LiteralPath (Join-Path $GameDir 'package.json'))) {
    throw "Could not find /game/package.json at '$GameDir'. Run install.ps1 from the repository root."
}

Push-Location -LiteralPath $GameDir
try {
    Write-Host '  Running npm install...' -ForegroundColor Gray
    & npm install
    if ($LASTEXITCODE -ne 0) {
        throw "npm install failed with exit code $LASTEXITCODE."
    }

    Write-Host '  Running npm run build...' -ForegroundColor Gray
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "npm run build failed with exit code $LASTEXITCODE."
    }
}
finally {
    Pop-Location
}

if (-not (Test-Path -LiteralPath (Join-Path $GameDistDir 'index.html'))) {
    throw "Game bundle verification failed: '$GameDistDir\index.html' not found."
}
Write-Ok 'Offline game bundle built in /game/dist.'

# Copy /game/dist cleanly into /launcher/www
if (Test-Path -LiteralPath $LauncherWwwDir) {
    Remove-Item -LiteralPath $LauncherWwwDir -Recurse -Force
}
Copy-Item -LiteralPath $GameDistDir -Destination $LauncherWwwDir -Recurse -Force
Write-Ok 'Copied /game/dist into /launcher/www.'

# ---------------------------------------------------------------------------
# Step 3: Publish Native Windows Launcher (/launcher)
# ---------------------------------------------------------------------------
Write-Step '3/5' 'Publishing native .NET 8 WebView2 launcher (Release, win-x64)...'

$LauncherProject = Join-Path $LauncherDir 'Skyforge3D.csproj'
if (-not (Test-Path -LiteralPath $LauncherProject)) {
    throw "Launcher project file not found at '$LauncherProject'."
}

if (Test-Path -LiteralPath $StagingDir) {
    Remove-Item -LiteralPath $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StagingDir -Force | Out-Null

Push-Location -LiteralPath $LauncherDir
try {
    & dotnet publish Skyforge3D.csproj -c Release -r win-x64 --self-contained false -o $StagingDir
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet publish failed with exit code $LASTEXITCODE."
    }
}
finally {
    Pop-Location
}

# Guarantee staged www folder matches the fresh /game/dist output
$StagingWwwDir = Join-Path $StagingDir 'www'
if (Test-Path -LiteralPath $StagingWwwDir) {
    Remove-Item -LiteralPath $StagingWwwDir -Recurse -Force
}
Copy-Item -LiteralPath $GameDistDir -Destination $StagingWwwDir -Recurse -Force

$StagedExe = Join-Path $StagingDir 'Skyforge3D.exe'
if (-not (Test-Path -LiteralPath $StagedExe)) {
    throw "Publish completed but '$StagedExe' was not generated."
}
Write-Ok "Staged native Windows release build in $StagingDir."

# ---------------------------------------------------------------------------
# Step 4: Per-User Installation (No Admin / UAC Required)
# ---------------------------------------------------------------------------
Write-Step '4/5' "Installing Skyforge3D to $InstallDir..."

Stop-RunningSkyforge

if (Test-Path -LiteralPath $InstallDir) {
    # Clean previous installation files so removed/renamed chunks never linger
    Get-ChildItem -LiteralPath $InstallDir -Force | Remove-Item -Recurse -Force
}
else {
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}

Get-ChildItem -LiteralPath $StagingDir -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $InstallDir -Recurse -Force
}

if (Test-Path -LiteralPath $UninstallSource) {
    Copy-Item -LiteralPath $UninstallSource -Destination (Join-Path $InstallDir 'uninstall.ps1') -Force
    Write-Ok 'Copied uninstall.ps1 into install directory.'
}

$InstalledExe = Join-Path $InstallDir 'Skyforge3D.exe'
if (-not (Test-Path -LiteralPath $InstalledExe)) {
    throw "Installation failed: '$InstalledExe' was not found after copy."
}
Write-Ok "Installed Skyforge3D.exe and offline assets to $InstallDir."

# ---------------------------------------------------------------------------
# Step 5: Create Windows Start Menu & Desktop Shortcuts
# ---------------------------------------------------------------------------
Write-Step '5/5' 'Creating Windows shortcuts...'

$StartMenuPrograms = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
$StartMenuShortcut = Join-Path $StartMenuPrograms 'Skyforge3D.lnk'
New-WindowsShortcut `
    -ShortcutPath $StartMenuShortcut `
    -TargetPath $InstalledExe `
    -WorkingDirectory $InstallDir `
    -IconLocation "$InstalledExe,0" `
    -Description 'Skyforge3D — Standalone 3D Third-Person Platformer'
Write-Ok "Start Menu shortcut created: $StartMenuShortcut"

$DesktopShortcut = $null
if (-not $NoDesktopShortcut) {
    $DesktopDir = [Environment]::GetFolderPath('Desktop')
    $DesktopShortcut = Join-Path $DesktopDir 'Skyforge3D.lnk'
    New-WindowsShortcut `
        -ShortcutPath $DesktopShortcut `
        -TargetPath $InstalledExe `
        -WorkingDirectory $InstallDir `
        -IconLocation "$InstalledExe,0" `
        -Description 'Skyforge3D — Standalone 3D Third-Person Platformer'
    Write-Ok "Desktop shortcut created: $DesktopShortcut"
}
else {
    Write-WarnLine 'Skipped Desktop shortcut (-NoDesktopShortcut).'
}

# ---------------------------------------------------------------------------
# Summary & Optional Launch Prompt
# ---------------------------------------------------------------------------
$SavePath = Join-Path $env:APPDATA 'Skyforge3D\save.json'
$UninstallCmd = "powershell -ExecutionPolicy Bypass -File `"$InstallDir\uninstall.ps1`" -InstallDir `"$InstallDir`""
Write-Host ''
Write-Host '======================================================' -ForegroundColor Green
Write-Host '         Skyforge3D Installed Successfully!           ' -ForegroundColor Green
Write-Host '======================================================' -ForegroundColor Green
Write-Host "  Install Folder : $InstallDir" -ForegroundColor White
Write-Host "  Executable     : $InstalledExe" -ForegroundColor White
Write-Host "  Start Menu     : $StartMenuShortcut" -ForegroundColor White
if ($DesktopShortcut) {
    Write-Host "  Desktop        : $DesktopShortcut" -ForegroundColor White
}
Write-Host "  Save File      : $SavePath" -ForegroundColor Gray
Write-Host "  Uninstall      : $UninstallCmd" -ForegroundColor Gray
Write-Host ''

if (-not $SkipLaunch) {
    $answer = Read-Host 'Launch Skyforge3D now? (Y/N)'
    if ($answer -match '^[Yy]') {
        Write-Host 'Launching Skyforge3D...' -ForegroundColor Cyan
        Start-Process -FilePath $InstalledExe -WorkingDirectory $InstallDir
    }
}
