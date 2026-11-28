; Ledge installer (Inno Setup 6). Built by packaging\build-ledge.ps1 from dist\Ledge.
; One click: the app, Apple's iPhone driver when it is missing, the firewall rule that lets
; Ledge find the iPhone on Wi-Fi, shortcuts and start with Windows. The iPhone itself is set up
; by Ledge's own setup window on the first start.

#define AppName "Ledge"
#define AppVersion "0.9.1"
#define AppExe "Ledge.exe"
#define FirewallRule "Ledge (iPhone and iPad discovery)"

[Setup]
AppId={{6B0E3C2A-4F7D-4E2B-9A61-3D5C8E1F0A27}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Ledge contributors
AppPublisherURL=https://github.com/mansory66/ledge
AppSupportURL=https://github.com/mansory66/ledge/issues
DefaultDirName={autopf}\{#AppName}
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableReadyPage=yes
DisableDirPage=auto
PrivilegesRequired=admin
UsedUserAreasWarning=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist
OutputBaseFilename=Ledge-Setup
SetupIconFile=pane.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
WizardSizePercent=110
CloseApplications=force
RestartApplications=no

[Messages]
FinishedLabel=Ledge is installed. It opens a short setup that walks you through connecting your iPhone or iPad.

[Tasks]
Name: "appledriver"; Description: "Install Apple's iPhone driver (it comes with iTunes, about 250 MB download)"; Check: NeedsAppleDriver
Name: "desktopicon"; Description: "Put Ledge on the desktop"
Name: "autostart"; Description: "Start Ledge with Windows"

[Files]
Source: "..\dist\Ledge\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#AppName}"; ValueData: """{app}\{#AppExe}"""; Tasks: autostart; Flags: uninsdeletevalue

[Run]
; Apple's driver, only when it is missing and the task is ticked. winget asks for nothing more:
; setup already runs as administrator.
Filename: "{cmd}"; Parameters: "/c winget install --id Apple.iTunes -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity"; StatusMsg: "Installing Apple's iPhone driver. This can take a few minutes…"; Flags: runhidden waituntilterminated; Tasks: appledriver; Check: HasWinget
; Without winget: Apple's download page, so the driver can be installed by hand.
Filename: "https://www.apple.com/itunes/download/win64"; Flags: shellexec postinstall skipifsilent nowait; Description: "Open Apple's download page for the iPhone driver (iTunes)"; Tasks: appledriver; Check: not HasWinget
; Device discovery on Wi-Fi answers on UDP 5353 (multicast DNS): allowed for Ledge only.
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#FirewallRule}"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#FirewallRule}"" dir=in action=allow program=""{app}\{#AppExe}"" protocol=UDP localport=5353 profile=any"; StatusMsg: "Letting Ledge find your devices on Wi-Fi…"; Flags: runhidden waituntilterminated
Filename: "{app}\{#AppExe}"; Description: "Start Ledge"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM {#AppExe}"; Flags: runhidden waituntilterminated; RunOnceId: "StopLedge"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#FirewallRule}"""; Flags: runhidden waituntilterminated; RunOnceId: "FirewallRule"

[Code]
var
  DriverChecked: Boolean;
  DriverMissing: Boolean;

{ Apple's USB driver: from iTunes (Mobile Device Support) or the Apple Devices app. }
function NeedsAppleDriver(): Boolean;
var
  Code: Integer;
begin
  if not DriverChecked then
  begin
    DriverChecked := True;
    DriverMissing := not (DirExists(ExpandConstant('{commoncf64}\Apple\Mobile Device Support'))
      or DirExists(ExpandConstant('{commoncf32}\Apple\Mobile Device Support')));
    if DriverMissing then
      if Exec('powershell.exe', '-NoProfile -Command "if (Get-AppxPackage -AllUsers -Name AppleInc.AppleDevices) { exit 0 } else { exit 1 }"',
        '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
        DriverMissing := False;
  end;
  Result := DriverMissing;
end;

function HasWinget(): Boolean;
var
  Code: Integer;
begin
  Result := Exec(ExpandConstant('{cmd}'), '/c winget --version', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

{ A running Ledge holds its files: stop it (and its windows) before copying over it. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM {#AppExe}', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;
