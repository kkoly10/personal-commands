Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
Name "Personal Commands - Restore connection"
OutFile "${OUTPUT}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
!define MUI_WELCOMEPAGE_TITLE "Restore your previous connection"
!define MUI_WELCOMEPAGE_TEXT "This restores the verified previous Personal Commands runtime on this computer. It keeps your saved connection, Full Control selection, privacy and emergency Stop files. No administrator access or new account is needed.$\r$\n$\r$\nRun this app directly from Downloads. Close any other Personal Commands setup first."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Connection recovery finished"
!define MUI_FINISHPAGE_TEXT "The detailed result above distinguishes a connected worker from one still waiting for the network. Existing Stop, privacy and Disconnect selections are preserved.$\r$\n$\r$\nReturn to your chat for the independent connection check."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "English"
Var RepairRoot
Var RepairState
Var RepairTask
Function .onInit
 StrCpy $RepairRoot "$PROFILE\PersonalCommands\releases\0622e00860d56743f3f0671e741483cec9a8a855\agent"
 StrCpy $RepairState "$PROFILE\.personal-commands-device"
 StrCpy $RepairTask "Personal Commands Device"
 ${GetParameters} $0
 ${GetOptions} $0 "/INSTALLROOT=" $1
 IfErrors +2
  StrCpy $RepairRoot $1
 ${GetOptions} $0 "/STATE=" $1
 IfErrors +2
  StrCpy $RepairState $1
 ${GetOptions} $0 "/TASK=" $1
 IfErrors +2
  StrCpy $RepairTask $1
FunctionEnd
Section "Restore connection"
 InitPluginsDir
 SetOutPath "$PLUGINSDIR"
 File "${SCRIPTS}\repair-windows-connection.ps1"
 File "${SCRIPTS}\verify-windows-recovery.mjs"
 File "${SCRIPTS}\device-lifecycle.ps1"
 File /oname=previous-verified-setup.exe "${PREVIOUS_INSTALLER}"
 nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\repair-windows-connection.ps1" -InstallRoot "$RepairRoot" -StateDir "$RepairState" -TaskName "$RepairTask"'
 Pop $0
 StrCmp $0 "0" +4
  DetailPrint "Recovery failed. Your prior task and diagnostics were retained. Please report the error shown above."
  SetErrorLevel 1
  Abort
SectionEnd
