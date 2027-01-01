; 安装包：装在当前用户自己的文件夹里，不要管理员密码。只有一页「安装」和一页「完成」。
[Setup]
AppId={#Id}
AppName={#Name}
AppVersion={#Version}
AppVerName={#Name} {#Version}
AppPublisher=子牧
AppMutex=Local\{#Id}
DefaultDirName={localappdata}\Programs\{#Id}
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableReadyPage=yes
DisableWelcomePage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
WizardStyle=modern
SetupIconFile={#Work}\app.ico
UninstallDisplayIcon={app}\{#Name}.exe
UninstallDisplayName={#Name}
Compression=lzma2/max
SolidCompression=yes
LZMANumBlockThreads=4
CloseApplications=no
VersionInfoVersion={#Version}.0
VersionInfoProductName={#Name}

[Languages]
Name: "zh"; MessagesFile: "compiler:Default.isl,{#Work}\zh.isl"

; 中文都用微软雅黑，不然一行字里会混进几种字体
[LangOptions]
zh.DialogFontName=Microsoft YaHei UI
zh.DialogFontSize=9
zh.WelcomeFontName=Microsoft YaHei UI
zh.WelcomeFontSize=14

[InstallDelete]
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "{#Home}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "{#Work}\WebView2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedWeb

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\{#Name}.exe"; AppUserModelID: "{#Id}"
Name: "{autodesktop}\{#Name}"; Filename: "{app}\{#Name}.exe"; AppUserModelID: "{#Id}"

[Run]
Filename: "{tmp}\WebView2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "正在装微软的网页组件，需要联网，一两分钟…"; Check: NeedWeb
Filename: "{app}\{#Name}.exe"; Description: "打开{#Name}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
{ 只有这一页要点，点了就开始装，所以按钮写「安装」 }
procedure CurPageChanged(P: Integer);
begin
  if P = wpSelectDir then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
end;
function Has(Root: Integer; Key: String): Boolean;
var V: String;
begin
  Result := RegQueryStringValue(Root, Key + '\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) and (V <> '') and (V <> '0.0.0.0');
end;
function NeedWeb: Boolean;
begin
  Result := not (Has(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients') or Has(HKCU, 'Software\Microsoft\EdgeUpdate\Clients'));
end;
{ 工作台关了，它带出来的小程序可能还没走，会占着文件。只停装在这个文件夹里的 }
procedure Settle;
var N: Integer;
begin
  Exec('powershell.exe', '-NoProfile -NonInteractive -Command "$d=''' + ExpandConstant('{app}') + '\''; for($i=0;$i -lt 20;$i++){ $p=Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($d,[StringComparison]::OrdinalIgnoreCase) }; if(-not $p){break}; if($i -gt 8){ $p | Stop-Process -Force -ErrorAction SilentlyContinue }; Start-Sleep -Milliseconds 500 }"', '', SW_HIDE, ewWaitUntilTerminated, N);
end;
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  if DirExists(ExpandConstant('{app}\app')) then Settle;
  Result := '';
end;
procedure CurUninstallStepChanged(S: TUninstallStep);
begin
  if S = usUninstall then Settle;
end;
