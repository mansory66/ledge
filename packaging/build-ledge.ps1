# Builds the Ledge release from the repository root:
#   dist\Ledge\Ledge.exe          the widget host (Python, PyInstaller one-file)
#   dist\Ledge\shell\             the Electron windows (main.js + electron\): widget and setup
#   dist\Ledge-Setup.exe          the installer for a GitHub release (Inno Setup 6)
# Needs: Python with requirements.txt + pyinstaller, `npm install` done in shell\, and Inno Setup 6.
param([string]$Python = "python")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$electronDist = Join-Path $root "shell\node_modules\electron\dist"
if (-not (Test-Path (Join-Path $electronDist "electron.exe"))) {
    throw "Electron is missing: run 'npm install' in shell\ first."
}

& $Python -m PyInstaller --noconfirm --clean `
  --distpath "$root\build\exe" `
  --workpath "$root\build\work" `
  "$root\packaging\ledge.spec"
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

$out = Join-Path $root "dist\Ledge"
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $out "shell") | Out-Null

Copy-Item "$root\build\exe\Ledge.exe" $out
Copy-Item "$root\shell\main.js", "$root\shell\preload.js", "$root\shell\package.json", "$root\shell\ledge.ico" (Join-Path $out "shell")
Copy-Item $electronDist (Join-Path $out "shell\electron") -Recurse
# Electron ships ~55 UI locales; the widget has no UI text, keep English only.
Get-ChildItem (Join-Path $out "shell\electron\locales") -Filter *.pak |
    Where-Object { $_.Name -ne "en-US.pak" } | Remove-Item -Force

Copy-Item "$root\LICENSE" $out
Copy-Item "$root\handset\web\vendor\models\CREDITS.txt" (Join-Path $out "CREDITS-3D.txt")
@"
Ledge: your iPhone as a 3D widget on the Windows desktop.
https://github.com/mansory66/ledge  (built on Pane by teyboxv1: https://github.com/teyboxv1/pane-iphone-mirror-windows)

Start: double-click Ledge.exe. A second start slides the phone out.
First time: the Ledge Setup window walks you through connecting your iPhone or iPad (a cable once, then Wi-Fi).
Add another device later: right-click the phone -> Set up a device.
Needs iOS 27+ and Apple Mobile Device Support (installed with iTunes or the Apple Devices app).
Quit: right-click the phone -> Quit Ledge.

GPL-3.0, see LICENSE. 3D model and light credits: CREDITS-3D.txt.
"@ | Set-Content (Join-Path $out "README.txt") -Encoding UTF8

$iscc = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 is missing: winget install JRSoftware.InnoSetup" }
& $iscc /Q "$root\packaging\ledge.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
Write-Host "Built $out and $root\dist\Ledge-Setup.exe"
