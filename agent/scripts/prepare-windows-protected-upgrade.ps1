param(
 [Parameter(Mandatory=$true)][string]$CandidateRoot,
 [Parameter(Mandatory=$true)][string]$StateDirectory,
 [Parameter(Mandatory=$true)][string]$StagingBase,
 [Parameter(Mandatory=$true)][string]$Principal,
 [Parameter(Mandatory=$true)][string]$RequestId,
 [Parameter(Mandatory=$true)][string]$OperationId,
 [Parameter(Mandatory=$true)][string]$DeviceId
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
function Assert-NativeUpgradeRetiredHandoffs([string]$Storage,[string]$State,[string]$OwnerSid,[string]$DeviceId,[string]$ManifestSha256,[string]$CandidateRoot) {
 $handoffs=Join-Path $Storage 'operator-handoffs'
 if(-not (Test-Path -LiteralPath $handoffs)){return}
 Assert-MaintenanceCanonicalPath $handoffs
 if(-not (Test-AdministratorOwnedPath $handoffs)){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
 $entries=@(Get-ChildItem -LiteralPath $handoffs -Force -ErrorAction Stop)
 if($entries.Count -gt 32){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
 $taskModule=Join-Path $CandidateRoot 'src\platform\windows-maintenance-cold-task.ps1'
 Assert-MaintenanceCanonicalPath $taskModule
 $taskModuleSha256=(Get-FileHash -LiteralPath $taskModule -Algorithm SHA256).Hash.ToLowerInvariant()
 foreach($entry in $entries){
  if(-not $entry.PSIsContainer -or $entry.Name -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') {throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  $transaction=$entry.FullName
  Assert-MaintenanceCanonicalPath $transaction
  if(-not (Test-AdministratorOwnedPath $transaction) -or $transaction -ine (Join-Path $handoffs $entry.Name)){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  $priorPlanFile=Read-MaintenanceColdProtected (Join-Path $transaction 'plan.json') 1048576
  $priorGoFile=Read-MaintenanceColdProtected (Join-Path $transaction 'native-go.json') 16384
  $priorOutcomeFile=Read-MaintenanceColdProtected (Join-Path $transaction 'operator-result.json') 32768
  $priorPlan=$priorPlanFile.value;$priorGo=$priorGoFile.value;$priorOutcome=$priorOutcomeFile.value
  if($priorPlan.version -ne 1 -or $priorPlan.status -cne 'FROZEN_REVIEWED' -or
   $priorPlan.nonce -cne $entry.Name -or $priorPlan.ownerSid -cne $OwnerSid -or
   $priorPlan.deviceId -cne $DeviceId -or $priorPlan.stateDirectory -ine $State -or
   $priorPlan.protectedRoot -ine $Storage -or $priorPlan.protectedTransactionRoot -ine $transaction -or
   $priorPlan.oldManifestSha256 -cne $ManifestSha256 -or
   $priorPlan.operatorScripts.task.sha256 -cne $taskModuleSha256 -or
   $priorPlan.operatorScripts.continuation.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
   $priorPlan.systemPowerShell.path -ine (Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe') -or
   $priorPlan.systemPowerShell.sha256 -cnotmatch '^[a-f0-9]{64}$') {throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  if(-not (Test-MaintenanceColdExact $priorGo @('version','action','nonce','planSha256','expiresAt','recoveryUntil','maximumRecoveryAttempts')) -or
   $priorGo.version -ne 1 -or $priorGo.action -cne 'update-existing-native-broker-once' -or
   $priorGo.nonce -cne $entry.Name -or $priorGo.planSha256 -cne $priorPlanFile.sha256 -or
   $priorGo.maximumRecoveryAttempts -ne 3 -or $priorGo.recoveryUntil -ne $priorPlan.nativeRecovery.expiresAt -or
   ($priorGo.recoveryUntil -isnot [long] -and $priorGo.recoveryUntil -isnot [int]) -or
   [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt [long]$priorGo.recoveryUntil) {throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  if(-not (Test-MaintenanceColdExact $priorOutcome @('version','state','reasonCode','nonce','planSha256','goSha256','observedManifestSha256','pendingUpdater','oldBrokerReady')) -or
   $priorOutcome.version -ne 1 -or $priorOutcome.state -cne 'expired' -or
   $priorOutcome.reasonCode -cne 'MAINTENANCE_COLD_RECOVERY_EXPIRED' -or
   $priorOutcome.nonce -cne $entry.Name -or $priorOutcome.planSha256 -cne $priorPlanFile.sha256 -or
   $priorOutcome.goSha256 -cne $priorGoFile.sha256 -or
   $priorOutcome.observedManifestSha256 -cne $ManifestSha256 -or
   $priorOutcome.pendingUpdater -ne $false -or $priorOutcome.oldBrokerReady -ne $true) {throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  $protectedTaskModule=Join-Path $transaction 'payload\src\platform\windows-maintenance-cold-task.ps1'
  if((Read-MaintenanceColdProtected $protectedTaskModule 524288 -Raw).sha256 -cne $taskModuleSha256){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  . $protectedTaskModule
  $priorContinuation=Join-Path $transaction 'continue-native-upgrade.ps1'
  if((Read-MaintenanceColdProtected $priorContinuation 524288 -Raw).sha256 -cne $priorPlan.operatorScripts.continuation.sha256){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  $priorTask=Assert-MaintenanceColdTask -TaskName ('PersonalCommands-ColdUpgrade-'+$entry.Name) -OwnerSid $OwnerSid `
   -SystemPowerShell $priorPlan.systemPowerShell.path -ContinuationPath $priorContinuation `
   -PlanSha256 $priorPlanFile.sha256 -GoSha256 $priorGoFile.sha256 -TransactionRoot $transaction -AllowDisabled
  if($priorTask.Enabled -ne $false -or $priorTask.Definition.Settings.Enabled -ne $false){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
 }
 $updates=Join-Path $Storage 'updates'
 if(Test-Path -LiteralPath $updates){
  Assert-MaintenanceCanonicalPath $updates
  if(-not (Test-AdministratorOwnedPath $updates)){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  $updateEntries=@(Get-ChildItem -LiteralPath $updates -Force -ErrorAction Stop)
  if($updateEntries.Count -gt 256){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  foreach($update in $updateEntries){
   if(-not $update.PSIsContainer){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
   Assert-MaintenanceCanonicalPath $update.FullName
   if(-not (Test-AdministratorOwnedPath $update.FullName)){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
   $journalPath=Join-Path $update.FullName 'journal.json'
   if(-not (Test-Path -LiteralPath $journalPath)){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
   $journal=(Read-MaintenanceColdProtected $journalPath 32768).value
   if($journal.version -ne 1 -or $journal.state -cnotin @('committed','recovered')){throw 'NATIVE_UPGRADE_HANDOFF_EXISTS'}
  }
 }
}
if($RequestId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $DeviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){throw 'NATIVE_UPGRADE_IDENTITY_INVALID'}
$candidate=[IO.Path]::GetFullPath($CandidateRoot)
$state=[IO.Path]::GetFullPath($StateDirectory)
$base=[IO.Path]::GetFullPath($StagingBase)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase) -or -not $base.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase) -or $base -ieq $state){throw 'NATIVE_UPGRADE_OWNER_PATH_REQUIRED'}
$platform=Join-Path $candidate 'src\platform'
. (Join-Path $platform 'windows-maintenance-readiness.ps1')
. (Join-Path $platform 'windows-maintenance-lifetime.ps1')
. (Join-Path $platform 'windows-maintenance-cold-writer.ps1')
. (Join-Path $platform 'windows-maintenance-cold-producer.ps1')
foreach($path in @($candidate,$state,$base)){Assert-MaintenanceCanonicalPath $path}
$ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$storage=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$ownerSid)
if(-not (Test-AdministratorOwnedPath $storage)){throw 'NATIVE_UPGRADE_BROKER_UNVERIFIED'}
$ready=Get-MaintenanceBrokerReadiness $state
if($ready.ready -ne $true -or $ready.installRoot -ine $storage -or $ready.adminTicketEnabled -ne $true -or $ready.adminDeviceId -cne $DeviceId){throw 'NATIVE_UPGRADE_BROKER_UNVERIFIED'}
$manifestFile=Read-MaintenanceColdProtected (Join-Path $storage 'broker-manifest.json') 32768
$manifest=$manifestFile.value
if($manifest.adminDeviceId -cne $DeviceId -or $manifest.ownerSid -cne $ownerSid -or $manifest.stateDirectory -ine $state -or $manifest.adminTicketVersion -ne 1 -or $manifest.processHostContractVersion -ne 2){throw 'NATIVE_UPGRADE_BROKER_UNVERIFIED'}
$oldNative=[pscustomobject][ordered]@{brokerSha256=$manifest.hashes.'windows-maintenance-broker.ps1';processHostSha256=$manifest.processHostSha256;payloadHashes=$manifest.hashes}
Assert-MaintenanceColdNative $oldNative
if($oldNative.brokerSha256 -cne 'f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8'){throw 'NATIVE_UPGRADE_OLD_BROKER_UNSUPPORTED'}
foreach($name in @($manifest.hashes.PSObject.Properties.Name)){
 if((Read-MaintenanceColdProtected (Join-Path $storage ('src\platform\'+$name)) 524288 -Raw).sha256 -cne $manifest.hashes.$name){throw 'NATIVE_UPGRADE_BROKER_CHANGED'}
}
if((Read-MaintenanceColdProtected (Join-Path $storage 'bin\windows\ProcessHost.exe') 8388608 -Raw).sha256 -cne $manifest.processHostSha256){throw 'NATIVE_UPGRADE_BROKER_CHANGED'}
$ticketHelper=Join-Path $storage 'src\platform\windows-admin-ticket.ps1'
if((Read-MaintenanceColdProtected $ticketHelper 524288 -Raw).sha256 -cne $manifest.hashes.'windows-admin-ticket.ps1'){throw 'NATIVE_UPGRADE_BROKER_CHANGED'}
. $ticketHelper
Assert-AdminControlActive $state
$service=New-Object -ComObject 'Schedule.Service';$service.Connect();$task=$service.GetFolder('\').GetTask(('PersonalCommands-Maintenance-'+$ownerSid))
Assert-MaintenanceTaskDefinition $task.Definition $ownerSid $storage
$taskXml=[string]$task.Xml
if([string]::IsNullOrWhiteSpace($taskXml)){throw 'NATIVE_UPGRADE_TASK_UNVERIFIED'}
Assert-NativeUpgradeRetiredHandoffs $storage $state $ownerSid $DeviceId $manifestFile.sha256 $candidate
$localId=Get-NativeUpgradeLocalId $Principal $OperationId
$history=Get-NativeUpgradeHistory $state $storage $ownerSid $DeviceId $localId
$originalHistory=Get-MaintenanceColdOriginalProjection $history.inventory
$sources=Get-NativeUpgradePackageSources $candidate
$sourceMap=@{};foreach($row in $sources.rows){$sourceMap[[string]$row.path]=[string]$row.sha256}
$targetHashes=[ordered]@{}
foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')){
 $targetHashes[$name]=$sourceMap['payload/src/platform/'+$name]
}
$targetNative=[pscustomobject][ordered]@{brokerSha256=$targetHashes['windows-maintenance-broker.ps1'];processHostSha256=$sourceMap['payload/bin/windows/ProcessHost.exe'];payloadHashes=[pscustomobject]$targetHashes}
Assert-MaintenanceColdNative $targetNative
if($targetNative.brokerSha256 -ceq $oldNative.brokerSha256){throw 'NATIVE_UPGRADE_TARGET_UNCHANGED'}
$sourcesPin=Get-MaintenanceColdSources
if($sourceMap['payload/src/platform/windows-maintenance-cold-writer.ps1'] -cne $sourcesPin.writer -or $sourceMap['payload/src/platform/windows-maintenance-cold-kernel.ps1'] -cne $sourcesPin.scanner){throw 'NATIVE_UPGRADE_PROTOCOL_UNSUPPORTED'}
$systemPowerShell=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
$systemPowerShellHash=(Get-FileHash -LiteralPath $systemPowerShell -Algorithm SHA256).Hash.ToLowerInvariant()
$enrollmentHash=(Get-FileHash -LiteralPath (Join-Path $state 'maintenance-executor.json') -Algorithm SHA256).Hash.ToLowerInvariant()
$fullControlHash=(Get-FileHash -LiteralPath (Join-Path $state 'full-control.json') -Algorithm SHA256).Hash.ToLowerInvariant()
$remoteControl=Join-Path $state 'PRIVATE_REMOTE.json'
$remoteControlHash=if(Test-Path -LiteralPath $remoteControl){(Get-FileHash -LiteralPath $remoteControl -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null}
$nonce=[Guid]::NewGuid().ToString().ToLowerInvariant()
$staging=Join-Path $base $nonce
$transaction=Join-Path $storage ('operator-handoffs\'+$nonce)
$now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$goExpires=[long]($now+600000)
$recoveryUntil=[long]($now+1800000)
try {
 New-Item -ItemType Directory -Path $staging -ErrorAction Stop | Out-Null
 Assert-MaintenanceCanonicalPath $staging
 $zip=Join-Path $staging 'native-source-package.zip'
 $zipHash=Write-NativeUpgradeZip $zip $sources
 $zipBytes=(Get-Item -LiteralPath $zip).Length
 $armDestination=Join-Path $staging 'arm-native-upgrade.ps1'
 Write-NativeUpgradeNewBytes $armDestination ([byte[]]$sources.bytes['payload/scripts/arm-native-upgrade.ps1'])
 if((Get-FileHash -LiteralPath $armDestination -Algorithm SHA256).Hash.ToLowerInvariant() -cne $sourceMap['payload/scripts/arm-native-upgrade.ps1']){throw 'NATIVE_UPGRADE_STAGE_CHANGED'}
 $preservation=[ordered]@{version=1;ownerSid=$ownerSid;deviceId=$DeviceId;oldManifestSha256=$manifestFile.sha256;oldNative=$oldNative;originalHistorySha256=(Get-MaintenanceColdValueHash $originalHistory);enrollmentSha256=$enrollmentHash;fullControlSha256=$fullControlHash;privateRemoteSha256=$remoteControlHash;taskDefinitionSha256=(Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($taskXml)));packageSha256=$zipHash}
 $preservationBytes=ConvertTo-MaintenanceColdJsonBytes $preservation
 $preservationPath=Join-Path $staging 'preservation.json'
 Write-NativeUpgradeNewBytes $preservationPath $preservationBytes
 $preservationHash=Get-MaintenanceBytesHash $preservationBytes
 $cold=[ordered]@{batchId=$nonce;writerSha256=$sourceMap['payload/src/platform/windows-maintenance-cold-writer.ps1'];scannerSha256=$sourceMap['payload/src/platform/windows-maintenance-cold-kernel.ps1'];readerSha256=$sourceMap['payload/src/platform/windows-maintenance-lifetime.ps1'];adminPublicKeySha256=(Get-MaintenanceColdValueHash $manifest.adminPublicKey);oldNative=$oldNative;targetNative=$targetNative;originalHistory=$originalHistory;members=@($history.members)}
 $plan=[ordered]@{version=1;status='FROZEN_REVIEWED';nonce=$nonce;ownerSid=$ownerSid;deviceId=$DeviceId;hostname=[Environment]::MachineName;sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId;stateDirectory=$state;protectedRoot=$storage;protectedTransactionRoot=$transaction;userStagingRoot=$staging;oldManifestSha256=$manifestFile.sha256;systemPowerShell=[ordered]@{path=$systemPowerShell;sha256=$systemPowerShellHash};operatorScripts=[ordered]@{arm=[ordered]@{sha256=$sourceMap['payload/scripts/arm-native-upgrade.ps1']};continuation=[ordered]@{sha256=$sourceMap['payload/scripts/continue-native-upgrade.ps1']};task=[ordered]@{sha256=$sourceMap['payload/src/platform/windows-maintenance-cold-task.ps1']}};package=[ordered]@{sha256=$zipHash;bytes=[long]$zipBytes;files=@($sources.rows)};preservationSnapshotSha256=$preservationHash;initiator=[ordered]@{localId=$localId;requestId=$RequestId;operationId=$OperationId};nativeRecovery=[ordered]@{version=1;mode='same-consumed-pre-updater-transaction';maximumAttempts=3;expiresAt=$recoveryUntil};coldLifetime=$cold}
 $planBytes=ConvertTo-MaintenanceColdJsonBytes $plan
 $planHash=Get-MaintenanceBytesHash $planBytes
 $planPath=Join-Path $staging 'plan.json'
 Write-NativeUpgradeNewBytes $planPath $planBytes
 $go=[ordered]@{version=1;action='update-existing-native-broker-once';nonce=$nonce;planSha256=$planHash;expiresAt=$goExpires;recoveryUntil=$recoveryUntil;maximumRecoveryAttempts=3}
 $goBytes=ConvertTo-MaintenanceColdJsonBytes $go
 $goHash=Get-MaintenanceBytesHash $goBytes
 $goPath=Join-Path $staging 'native-go.json'
 Write-NativeUpgradeNewBytes $goPath $goBytes
 foreach($entry in @(@($zip,$zipHash),@($armDestination,$sourceMap['payload/scripts/arm-native-upgrade.ps1']),@($preservationPath,$preservationHash),@($planPath,$planHash),@($goPath,$goHash))){
  Assert-MaintenanceCanonicalPath $entry[0]
  if((Get-FileHash -LiteralPath $entry[0] -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry[1]){throw 'NATIVE_UPGRADE_STAGE_CHANGED'}
 }
 $signedCommand=[ordered]@{operationId=$OperationId;executable=$systemPowerShell;expectedExecutableSha256=$systemPowerShellHash;cwd=$staging;arguments=@('-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',$armDestination,'-PlanSha256',$planHash,'-GoSha256',$goHash);inputFiles=@([ordered]@{path=$zip;sha256=$zipHash},[ordered]@{path=$armDestination;sha256=$sourceMap['payload/scripts/arm-native-upgrade.ps1']},[ordered]@{path=$planPath;sha256=$planHash},[ordered]@{path=$goPath;sha256=$goHash},[ordered]@{path=$preservationPath;sha256=$preservationHash})}
 Assert-MaintenanceColdInitiatorGrammar ([pscustomobject]$signedCommand) ([pscustomobject]$plan) $planHash $goHash
 $commandBytes=ConvertTo-MaintenanceColdJsonBytes $signedCommand
 $commandPath=Join-Path $staging 'signed-command.json'
 Write-NativeUpgradeNewBytes $commandPath $commandBytes
 if((Get-FileHash -LiteralPath $commandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne (Get-MaintenanceBytesHash $commandBytes)){throw 'NATIVE_UPGRADE_STAGE_CHANGED'}
 $readbackConfig=[ordered]@{schemaVersion=1;deviceId=$DeviceId;stateDirectory=$state;protectedRoot=$storage;nonce=$nonce;scriptSha256=$sourceMap['payload/scripts/read-windows-protected-upgrade.ps1'];powerShellPath=$systemPowerShell}
 $readbackPath=Join-Path $staging 'readback-config.json'
 $readbackBytes=ConvertTo-MaintenanceColdJsonBytes $readbackConfig
 Write-NativeUpgradeNewBytes $readbackPath $readbackBytes
 Assert-MaintenanceCanonicalPath $readbackPath
 if((Get-FileHash -LiteralPath $readbackPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne (Get-MaintenanceBytesHash $readbackBytes)){throw 'NATIVE_UPGRADE_STAGE_CHANGED'}
 Assert-AdminControlActive $state
 if((Read-MaintenanceColdProtected (Join-Path $storage 'broker-manifest.json') 32768).sha256 -cne $manifestFile.sha256 -or (Get-MaintenanceColdValueHash (Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $state $storage $ownerSid))) -cne (Get-MaintenanceColdValueHash $originalHistory)){throw 'NATIVE_UPGRADE_SOURCE_CHANGED'}
 foreach($name in @($sources.rows|ForEach-Object {$_.path})){
  $path=Join-Path $candidate ($name.Substring('payload/'.Length).Replace('/',[IO.Path]::DirectorySeparatorChar))
  if((Get-MaintenanceBytesHash (Read-NativeUpgradeStableFile $path 8388608)) -cne $sourceMap[$name]){throw 'NATIVE_UPGRADE_SOURCE_CHANGED'}
 }
 [ordered]@{prepared=$true;armed=$false;targetContacted=$false;stagingRoot=$staging;planSha256=$planHash;goSha256=$goHash;packageSha256=$zipHash;oldManifestSha256=$manifestFile.sha256;targetBrokerSha256=$targetNative.brokerSha256;requestId=$RequestId;operationId=$OperationId;localId=$localId;goExpiresAt=$goExpires;recoveryUntil=$recoveryUntil;commandPath=$commandPath;readbackConfigPath=$readbackPath}|ConvertTo-Json -Compress
}catch{
 throw
}
