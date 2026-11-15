# Explicit High, same-thread publication of execution-lifetime evidence only.
# This is not an MCP tool. It never rewrites a business request/result, asserts
# driver success, stops a process/task, or accepts a caller's cold/boot proof.
function Get-MaintenanceColdWriterIdentity {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'MAINTENANCE_COLD_HIGH_REQUIRED'}
 return [ordered]@{ownerSid=$identity.User.Value;protectedRoot=(Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$identity.User.Value));profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile));hostname=[Environment]::MachineName;sessionId=[Diagnostics.Process]::GetCurrentProcess().SessionId}
}
function Assert-MaintenanceColdWriterNative([string]$Storage,$Expected,[string]$DeviceId,[string]$OwnerSid) {
 Assert-MaintenanceColdNative $Expected
 $manifestFile=Read-MaintenanceColdProtected (Join-Path $Storage 'broker-manifest.json') 32768;$manifest=$manifestFile.value
 if($manifest.version -ne 2 -or $manifest.ownerSid -cne $OwnerSid -or $manifest.adminTicketVersion -ne 1 -or $manifest.adminDeviceId -cne $DeviceId -or $manifest.processHostContractVersion -ne 2 -or $manifest.hashes.'windows-maintenance-broker.ps1' -cne $Expected.brokerSha256 -or $manifest.processHostSha256 -cne $Expected.processHostSha256 -or (Get-MaintenanceColdValueHash $manifest.hashes) -cne (Get-MaintenanceColdValueHash $Expected.payloadHashes)){throw 'MAINTENANCE_COLD_NATIVE_CHANGED'}
 foreach($name in $Expected.payloadHashes.PSObject.Properties.Name){if((Read-MaintenanceColdProtected (Join-Path $Storage ('src\platform\'+$name)) 262144 -Raw).sha256 -cne $Expected.payloadHashes.$name){throw 'MAINTENANCE_COLD_NATIVE_CHANGED'}}
 if((Read-MaintenanceColdProtected (Join-Path $Storage 'bin\windows\ProcessHost.exe') 8388608 -Raw).sha256 -cne $Expected.processHostSha256){throw 'MAINTENANCE_COLD_NATIVE_CHANGED'}
 return $manifest
}
function Assert-MaintenanceColdInitiatorGrammar($Arguments,$Plan,[string]$PlanSha256,[string]$GoSha256) {
 if($Arguments.operationId -cne $Plan.initiator.operationId -or $Arguments.executable -ine $Plan.systemPowerShell.path -or $Arguments.expectedExecutableSha256 -cne $Plan.systemPowerShell.sha256 -or $Arguments.cwd -ine $Plan.userStagingRoot){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 $expected=@('-NoLogo','-NoProfile','-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',($Plan.userStagingRoot+'\arm-native-upgrade.ps1'),'-PlanSha256',$PlanSha256,'-GoSha256',$GoSha256)
 if((Get-MaintenanceColdValueHash @($Arguments.arguments)) -cne (Get-MaintenanceColdValueHash $expected)){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 $files=@{($Plan.userStagingRoot+'\native-source-package.zip')=[string]$Plan.package.sha256;($Plan.userStagingRoot+'\arm-native-upgrade.ps1')=[string]$Plan.operatorScripts.arm.sha256;($Plan.userStagingRoot+'\plan.json')=$PlanSha256;($Plan.userStagingRoot+'\native-go.json')=$GoSha256;($Plan.userStagingRoot+'\preservation.json')=[string]$Plan.preservationSnapshotSha256}
 if(@($Arguments.inputFiles).Count -ne 5){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 foreach($entry in $Arguments.inputFiles){if(-not $files.ContainsKey([string]$entry.path) -or $files[[string]$entry.path] -cne $entry.sha256){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'};[void]$files.Remove([string]$entry.path)}
 if($files.Count -ne 0){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
}
function Read-MaintenanceColdWriterInitiator([string]$StateDirectory,[string]$Storage,[string]$Transaction,$Plan,[string]$PlanSha256,$Manifest) {
 $contextFile=Read-MaintenanceColdProtected (Join-Path $Transaction 'arm-prepared.json') 32768;$context=$contextFile.value
 $go=Read-MaintenanceColdProtected (Join-Path $Transaction 'native-go.json') 16384
 $consume=(Read-MaintenanceColdProtected (Join-Path $Transaction 'consume.json') 16384).value
 if($context.planSha256 -cne $PlanSha256 -or $context.nonce -cne $Plan.nonce -or $context.initiatorId -cne $Plan.initiator.localId -or $context.claims.requestId -cne $Plan.initiator.requestId -or $context.claims.deviceId -cne $Plan.deviceId -or $context.goSha256 -cne $go.sha256 -or $consume.planSha256 -cne $PlanSha256 -or $consume.goSha256 -cne $go.sha256 -or $consume.nonce -cne $Plan.nonce -or $go.value.nonce -cne $Plan.nonce -or $go.value.planSha256 -cne $PlanSha256 -or $go.value.action -cne 'update-existing-native-broker-once'){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 $id=[string]$Plan.initiator.localId
 if($id -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 $localBytes=Read-MaintenanceBytes (Join-Path $StateDirectory ('maintenance\'+$id+'\request.json')) 131072;$local=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($localBytes))
 $claimed=Read-MaintenanceColdProtected (Join-Path $Storage ('runs\'+$id+'\request.json')) 131072
 $resultFile=Read-MaintenanceColdProtected (Join-Path $Storage ('runs\'+$id+'\result.json')) 32768;$result=$resultFile.value
 # Verify the original signed bytes at their authenticated issue instant.
 # This validates signature/grammar, NOT execution lifetime or a clock proof.
 # Admission was already consumed by the fixed continuation before Stop.
 $ticketHelper=Join-Path $Storage 'src\platform\windows-admin-ticket.ps1'
 if((Read-MaintenanceColdProtected $ticketHelper 131072 -Raw).sha256 -cne $Manifest.hashes.'windows-admin-ticket.ps1'){throw 'MAINTENANCE_COLD_SOURCE_UNPROTECTED'}
 . $ticketHelper
 $verified=Assert-AdminTicket -Request $local -Manifest $Manifest -Now ([long]$context.claims.issuedAt)
 if($verified.ticketSha256 -cne $context.ticketSha256 -or $claimed.value.ticketSha256 -cne $verified.ticketSha256 -or $verified.claims.requestId -cne $Plan.initiator.requestId -or $verified.claims.fingerprint -cne $context.claims.fingerprint -or $verified.claims.executionDeadline -ne $context.claims.executionDeadline -or $verified.claims.issuedAt -ne $context.claims.issuedAt){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 Assert-MaintenanceColdInitiatorGrammar $verified.args $Plan $PlanSha256 $go.sha256
 if($result.state -cne 'completed' -or $result.id -cne $id -or $result.exitCode -ne 0 -or $result.cloudRequestId -cne $Plan.initiator.requestId -or $result.fingerprint -cne $verified.claims.fingerprint -or $result.payloadBytesVerified -ne $true -or $result.elevatedObserved -ne $true -or $result.completionScope -cne 'ADMIN_PROCESS_EXIT' -or [string]$result.stdoutSha256 -cnotmatch '^[a-f0-9]{64}$' -or [string]$result.stderrSha256 -cnotmatch '^[a-f0-9]{64}$' -or $consume.initiatorResultSha256 -cne $resultFile.sha256){throw 'MAINTENANCE_COLD_INITIATOR_NOT_COMPLETED'}
 $row=Read-CompletedMaintenanceLifetime $StateDirectory $Storage $Plan.ownerSid ([pscustomobject]@{id=$id;requestSha256=(Get-MaintenanceBytesHash $localBytes)})
 if($row.state -cne 'completed' -or $row.completed -ne $true -or $row.executionEnded -ne $true){throw 'MAINTENANCE_COLD_INITIATOR_NOT_COMPLETED'}
 # Exact native generations, never dates ordered around a boot. A process
 # handle is retained while its identity and actual exit are inspected.
 foreach($pair in @(@($context.innerPid,$context.innerStartTicks),@($context.hostPid,$context.hostStartTicks),@($context.helperPid,$context.helperStartTicks))){
  if(($pair[0] -isnot [int] -and $pair[0] -isnot [long]) -or $pair[0] -lt 2 -or [string]$pair[1] -cnotmatch '^[0-9]{17,19}$'){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
  $actor=$null
  try{$actor=[Diagnostics.Process]::GetProcessById([int]$pair[0]);$null=$actor.Handle;if($actor.StartTime.ToUniversalTime().Ticks.ToString() -ceq [string]$pair[1] -and -not $actor.HasExited){throw 'MAINTENANCE_COLD_INITIATOR_ACTIVE'}}catch [ArgumentException]{}finally{if($null -ne $actor){$actor.Dispose()}}
 }
 return [ordered]@{binding=[ordered]@{id=$id;requestSha256=(Get-MaintenanceBytesHash $localBytes);resultSha256=$resultFile.sha256;contextSha256=$contextFile.sha256};context=$context;goSha256=$go.sha256}
}
function Get-MaintenanceColdOriginalProjection($Inventory,[string[]]$OmittedProtectedIds=@(),[string]$OmittedInitiatorId='') {
 $skip=@($OmittedProtectedIds)
 $members=@($Inventory.members|Where-Object {$_.id -cne $OmittedInitiatorId})
 return [ordered]@{queueIds=@($Inventory.queueIds|Where-Object {$_ -cne $OmittedInitiatorId});protectedIds=@($Inventory.protectedIds|Where-Object {$_ -cnotin $skip -and $_ -cne $OmittedInitiatorId});members=$members}
}
function Test-MaintenanceColdFrozenUnclaimedFiles($Files) {
 $rows=@($Files)
 return $rows.Count -eq 0 -or ($rows.Count -eq 1 -and $rows[0].path -ceq 'orphan-claim.json')
}
function Assert-MaintenanceColdMemberCoverage($Inventory,$Expected,[string]$State,[string]$Storage,[string]$Owner,[string]$Device,[string]$InitiatorId) {
 # A zero-member batch is valid only when every original request completed.
 # The frozen history hash alone cannot prove that a plan included every
 # terminal or unclaimed request needing a replay fence.
 $expectedById=@{}
 foreach($member in @($Expected)){
  if([string]$member.id -cnotmatch '^[a-f0-9]{64}$' -or $member.id -ceq $InitiatorId -or $expectedById.ContainsKey([string]$member.id)){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  $expectedById[[string]$member.id]=$member
 }
 $covered=0
 foreach($item in @($Inventory.members)){
  $id=[string]$item.id
  if($id -ceq $InitiatorId){continue}
  $local=Join-Path $State ('maintenance\'+$id+'\request.json')
  $request=Read-MaintenanceJson $local 131072
  Assert-MaintenanceColdLocalRequest $request $id $Device
  $requestRow=@($item.queueFiles|Where-Object {$_.path -ceq 'request.json'})
  if($requestRow.Count -ne 1){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  $binding=[pscustomobject]@{id=$id;requestSha256=$requestRow[0].sha256}
  $outcome=Read-CompletedMaintenanceLifetime $State $Storage $Owner $binding -OriginalOutcomeOnly
  $claimed=@($item.protectedFiles|Where-Object {$_.path -ceq 'request.json'}).Count -eq 1 -and
   @($item.protectedFiles|Where-Object {$_.path -ceq 'result.json'}).Count -eq 1
  $unclaimed=Test-MaintenanceColdFrozenUnclaimedFiles $item.protectedFiles
  $wanted=$null
  if($outcome.state -ceq 'completed' -and $outcome.completed -eq $true -and $outcome.executionEnded -eq $true -and $claimed){
   if($expectedById.ContainsKey($id)){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
   continue
  }
  if($outcome.state -cin @('failed','cancelled','unknown') -and $outcome.completed -eq $false -and $claimed){$wanted='claimed_terminal'}
  elseif($outcome.state -ceq 'absent' -and $outcome.completed -eq $false -and $unclaimed){$wanted='fenced_unclaimed'}
  else{throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  if(-not $expectedById.ContainsKey($id) -or $expectedById[$id].mode -cne $wanted -or $expectedById[$id].originalState -cne $outcome.state){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  $covered++
 }
 if($covered -ne $expectedById.Count){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
}
function Move-MaintenanceColdPublication([string]$Temporary,[string]$Destination){[IO.File]::Move($Temporary,$Destination)}
function Publish-MaintenanceColdBytes([string]$Path,[byte[]]$Bytes,[string]$TemporaryRoot,[string]$OwnerSid) {
 $hash=Get-MaintenanceBytesHash $Bytes
 if($Bytes.Length -gt 1048576){throw 'MAINTENANCE_COLD_BATCH_OVERSIZE'}
 if(Test-Path -LiteralPath $Path){if((Read-MaintenanceColdProtected $Path 1048576 -Raw).sha256 -cne $hash){throw 'MAINTENANCE_COLD_CANONICAL_CONFLICT'};return}
 Assert-MaintenanceCanonicalPath $TemporaryRoot
 if(-not (Test-AdministratorOwnedPath $TemporaryRoot)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
 $name=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($Path))
 $temporary=Join-Path $TemporaryRoot ('pending-'+$name+'.tmp')
 if(Test-Path -LiteralPath $temporary){
  $partial=(Read-MaintenanceColdProtected $temporary 1048576 -Raw).sha256
  $archive=Join-Path $TemporaryRoot ('archived-'+$name.Substring(0,16)+'-'+$partial+'.bin')
  if(Test-Path -LiteralPath $archive){
   $available=$false
   for($index=1;$index -le 3;$index++){$archive=Join-Path $TemporaryRoot ('archived-'+$name.Substring(0,16)+'-'+$partial+'-'+$index+'.bin');if(-not (Test-Path -LiteralPath $archive)){$available=$true;break}}
   if(-not $available){throw 'MAINTENANCE_COLD_PARTIAL_ARCHIVE_CONFLICT'}
  }
  Move-MaintenanceColdPublication $temporary $archive
 }
 Write-MaintenanceProtectedBytes -Path $temporary -Bytes $Bytes -ReaderSid $OwnerSid
 if((Read-MaintenanceColdProtected $temporary 1048576 -Raw).sha256 -cne $hash){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
 # Same-volume create-only rename. A failed/lost ACK never overwrites the
 # canonical path; its exact bytes are checked by the next admitted entry.
 Move-MaintenanceColdPublication $temporary $Path
 if((Read-MaintenanceColdProtected $Path 1048576 -Raw).sha256 -cne $hash){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
}
function Assert-MaintenanceColdFenceDirectory([string]$Storage,[string]$Id) {
 $path=Join-Path $Storage ('runs\'+$Id)
 Assert-MaintenanceCanonicalPath $path
 if(-not (Test-AdministratorOwnedPath $path) -or -not (Get-Item -LiteralPath $path -Force).PSIsContainer){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
 foreach($child in @(Get-ChildItem -LiteralPath $path -Force)){
  # The f7 broker can truthfully retain an incomplete, uncertain claim. It
  # remains an immutable original receipt, never a claimed result or success.
  if($child.PSIsContainer -or $child.Name -cnotin @('lifetime.json','orphan-claim.json')){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
  if($child.Name -ceq 'orphan-claim.json'){
   $orphan=(Read-MaintenanceColdProtected $child.FullName 8192).value
   if(-not (Test-MaintenanceColdExact $orphan @('version','id','state','reasonCode','effectOutcome','observedAt')) -or
    $orphan.version -ne 1 -or $orphan.id -cne $Id -or $orphan.state -cne 'reconciliation_required' -or
    $orphan.reasonCode -cne 'MAINTENANCE_BROKER_CLAIM_INCOMPLETE' -or $orphan.effectOutcome -cne 'unconfirmed' -or
    $orphan.observedAt -isnot [string] -or $orphan.observedAt.Length -gt 40){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
   try{$null=[DateTimeOffset]::Parse($orphan.observedAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
  }
 }
}
function Initialize-MaintenanceColdReplayBarriers([string]$StateDirectory,[string]$Storage,[string]$OwnerSid,[string]$BatchId,[string]$PlanPath,[string]$PlanSha256) {
 $native=Get-MaintenanceColdWriterIdentity;$transaction=Join-Path $Storage ('operator-handoffs\'+$BatchId)
 if($BatchId -cnotmatch '^[a-f0-9-]{36}$' -or $PlanSha256 -cnotmatch '^[a-f0-9]{64}$' -or $native.ownerSid -cne $OwnerSid -or $Storage -ine $native.protectedRoot -or $PlanPath -ine (Join-Path $transaction 'plan.json')){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $file=Read-MaintenanceColdProtected $PlanPath;$plan=$file.value
 if($file.sha256 -cne $PlanSha256 -or $plan.status -cne 'FROZEN_REVIEWED' -or $plan.nonce -cne $BatchId -or $plan.ownerSid -cne $OwnerSid -or $plan.hostname -cne $native.hostname -or $plan.sessionId -ne $native.sessionId -or $plan.stateDirectory -ine $StateDirectory -or $plan.protectedTransactionRoot -ine $transaction){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $manifest=Assert-MaintenanceColdWriterNative $Storage $plan.coldLifetime.oldNative $plan.deviceId $OwnerSid
 if($manifest.stateDirectory -ine $StateDirectory -or (Get-MaintenanceColdValueHash $manifest.adminPublicKey) -cne $plan.coldLifetime.adminPublicKeySha256){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
 $initiator=Read-MaintenanceColdWriterInitiator $StateDirectory $Storage $transaction $plan $PlanSha256 $manifest
 Assert-MaintenanceColdRecoveryWindow $plan (Read-MaintenanceColdProtected (Join-Path $transaction 'native-go.json') 16384).value
 $consume=(Read-MaintenanceColdProtected (Join-Path $transaction 'consume.json') 16384).value
 $fences=@($plan.coldLifetime.members|Where-Object {$_.mode -ceq 'fenced_unclaimed'})
 if($fences.Count -gt 256){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
 foreach($member in $fences){if([string]$member.id -cnotmatch '^[a-f0-9]{64}$' -or $member.originalState -cne 'absent' -or -not (Test-MaintenanceColdFrozenUnclaimedFiles $member.protectedFiles)){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}}
 function AssertExpiredUnclaimed($Member){
  # This clock check only confirms the old broker can no longer claim the
  # queued request. It is never evidence that a process generation exited.
  $queue=Join-Path $StateDirectory ('maintenance\'+$Member.id)
  $request=Read-MaintenanceJson (Join-Path $queue 'request.json') 131072
  $lease=Read-MaintenanceJson (Join-Path $queue 'lease.json') 8192
  Assert-MaintenanceColdLocalRequest $request $Member.id $plan.deviceId
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if($lease.id -cne $Member.id -or [long]$request.deadline -ge $now -or
   [long]$lease.expiresAt -ge $now){throw 'MAINTENANCE_COLD_UNCLAIMED_ACTIVE'}
 }
 foreach($member in $fences){AssertExpiredUnclaimed $member}
 $context=$initiator.context
 $intent=[ordered]@{version=1;kind='maintenance-cold-stop-intent-v1';batchId=$BatchId;ownerSid=$OwnerSid;deviceId=$plan.deviceId;planSha256=$PlanSha256;goSha256=$initiator.goSha256;writerSha256=$plan.coldLifetime.writerSha256;scannerSha256=$plan.coldLifetime.scannerSha256;initiatorResultSha256=$consume.initiatorResultSha256;retiredBrokerPid=[int]$context.retiredBrokerPid;retiredBrokerStartTicks=[string]$context.retiredBrokerStartTicks;fencedIds=@($fences|ForEach-Object {$_.id});originalHistorySha256=(Get-MaintenanceColdValueHash $plan.coldLifetime.originalHistory)}
 $intentPath=Join-Path $transaction 'broker-stop-intent.json'
 $existing=Test-Path -LiteralPath $intentPath
 if($existing){$null=Read-MaintenanceColdStopIntent $transaction $PlanSha256 $initiator.goSha256 $OwnerSid $context.retiredBrokerPid $context.retiredBrokerStartTicks}
 $newFenceIds=@($fences|Where-Object {$_.id -cnotin @($plan.coldLifetime.originalHistory.protectedIds)}|ForEach-Object {$_.id})
 foreach($member in $fences){$job=Join-Path $Storage ('runs\'+$member.id);if(Test-Path -LiteralPath $job){if(-not $existing -and $member.id -cin $newFenceIds){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'};Assert-MaintenanceColdFenceDirectory $Storage $member.id}}
 $history=Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid) $newFenceIds $plan.initiator.localId
 if((Get-MaintenanceColdValueHash $history) -cne (Get-MaintenanceColdValueHash $plan.coldLifetime.originalHistory)){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
 Assert-MaintenanceColdMemberCoverage $history $plan.coldLifetime.members $StateDirectory $Storage $OwnerSid $plan.deviceId $plan.initiator.localId
 Assert-AdminControlActive $StateDirectory
 # Intent precedes the first negative directory. A crash between directories
 # is attributable only to this consumed immutable transaction.
 Publish-MaintenanceColdBytes $intentPath (ConvertTo-MaintenanceColdJsonBytes $intent) $transaction $OwnerSid
 $null=Read-MaintenanceColdStopIntent $transaction $PlanSha256 $initiator.goSha256 $OwnerSid $context.retiredBrokerPid $context.retiredBrokerStartTicks
 foreach($member in $fences){
  AssertExpiredUnclaimed $member
  $job=Join-Path $Storage ('runs\'+$member.id)
  if(-not (Test-Path -LiteralPath $job)){New-MaintenanceProtectedDirectory -Path $job -ReaderSid $OwnerSid}
  Assert-MaintenanceColdFenceDirectory $Storage $member.id
 }
}
function Write-MaintenanceColdBrokerExitWitness([string]$StateDirectory,[string]$Storage,[string]$OwnerSid,[string]$Transaction,$Plan,[string]$PlanSha256,$Initiator,[Diagnostics.Process]$RetiredBrokerProcess) {
 $context=$Initiator.context
 $intent=Read-MaintenanceColdStopIntent $Transaction $PlanSha256 $Initiator.goSha256 $OwnerSid $context.retiredBrokerPid $context.retiredBrokerStartTicks
 $args=@{OwnerSid=$OwnerSid;Storage=$Storage;StateDirectory=$StateDirectory;ContinuationPath=(Join-Path $Transaction 'continue-native-upgrade.ps1');ContinuationSha256=$Plan.operatorScripts.continuation.sha256;SystemPowerShellSha256=$Plan.systemPowerShell.sha256;PlanSha256=$PlanSha256;GoSha256=$Initiator.goSha256;ExpectedSessionId=[int]$Plan.sessionId;RetiredBrokerProcess=$RetiredBrokerProcess;RetiredBrokerPid=[int]$context.retiredBrokerPid;RetiredBrokerStartTicks=[string]$context.retiredBrokerStartTicks}
 $kernel=Get-MaintenanceColdKernelSnapshot @args
 $witness=[ordered]@{version=1;kind='maintenance-cold-broker-exit-witness-v1';batchId=$Plan.nonce;ownerSid=$OwnerSid;deviceId=$Plan.deviceId;planSha256=$PlanSha256;goSha256=$Initiator.goSha256;stopIntentSha256=$intent.sha256;retiredBrokerPid=[int]$context.retiredBrokerPid;retiredBrokerStartTicks=[string]$context.retiredBrokerStartTicks;observationBasis=[string]$kernel.retiredBroker.observationBasis;kernelSha256=(Get-MaintenanceColdValueHash $kernel)}
 $path=Join-Path $Transaction 'broker-exit-witness.json'
 if(Test-Path -LiteralPath $path){
  $old=Read-MaintenanceColdProtected $path 16384
  if((Get-MaintenanceColdValueHash $old.value) -cne $old.sha256 -or -not (Test-MaintenanceColdExact $old.value @($witness.Keys)) -or $old.value.observationBasis -cnotin @('retained_handle_exit','exact_generation_absent') -or [string]$old.value.kernelSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_EXIT_WITNESS_INVALID'}
  $compare=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString((ConvertTo-MaintenanceColdJsonBytes $witness)));$compare.observationBasis=$old.value.observationBasis;$compare.kernelSha256=$old.value.kernelSha256
  if((Get-MaintenanceColdValueHash $compare) -cne $old.sha256){throw 'MAINTENANCE_COLD_EXIT_WITNESS_INVALID'}
 }else{Publish-MaintenanceColdBytes $path (ConvertTo-MaintenanceColdJsonBytes $witness) $Transaction $OwnerSid}
 return $kernel
}
function Write-MaintenanceColdLifetimeBatch([Parameter(Mandatory=$true)][string]$StateDirectory,[Parameter(Mandatory=$true)][string]$Storage,[Parameter(Mandatory=$true)][string]$OwnerSid,[Parameter(Mandatory=$true)][string]$BatchId,[Parameter(Mandatory=$true)][string]$PlanPath,[Parameter(Mandatory=$true)][string]$PlanSha256,[Diagnostics.Process]$RetiredBrokerProcess) {
 if($BatchId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $PlanSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $native=Get-MaintenanceColdWriterIdentity
 $transaction=Join-Path $Storage ('operator-handoffs\'+$BatchId)
 if($OwnerSid -cne $native.ownerSid -or $Storage -ine $native.protectedRoot -or $Storage -ine [IO.Path]::GetFullPath($Storage) -or $StateDirectory -ine [IO.Path]::GetFullPath($StateDirectory) -or -not $StateDirectory.StartsWith(($native.profile.TrimEnd('\')+'\'),[StringComparison]::OrdinalIgnoreCase) -or $PlanPath -ine (Join-Path $transaction 'plan.json')){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
 $planFile=Read-MaintenanceColdProtected $PlanPath 1048576;$plan=$planFile.value
 if($planFile.sha256 -cne $PlanSha256 -or $plan.status -cne 'FROZEN_REVIEWED' -or $plan.ownerSid -cne $OwnerSid -or $plan.nonce -cne $BatchId -or $plan.hostname -cne $native.hostname -or $plan.sessionId -ne $native.sessionId -or $plan.protectedRoot -ine $Storage -or $plan.protectedTransactionRoot -ine $transaction){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $spec=$plan.coldLifetime
 if(-not (Test-MaintenanceColdExact $spec @('batchId','writerSha256','scannerSha256','readerSha256','adminPublicKeySha256','oldNative','targetNative','originalHistory','members')) -or $spec.batchId -cne $BatchId -or [string]$spec.adminPublicKeySha256 -cnotmatch '^[a-f0-9]{64}$' -or $spec.members -isnot [array] -or $spec.members.Count -gt 256){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $writer=(Get-Command Write-MaintenanceColdLifetimeBatch -CommandType Function).ScriptBlock.File
 $scanner=Join-Path (Split-Path $writer -Parent) 'windows-maintenance-cold-kernel.ps1'
 $reader=(Get-Command Get-MaintenanceColdHistoryInventory -CommandType Function).ScriptBlock.File
 foreach($source in @(@($writer,$spec.writerSha256),@($scanner,$spec.scannerSha256),@($reader,$spec.readerSha256))){if([string]$source[1] -cnotmatch '^[a-f0-9]{64}$' -or -not ([string]$source[0]).StartsWith(($transaction+'\payload\src\platform\'),[StringComparison]::OrdinalIgnoreCase) -or (Read-MaintenanceColdProtected $source[0] 524288 -Raw).sha256 -cne $source[1]){throw 'MAINTENANCE_COLD_SOURCE_UNPROTECTED'}}
 . $scanner
 $sources=Get-MaintenanceColdSources
 if($sources.writer -cne $spec.writerSha256 -or $sources.scanner -cne $spec.scannerSha256){throw 'MAINTENANCE_COLD_PROTOCOL_UNSUPPORTED'}
 Assert-MaintenanceColdNative $spec.oldNative;Assert-MaintenanceColdNative $spec.targetNative
 if($spec.oldNative.brokerSha256 -cne 'f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8'){throw 'MAINTENANCE_COLD_PROTOCOL_UNSUPPORTED'}
 # Validate target source bytes from the administrator-owned frozen payload;
 # none of these expectations substitutes for the kernel proof below.
 foreach($name in $spec.targetNative.payloadHashes.PSObject.Properties.Name){if((Read-MaintenanceColdProtected (Join-Path $transaction ('payload\src\platform\'+$name)) 262144 -Raw).sha256 -cne $spec.targetNative.payloadHashes.$name){throw 'MAINTENANCE_COLD_TARGET_CHANGED'}}
 if((Read-MaintenanceColdProtected (Join-Path $transaction 'payload\bin\windows\ProcessHost.exe') 8388608 -Raw).sha256 -cne $spec.targetNative.processHostSha256){throw 'MAINTENANCE_COLD_TARGET_CHANGED'}
 $effect=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance');$broker=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$OwnerSid));$effectHeld=$false;$brokerHeld=$false
 try{
  try{$effectHeld=$effect.WaitOne(0)}catch [Threading.AbandonedMutexException]{$effectHeld=$true}
  if(-not $effectHeld){throw 'MAINTENANCE_COLD_EFFECT_BUSY'}
  try{$brokerHeld=$broker.WaitOne(0)}catch [Threading.AbandonedMutexException]{$brokerHeld=$true}
  if(-not $brokerHeld){throw 'MAINTENANCE_COLD_BROKER_ACTIVE'}
  $manifest=Assert-MaintenanceColdWriterNative $Storage $spec.oldNative $plan.deviceId $OwnerSid
  if($manifest.stateDirectory -ine $StateDirectory -or (Get-MaintenanceColdValueHash $manifest.adminPublicKey) -cne $spec.adminPublicKeySha256){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
  $initiator=Read-MaintenanceColdWriterInitiator $StateDirectory $Storage $transaction $plan $PlanSha256 $manifest
  Assert-AdminControlActive $StateDirectory
  $context=$initiator.context
  $kernelArgs=@{OwnerSid=$OwnerSid;Storage=$Storage;StateDirectory=$StateDirectory;ContinuationPath=(Join-Path $transaction 'continue-native-upgrade.ps1');ContinuationSha256=$plan.operatorScripts.continuation.sha256;SystemPowerShellSha256=$plan.systemPowerShell.sha256;PlanSha256=$PlanSha256;GoSha256=$initiator.goSha256;ExpectedSessionId=[int]$plan.sessionId;RetiredBrokerProcess=$RetiredBrokerProcess;RetiredBrokerPid=[int]$context.retiredBrokerPid;RetiredBrokerStartTicks=[string]$context.retiredBrokerStartTicks}
  $beforeKernel=Write-MaintenanceColdBrokerExitWitness $StateDirectory $Storage $OwnerSid $transaction $plan $PlanSha256 $initiator $RetiredBrokerProcess
  $fenceIds=@($spec.members|Where-Object {$_.mode -ceq 'fenced_unclaimed'}|ForEach-Object {$_.id})
  $newFenceIds=@($fenceIds|Where-Object {$_ -cnotin @($spec.originalHistory.protectedIds)})
  $before=Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid) $newFenceIds
  $original=Get-MaintenanceColdOriginalProjection $before @() $plan.initiator.localId
  if((Get-MaintenanceColdValueHash $original) -cne (Get-MaintenanceColdValueHash $spec.originalHistory)){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
  Assert-MaintenanceColdMemberCoverage $original $spec.members $StateDirectory $Storage $OwnerSid $plan.deviceId $plan.initiator.localId
  $members=New-Object Collections.ArrayList;$unclaimed=New-Object 'Collections.Generic.List[string]';$prior=''
  foreach($expected in $spec.members){
   if(-not (Test-MaintenanceColdExact $expected @('id','mode','originalState','queueFiles','protectedFiles')) -or [string]$expected.id -cnotmatch '^[a-f0-9]{64}$' -or [StringComparer]::Ordinal.Compare($prior,[string]$expected.id) -ge 0 -or $expected.id -ceq $plan.initiator.localId -or $expected.mode -cnotin @('claimed_terminal','fenced_unclaimed')){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
   Assert-MaintenanceColdFileRows $expected.queueFiles;Assert-MaintenanceColdFileRows $expected.protectedFiles
   $actual=@($before.members|Where-Object {$_.id -ceq $expected.id})
   if($actual.Count -ne 1 -or (Get-MaintenanceColdValueHash $actual[0].queueFiles) -cne (Get-MaintenanceColdValueHash $expected.queueFiles) -or (Get-MaintenanceColdValueHash $actual[0].protectedFiles) -cne (Get-MaintenanceColdValueHash $expected.protectedFiles)){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
   foreach($file in @('request.json','dispatch.json','lease.json')){if(@($expected.queueFiles|Where-Object {$_.path -ceq $file}).Count -ne 1){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}}
   $localRequest=Read-MaintenanceJson (Join-Path $StateDirectory ('maintenance\'+$expected.id+'\request.json')) 131072
   Assert-MaintenanceColdLocalRequest $localRequest $expected.id $plan.deviceId
   $job=Join-Path $Storage ('runs\'+$expected.id)
   if($expected.mode -ceq 'fenced_unclaimed'){
  if($expected.originalState -cne 'absent' -or -not (Test-MaintenanceColdFrozenUnclaimedFiles $expected.protectedFiles) -or -not (Test-Path -LiteralPath $job)){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
    Assert-MaintenanceColdFenceDirectory $Storage $expected.id
    $unclaimed.Add([string]$expected.id)
   }else{
    if($expected.originalState -cnotin @('failed','cancelled','unknown')){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
    foreach($file in @('request.json','result.json')){if(@($expected.protectedFiles|Where-Object {$_.path -ceq $file}).Count -ne 1){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}}
    $localHash=@($expected.queueFiles|Where-Object {$_.path -ceq 'request.json'})[0].sha256
    $row=Read-CompletedMaintenanceLifetime $StateDirectory $Storage $OwnerSid ([pscustomobject]@{id=$expected.id;requestSha256=$localHash}) -OriginalOutcomeOnly
    if($row.state -cne $expected.originalState -or $row.completed -ne $false){throw 'MAINTENANCE_COLD_IDENTITY_CHANGED'}
    # An existing exact reference is checked against the immutable body below.
   }
   [void]$members.Add($expected);$prior=[string]$expected.id
  }
  $batchRoot=Join-Path $Storage ('lifetimes\'+$BatchId)
  $historyHash=Get-MaintenanceColdValueHash $before
  $body=[ordered]@{version=1;kind='maintenance-cold-lifetime-body-v1';batchId=$BatchId;ownerSid=$OwnerSid;deviceId=$plan.deviceId;adminPublicKeySha256=(Get-MaintenanceColdValueHash $manifest.adminPublicKey);stateDirectory=$StateDirectory;protectedRoot=$Storage;writerSha256=$spec.writerSha256;scannerSha256=$spec.scannerSha256;oldNative=$spec.oldNative;targetNative=$spec.targetNative;initiator=$initiator.binding;preKernelSha256=(Get-MaintenanceColdValueHash $beforeKernel);historySha256=$historyHash;members=@($members.ToArray())}
  $bodyPath=Join-Path $batchRoot 'body.json'
  if(Test-Path -LiteralPath $bodyPath){
   $saved=Read-MaintenanceColdProtected $bodyPath
   if(-not (Test-MaintenanceColdExact $saved.value @($body.Keys)) -or [string]$saved.value.preKernelSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Get-MaintenanceColdValueHash $saved.value) -cne $saved.sha256){throw 'MAINTENANCE_COLD_CANONICAL_CONFLICT'}
   $body.preKernelSha256=$saved.value.preKernelSha256
   if((Get-MaintenanceColdValueHash $body) -cne $saved.sha256){throw 'MAINTENANCE_COLD_CANONICAL_CONFLICT'}
  }
  Assert-AdminControlActive $StateDirectory
  $null=Get-MaintenanceColdKernelSnapshot @kernelArgs
  if((Get-MaintenanceColdValueHash (Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid) $newFenceIds)) -cne $historyHash){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
  $bodyBytes=ConvertTo-MaintenanceColdJsonBytes $body;$bodyHash=Get-MaintenanceBytesHash $bodyBytes
  if($bodyBytes.Length -gt 1048576){throw 'MAINTENANCE_COLD_BATCH_OVERSIZE'}
  $lifetimeRoot=Join-Path $Storage 'lifetimes'
  if(Test-Path -LiteralPath $lifetimeRoot){Assert-MaintenanceCanonicalPath $lifetimeRoot;if(-not (Test-AdministratorOwnedPath $lifetimeRoot)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}}else{New-MaintenanceProtectedDirectory -Path $lifetimeRoot -ReaderSid $OwnerSid}
  if(Test-Path -LiteralPath $batchRoot){
   Assert-MaintenanceCanonicalPath $batchRoot;if(-not (Test-AdministratorOwnedPath $batchRoot) -or -not (Get-Item -LiteralPath $batchRoot -Force).PSIsContainer){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
   foreach($file in @(Get-ChildItem -LiteralPath $batchRoot -Force)){if($file.PSIsContainer -or $file.Name -cnotmatch '^(body|committed)\.json$|^pending-[a-f0-9]{64}\.tmp$|^archived-[a-f0-9]{16}-[a-f0-9]{64}(?:-[1-3])?\.bin$'){throw 'MAINTENANCE_COLD_CANONICAL_CONFLICT'};Assert-MaintenanceCanonicalPath $file.FullName;if(-not (Test-AdministratorOwnedPath $file.FullName)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}}
  }else{New-MaintenanceProtectedDirectory -Path $batchRoot -ReaderSid $OwnerSid}
  Publish-MaintenanceColdBytes $bodyPath $bodyBytes $batchRoot $OwnerSid
  $references=New-Object Collections.ArrayList
  foreach($entry in $members){
   $job=Join-Path $Storage ('runs\'+$entry.id)
   if($entry.mode -ceq 'fenced_unclaimed'){Assert-MaintenanceColdFenceDirectory $Storage $entry.id}
   $ref=[ordered]@{version=1;kind='maintenance-cold-lifetime-ref-v1';batchId=$BatchId;batchBodySha256=$bodyHash;id=$entry.id;mode=$entry.mode;memberSha256=(Get-MaintenanceColdValueHash $entry)}
   $refBytes=ConvertTo-MaintenanceColdJsonBytes $ref
   Publish-MaintenanceColdBytes (Join-Path $job 'lifetime.json') $refBytes $batchRoot $OwnerSid
   [void]$references.Add([ordered]@{id=$entry.id;sha256=(Get-MaintenanceBytesHash $refBytes)})
  }
  $postKernel=Get-MaintenanceColdKernelSnapshot @kernelArgs
  $after=Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid
  foreach($id in $unclaimed){
   $job=Join-Path $Storage ('runs\'+$id)
   $children=@(Get-ChildItem -LiteralPath $job -Force)
   $expected=@($spec.members|Where-Object {$_.id -ceq $id})[0]
   $orphanCount=@($expected.protectedFiles).Count
   if($children.Count -ne (1+$orphanCount) -or @($children|Where-Object {$_.PSIsContainer -or $_.Name -cnotin @('lifetime.json','orphan-claim.json')}).Count -ne 0 -or
    @($children|Where-Object {$_.Name -ceq 'lifetime.json'}).Count -ne 1 -or @($children|Where-Object {$_.Name -ceq 'orphan-claim.json'}).Count -ne $orphanCount){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
   Assert-MaintenanceColdFenceDirectory $Storage $id
  }
  $postOriginal=Get-MaintenanceColdOriginalProjection $after $newFenceIds
  if((Get-MaintenanceColdValueHash $postOriginal) -cne $historyHash){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
  $null=Assert-MaintenanceColdWriterNative $Storage $spec.oldNative $plan.deviceId $OwnerSid
  $again=Read-MaintenanceColdWriterInitiator $StateDirectory $Storage $transaction $plan $PlanSha256 $manifest
  if((Get-MaintenanceColdValueHash $again.binding) -cne (Get-MaintenanceColdValueHash $initiator.binding)){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
  foreach($entry in $references){if((Read-MaintenanceColdProtected (Join-Path $Storage ('runs\'+$entry.id+'\lifetime.json')) 8192).sha256 -cne $entry.sha256){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}}
  if((Read-MaintenanceColdProtected $bodyPath).sha256 -cne $bodyHash){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
  Assert-AdminControlActive $StateDirectory
  $postKernel=Get-MaintenanceColdKernelSnapshot @kernelArgs
  if((Get-MaintenanceColdValueHash (Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid) $newFenceIds)) -cne $historyHash){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
  $seal=[ordered]@{version=1;kind='maintenance-cold-lifetime-seal-v1';batchId=$BatchId;state='COMMITTED';bodySha256=$bodyHash;memberReferences=@($references.ToArray());postKernelSha256=(Get-MaintenanceColdValueHash $postKernel);postHistorySha256=$historyHash;writerSha256=$spec.writerSha256}
  $sealPath=Join-Path $batchRoot 'committed.json'
  if(Test-Path -LiteralPath $sealPath){
   $savedSeal=Read-MaintenanceColdProtected $sealPath
   if(-not (Test-MaintenanceColdExact $savedSeal.value @($seal.Keys)) -or [string]$savedSeal.value.postKernelSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Get-MaintenanceColdValueHash $savedSeal.value) -cne $savedSeal.sha256){throw 'MAINTENANCE_COLD_CANONICAL_CONFLICT'}
   $seal.postKernelSha256=$savedSeal.value.postKernelSha256
  }
  Publish-MaintenanceColdBytes $sealPath (ConvertTo-MaintenanceColdJsonBytes $seal) $batchRoot $OwnerSid
  foreach($entry in $members){$null=Read-MaintenanceColdGraph $StateDirectory $Storage $OwnerSid $entry.id}
  $final=Get-MaintenanceColdHistoryInventory $StateDirectory $Storage $OwnerSid
  if((Get-MaintenanceColdValueHash (Get-MaintenanceColdOriginalProjection $final $newFenceIds)) -cne $historyHash){throw 'MAINTENANCE_COLD_HISTORY_CHANGED'}
  $null=Get-MaintenanceColdKernelSnapshot @kernelArgs
  return [ordered]@{version=1;kind='maintenance-cold-lifetime-publication-v1';batchId=$BatchId;bodySha256=$bodyHash;sealSha256=(Read-MaintenanceColdProtected $sealPath).sha256;memberCount=$members.Count;unclaimedFenceCount=$unclaimed.Count;originalOutcomesRewritten=$false;originalHistoryPreserved=$true}
 }catch{
  $failureRecord=$_;$code=$failureRecord.Exception.Message
  if($code -cmatch '^(MAINTENANCE|OWNER_CONTROL|ADMIN)_[A-Z0-9_]{1,95}$'){throw $code}
  # Preserve a bounded, owner-readable clue for an unexpected PowerShell/.NET
  # failure. Never publish its message or turn this diagnostic into a recovery
  # receipt; the caller still gets the same fail-closed outcome.
  try{
   if(Test-Path -LiteralPath $transaction){
    $diagnosticPath=Join-Path $transaction 'writer-failure.json'
    if(-not (Test-Path -LiteralPath $diagnosticPath) -and (Test-AdministratorOwnedPath $transaction)){
     $type=[string]$failureRecord.Exception.GetType().FullName
     if($type.Length -gt 128){$type=$type.Substring(0,128)}
     $diagnostic=[ordered]@{version=1;kind='maintenance-cold-writer-failure-v1';batchId=$BatchId;
      planSha256=$PlanSha256;exceptionType=$type;scriptLine=[int]$failureRecord.InvocationInfo.ScriptLineNumber;
      messageSha256=(Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$code)))}
     Write-MaintenanceProtectedJson -Path $diagnosticPath -Value $diagnostic -ReaderSid $OwnerSid
    }
   }
  }catch{}
  throw 'MAINTENANCE_COLD_PUBLICATION_UNCONFIRMED'
 }finally{if($brokerHeld){$broker.ReleaseMutex()};$broker.Dispose();if($effectHeld){$effect.ReleaseMutex()};$effect.Dispose()}
}
