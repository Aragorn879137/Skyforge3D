#Requires -Version 5.1
<#
.SYNOPSIS
    One-command build script for Skyforge3D standalone Windows 10/11 desktop game.
.DESCRIPTION
    1. Builds the offline TypeScript + Vite + Three.js game bundle in /game/dist
    2. Copies /game/dist into /launcher/www
    3. Publishes the native C# (.NET 8) WebView2 launcher (Release, win-x64) to ./release/Skyforge3D/
#>
[CmdletBinding()]
param(
    [switch]$SkipNpmInstall
)

$ErrorActionPreference = 'Stop'
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$GameDir = Join-Path $RootDir 'game'
$GameDistDir = Join-Path $GameDir 'dist'
$LauncherDir = Join-Path $RootDir 'launcher'
$LauncherWwwDir = Join-Path $LauncherDir 'www'
$ReleaseDir = Join-Path $RootDir 'release/Skyforge3D'
$ReleaseWwwDir = Join-Path $ReleaseDir 'www'

Write-Host '=== Skyforge3D Standalone Windows Build ===' -ForegroundColor Cyan

# Step 1: Build offline game bundle
Push-Location $GameDir
try {
    if (-not $SkipNpmInstall) {
        Write-Host '[1/4] Installing game dependencies (npm install)...' -ForegroundColor Yellow
        npm install
        if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    }

    Write-Host '[2/4] Building offline game engine bundle (npm run build)...' -ForegroundColor Yellow
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }
}
finally {
    Pop-Location
}

if (-not (Test-Path (Join-Path $GameDistDir 'index.html'))) {
    throw "Expected game bundle at $GameDistDir\index.html was not found."
}

# Step 2: Sync dist into launcher/www
Write-Host '[3/4] Copying bundled /game/dist into /launcher/www...' -ForegroundColor Yellow
if (Test-Path $LauncherWwwDir) {
    Remove-Item -Recurse -Force $LauncherWwwDir
}
Copy-Item -Recurse -Force $GameDistDir $LauncherWwwDir

# Step 3: Publish native .NET 8 Windows launcher
Write-Host '[4/4] Publishing Release win-x64 launcher to ./release/Skyforge3D/...' -ForegroundColor Yellow
if (Test-Path $ReleaseDir) {
    Remove-Item -Recurse -Force $ReleaseDir
}

Push-Location $LauncherDir
try {
    dotnet publish Skyforge3D.csproj -c Release -r win-x64 --self-contained false -o $ReleaseDir
    if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed.' }
}
finally {
    Pop-Location
}

# Ensure release/Skyforge3D/www is present and up to date
if (Test-Path $ReleaseWwwDir) {
    Remove-Item -Recurse -Force $ReleaseWwwDir
}
Copy-Item -Recurse -Force $GameDistDir $ReleaseWwwDir

$ExePath = Join-Path $ReleaseDir 'Skyforge3D.exe'
if (-not (Test-Path $ExePath)) {
    throw "Build completed but $ExePath was not produced."
}

Write-Host ''
Write-Host 'Build succeeded!' -ForegroundColor Green
Write-Host "Executable: $ExePath" -ForegroundColor Green
Write-Host "Offline bundle: $ReleaseWwwDir" -ForegroundColor Green
