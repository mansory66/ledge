# Rollback: stop the widget, drop its autostart, point the desktop shortcut back at the old Pane window.
$pane = Split-Path $PSScriptRoot -Parent
$pyw = Join-Path $pane '.venv\Scripts\pythonw.exe'
Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='pythonw.exe'" |
    Where-Object { $_.CommandLine -match 'handset\.widget|pane_widget\.pyw' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Pane Widget' -ErrorAction SilentlyContinue
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Pane (iPhone).lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $pyw
$s.Arguments = '-m handset.app'
$s.WorkingDirectory = $pane
$s.Save()
'removed'
