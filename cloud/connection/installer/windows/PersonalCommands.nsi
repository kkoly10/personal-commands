Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "nsDialogs.nsh"
; Kocre uses the same runtime, state, task, updater and release identity. This
; build flag changes presentation only; customer identity stays in .pcdevice.
!ifdef KOCRE_BRAND
 !define PRODUCT_NAME "Kocre Support"
 !define SETUP_INTRO "Install Kocre Support to connect this computer to your Kocre IT account."
 !define CONNECTION_INTRO "Choose connection.pcdevice from your Kocre IT customer portal. An existing Personal Commands connection keeps its owner; this setup cannot silently adopt it. For an ordinary runtime update, leave this empty. The setup file is never bundled or logged."
!else
 !define PRODUCT_NAME "Personal Commands"
 !define SETUP_INTRO "Install the Personal Commands companion to control this computer from your existing connected chat."
 !define CONNECTION_INTRO "For a new device, choose connection.pcdevice from your signed-in Personal Commands Devices page. For an update, leave this empty to retain your saved connection. The setup file is never bundled or logged."
!endif
Name "${PRODUCT_NAME}"
OutFile "${OUTPUT}"
!ifdef SIGN_UNINSTALLER
 !uninstfinalize '${SIGN_UNINSTALLER}' = 0
 !finalize '${SIGN_INSTALLER}' = 0
!endif
InstallDir "$PROFILE\PersonalCommands\releases\${RELEASE}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "0.4.0.0"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
!ifdef SIGN_UNINSTALLER
VIAddVersionKey "FileDescription" "${PRODUCT_NAME} per-user companion setup (signed candidate)"
!else
VIAddVersionKey "FileDescription" "${PRODUCT_NAME} per-user companion setup (development candidate)"
!endif
VIAddVersionKey "FileVersion" "0.4.0-${RELEASE}"
VIAddVersionKey "LegalCopyright" "COURANR LLC"
Var ConnectionFile
Var FileEdit
Var StageOnly
!define MUI_WELCOMEPAGE_TITLE "Connect this Windows computer"
!ifdef SIGN_UNINSTALLER
!define MUI_WELCOMEPAGE_TEXT "${SETUP_INTRO}$\r$\n$\r$\nThe runtime is included. Node, npm, Git and a compiler are not needed.$\r$\n$\r$\nPublisher-signed candidate. New-machine and Windows 10 qualification remain in progress."
!else
!define MUI_WELCOMEPAGE_TEXT "${SETUP_INTRO}$\r$\n$\r$\nThe runtime is included. Node, npm, Git and a compiler are not needed.$\r$\n$\r$\nDevelopment candidate: publisher signing and clean-machine qualification are not complete."
!endif
!insertmacro MUI_PAGE_WELCOME
Page custom ConnectionPage ConnectionLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "${PRODUCT_NAME} setup finished"
!ifdef KOCRE_BRAND
!define MUI_FINISHPAGE_TEXT "Kocre Support is installed. Review the local access controls. Your Kocre IT portal shows this computer's connection and approved support permissions.$\r$\n$\r$\nKeep the computer awake and connected to the internet for support. You can pause access from the local controls."
!else
!define MUI_FINISHPAGE_TEXT "Choose Full Control in the local Personal Commands window to allow computer commands. Existing control selections are retained. You can close the browser.$\r$\n$\r$\nRemote desktop actions require Windows to be awake, signed in and unlocked."
!endif
!define MUI_FINISHPAGE_RUN
!ifdef KOCRE_BRAND
!define MUI_FINISHPAGE_RUN_TEXT "Open local access controls"
!else
!define MUI_FINISHPAGE_RUN_TEXT "Open Personal Commands - Choose Full Control"
!endif
!define MUI_FINISHPAGE_RUN_FUNCTION OpenLocalControls
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Function OpenLocalControls
 ${If} $StageOnly != "1"
  ; The desktop owns its control window. It must survive the temporary
  ; installer's kill-on-close job and a later agent Reconnect or Stop.
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\agent\native\windows\open-device-control.ps1"'
  Pop $0
  ${If} $0 != "0"
   MessageBox MB_ICONEXCLAMATION "The agent is installed, but its local controls could not open. Use Personal Commands Control on your Desktop."
  ${EndIf}
 ${EndIf}
FunctionEnd
Function .onInit
 ${IfNot} ${RunningX64}
  MessageBox MB_ICONSTOP "This candidate requires 64-bit Windows."
  Abort
 ${EndIf}
 ${IfNot} ${AtLeastWin10}
  MessageBox MB_ICONSTOP "This candidate requires Windows 10 or later. Windows 10 qualification is still open."
  Abort
 ${EndIf}
 StrCpy $StageOnly "0"
 ${GetParameters} $0
 ${GetOptions} $0 "/STAGEONLY" $1
 ${IfNot} ${Errors}
  StrCpy $StageOnly "1"
 ${EndIf}
FunctionEnd
Function ConnectionPage
 nsDialogs::Create 1018
 Pop $0
 ${NSD_CreateLabel} 0 0 100% 48u "${CONNECTION_INTRO}"
 Pop $0
 ${NSD_CreateFileRequest} 0 56u 80% 14u "$ConnectionFile"
 Pop $FileEdit
 ${NSD_CreateBrowseButton} 82% 56u 18% 14u "Browse..."
 Pop $0
 ${NSD_OnClick} $0 BrowseConnection
 nsDialogs::Show
FunctionEnd
Function BrowseConnection
 nsDialogs::SelectFileDialog open "" "Personal Commands setup (*.pcdevice)|*.pcdevice"
 Pop $0
 ${If} $0 != ""
  ${NSD_SetText} $FileEdit $0
 ${EndIf}
FunctionEnd
Function ConnectionLeave
 ${NSD_GetText} $FileEdit $ConnectionFile
 ${If} $ConnectionFile != ""
  IfFileExists "$ConnectionFile" +3
   MessageBox MB_ICONSTOP "Choose an existing connection.pcdevice file."
   Abort
 ${EndIf}
FunctionEnd
Section "Personal Commands"
 InitPluginsDir
 SetOutPath "$PLUGINSDIR\payload"
 File /r "${PAYLOAD}\*"
 ${If} $StageOnly == "1"
  ; Owned acceptance: stage and verify code only; no task, pairing or shortcuts.
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\payload\scripts\install-windows-device.ps1" -InstallRoot "$INSTDIR\agent" -StageOnly -NoShortcut'
 ${ElseIf} $ConnectionFile == ""
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\payload\scripts\install-windows-device.ps1" -InstallRoot "$INSTDIR\agent"'
 ${Else}
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\payload\scripts\install-windows-device.ps1" -InstallRoot "$INSTDIR\agent" -ConnectionFile "$ConnectionFile"'
 ${EndIf}
 Pop $0
 ${If} $0 != "0"
  DetailPrint "Setup did not verify the new connection. The saved prior task definition remains available for guarded recovery; inspect the detailed error above."
  SetErrorLevel 1
  Abort
 ${EndIf}
 ${If} $StageOnly != "1"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}" "DisplayName" "${PRODUCT_NAME} (${RELEASE})"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}" "NoRepair" 1
 ${EndIf}
SectionEnd
Section "Uninstall"
 ; No recursive deletion of the parent release collection or shared state.
 nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\agent\scripts\uninstall-windows-device.ps1" -InstallRoot "$INSTDIR\agent" -ExpectedSourceCommit "${RELEASE}"'
 Pop $0
 ${If} $0 != "0"
  SetErrorLevel 1
  Abort
 ${EndIf}
 RMDir /r "$INSTDIR\agent"
 IfErrors 0 +3
  SetErrorLevel 1
  Abort
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
 DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\PersonalCommands-${RELEASE}"
SectionEnd
