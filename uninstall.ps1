#Requires -Version 5.1
<#
.SYNOPSIS
    Uninstalls Skyforge3D from the current Windows user profile.
.DESCRIPTION
    1. Safely closes any running Skyforge3D.exe process.
    2. Removes %LocalAppData%\Programs\Skyforge3D (or custom -InstallDir) and WebView2 cache.
    3. Removes Start Menu and Desktop shortcuts.
    4. Prompts (Y/N, default No) before deleting save data in %AppData%\Skyforge3D.
.PARAMETER InstallDir
    Custom installation directory if installed outside the default location.
#>
[CmdletBinding()]
param(
    [string]$InstallDir
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    $LocalAppDataBase = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }
    $InstallDir = Join-Path $LocalAppDataBase 'Programs\Skyforge3D'
}

$WebViewCacheDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA 'Skyforge3D'
} else {
    Join-Path $HOME 'AppData\Local\Skyforge3D'
}

$SaveDir = if ($env:APPDATA) {
    Join-Path $env:APPDATA 'Skyforge3D'
} else {
    Join-Path $HOME 'AppData\Roaming\Skyforge3D'
}

$StartMenuShortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Skyforge3D.lnk'
$DesktopDir = [Environment]::GetFolderPath('Desktop')
$DesktopShortcut = if ($DesktopDir) { Join-Path $DesktopDir 'Skyforge3D.lnk' } else { $null }

function Write-Step {
    param([string]$StepLabel, [string]$Message)
    Write-Host ''
    Write-Host "[$StepLabel] $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "  [OK] $Message" -ForegroundColor Green
}

function Write-Info {
    param([string]$Message)
    Write-Host "  [--] $Message" -ForegroundColor Gray
}

Write-Host '======================================================' -ForegroundColor Blue
Write-Host '            Skyforge3D Windows Uninstaller            ' -ForegroundColor Cyan
Write-Host '======================================================' -ForegroundColor Blue

# ---------------------------------------------------------------------------
# Step 1: Close any running Skyforge3D process
# ---------------------------------------------------------------------------
Write-Step '1/4' 'Checking for running Skyforge3D processes...'

$procs = @(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue)
if ($procs.Count -gt 0) {
    Write-Host "  Closing $($procs.Count) running Skyforge3D process(es)..." -ForegroundColor Yellow
    foreach ($proc in $procs) {
        try {
            if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {
                $null = $proc.CloseMainWindow()
            }
        }
        catch {
            # Process may have already exited
        }
    }

    $deadline = (Get-Date).AddSeconds(4)
    while ((Get-Date) -lt $deadline) {
        if (@(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue).Count -eq 0) {
            break
        }
        Start-Sleep -Milliseconds 200
    }

    $remaining = @(Get-Process -Name 'Skyforge3D' -ErrorAction SilentlyContinue)
    foreach ($proc in $remaining) {
        try {
            Stop-Process -Id $proc.Id -Force -ErrorAction Stop
        }
        catch {
            # Ignore if exited concurrently
        }
    }
    Start-Sleep -Milliseconds 400
    Write-Ok 'Closed Skyforge3D cleanly.'
}
else {
    Write-Info 'No running Skyforge3D processes found.'
}

# ---------------------------------------------------------------------------
# Step 2: Remove Start Menu & Desktop Shortcuts
# ---------------------------------------------------------------------------
Write-Step '2/4' 'Removing Windows shortcuts...'

if ($StartMenuShortcut -and (Test-Path -LiteralPath $StartMenuShortcut)) {
    Remove-Item -LiteralPath $StartMenuShortcut -Force
    Write-Ok "Removed Start Menu shortcut: $StartMenuShortcut"
}
else {
    Write-Info 'Start Menu shortcut not found (already removed).'
}

if ($DesktopShortcut -and (Test-Path -LiteralPath $DesktopShortcut)) {
    Remove-Item -LiteralPath $DesktopShortcut -Force
    Write-Ok "Removed Desktop shortcut: $DesktopShortcut"
}
else {
    Write-Info 'Desktop shortcut not found (already removed).'
}

# ---------------------------------------------------------------------------
# Step 3: Remove Application Install Folder & WebView2 Runtime Cache
# ---------------------------------------------------------------------------
Write-Step '3/4' 'Removing installed game files...'

# If user invoked uninstall.ps1 from inside $InstallDir, move out first so directory deletion succeeds
try {
    $currentPath = (Get-Location).Path
    $normalizedInstall = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd('\')
    if ($currentPath.StartsWith($normalizedInstall, [System.StringComparison]::OrdinalIgnoreCase)) {
        Set-Location -LiteralPath $env:USERPROFILE
    }
}
catch {
    # Non-fatal if path resolution differs
}

if (Test-Path -LiteralPath $InstallDir) {
    Remove-Item -LiteralPath $InstallDir -Recurse -Force
    Write-Ok "Removed install folder: $InstallDir"
}
else {
    Write-Info "Install folder not found: $InstallDir"
}

if (Test-Path -LiteralPath $WebViewCacheDir) {
    Remove-Item -LiteralPath $WebViewCacheDir -Recurse -Force
    Write-Ok "Removed WebView2 local cache: $WebViewCacheDir"
}

# ---------------------------------------------------------------------------
# Step 4: Optional Save Data Removal (Default: No)
# ---------------------------------------------------------------------------
Write-Step '4/4' 'Save data check...'

if (Test-Path -LiteralPath $SaveDir) {
    Write-Host "  Save data folder detected: $SaveDir" -ForegroundColor Yellow
    $deleteSave = Read-Host 'Delete save data and leaderboard records? (y/N)'
    if ($deleteSave -match '^[Yy]$|^[Yy][Ee][Ss]$') {
        Remove-Item -LiteralPath $SaveDir -Recurse -Force
        Write-Ok "Deleted save data folder: $SaveDir"
    }
    else {
        Write-Ok "Preserved save data in: $SaveDir"
    }
}
else {
    Write-Info "No save data folder found at $SaveDir."
}

Write-Host ''
Write-Host 'Skyforge3D has been uninstalled.' -ForegroundColor Green
