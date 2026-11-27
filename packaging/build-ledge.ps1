# Builds the portable Ledge release from the repository root:
#   dist\Ledge\Ledge.exe          the widget host (Python, PyInstaller one-file)
#   dist\Ledge\shell\             the transparent Electron window (main.js + electron\)
#   dist\Ledge-windows-x64.zip    the same folder, zipped for a GitHub release
# Needs: Python with requirements.txt + pyinstaller, and `npm install` done in shell\.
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
Copy-Item "$root\shell\main.js", "$root\shell\preload.js", "$root\shell\package.json" (Join-Path $out "shell")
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
First time: connect the iPhone by USB, unlock it, tap Trust. After that Wi-Fi works too.
Needs iOS 27+ and Apple Mobile Device Support (installed with iTunes or the Apple Devices app).
Quit: right-click the phone -> Quit Ledge.

GPL-3.0, see LICENSE. 3D model and light credits: CREDITS-3D.txt.
"@ | Set-Content (Join-Path $out "README.txt") -Encoding UTF8

$zip = Join-Path $root "dist\Ledge-windows-x64.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path $out -DestinationPath $zip -CompressionLevel Optimal
Write-Host "Built $out and $zip"
