param(
 [Parameter(Mandatory=$true)][string]$CandidateRoot,
 [Parameter(Mandatory=$true)][string]$PreviousRoot,
 [Parameter(Mandatory=$true)][string]$ReceiptDirectory
)
$ErrorActionPreference='Stop'
$pcSourceRoot=Split-Path $PSScriptRoot -Parent
. (Join-Path $pcSourceRoot 'native\windows\device-lifecycle.ps1')
$pcInstallMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$pcMutexOwned=$false
try {
 try{$pcMutexOwned=$pcInstallMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$pcMutexOwned=$true}
 if(-not $pcMutexOwned){throw 'Personal Commands setup is already running.'}
 $pcPrefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
 $CandidateRoot=[IO.Path]::GetFullPath($CandidateRoot).TrimEnd('\')
 $PreviousRoot=[IO.Path]::GetFullPath($PreviousRoot).TrimEnd('\')
 if($CandidateRoot -ieq $PreviousRoot){throw 'Candidate and previous runtime must be different.'}
 foreach($pcPath in @($CandidateRoot,$PreviousRoot)){if(-not $pcPath.StartsWith($pcPrefix,[StringComparison]::OrdinalIgnoreCase)){throw 'Runtime is outside managed releases.'}}
 $ReceiptDirectory=[IO.Path]::GetFullPath($ReceiptDirectory)
 foreach($pcPath in @($CandidateRoot,$PreviousRoot)){if($ReceiptDirectory.StartsWith($pcPath+'\',[StringComparison]::OrdinalIgnoreCase) -or $ReceiptDirectory -ieq $pcPath){throw 'Activation evidence must remain outside both runtime inventories.'}}
 $pcTask=Get-ScheduledTask -TaskName 'Personal Commands Device'
 if(@($pcTask.Actions).Count -ne 1){throw 'The selected task has an unexpected action count.'}
 $pcPreviousXml=Export-ScheduledTask -TaskName $pcTask.TaskName
 $pcArguments=[string]$pcTask.Actions[0].Arguments
 $pcWorkerMatch=[regex]::Match($pcArguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"')
 $pcNodeMatch=[regex]::Match($pcArguments,'-NodePath "([^"]+)"')
 $pcLaunchMatch=[regex]::Match($pcArguments,'-File "([^"]+\\native\\windows\\launch-device\.ps1)"')
 if(-not $pcWorkerMatch.Success -or -not $pcNodeMatch.Success -or -not $pcLaunchMatch.Success){throw 'The selected task was not recognized.'}
 if($pcWorkerMatch.Groups[1].Value -ine (Join-Path $PreviousRoot 'scripts\start-device.mjs') -or $pcLaunchMatch.Groups[1].Value -ine (Join-Path $PreviousRoot 'native\windows\launch-device.ps1')){throw 'The selected task no longer uses the expected previous runtime.'}
 $pcNode=$pcNodeMatch.Groups[1].Value
 function Confirm-PcPasswordStage {
  & $pcNode (Join-Path $PSScriptRoot 'stage-windows-password-input.mjs') --verify-staged --installed-root $PreviousRoot --candidate-root $CandidateRoot
  if($LASTEXITCODE -ne 0){throw 'Password-input staging verification failed.'}
 }
 function Test-PcTaskDefinition([string]$ExpectedXml) {
  $pcExpected=[xml]$ExpectedXml;$pcActual=[xml](Export-ScheduledTask -TaskName $pcTask.TaskName)
  return $pcExpected.OuterXml -ceq $pcActual.OuterXml
 }
 function Assert-PcSameTask {if(-not (Test-PcTaskDefinition $pcPreviousXml)){throw 'The selected task changed concurrently.'}}
 Confirm-PcPasswordStage
 $pcStateDir=Get-PcDeviceStateDir
 $pcKeepDisconnected=(Test-Path -LiteralPath (Join-Path $pcStateDir 'CONNECTION_PAUSED')) -or -not $pcTask.Settings.Enabled
 $pcDocument=[xml]$pcPreviousXml
 $pcDisabledDocument=[xml]$pcPreviousXml;$pcDisabledDocument.Task.Settings.Enabled='false'
 $pcDocument.Task.Actions.Exec.Arguments=$pcArguments.Replace($pcLaunchMatch.Groups[1].Value,(Join-Path $CandidateRoot 'native\windows\launch-device.ps1')).Replace($pcWorkerMatch.Groups[1].Value,(Join-Path $CandidateRoot 'scripts\start-device.mjs'))
 if($pcKeepDisconnected){$pcDocument.Task.Settings.Enabled='false'}
 New-Item -ItemType Directory -Path $ReceiptDirectory -Force | Out-Null
 $pcBackup=Join-Path $ReceiptDirectory 'previous-task.xml'
 if(Test-Path -LiteralPath $pcBackup){throw 'The activation evidence directory has already been used.'}
 [IO.File]::WriteAllText($pcBackup,$pcPreviousXml)
 function Wait-PcRuntime([string]$Root) {
  $pcDeadline=[DateTime]::UtcNow.AddSeconds(45)
  do {
   $pcView=Get-PcConnectionView -StateDir $pcStateDir -WorkerPath (Join-Path $Root 'scripts\start-device.mjs')
   if($pcView.status -eq 'connected'){return $pcView}
   Start-Sleep -Milliseconds 250
  } while([DateTime]::UtcNow -lt $pcDeadline)
  throw 'Runtime reconnect was not verified before the deadline.'
 }
 Assert-PcSameTask
 try {
  Disable-ScheduledTask -TaskName $pcTask.TaskName | Out-Null
  Stop-PcDeviceTaskAndWait -TaskName $pcTask.TaskName
  if(-not (Test-PcTaskDefinition $pcDisabledDocument.OuterXml)){throw 'The selected task changed concurrently after retirement.'}
  Confirm-PcPasswordStage
  if(Test-Path -LiteralPath (Join-Path $pcStateDir 'CONNECTION_PAUSED')){$pcKeepDisconnected=$true;$pcDocument.Task.Settings.Enabled='false'}
  Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcDocument.OuterXml -Force | Out-Null
  if(-not (Test-PcTaskDefinition $pcDocument.OuterXml)){throw 'The selected task changed concurrently during replacement.'}
  if(Test-Path -LiteralPath (Join-Path $pcStateDir 'CONNECTION_PAUSED')){$pcKeepDisconnected=$true;Disable-ScheduledTask -TaskName $pcTask.TaskName | Out-Null;$pcDocument.Task.Settings.Enabled='false'}
  if(-not $pcKeepDisconnected){Start-ScheduledTask -TaskName $pcTask.TaskName;$pcView=Wait-PcRuntime $CandidateRoot}else{$pcView=@{status='disconnected'}}
 }catch {
  $pcFailure=$_.Exception.Message
  if(-not (Test-PcTaskDefinition $pcPreviousXml) -and -not (Test-PcTaskDefinition $pcDisabledDocument.OuterXml) -and -not (Test-PcTaskDefinition $pcDocument.OuterXml)){throw ('UPDATE_RECOVERY_REQUIRED: Task changed concurrently; it was not stopped or overwritten during rollback. Both releases and previous-task.xml are retained. '+$pcFailure)}
  try{Stop-PcDeviceTaskAndWait -TaskName $pcTask.TaskName}catch{throw ('UPDATE_RECOVERY_REQUIRED: Could not stop before rollback. Both releases and previous-task.xml are retained. '+$pcFailure)}
  $pcRestoreDocument=[xml]$pcPreviousXml
  if(Test-Path -LiteralPath (Join-Path $pcStateDir 'CONNECTION_PAUSED')){$pcKeepDisconnected=$true;$pcRestoreDocument.Task.Settings.Enabled='false'}
  Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcRestoreDocument.OuterXml -Force | Out-Null
  if(-not $pcKeepDisconnected){Start-ScheduledTask -TaskName $pcTask.TaskName;$null=Wait-PcRuntime $PreviousRoot}
  throw ('The previous runtime was restored. '+$pcFailure)
 }
 try{$pcShortcut=New-PcControlShortcut -InstallRoot $CandidateRoot -PreviousInstallRoot $PreviousRoot}catch{$pcShortcut=@{updated=$false;reasonCode='CONTROL_SHORTCUT_UPDATE_FAILED'}}
 $pcReceipt=@{ok=$true;kind='windows-authorized-password-input';candidateRoot=$CandidateRoot;previousRoot=$PreviousRoot;connection=$pcView.status;processId=$pcView.processId;taskDefinitionPreservedExceptRuntimePaths=$true;previousTaskBackup=$pcBackup;controlShortcut=$pcShortcut;activatedAt=[DateTime]::UtcNow.ToString('o')}
 [IO.File]::WriteAllText((Join-Path $ReceiptDirectory 'activation.json'),($pcReceipt|ConvertTo-Json -Depth 8))
 $pcReceipt|ConvertTo-Json -Depth 8 -Compress
}finally{if($pcMutexOwned){$pcInstallMutex.ReleaseMutex()};$pcInstallMutex.Dispose()}
