; Build: cargo build --release, then "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" installer.iss
; Output: dist\MessageNT-Setup-<version>.exe
#define Exe "target\release\MessageNT.exe"
#define Version GetStringFileInfo(Exe, PRODUCT_VERSION)

[Setup]
AppId={{4928e3ac-0521-4da8-8161-a427790932fe}
AppName=MessageNT
AppVersion={#Version}
AppVerName=MessageNT {#Version}
AppPublisher=MessageNT
; Held by tauri-plugin-single-instance while the app runs: "<identifier>-sim".
AppMutex=messagent.desktop-sim
; For the current user only, so no administrator password is asked.
PrivilegesRequired=lowest
DefaultDirName={autopf}\MessageNT
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
ArchitecturesAllowed=x64compatible
MinVersion=10.0
WizardStyle=modern
SetupIconFile=icons\icon.ico
UninstallDisplayIcon={app}\MessageNT.exe
SolidCompression=yes
OutputDir=dist
OutputBaseFilename=MessageNT-Setup-{#Version}

[Tasks]
Name: desktopicon; Description: "Tạo biểu tượng ngoài màn hình"

[Files]
Source: "{#Exe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\MessageNT"; Filename: "{app}\MessageNT.exe"
Name: "{autodesktop}\MessageNT"; Filename: "{app}\MessageNT.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\MessageNT.exe"; Description: "Mở MessageNT"; Flags: nowait postinstall skipifsilent

[LangOptions]
LanguageName=Tiếng Việt
LanguageID=$042A

; Inno Setup has no official Vietnamese file. These are the texts this installer can show;
; rare file errors stay in English.
[Messages]
SetupAppTitle=Cài đặt
SetupWindowTitle=Cài đặt %1
UninstallAppTitle=Gỡ cài đặt
UninstallAppFullTitle=Gỡ cài đặt %1
InformationTitle=Thông tin
ConfirmTitle=Xác nhận
ErrorTitle=Lỗi
SetupAlreadyRunning=Bộ cài đang chạy rồi.
SetupFileCorrupt=Bộ cài bị hỏng. Hãy tải lại bộ cài.
OnlyOnTheseArchitectures=Máy này không cài được. Cần Windows 64-bit loại:%n%n%1
WinVersionTooLowError=Cần %1 phiên bản %2 trở lên.
SetupAppRunningError=%1 đang chạy.%n%nBấm chuột phải vào biểu tượng %1 cạnh đồng hồ, chọn Thoát, rồi bấm OK để tiếp tục.
UninstallAppRunningError=%1 đang chạy.%n%nBấm chuột phải vào biểu tượng %1 cạnh đồng hồ, chọn Thoát, rồi bấm OK để tiếp tục.
ExitSetupTitle=Dừng cài đặt
ExitSetupMessage=Chưa cài xong. Nếu thoát bây giờ, chương trình sẽ không được cài.%n%nDừng cài đặt?
ButtonBack=< &Quay lại
ButtonNext=&Tiếp >
ButtonInstall=&Cài đặt
ButtonCancel=Hủy
ButtonYes=&Có
ButtonNo=&Không
ButtonFinish=&Xong
ClickNext=Bấm Tiếp để tiếp tục, hoặc Hủy để thoát.
WizardSelectTasks=Cài đặt [name]
SelectTasksDesc=Chọn thêm nếu cần.
SelectTasksLabel2=Bấm Tiếp để cài [name] vào máy.
WizardPreparing=Đang chuẩn bị
PreparingDesc=Đang chuẩn bị cài [name] vào máy.
CannotContinue=Không thể tiếp tục. Bấm Hủy để thoát.
WizardInstalling=Đang cài
InstallingLabel=Đang cài [name] vào máy, chờ một chút.
StatusCreateDirs=Đang tạo thư mục...
StatusExtractFiles=Đang chép tệp...
StatusCreateIcons=Đang tạo biểu tượng...
StatusSavingUninstall=Đang lưu thông tin gỡ cài đặt...
StatusRunProgram=Đang hoàn tất...
StatusRollback=Đang hoàn lại các thay đổi...
FinishedHeadingLabel=Đã cài xong [name]
FinishedLabelNoIcons=[name] đã được cài vào máy.
FinishedLabel=[name] đã được cài vào máy. Mở bằng biểu tượng trong menu Start.
ClickFinish=Bấm Xong để đóng bộ cài.
SetupAborted=Chưa cài được.%n%nHãy sửa lỗi rồi chạy lại bộ cài.
ConfirmUninstall=Gỡ %1 khỏi máy?
WizardUninstalling=Gỡ cài đặt
StatusUninstalling=Đang gỡ %1...
UninstallStatusLabel=Đang gỡ %1 khỏi máy, chờ một chút.
UninstalledAll=Đã gỡ %1 khỏi máy.
UninstalledMost=Đã gỡ %1.%n%nMột số tệp chưa xóa được, có thể xóa tay.

[Code]
const
  WebView2Key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

{ The check from Microsoft's docs: "pv" is missing, empty or 0.0.0.0 without the runtime. }
function HasWebView2: Boolean;
var
  Version: String;
begin
  Result :=
    (RegQueryStringValue(HKLM32, 'SOFTWARE\' + WebView2Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0')) or
    (RegQueryStringValue(HKCU, 'Software\' + WebView2Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0'));
end;

{ Windows 11 has WebView2; an old Windows 10 may not, and the app cannot start without it. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if HasWebView2 then
    exit;
  try
    DownloadTemporaryFile('https://go.microsoft.com/fwlink/p/?LinkId=2124703', 'MicrosoftEdgeWebview2Setup.exe', '', nil);
    Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/install', '', SW_SHOW, ewWaitUntilTerminated, Code);
  except
    Log(GetExceptionMessage);
  end;
  if not HasWebView2 then
    Result := 'Chưa cài được Microsoft Edge WebView2, phần MessageNT cần để chạy. Hãy kiểm tra mạng rồi chạy lại bộ cài.';
end;
