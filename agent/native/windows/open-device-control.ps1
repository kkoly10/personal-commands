param([string]$StateDir,[string]$TaskName='Personal Commands Device')
$ErrorActionPreference='Stop'
if($TaskName -notmatch '^[A-Za-z0-9 ._-]{1,120}$'){throw 'Invalid task name.'}
$root=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
. (Join-Path $PSScriptRoot 'device-lifecycle.ps1')
if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
$exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Control-Arguments([string]$InstallRoot,[switch]$DefaultArguments){
 $argsText='-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+(Join-Path $InstallRoot 'scripts\device-control.ps1')+'"'
 if(-not $DefaultArguments){$argsText+=' -StateDir "'+$StateDir+'" -TaskName "'+$TaskName+'"'}
 return $argsText
}
function Find-Control([string]$InstallRoot){
 $arguments=Control-Arguments $InstallRoot
 $defaultArguments=if($StateDir -ieq (Get-PcDeviceStateDir) -and $TaskName -eq 'Personal Commands Device'){Control-Arguments $InstallRoot -DefaultArguments}else{$null}
 $pattern='^(?:"'+[regex]::Escape($exe)+'"|'+[regex]::Escape($exe)+')\s+(.+)$'
 $session=(Get-Process -Id $PID).SessionId
 return @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'"|Where-Object {
  $_.SessionId -eq $session -and $_.CommandLine -match $pattern -and
  ($Matches[1] -ieq $arguments -or ($defaultArguments -and $Matches[1] -ieq $defaultArguments))
 })
}
$current=@(Find-Control $root)
if(-not $current.Count){
 # Use Explorer's actual desktop dispatch, not a fresh in-process Shell
 # object. The local owner UI must outlive setup's managed process group.
 # This opens only this release's fixed controller, without elevation.
 $shell=New-Object -ComObject Shell.Application
 $pcDesktopWindow=0
 $desktop=$shell.Windows().FindWindowSW(0,$null,8,[ref]$pcDesktopWindow,1)
 if(-not $desktop.Document.Application){throw 'OWNER_DESKTOP_SHELL_UNAVAILABLE'}
 $desktop.Document.Application.ShellExecute($exe,(Control-Arguments $root),$root,'open',0)
}
$deadline=[DateTime]::UtcNow.AddSeconds(12);$opened=$null
do{
 foreach($candidate in @(Find-Control $root)){
  $process=Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
  if($process -and $process.MainWindowHandle -ne [IntPtr]::Zero -and $process.MainWindowTitle -eq 'Personal Commands - Control - This Windows PC'){$opened=$process;break}
 }
 if(-not $opened){Start-Sleep -Milliseconds 100}
}while(-not $opened -and [DateTime]::UtcNow -lt $deadline)
if(-not $opened){throw 'CONTROL_WINDOW_NOT_OBSERVED'}
# Only retire the exact previous first-party panel after its replacement is
# observed. Never terminate a shell or alter an owner control preference.
$closed=@()
$previousPanelState='NO_PREVIOUS_INSTALLATION_RECORD'
try{
 $file=Join-Path $StateDir 'installation.json';$item=Get-Item -LiteralPath $file -Force
 if(-not $item.PSIsContainer -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.Length -le 16384){
  $record=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json
  $previousPanelState='PREVIOUS_INSTALLATION_NOT_IDENTIFIED'
  if($record.phase -eq 'verified' -and $record.taskName -eq $TaskName -and $record.installRoot -ieq $root -and $record.previousInstallRoot -and $record.previousInstallRoot -ine $root){
   $previousPanelState='PREVIOUS_PANEL_NOT_OBSERVED'
   foreach($prior in @(Find-Control ([IO.Path]::GetFullPath($record.previousInstallRoot)))){
    $process=Get-Process -Id $prior.ProcessId -ErrorAction SilentlyContinue
    if($process -and $process.MainWindowTitle -eq 'Personal Commands - Control - This Windows PC'){
     if([Math]::Abs(($process.StartTime.ToUniversalTime()-$prior.CreationDate.ToUniversalTime()).TotalMilliseconds) -gt 1){$previousPanelState='PREVIOUS_PROCESS_CHANGED';continue}
     if($process.CloseMainWindow()){$closed+=$process.Id;$previousPanelState='PREVIOUS_CLOSE_REQUESTED'}else{$previousPanelState='PREVIOUS_CLOSE_NOT_ACCEPTED'}
    }
   }
  }
 }
}catch{$previousPanelState='PREVIOUS_METADATA_UNAVAILABLE'} # Current controls remain accessible.
[void](New-Object -ComObject WScript.Shell).AppActivate($opened.Id)
@{opened=$true;processId=$opened.Id;windowNumber=$opened.MainWindowHandle.ToInt64();previousCloseRequested=$closed;previousPanelState=$previousPanelState;connectionVerified=$false}|ConvertTo-Json -Compress
