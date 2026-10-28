param([string]$InstallRoot,[ValidateSet('DesktopAgent','ProcessHost','UtilityAgent','MeshKvmHost')][string[]]$NativeComponents=@(),[switch]$InstallDependencies)
$ErrorActionPreference='Stop'
$pcInstallMutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$pcMutexOwned=$false
try {
try{$pcMutexOwned=$pcInstallMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$pcMutexOwned=$true}
if(-not $pcMutexOwned){throw 'Personal Commands setup is already running. Let it finish before running another setup.'}
$pcSourceRoot=Split-Path $PSScriptRoot -Parent
. (Join-Path $pcSourceRoot 'native\windows\device-lifecycle.ps1')
. (Join-Path $PSScriptRoot 'stage-windows-runtime-dependencies.ps1')
$pcRepoRoot=Split-Path $pcSourceRoot -Parent
if(git -C $pcRepoRoot status --porcelain){throw 'Commit the source checkpoint before staging a runtime update.'}
$pcCommit=(git -C $pcRepoRoot rev-parse HEAD).Trim()
$pcTask=Get-ScheduledTask -TaskName 'Personal Commands Device'
$pcPreviousXml=Export-ScheduledTask -TaskName $pcTask.TaskName
$pcMeshTask=Get-ScheduledTask -TaskName 'Personal Commands Mesh KVM' -ErrorAction SilentlyContinue
$pcMeshPreviousXml=if($pcMeshTask){Export-ScheduledTask -TaskName $pcMeshTask.TaskName}else{$null}
$pcMeshPreviouslyEnabled=$pcMeshTask -and $pcMeshTask.Settings.Enabled
$pcMeshSuspendedBefore=Get-PcMeshKvmSuspended (Get-PcDeviceStateDir)
$pcMeshShouldRun=$pcMeshTask -and ($pcMeshPreviouslyEnabled -or $pcMeshSuspendedBefore)
$pcKeepDisconnected=(Test-Path -LiteralPath (Join-Path (Get-PcDeviceStateDir) 'CONNECTION_PAUSED')) -or -not $pcTask.Settings.Enabled
$pcArguments=$pcTask.Actions[0].Arguments
$pcWorkerMatch=[regex]::Match($pcArguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"')
$pcNodeMatch=[regex]::Match($pcArguments,'-NodePath "([^"]+)"')
if(-not $pcWorkerMatch.Success -or -not $pcNodeMatch.Success){throw 'The existing installed task was not recognized.'}
$pcPreviousRoot=[IO.Path]::GetFullPath((Split-Path (Split-Path $pcWorkerMatch.Groups[1].Value -Parent) -Parent))
$pcNode=$pcNodeMatch.Groups[1].Value
$pcReleasePrefix=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\releases')).TrimEnd('\')+'\'
$pcInitialRoot=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE 'PersonalCommands\agent')).TrimEnd('\')
if($pcMeshTask){
 $pcMeshInfo=Get-PcMeshKvmTaskActionInfo $pcMeshTask
 $pcExpectedState=[IO.Path]::GetFullPath((Get-PcDeviceStateDir))
 if(-not $pcMeshInfo -or -not (Test-PcTaskOwnedByCurrentUser $pcMeshTask.Principal.UserId) -or
  $pcMeshTask.Principal.RunLevel -ne 'Limited' -or $pcMeshInfo.state -ine $pcExpectedState -or $pcMeshInfo.node -ine ([IO.Path]::GetFullPath($pcNode)) -or
  (-not $pcMeshInfo.root.StartsWith($pcReleasePrefix,[StringComparison]::OrdinalIgnoreCase) -and $pcMeshInfo.root.TrimEnd('\') -ine $pcInitialRoot)){throw 'The existing Mesh KVM task was not recognized; the installed tasks were preserved.'}
}
if(-not $InstallRoot){$InstallRoot=Join-Path $pcReleasePrefix ($pcCommit.Substring(0,12)+'-runtime-'+[DateTime]::UtcNow.ToString('yyyyMMddHHmmss')+'\agent')}
$pcCandidate=[IO.Path]::GetFullPath($InstallRoot)
if(-not $pcPreviousRoot.StartsWith($pcReleasePrefix,[StringComparison]::OrdinalIgnoreCase) -and $pcPreviousRoot.TrimEnd('\') -ine $pcInitialRoot){throw 'Installed runtime was outside the managed folders.'}
if(-not $pcCandidate.StartsWith($pcReleasePrefix,[StringComparison]::OrdinalIgnoreCase)){throw 'Runtime update target was outside the managed release folder.'}
if(Test-Path -LiteralPath $pcCandidate){throw 'The candidate release folder already exists.'}
if(-not $InstallDependencies -and (Get-FileHash -LiteralPath (Join-Path $pcPreviousRoot 'package-lock.json')).Hash -ne (Get-FileHash -LiteralPath (Join-Path $pcSourceRoot 'package-lock.json')).Hash){throw 'Runtime dependencies changed. Stage the locked dependencies with -InstallDependencies before activation.'}
$pcNativeHashes=@{}
foreach($pcName in @('DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe')){if(Test-Path -LiteralPath (Join-Path $pcPreviousRoot ('bin\windows\'+$pcName))){$pcNativeHashes[$pcName]=(Get-FileHash -LiteralPath (Join-Path $pcPreviousRoot ('bin\windows\'+$pcName)) -Algorithm SHA256).Hash}}
$pcNativeComponents=@($NativeComponents | Select-Object -Unique)
# The independent screen task must never retain the old console host. Build
# the GUI-subsystem host from this exact source in every candidate release.
if($pcNativeComponents -notcontains 'MeshKvmHost'){$pcNativeComponents+= 'MeshKvmHost'}
$pcRebuildNative=$pcNativeComponents.Count -gt 0
New-Item -ItemType Directory -Path $pcCandidate -Force | Out-Null
foreach($pcPart in @('native','bin')){Copy-Item -LiteralPath (Join-Path $pcPreviousRoot $pcPart) -Destination $pcCandidate -Recurse}
foreach($pcPart in @('src','scripts','protocol','package.json','package-lock.json')){Copy-Item -LiteralPath (Join-Path $pcSourceRoot $pcPart) -Destination $pcCandidate -Recurse -Force}
Set-PcRuntimeDependencies -PreviousRoot $pcPreviousRoot -CandidateRoot $pcCandidate -NodePath $pcNode -InstallDependencies:$InstallDependencies
foreach($pcPart in @('launch-device.ps1','device-lifecycle.ps1','process-job.ps1','installer-handoff.ps1','local-control.ps1','maintenance-setup.ps1','system.ps1')){Copy-Item -LiteralPath (Join-Path $pcSourceRoot ('native\windows\'+$pcPart)) -Destination (Join-Path $pcCandidate 'native\windows') -Force}
Copy-Item -LiteralPath (Join-Path $pcSourceRoot 'native\windows\launch-mesh-kvm-sidecar.ps1') -Destination (Join-Path $pcCandidate 'native\windows') -Force
foreach($pcComponent in $pcNativeComponents){$pcSourceName=if($pcComponent -eq 'MeshKvmHost'){'ProcessHost'}else{$pcComponent};Copy-Item -LiteralPath (Join-Path $pcSourceRoot ('native\windows\'+$pcSourceName+'.cs')) -Destination (Join-Path $pcCandidate 'native\windows') -Force}
if($pcRebuildNative){
 & (Join-Path $pcCandidate 'scripts\build-windows-native.ps1') -Components $pcNativeComponents
}
foreach($pcName in $pcNativeHashes.Keys){if($pcNativeComponents -notcontains [IO.Path]::GetFileNameWithoutExtension($pcName) -and (Get-FileHash -LiteralPath (Join-Path $pcCandidate ('bin\windows\'+$pcName)) -Algorithm SHA256).Hash -ne $pcNativeHashes[$pcName]){throw 'An unchanged native executor changed while staging.'}}
$pcExtended=Test-Path -LiteralPath (Join-Path $pcPreviousRoot 'bin\windows\NATIVE-FEATURES.json')
# Requalify copied extended components too: older overlays may have retained a
# stale feature manifest even though their actual native launch check passed.
[string[]]$pcPreflightArgs=if($pcRebuildNative -or $pcExtended){@('--record-manifest')}else{@('--legacy')}
& $pcNode (Join-Path $pcCandidate 'scripts\preflight-windows-native.mjs') @pcPreflightArgs
if($LASTEXITCODE -ne 0){throw 'The candidate native executor failed launch qualification. The existing installation is still active.'}
[string[]]$pcProvenanceArgs=if($pcRebuildNative){@('--rebuilt-native')}else{@()}
& $pcNode (Join-Path $pcCandidate 'scripts\write-runtime-provenance.mjs') $pcCandidate $pcCommit $pcPreviousRoot @pcProvenanceArgs
if($LASTEXITCODE -ne 0){throw 'Runtime composition could not be verified. The existing installation is still active.'}
$pcBackup=Join-Path $pcCandidate 'previous-task.xml'
[IO.File]::WriteAllText($pcBackup,$pcPreviousXml)
if($pcMeshPreviousXml){[IO.File]::WriteAllText((Join-Path $pcCandidate 'previous-mesh-kvm-task.xml'),$pcMeshPreviousXml)}
$pcCandidateXml=New-PcDeviceTaskXml -InstallRoot $pcCandidate -NodePath $pcNode
if($pcKeepDisconnected){$pcTaskDocument=[xml]$pcCandidateXml;$pcTaskDocument.Task.Settings.Enabled='false';$pcCandidateXml=$pcTaskDocument.OuterXml}
$pcMeshCandidateXml=if($pcMeshTask){New-PcMeshKvmTaskXml -InstallRoot $pcCandidate -NodePath $pcNode}else{$null}
if($pcMeshTask -and ($pcKeepDisconnected -or -not $pcMeshShouldRun)){$pcMeshDocument=[xml]$pcMeshCandidateXml;$pcMeshDocument.Task.Settings.Enabled='false';$pcMeshCandidateXml=$pcMeshDocument.OuterXml}
$pcStatusPath=Join-Path $env:USERPROFILE '.personal-commands-device\connection-status.json'
$pcMeshStatusPath=Join-Path $env:USERPROFILE '.personal-commands-device\mesh-kvm-sidecar-status.json'
$pcMeshTouched=$false
$pcPrimaryTouched=$false
try {
 if($pcMeshTask -and $pcKeepDisconnected -and $pcMeshShouldRun){Set-PcMeshKvmSuspended (Get-PcDeviceStateDir)}
 if($pcMeshTask){$pcMeshTouched=$true;Disable-ScheduledTask -TaskName $pcMeshTask.TaskName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $pcMeshTask.TaskName}
 $pcPrimaryTouched=$true
 Disable-ScheduledTask -TaskName $pcTask.TaskName | Out-Null
 Stop-PcDeviceTaskAndWait -TaskName $pcTask.TaskName
 Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcCandidateXml -Force | Out-Null
 if(-not $pcKeepDisconnected){Start-ScheduledTask -TaskName $pcTask.TaskName}
 $pcReady=$pcKeepDisconnected
 if($pcKeepDisconnected){$pcStatus=@{status='disconnected'}}
 $pcDeadline=[DateTime]::UtcNow.AddSeconds(45)
 if(-not $pcKeepDisconnected){
 do {
  Start-Sleep -Milliseconds 250
  try {$pcStatus=Get-Content -LiteralPath $pcStatusPath -Raw | ConvertFrom-Json;if($pcStatus.status -eq 'connected' -and $pcStatus.processId){$pcWorker=Get-CimInstance Win32_Process -Filter "ProcessId=$($pcStatus.processId)";$pcReady=$pcWorker.CommandLine -and $pcWorker.CommandLine.IndexOf($pcCandidate,[StringComparison]::OrdinalIgnoreCase) -ge 0}}catch{}
 }while(-not $pcReady -and [DateTime]::UtcNow -lt $pcDeadline)
 }
 if(-not $pcReady){throw 'The runtime candidate did not reconnect before the deadline.'}
 if($pcMeshTask){
  Register-ScheduledTask -TaskName $pcMeshTask.TaskName -Xml $pcMeshCandidateXml -Force|Out-Null
  if($pcMeshShouldRun -and -not $pcKeepDisconnected){
   if($pcMeshSuspendedBefore){Clear-PcMeshKvmSuspended (Get-PcDeviceStateDir)}
   $pcMeshStarted=[DateTime]::UtcNow;Start-ScheduledTask -TaskName $pcMeshTask.TaskName
   $pcMeshReady=$false;$pcMeshDeadline=[DateTime]::UtcNow.AddSeconds(30)
   do{
    Start-Sleep -Milliseconds 250
    try{
     $pcMeshStatus=Get-Content -LiteralPath $pcMeshStatusPath -Raw|ConvertFrom-Json
     if($pcMeshStatus.code -eq 'LISTENING' -and $pcMeshStatus.installRoot -ieq $pcCandidate -and
      ([DateTime]$pcMeshStatus.at).ToUniversalTime() -gt $pcMeshStarted -and $pcMeshStatus.processId -gt 0){
      $pcMeshProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$($pcMeshStatus.processId)"
      $pcMeshReady=$pcMeshProcess.CommandLine -and $pcMeshProcess.CommandLine.IndexOf((Join-Path $pcCandidate 'scripts\start-mesh-kvm-sidecar.mjs'),[StringComparison]::OrdinalIgnoreCase) -ge 0 -and
       (Test-PcMeshKvmListenerOwnedByProcess $pcMeshStatus.processId)
     }
    }catch{}
   }while(-not $pcMeshReady -and [DateTime]::UtcNow -lt $pcMeshDeadline)
   if(-not $pcMeshReady){throw 'The Mesh KVM sidecar did not start from the candidate release.'}
  }
 }
}catch{
 $pcFailure=$_.Exception.Message
 if($pcMeshTouched){
  try{Disable-ScheduledTask -TaskName $pcMeshTask.TaskName|Out-Null;Stop-PcDeviceTaskAndWait -TaskName $pcMeshTask.TaskName}
  catch{throw ('UPDATE_RECOVERY_REQUIRED: Mesh KVM task did not stop before rollback. Both task definitions are saved. '+$pcFailure)}
 }
 if($pcPrimaryTouched){
  try{Stop-PcDeviceTaskAndWait -TaskName $pcTask.TaskName}
  catch{throw ('UPDATE_RECOVERY_REQUIRED: Task did not stop before rollback. The saved previous-task.xml and both releases are retained. '+$pcFailure)}
 }
 if($pcMeshTask){
  if($pcMeshInfo.kind -eq 'legacy_powershell'){Clear-PcMeshKvmSuspended (Get-PcDeviceStateDir)}
  elseif($pcMeshSuspendedBefore -or ($pcKeepDisconnected -and $pcMeshShouldRun)){Set-PcMeshKvmSuspended (Get-PcDeviceStateDir)}
  else{Clear-PcMeshKvmSuspended (Get-PcDeviceStateDir)}
 }
 if($pcPrimaryTouched){
  Register-ScheduledTask -TaskName $pcTask.TaskName -Xml $pcPreviousXml -Force | Out-Null
  if(-not $pcKeepDisconnected){Start-ScheduledTask -TaskName $pcTask.TaskName}
 }
 if($pcMeshTouched){
  $pcMeshRollback=Get-PcMeshKvmRollbackPlan -PreviousXml $pcMeshPreviousXml -PreviousKind $pcMeshInfo.kind -PreviouslyEnabled ([bool]$pcMeshPreviouslyEnabled) -KeepDisconnected ([bool]$pcKeepDisconnected)
  Register-ScheduledTask -TaskName $pcMeshTask.TaskName -Xml $pcMeshRollback.xml -Force|Out-Null
  if($pcMeshRollback.restart){Start-ScheduledTask -TaskName $pcMeshTask.TaskName}
 }
 if($pcPrimaryTouched -and -not $pcKeepDisconnected){
  $pcRollbackReady=$false;$pcRollbackDeadline=[DateTime]::UtcNow.AddSeconds(45)
  do{
   Start-Sleep -Milliseconds 250
   try{
    $pcRestored=Get-Content -LiteralPath $pcStatusPath -Raw | ConvertFrom-Json
    if($pcRestored.status -eq 'connected' -and $pcRestored.processId){
     $pcRestoredWorker=Get-CimInstance Win32_Process -Filter "ProcessId=$($pcRestored.processId)"
     $pcRollbackReady=$pcRestoredWorker.CommandLine -and $pcRestoredWorker.CommandLine.IndexOf($pcPreviousRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0
    }
   }catch{}
  }while(-not $pcRollbackReady -and [DateTime]::UtcNow -lt $pcRollbackDeadline)
  if(-not $pcRollbackReady){throw ('UPDATE_RECOVERY_REQUIRED: Previous task registration was restored but connection recovery was not verified. '+$pcFailure)}
 }
 if($pcMeshRollback.legacyDisabled){throw ('The previous primary installation has been restored; the legacy hidden PowerShell Mesh task remains disabled to protect foreground control. '+$pcFailure)}
 throw ('The previous installation has been restored. '+$pcFailure)
}
# Keep the Desktop control panel on the same release as its scheduled worker.
New-PcControlShortcut -InstallRoot $pcCandidate -PreviousInstallRoot $pcPreviousRoot | Out-Null
@{ok=$true;sourceCommit=$pcCommit;installRoot=$pcCandidate;nativePreserved=(-not $pcRebuildNative);nativeRebuilt=$pcRebuildNative;rebuiltComponents=$pcNativeComponents;extendedNativeQualified=($pcExtended -or $pcRebuildNative);connection=$pcStatus.status} | ConvertTo-Json -Compress
} finally {if($pcMutexOwned){$pcInstallMutex.ReleaseMutex()};$pcInstallMutex.Dispose()}
