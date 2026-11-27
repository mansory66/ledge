# Pane widget: autostart at logon, desktop shortcut, (re)start. Run via setup-widget.cmd (explorer), not elevated.
$pane = Split-Path $PSScriptRoot -Parent
$pyw = Join-Path $pane '.venv\Scripts\pythonw.exe'
$script = Join-Path $pane 'pane_widget.pyw'
$log = Join-Path $PSScriptRoot 'setup.log'
"$(Get-Date -Format s) setup start" | Set-Content $log

# stop any running Pane (old window app or widget) so the new start owns port 8765
Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='pythonw.exe'" |
    Where-Object { $_.CommandLine -match 'handset\.(app|widget)|pane_widget\.pyw' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped $($_.ProcessId)" | Add-Content $log }
Start-Sleep -Seconds 1

# autostart at logon
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Set-ItemProperty $run -Name 'Pane Widget' -Value ('"{0}" "{1}"' -f $pyw, $script)
"run = $((Get-ItemProperty $run).'Pane Widget')" | Add-Content $log

# desktop shortcut now starts the widget (a second start just slides the phone out)
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pane (iPhone).lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $pyw
$s.Arguments = '"' + $script + '"'
$s.WorkingDirectory = $pane
$s.IconLocation = (Join-Path $pane 'packaging\pane.ico') + ',0'
$s.Description = 'iPhone widget (Pane)'
$s.Save()
"shortcut -> $($s.TargetPath) $($s.Arguments)" | Add-Content $log

Start-Process -FilePath $pyw -ArgumentList ('"' + $script + '"') -WorkingDirectory $pane
"started" | Add-Content $log
