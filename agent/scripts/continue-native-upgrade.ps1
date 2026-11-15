param([Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$PlanSha256,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$GoSha256)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')

function Fail([string]$Code){throw $Code}
function Sha([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function AssertProtectedBootstrapPath([string]$Path,[string]$Root){
 $current=[IO.Path]::GetFullPath($Path);$boundary=[IO.Path]::GetFullPath($Root)
 if(-not ($current.Equals($boundary,[StringComparison]::OrdinalIgnoreCase) -or
  $current.StartsWith(($boundary.TrimEnd('\')+'\'),[StringComparison]::OrdinalIgnoreCase))){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
 $writeMask=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor
  [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Delete
 while($true){
  $item=Get-Item -LiteralPath $current -Force
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
  $acl=Get-Acl -LiteralPath $current
  if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
  foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
   if($rule.AccessControlType -eq 'Allow' -and
    ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and
    ($rule.FileSystemRights -band $writeMask) -ne 0 -and
    $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544')){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
  }
  if($current.Equals($boundary,[StringComparison]::OrdinalIgnoreCase)){break}
  $current=[IO.Directory]::GetParent($current).FullName
 }
}
function GenerationExited([int]$ProcessId,[string]$StartTicks){
 if($ProcessId -lt 2 -or $StartTicks -cnotmatch '^[0-9]{17,19}$'){Fail 'MAINTENANCE_COLD_ACTOR_INVALID'}
 $actor=$null
 try {
  try{$actor=[Diagnostics.Process]::GetProcessById($ProcessId)}catch [ArgumentException]{return $true}
  $null=$actor.Handle
  return $actor.HasExited -or $actor.StartTime.ToUniversalTime().Ticks.ToString() -cne $StartTicks
 }finally{if($null -ne $actor){$actor.Dispose()}}
}
function CheckOwnerControl($Context,[string]$State){
 Assert-AdminControlActive $State
 if((Sha (Join-Path $State 'full-control.json')) -cne $Context.controlSha256){Fail 'MAINTENANCE_COLD_CONTROL_CHANGED'}
 $private=Join-Path $State 'PRIVATE_REMOTE.json'
 $hash=if(Test-Path -LiteralPath $private){Sha $private}else{$null}
 if($hash -cne $Context.privateSha256){Fail 'MAINTENANCE_COLD_CONTROL_CHANGED'}
}
function EnsureOldBrokerRunning($OldManifestSha,[string]$ManifestPath,$Task){
 # The updater owns rollback after its journal exists. This recovery is only
 # for a refusal before that updater changes the protected source tree.
 if((Sha $ManifestPath) -cne $OldManifestSha){return}
 if($Task.State -ne 4){try{$null=$Task.Run($null)}catch{}}
}
function ConfirmOldBrokerAvailable($Plan,[string]$State,[string]$ManifestPath,$Task){
 # Restoring the verified old broker is governed by the owner's current
 # Full/Stop/Private choice. A fresh Full selection can have different bytes
 # from the pre-arm snapshot after a reboot or a pause/resume.
 Assert-AdminControlActive $State
 if((Sha $ManifestPath) -cne $Plan.oldManifestSha256){Fail 'MAINTENANCE_COLD_OLD_BROKER_CHANGED'}
 if($Task.State -ne 4){$null=$Task.Run($null)}
 $ready=$null
 for($i=0;$i -lt 30;$i++){
  $ready=Get-MaintenanceBrokerReadiness -StateDirectory $State
  if($ready.ready -eq $true -and
   $ready.sourceSha256 -ceq $Plan.coldLifetime.oldNative.payloadHashes.'windows-maintenance.ps1' -and
   $ready.processHostSha256 -ceq $Plan.coldLifetime.oldNative.processHostSha256 -and
   $ready.adminTicketEnabled -eq $true -and $ready.adminDeviceId -ceq $Plan.deviceId){return}
  Start-Sleep -Milliseconds 500
 }
 Fail 'MAINTENANCE_COLD_OLD_BROKER_UNCONFIRMED'
}
function ConfirmTargetBrokerAvailable($Plan,[string]$State){
 $ready=$null
 for($i=0;$i -lt 30;$i++){
  $ready=Get-MaintenanceBrokerReadiness -StateDirectory $State
  if($ready.ready -eq $true -and
   $ready.sourceSha256 -ceq $Plan.coldLifetime.targetNative.payloadHashes.'windows-maintenance.ps1' -and
   $ready.processHostSha256 -ceq $Plan.coldLifetime.targetNative.processHostSha256 -and
   $ready.adminTicketEnabled -eq $true -and $ready.adminDeviceId -ceq $Plan.deviceId){return}
  Start-Sleep -Milliseconds 500
 }
 Fail 'MAINTENANCE_COLD_TARGET_BROKER_UNCONFIRMED'
}
function ConfirmTarget($Plan,[string]$Transaction,[string]$State,[string]$OldManifestSha,[string]$CurrentManifestPath){
 $script=Join-Path $Transaction 'payload\scripts\read-windows-protected-upgrade.ps1'
 $row=@($Plan.package.files|Where-Object {$_.path -ceq 'payload/scripts/read-windows-protected-upgrade.ps1'})
 if($row.Count -ne 1 -or (Sha $script) -cne $row[0].sha256 -or
  -not (Test-AdministratorOwnedPath $script)){Fail 'MAINTENANCE_COLD_READBACK_CHANGED'}
 $json=& $script -StateDirectory $State
 $readback=ConvertFrom-Json -InputObject ($json -join '')
 if($readback.kind -cne 'windows-protected-installed-readback-v1' -or $readback.deviceId -cne $Plan.deviceId -or
  $readback.journal.state -cne 'committed' -or $readback.journal.rollbackAvailable -ne $true -or
  $readback.journal.oldManifestSha256 -cne $OldManifestSha -or
  $readback.journal.newManifestSha256 -cne $readback.manifest.sha256 -or
  $readback.manifest.previousManifestSha256 -cne $OldManifestSha -or
  (Sha $CurrentManifestPath) -cne $readback.manifest.sha256 -or @($readback.files).Count -ne 11){
  Fail 'MAINTENANCE_COLD_READBACK_UNCONFIRMED'
 }
 $expected=@{}
 foreach($name in $Plan.coldLifetime.targetNative.payloadHashes.PSObject.Properties.Name){$expected['src/platform/'+$name]=$Plan.coldLifetime.targetNative.payloadHashes.$name}
 $expected['bin/windows/ProcessHost.exe']=$Plan.coldLifetime.targetNative.processHostSha256
 foreach($entry in $readback.files){
  if(-not $expected.ContainsKey([string]$entry.path) -or $entry.sha256 -cne $expected[[string]$entry.path] -or
   $entry.administratorOwned -ne $true -or $entry.canonicalPath -ne $true){Fail 'MAINTENANCE_COLD_READBACK_UNCONFIRMED'}
  [void]$expected.Remove([string]$entry.path)
 }
 if($expected.Count -ne 0){Fail 'MAINTENANCE_COLD_READBACK_UNCONFIRMED'}
 ConfirmTargetBrokerAvailable $Plan $State
 return $readback
}
function HasProtectedHashCandidate([string[]]$Paths,[string]$Expected){
 foreach($candidate in $Paths){
  if(Test-Path -LiteralPath $candidate){
   Assert-MaintenanceCanonicalPath $candidate
   if(-not (Test-AdministratorOwnedPath $candidate)){Fail 'MAINTENANCE_COLD_RECOVERY_UNPROTECTED'}
   if((Sha $candidate) -ceq $Expected){return $true}
  }
 }
 return $false
}
function Get-FailedUpdaterCandidates([string]$Directory,[string]$Name,[string]$Expected){
 $pattern='^failed-'+[regex]::Escape($Name)+'(?:-[a-f0-9]{32})?$'
 $matches=@(Get-ChildItem -LiteralPath $Directory -File -Force | Where-Object {$_.Name -cmatch $pattern})
 if($matches.Count -gt 3){Fail 'MAINTENANCE_COLD_RECOVERY_AMBIGUOUS'}
 foreach($item in $matches){
  Assert-MaintenanceCanonicalPath $item.FullName
  if(-not (Test-AdministratorOwnedPath $item.FullName) -or (Sha $item.FullName) -cne $Expected){
   Fail 'MAINTENANCE_COLD_RECOVERY_TARGET_CHANGED'
  }
 }
 return @($matches|ForEach-Object {$_.FullName})
}
function Get-PendingUpdaterJournal($Plan,[string]$Root,[string]$Owner,[string]$OldManifestPath){
 $updates=Join-Path $Root 'updates'
 if(-not (Test-Path -LiteralPath $updates)){return $null}
 Assert-MaintenanceCanonicalPath $updates
 if(-not (Test-AdministratorOwnedPath $updates)){Fail 'MAINTENANCE_COLD_RECOVERY_UNPROTECTED'}
 $pending=New-Object 'Collections.Generic.List[object]'
 foreach($folder in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
  Assert-MaintenanceCanonicalPath $folder.FullName
  if(-not (Test-AdministratorOwnedPath $folder.FullName)){Fail 'MAINTENANCE_COLD_RECOVERY_UNPROTECTED'}
  $journalPath=Join-Path $folder.FullName 'journal.json'
  if(-not (Test-Path -LiteralPath $journalPath)){continue}
  $row=Read-MaintenanceColdProtected $journalPath 16384
  if($row.value.state -ceq 'pending'){$pending.Add([pscustomobject]@{directory=$folder.FullName;journal=$row.value})}
 }
 if($pending.Count -eq 0){return $null}
 if($pending.Count -ne 1){Fail 'MAINTENANCE_COLD_RECOVERY_AMBIGUOUS'}
 $item=$pending[0];$journal=$item.journal
 $old=$Plan.coldLifetime.oldNative;$target=$Plan.coldLifetime.targetNative
 $oldNames=@($old.payloadHashes.PSObject.Properties.Name)
 if(-not (Test-MaintenanceColdExact $journal @('version','state','ownerSid','taskName','installRoot','oldNames','oldManifestSha256','newManifestSha256','createdAt')) -or
  $journal.version -ne 1 -or $journal.state -cne 'pending' -or $journal.ownerSid -cne $Owner -or
  $journal.taskName -cne ('PersonalCommands-Maintenance-'+$Owner) -or $journal.installRoot -ine $Root -or
  $journal.oldManifestSha256 -cne $Plan.oldManifestSha256 -or
  [string]$journal.newManifestSha256 -cnotmatch '^[a-f0-9]{64}$' -or
  @($journal.oldNames).Count -ne $oldNames.Count -or
  @($journal.oldNames|Select-Object -Unique).Count -ne $oldNames.Count -or
  @($journal.oldNames|Where-Object {$_ -cnotin $oldNames}).Count -ne 0){Fail 'MAINTENANCE_COLD_RECOVERY_FOREIGN'}
 $backup=Join-Path $item.directory 'backup';$staged=Join-Path $item.directory 'staged'
 foreach($path in @($backup,$staged)){Assert-MaintenanceCanonicalPath $path;if(-not (Test-AdministratorOwnedPath $path)){Fail 'MAINTENANCE_COLD_RECOVERY_UNPROTECTED'}}
 if(-not (HasProtectedHashCandidate @($OldManifestPath,(Join-Path $backup 'broker-manifest.json')) $Plan.oldManifestSha256)){Fail 'MAINTENANCE_COLD_RECOVERY_OLD_MISSING'}
 $newManifestPath=$null
 # The updater's rollback catch uses failed-<name>; a resumed journal recovery
 # uses failed-<name>-<32 hex GUID>. Both are exact, bounded candidates.
 $manifestCandidates=@($OldManifestPath,(Join-Path $staged 'broker-manifest.json'))+
  @(Get-FailedUpdaterCandidates $item.directory 'broker-manifest.json' $journal.newManifestSha256)
 foreach($candidate in $manifestCandidates){
  if(HasProtectedHashCandidate @($candidate) $journal.newManifestSha256){$newManifestPath=$candidate;break}
 }
 if($null -eq $newManifestPath){Fail 'MAINTENANCE_COLD_RECOVERY_TARGET_MISSING'}
 $newManifest=Read-MaintenanceJson $newManifestPath 32768
 if($newManifest.version -ne 2 -or $newManifest.ownerSid -cne $Owner -or
  $newManifest.adminDeviceId -cne $Plan.deviceId -or
  $newManifest.previousManifestSha256 -cne $Plan.oldManifestSha256 -or
  $newManifest.processHostSha256 -cne $target.processHostSha256 -or
  (Get-MaintenanceColdValueHash $newManifest.hashes) -cne (Get-MaintenanceColdValueHash $target.payloadHashes)){
  Fail 'MAINTENANCE_COLD_RECOVERY_TARGET_CHANGED'
 }
 foreach($name in $oldNames){
  $installed=Join-Path $Root ('src\platform\'+$name)
  $targetCandidates=@($installed,(Join-Path $staged $name))+
   @(Get-FailedUpdaterCandidates $item.directory $name $target.payloadHashes.$name)
  if(-not (HasProtectedHashCandidate @($installed,(Join-Path $backup $name)) $old.payloadHashes.$name) -or
   -not (HasProtectedHashCandidate $targetCandidates $target.payloadHashes.$name)){
   Fail 'MAINTENANCE_COLD_RECOVERY_SOURCE_MISSING'
  }
 }
 $installedHost=Join-Path $Root 'bin\windows\ProcessHost.exe'
 $targetHostCandidates=@($installedHost,(Join-Path $staged 'ProcessHost.exe'))+
  @(Get-FailedUpdaterCandidates $item.directory 'ProcessHost.exe' $target.processHostSha256)
 if(-not (HasProtectedHashCandidate @($installedHost,(Join-Path $backup 'ProcessHost.exe')) $old.processHostSha256) -or
  -not (HasProtectedHashCandidate $targetHostCandidates $target.processHostSha256)){
  Fail 'MAINTENANCE_COLD_RECOVERY_SOURCE_MISSING'
 }
 return $item
}
function ReserveAttempt([string]$Transaction,[string]$PlanHash,[string]$GoHash,[string]$Owner){
 for($i=1;$i -le 3;$i++){
  $path=Join-Path $Transaction ('operator-attempt-'+$i+'.json')
  if(-not (Test-Path -LiteralPath $path)){
   Write-MaintenanceProtectedJson -Path $path -Value ([ordered]@{version=1;planSha256=$PlanHash;goSha256=$GoHash;attempt=$i}) -ReaderSid $Owner
   return $i
  }
  $prior=(Read-MaintenanceColdProtected $path 8192).value
  if($prior.version -ne 1 -or $prior.planSha256 -cne $PlanHash -or $prior.goSha256 -cne $GoHash -or
   $prior.attempt -ne $i){Fail 'MAINTENANCE_COLD_ATTEMPT_CHANGED'}
 }
 Fail 'MAINTENANCE_COLD_RECOVERY_EXHAUSTED'
}
function AssertColdBatchCommitted($Plan,[string]$Transaction,[string]$Root,[string]$Owner,
 [string]$PlanHash,[string]$GoHash,[string]$ContextHash){
 $nonce=[string]$Plan.nonce
 $consume=(Read-MaintenanceColdProtected (Join-Path $Transaction 'consume.json') 16384).value
 $seal=(Read-MaintenanceColdProtected (Join-Path $Root ('lifetimes\'+$nonce+'\committed.json')) 32768).value
 $body=Read-MaintenanceColdProtected (Join-Path $Root ('lifetimes\'+$nonce+'\body.json')) 1048576
 if($consume.version -ne 1 -or $consume.planSha256 -cne $PlanHash -or $consume.goSha256 -cne $GoHash -or
  $consume.nonce -cne $nonce -or $seal.version -ne 1 -or $seal.kind -cne 'maintenance-cold-lifetime-seal-v1' -or
  $seal.state -cne 'COMMITTED' -or $seal.batchId -cne $nonce -or $seal.bodySha256 -cne $body.sha256 -or
  $seal.writerSha256 -cne $Plan.coldLifetime.writerSha256 -or
  @($seal.memberReferences).Count -ne @($Plan.coldLifetime.members).Count -or
  $body.value.version -ne 1 -or $body.value.kind -cne 'maintenance-cold-lifetime-body-v1' -or
  $body.value.batchId -cne $nonce -or $body.value.ownerSid -cne $Owner -or
  $body.value.deviceId -cne $Plan.deviceId -or
  $body.value.initiator.id -cne $Plan.initiator.localId -or
  $body.value.initiator.resultSha256 -cne $consume.initiatorResultSha256 -or
  $body.value.initiator.contextSha256 -cne $ContextHash -or
  (Get-MaintenanceColdValueHash $body.value.oldNative) -cne (Get-MaintenanceColdValueHash $Plan.coldLifetime.oldNative) -or
  (Get-MaintenanceColdValueHash $body.value.targetNative) -cne (Get-MaintenanceColdValueHash $Plan.coldLifetime.targetNative)){
  Fail 'MAINTENANCE_COLD_RECOVERY_BATCH_INVALID'
 }
}
function PublishOutcome($Readback,[string]$Path,[string]$Owner,[string]$Nonce,[string]$PlanHash,[string]$GoHash,[string]$OldHash){
 $receipt=[ordered]@{version=1;state='committed';nonce=$Nonce;planSha256=$PlanHash;goSha256=$GoHash;
  oldManifestSha256=$OldHash;newManifestSha256=$Readback.manifest.sha256;readbackSha256=(Get-MaintenanceColdValueHash $Readback)}
 Write-MaintenanceProtectedJson -Path $Path -Value $receipt -ReaderSid $Owner
 return $receipt
}

$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){Fail 'MAINTENANCE_COLD_HIGH_REQUIRED'}
$sid=$identity.User.Value;$transaction=[IO.Path]::GetFullPath($PSScriptRoot)
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$planPath=Join-Path $transaction 'plan.json';$goPath=Join-Path $transaction 'native-go.json'
foreach($path in @($transaction,$planPath,$goPath,$PSCommandPath)){AssertProtectedBootstrapPath $path $root}
if((Sha $planPath) -cne $PlanSha256 -or (Sha $goPath) -cne $GoSha256){Fail 'MAINTENANCE_COLD_PLAN_CHANGED'}
$plan=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($planPath,[Text.Encoding]::UTF8))
$go=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($goPath,[Text.Encoding]::UTF8))
$nonce=[string]$plan.nonce
$system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
$manifestPath=Join-Path $root 'broker-manifest.json';$installedReadiness=Join-Path $root 'src\platform\windows-maintenance-readiness.ps1'
if($nonce -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
 $plan.status -cne 'FROZEN_REVIEWED' -or $plan.ownerSid -cne $sid -or $plan.hostname -cne [Environment]::MachineName -or
 $plan.protectedRoot -ine $root -or
 $transaction -ine (Join-Path $root ('operator-handoffs\'+$nonce)) -or $plan.protectedTransactionRoot -ine $transaction -or
 $plan.systemPowerShell.path -ine $system -or (Sha $system) -cne $plan.systemPowerShell.sha256 -or
 $plan.operatorScripts.continuation.sha256 -cne (Sha $PSCommandPath) -or $go.version -ne 1 -or
 $go.action -cne 'update-existing-native-broker-once' -or $go.planSha256 -cne $PlanSha256 -or $go.nonce -cne $nonce -or
 $go.maximumRecoveryAttempts -ne 3 -or $go.recoveryUntil -ne $plan.nativeRecovery.expiresAt){
 Fail 'MAINTENANCE_COLD_PLAN_INVALID'
}
$platform=Join-Path $transaction 'payload\src\platform'
$payloadReadiness=Join-Path $platform 'windows-maintenance-readiness.ps1'
if((Sha $payloadReadiness) -cne $plan.coldLifetime.targetNative.payloadHashes.'windows-maintenance-readiness.ps1'){
 Fail 'MAINTENANCE_COLD_SOURCE_CHANGED'
}
AssertProtectedBootstrapPath $payloadReadiness $root
. $payloadReadiness
foreach($path in @($root,$transaction,$planPath,$goPath,$PSCommandPath,$payloadReadiness)){Assert-MaintenanceCanonicalPath $path}
foreach($path in @($root,$transaction,$planPath,$goPath,$PSCommandPath,$payloadReadiness)){if(-not (Test-AdministratorOwnedPath $path)){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}}
$reader=Join-Path $platform 'windows-maintenance-lifetime.ps1';$writer=Join-Path $platform 'windows-maintenance-cold-writer.ps1'
$scanner=Join-Path $platform 'windows-maintenance-cold-kernel.ps1';$taskModule=Join-Path $platform 'windows-maintenance-cold-task.ps1'
$payloadTicket=Join-Path $platform 'windows-admin-ticket.ps1'
foreach($pair in @(@($reader,$plan.coldLifetime.readerSha256),@($writer,$plan.coldLifetime.writerSha256),
 @($scanner,$plan.coldLifetime.scannerSha256),@($taskModule,$plan.operatorScripts.task.sha256),
 @($payloadTicket,$plan.coldLifetime.targetNative.payloadHashes.'windows-admin-ticket.ps1'))){
 if(-not (Test-AdministratorOwnedPath ([string]$pair[0])) -or (Sha ([string]$pair[0])) -cne [string]$pair[1]){Fail 'MAINTENANCE_COLD_SOURCE_CHANGED'}
}
. $reader;. $scanner;. $writer;. $taskModule;. $payloadTicket
$taskName='PersonalCommands-ColdUpgrade-'+$nonce
$task=Assert-MaintenanceColdTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system -ContinuationPath $PSCommandPath `
 -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction -AllowDisabled
$contextFile=Read-MaintenanceColdProtected (Join-Path $transaction 'arm-prepared.json') 32768;$context=$contextFile.value
if($context.planSha256 -cne $PlanSha256 -or $context.goSha256 -cne $GoSha256 -or $context.nonce -cne $nonce -or
 $context.initiatorId -cne $plan.initiator.localId -or $context.claims.requestId -cne $plan.initiator.requestId -or
 $context.ticketSha256 -cnotmatch '^[a-f0-9]{64}$'){Fail 'MAINTENANCE_COLD_INITIATOR_INVALID'}
$state=[string]$plan.stateDirectory

# A logon trigger may fire again after a crash. A protected terminal receipt
# makes the operation one-shot; three create-only attempts and a deadline bound
# recovery. Terminal cleanup is safe even if Stop/Private changed afterward.
$outcomePath=Join-Path $transaction 'operator-result.json'
if(Test-Path -LiteralPath $outcomePath){
 $saved=(Read-MaintenanceColdProtected $outcomePath 32768).value
 if($saved.version -ne 1 -or $saved.nonce -cne $nonce -or
  $saved.planSha256 -cne $PlanSha256 -or $saved.goSha256 -cne $GoSha256 -or
  $saved.state -cnotin @('committed','refused','expired') -or
  ($saved.state -ceq 'committed' -and (Sha $manifestPath) -cne $saved.newManifestSha256) -or
  ($saved.state -ceq 'refused' -and
   ($saved.reasonCode -cne 'MAINTENANCE_COLD_SESSION_CHANGED' -or
    $saved.oldManifestSha256 -cne $plan.oldManifestSha256 -or
    (Sha $manifestPath) -cne $plan.oldManifestSha256)) -or
  ($saved.state -ceq 'expired' -and $saved.reasonCode -cne 'MAINTENANCE_COLD_RECOVERY_EXPIRED')){
  Fail 'MAINTENANCE_COLD_OUTCOME_CHANGED'
 }
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $saved|ConvertTo-Json -Compress;exit 0
}
if($task.Enabled -ne $true){Fail 'MAINTENANCE_COLD_TASK_DISABLED_WITHOUT_OUTCOME'}
if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$go.recoveryUntil){
 # Never replay a partial updater or assert success after the bounded window.
 # If the updater never started, first restore the exact old broker. A stopped
 # old broker is not a safe terminal state merely because its manifest remains.
 # Any pending updater is left for explicit manual recovery with its journal.
 $pendingAtExpiry=Get-PendingUpdaterJournal $plan $root $sid $manifestPath
 $oldBrokerReady=$false
 if($null -eq $pendingAtExpiry -and (Test-Path -LiteralPath $manifestPath) -and
  (Sha $manifestPath) -ceq $plan.oldManifestSha256){
  Assert-AdminControlActive $state
  $null=Assert-MaintenanceColdWriterNative $root $plan.coldLifetime.oldNative $plan.deviceId $sid
  $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
  $oldTask=$service.GetFolder('\').GetTask('PersonalCommands-Maintenance-'+$sid)
  Assert-MaintenanceTaskDefinition -Definition $oldTask.Definition -ExpectedSid $sid -InstallRoot $root
  ConfirmOldBrokerAvailable $plan $state $manifestPath $oldTask
  $oldBrokerReady=$true
 }
 # Preserve the journal and protected evidence; the expired receipt is an
 # explicit failure, never a claim that the new broker is installed or ready.
 $observedManifest=if(Test-Path -LiteralPath $manifestPath){Sha $manifestPath}else{$null}
 $expired=[ordered]@{version=1;state='expired';reasonCode='MAINTENANCE_COLD_RECOVERY_EXPIRED';nonce=$nonce;
  planSha256=$PlanSha256;goSha256=$GoSha256;observedManifestSha256=$observedManifest;
  pendingUpdater=($null -ne $pendingAtExpiry);oldBrokerReady=$oldBrokerReady}
 Write-MaintenanceProtectedJson -Path $outcomePath -Value $expired -ReaderSid $sid
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $expired|ConvertTo-Json -Compress;exit 0
}
$pending=Get-PendingUpdaterJournal $plan $root $sid $manifestPath
if($null -ne $pending){
 # This path is exclusively for a power loss during the existing updater.
 # It requires the same consumed transaction and a committed cold lifetime
 # batch before the updater may recover its own administrator-owned journal.
 AssertColdBatchCommitted $plan $transaction $root $sid $PlanSha256 $GoSha256 $contextFile.sha256
 # A pending journal may be observed while Stop, Private or a new Full
 # selection is active. Refuse before consuming a bounded recovery attempt.
 CheckOwnerControl $context $state
 $null=ReserveAttempt $transaction $PlanSha256 $GoSha256 $sid
 CheckOwnerControl $context $state
 $updater=Join-Path $transaction 'payload\scripts\update-windows-maintenance.ps1'
 $updaterRow=@($plan.package.files|Where-Object {$_.path -ceq 'payload/scripts/update-windows-maintenance.ps1'})
 if($updaterRow.Count -ne 1 -or (Sha $updater) -cne $updaterRow[0].sha256 -or
  -not (Test-AdministratorOwnedPath $updater)){Fail 'MAINTENANCE_COLD_UPDATER_CHANGED'}
 $upgradeJson=& $updater -StateDirectory $state
 $upgrade=ConvertFrom-Json -InputObject ($upgradeJson -join '')
 if($upgrade.updated -ne $true -or $upgrade.ready -ne $true){Fail 'MAINTENANCE_COLD_UPDATER_UNCONFIRMED'}
 $readback=ConfirmTarget $plan $transaction $state $plan.oldManifestSha256 $manifestPath
 if($readback.manifest.sha256 -cne $upgrade.manifestSha256){Fail 'MAINTENANCE_COLD_READBACK_UNCONFIRMED'}
 $receipt=PublishOutcome $readback $outcomePath $sid $nonce $PlanSha256 $GoSha256 $plan.oldManifestSha256
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $receipt|ConvertTo-Json -Compress;exit 0
}
if(-not (Test-Path -LiteralPath $manifestPath) -or (Sha $manifestPath) -cne $plan.oldManifestSha256){
 # The updater may have committed before a reboot or lost continuation ACK.
 # A second protected readback can finish the receipt without replaying it.
 AssertColdBatchCommitted $plan $transaction $root $sid $PlanSha256 $GoSha256 $contextFile.sha256
 CheckOwnerControl $context $state
 $recovered=ConfirmTarget $plan $transaction $state $plan.oldManifestSha256 $manifestPath
 $receipt=PublishOutcome $recovered $outcomePath $sid $nonce $PlanSha256 $GoSha256 $plan.oldManifestSha256
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $receipt|ConvertTo-Json -Compress;exit 0
}
$manifest=Read-MaintenanceJson $manifestPath 32768
if($manifest.ownerSid -cne $sid -or $manifest.adminDeviceId -cne $plan.deviceId -or
 (Sha $installedReadiness) -cne $manifest.hashes.'windows-maintenance-readiness.ps1' -or
 -not (Test-AdministratorOwnedPath $installedReadiness)){Fail 'MAINTENANCE_COLD_NATIVE_CHANGED'}
if($plan.sessionId -ne ([Diagnostics.Process]::GetCurrentProcess().SessionId)){
 # The writer/kernel bind the original live process generation to its session.
 # A reboot or different logon before the updater journal exists cannot replay
 # that proof. Restore the verified old broker and end this one-shot operation.
 $null=Assert-MaintenanceColdWriterNative $root $plan.coldLifetime.oldNative $plan.deviceId $sid
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
 $oldTask=$service.GetFolder('\').GetTask('PersonalCommands-Maintenance-'+$sid)
 Assert-MaintenanceTaskDefinition -Definition $oldTask.Definition -ExpectedSid $sid -InstallRoot $root
 Assert-AdminControlActive $state
 ConfirmOldBrokerAvailable $plan $state $manifestPath $oldTask
 $refused=[ordered]@{version=1;state='refused';reasonCode='MAINTENANCE_COLD_SESSION_CHANGED';nonce=$nonce;
  planSha256=$PlanSha256;goSha256=$GoSha256;oldManifestSha256=$plan.oldManifestSha256}
 Write-MaintenanceProtectedJson -Path $outcomePath -Value $refused -ReaderSid $sid
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $refused|ConvertTo-Json -Compress;exit 0
}
CheckOwnerControl $context $state
$ticket=Join-Path $root 'src\platform\windows-admin-ticket.ps1'
if((Sha $ticket) -cne $manifest.hashes.'windows-admin-ticket.ps1' -or -not (Test-AdministratorOwnedPath $ticket)){Fail 'MAINTENANCE_COLD_SOURCE_CHANGED'}
. $ticket
$attempt=ReserveAttempt $transaction $PlanSha256 $GoSha256 $sid

$brokerTask=$null;$brokerActor=$null;$stopped=$false;$committed=$false
try {
 $localPath=Join-Path $state ('maintenance\'+$plan.initiator.localId+'\request.json')
 $resultPath=Join-Path $root ('runs\'+$plan.initiator.localId+'\result.json')
 $resultFile=$null
 do {
  CheckOwnerControl $context $state
  if(Test-Path -LiteralPath $resultPath){
   $candidate=Read-MaintenanceColdProtected $resultPath 32768
   if($candidate.value.state -cnotin @('submitted','running','completed')){Fail 'MAINTENANCE_COLD_INITIATOR_NOT_COMPLETED'}
   if($candidate.value.state -ceq 'completed'){
    $localBytes=Read-MaintenanceBytes $localPath 131072
    $row=Read-CompletedMaintenanceLifetime $state $root $sid ([pscustomobject]@{id=$plan.initiator.localId;requestSha256=(Get-MaintenanceBytesHash $localBytes)})
    if($row.completed -eq $true -and $row.executionEnded -eq $true -and
     (GenerationExited ([int]$context.innerPid) ([string]$context.innerStartTicks)) -and
     (GenerationExited ([int]$context.hostPid) ([string]$context.hostStartTicks)) -and
     (GenerationExited ([int]$context.helperPid) ([string]$context.helperStartTicks))){$resultFile=$candidate;break}
   }
  }
  Start-Sleep -Milliseconds 250
 }while([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -lt [long]$go.recoveryUntil)
 if($null -eq $resultFile){Fail 'MAINTENANCE_COLD_INITIATOR_NOT_COMPLETED'}
 $consume=[ordered]@{version=1;planSha256=$PlanSha256;goSha256=$GoSha256;nonce=$nonce;initiatorResultSha256=$resultFile.sha256}
 $consumePath=Join-Path $transaction 'consume.json'
 if(Test-Path -LiteralPath $consumePath){
  $existing=(Read-MaintenanceColdProtected $consumePath 16384).value
  if($existing.planSha256 -cne $PlanSha256 -or $existing.goSha256 -cne $GoSha256 -or
   $existing.nonce -cne $nonce -or $existing.initiatorResultSha256 -cne $resultFile.sha256){Fail 'MAINTENANCE_COLD_CONSUME_CHANGED'}
 }else{Write-MaintenanceProtectedJson -Path $consumePath -Value $consume -ReaderSid $sid}
 $null=Assert-MaintenanceColdWriterNative $root $plan.coldLifetime.oldNative $plan.deviceId $sid
 CheckOwnerControl $context $state
 Initialize-MaintenanceColdReplayBarriers -StateDirectory $state -Storage $root -OwnerSid $sid -BatchId $nonce -PlanPath $planPath -PlanSha256 $PlanSha256
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$brokerTask=$service.GetFolder('\').GetTask('PersonalCommands-Maintenance-'+$sid)
 Assert-MaintenanceTaskDefinition -Definition $brokerTask.Definition -ExpectedSid $sid -InstallRoot $root
 if(GenerationExited ([int]$context.retiredBrokerPid) ([string]$context.retiredBrokerStartTicks)){
  # A restarted continuation can recover only a stop already attributed to
  # this exact consumed transaction. Mere absence after a reboot is not proof.
  $null=Read-MaintenanceColdStopIntent $transaction $PlanSha256 $GoSha256 $sid ([int]$context.retiredBrokerPid) ([string]$context.retiredBrokerStartTicks)
  $stopped=$true
 }else{
  $brokerActor=[Diagnostics.Process]::GetProcessById([int]$context.retiredBrokerPid);$null=$brokerActor.Handle
  if($brokerActor.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$context.retiredBrokerStartTicks -or $brokerActor.HasExited){Fail 'MAINTENANCE_COLD_BROKER_CHANGED'}
  CheckOwnerControl $context $state
  $brokerTask.Stop(0);$stopped=$true
  if(-not $brokerActor.WaitForExit(15000)){Fail 'MAINTENANCE_COLD_BROKER_DID_NOT_STOP'}
 }
 $null=Write-MaintenanceColdLifetimeBatch -StateDirectory $state -Storage $root -OwnerSid $sid -BatchId $nonce -PlanPath $planPath -PlanSha256 $PlanSha256 -RetiredBrokerProcess $brokerActor
 CheckOwnerControl $context $state
 $updater=Join-Path $transaction 'payload\scripts\update-windows-maintenance.ps1'
 $updaterRow=@($plan.package.files|Where-Object {$_.path -ceq 'payload/scripts/update-windows-maintenance.ps1'})
 if($updaterRow.Count -ne 1 -or (Sha $updater) -cne $updaterRow[0].sha256 -or -not (Test-AdministratorOwnedPath $updater)){Fail 'MAINTENANCE_COLD_UPDATER_CHANGED'}
 $upgradeJson=& $updater -StateDirectory $state
 $upgrade=ConvertFrom-Json -InputObject ($upgradeJson -join '')
 if($upgrade.updated -ne $true -or $upgrade.ready -ne $true){Fail 'MAINTENANCE_COLD_UPDATER_UNCONFIRMED'}
 $readback=ConfirmTarget $plan $transaction $state $plan.oldManifestSha256 $manifestPath
 if($readback.manifest.sha256 -cne $upgrade.manifestSha256){Fail 'MAINTENANCE_COLD_READBACK_UNCONFIRMED'}
 $receipt=PublishOutcome $readback $outcomePath $sid $nonce $PlanSha256 $GoSha256 $plan.oldManifestSha256
 $committed=$true
 $null=Disable-MaintenanceColdTerminalTask -TaskName $taskName -OwnerSid $sid -SystemPowerShell $system `
  -ContinuationPath $PSCommandPath -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
 $receipt|ConvertTo-Json -Compress
}catch{
 if($stopped -and -not $committed -and $null -ne $brokerTask){EnsureOldBrokerRunning $plan.oldManifestSha256 $manifestPath $brokerTask}
 throw
}finally{if($null -ne $brokerActor){$brokerActor.Dispose()}}
