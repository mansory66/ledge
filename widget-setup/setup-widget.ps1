# Ledge: autostart at logon, desktop shortcut, (re)start. Run via setup-widget.cmd (explorer), not elevated.
$ledge = Split-Path $PSScriptRoot -Parent
# Python: this folder's own .venv, or a Pane checkout's .venv next to it (same requirements)
$pyw = @(
    (Join-Path $ledge '.venv\Scripts\pythonw.exe'),
    (Join-Path (Split-Path $ledge -Parent) 'pane\.venv\Scripts\pythonw.exe')
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $pyw) { throw "No Python environment: create .venv here and pip install -r requirements.txt" }
$script = Join-Path $ledge 'pane_widget.pyw'
$log = Join-Path $PSScriptRoot 'setup.log'
"$(Get-Date -Format s) setup start (python: $pyw)" | Set-Content $log

# stop any running Pane or Ledge (window app or widget) so the new start owns port 8765
Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='pythonw.exe'" |
    Where-Object { $_.CommandLine -match 'handset\.(app|widget)|pane_widget\.pyw' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped $($_.ProcessId)" | Add-Content $log }
Start-Sleep -Seconds 1

# autostart at logon: Ledge replaces the old Pane widget entry
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Remove-ItemProperty $run -Name 'Pane Widget' -ErrorAction SilentlyContinue
Set-ItemProperty $run -Name 'Ledge' -Value ('"{0}" "{1}"' -f $pyw, $script)
"run = $((Get-ItemProperty $run).'Ledge')" | Add-Content $log

# desktop shortcut (a second start just slides the phone out)
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Ledge.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $pyw
$s.Arguments = '"' + $script + '"'
$s.WorkingDirectory = $ledge
$s.IconLocation = (Join-Path $ledge 'packaging\pane.ico') + ',0'
$s.Description = 'Ledge: your iPhone or iPad on the desktop'
$s.Save()
"shortcut -> $($s.TargetPath) $($s.Arguments)" | Add-Content $log

Start-Process -FilePath $pyw -ArgumentList ('"' + $script + '"') -WorkingDirectory $ledge
"started" | Add-Content $log
