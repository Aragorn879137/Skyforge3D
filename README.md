# Skyforge3D

Standalone native Windows 10/11 3D third-person platformer built with **TypeScript + Vite + Three.js** (100% offline procedural assets and Web Audio synthesis) hosted inside a lightweight **C# (.NET 8) + WinForms + Microsoft Edge WebView2** native desktop launcher.

## Quick Install on Windows 10/11 (No Admin Required)

Open **PowerShell** in the root of this repository and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Optional installer flags:
- `-NoDesktopShortcut` — Skip creating a Desktop shortcut (Start Menu shortcut is still created)
- `-InstallDir "C:\Custom\Path\Skyforge3D"` — Override the default `%LocalAppData%\Programs\Skyforge3D` directory
- `-SkipLaunch` — Skip the prompt to launch the game immediately after installation

## Uninstall

From the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
```

Or from the installed folder at any time:

```powershell
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\Skyforge3D\uninstall.ps1"
```

Save files in `%AppData%\Skyforge3D\save.json` are preserved by default during uninstall unless you explicitly confirm deletion (`y`).

## Prerequisites

`install.ps1` automatically verifies all prerequisites before building and provides exact `winget` commands and download links if anything is missing:
- **Node.js (LTS)** & **npm** (`winget install --id OpenJS.NodeJS.LTS -e`)
- **.NET 8 SDK** (`winget install --id Microsoft.DotNet.SDK.8 -e`)
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and modern Windows 10; `winget install --id Microsoft.EdgeWebView2Runtime -e`)

## Project Structure

- `/game` — Modular 3D game engine (`src/engine/`, `src/player/`, `src/levels/`, `src/boss/`, `src/audio/`, `src/ui/`, `src/save/`), bundled offline to `/game/dist`.
- `/launcher` — Native Windows 10/11 WebView2 host (`Skyforge3D.csproj`, `Program.cs`, `MainForm.cs`, `app.manifest`, `Assets/skyforge3d.ico`).
- `/install.ps1` — Per-user Windows installer (checks prerequisites, builds, installs to `%LocalAppData%\Programs\Skyforge3D`, creates Start Menu & Desktop shortcuts).
- `/uninstall.ps1` — Clean per-user uninstaller with save-data preservation prompt.
- `/build.ps1` — Standalone release build script outputting to `./release/Skyforge3D/Skyforge3D.exe`.

## Controls

| Action | Keyboard + Mouse | Gamepad |
| :--- | :--- | :--- |
| Move (Camera-Relative) | `W A S D` / `Arrow Keys` | Left Stick |
| 360° Orbit Camera | Mouse (Pointer Lock) | Right Stick |
| Jump / Mid-Air Double Jump / Wall Jump | `Space` | `A` / Cross |
| Power Slide / Slide-Jump Boost | `C` or `Ctrl` | `X` / `LB` / `LT` |
| Directional Air Dash | `Shift` / Right-Click | `B` / `RB` / `RT` |
| Instant Checkpoint Respawn | `R` | `Y` / Triangle |
| Pause / Release Pointer Lock | `Esc` | `Start` / Options |
| Toggle Borderless Fullscreen | `F11` or `Alt+Enter` | — |

## Development & Tests

```bash
cd game
npm install
npm run dev      # Local browser preview on http://localhost:5173
npm test         # Run physics, boss arena, and endless generator tests
npm run build    # Type-check and bundle offline /game/dist
```
