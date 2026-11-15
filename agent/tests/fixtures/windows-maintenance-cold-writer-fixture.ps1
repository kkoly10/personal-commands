param([string]$WriterSource,[string]$LifetimeSource,[string]$ReadinessSource,[string]$FixtureRoot,[string]$Scenario='success')
$ErrorActionPreference='Stop';Set-StrictMode -Version 2
. $ReadinessSource
$script:testRoot=$FixtureRoot;$script:kernelCalls=0;$script:writes=New-Object Collections.ArrayList
$sid='S-1-5-21-1-2-3-1002';$batch='a7cb74c7-c899-4c86-92cd-26734ba7c958';$device='168acccf-016e-492c-8543-26b8b33c7049'
$storage=Join-Path $FixtureRoot 'protected';$state=Join-Path $FixtureRoot 'state';$transaction=Join-Path $storage ('operator-handoffs\'+$batch);$platform=Join-Path $transaction 'payload\src\platform'
[void][IO.Directory]::CreateDirectory($platform);[void][IO.Directory]::CreateDirectory((Join-Path $transaction 'payload\bin\windows'));[void][IO.Directory]::CreateDirectory((Join-Path $storage 'runs'));[void][IO.Directory]::CreateDirectory((Join-Path $state 'maintenance'))
$writer=Join-Path $platform 'windows-maintenance-cold-writer.ps1';$reader=Join-Path $platform 'windows-maintenance-lifetime.ps1';$scanner=Join-Path $platform 'windows-maintenance-cold-kernel.ps1'
[IO.File]::Copy($WriterSource,$writer);[IO.File]::Copy($LifetimeSource,$reader)
# This FILE is an explicit OS-backend fixture, not production kernel proof.
# The actual writer control flow and real file publication remain unchanged.
[IO.File]::WriteAllText($scanner,@'
function Get-MaintenanceColdKernelSnapshot {
 $script:kernelCalls++
 if($script:fixtureScenario -ceq 'kernel-refusal'){throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
 if($script:fixtureScenario -ceq 'raw-kernel-error'){throw [InvalidOperationException]::new('SENSITIVE_TEST_TOKEN')}
 if($script:fixtureScenario -ceq 'post-kernel-refusal' -and $script:kernelCalls -ge 3){throw 'MAINTENANCE_COLD_ACTOR_PRESENT'}
 return [ordered]@{version=1;kind='TEST_INJECTED_KERNEL_NOT_NATIVE_PROOF';call=$script:kernelCalls;retiredBroker=@{observationBasis='retained_handle_exit'}}
}
'@)
. $reader;. (Join-Path (Split-Path $WriterSource -Parent) 'windows-maintenance-cold-kernel.ps1');. $writer
$script:fixtureScenario=$Scenario
$script:fixtureMutexPrefix='Local\PCColdWriterFixture-'+[Guid]::NewGuid().ToString('N')+'-'
function New-Object {
 param([string]$TypeName,[object[]]$ArgumentList)
 if($TypeName -ceq 'Threading.Mutex'){
  # Never contend with an installed broker/effect mutex during disposable QA.
  $suffix=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$ArgumentList[1]))
  return [Threading.Mutex]::new([bool]$ArgumentList[0],($script:fixtureMutexPrefix+$suffix))
 }
 return Microsoft.PowerShell.Utility\New-Object @PSBoundParameters
}
function Test-AdministratorOwnedPath([string]$Path){return [IO.Path]::GetFullPath($Path).StartsWith($script:testRoot,[StringComparison]::OrdinalIgnoreCase)}
function New-MaintenanceProtectedDirectory([string]$Path,[string]$ReaderSid){if(Test-Path -LiteralPath $Path){throw 'TEST_DIRECTORY_EXISTS'};[void][IO.Directory]::CreateDirectory($Path)}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid){
 $handle=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$handle.Write($Bytes,0,$Bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
 [void]$script:writes.Add($Path)

}
function Move-MaintenanceColdPublication([string]$Temporary,[string]$Destination){
 [IO.File]::Move($Temporary,$Destination);[void]$script:writes.Add($Destination)
 if($script:fixtureScenario -cin @('lost-ref-ack','recover-first-ref') -and $Destination.EndsWith('\lifetime.json')){throw 'TEST_WRITE_ACK_LOST'}
 if($script:fixtureScenario -ceq 'recover-body-ack' -and $Destination.EndsWith('\body.json')){throw 'TEST_WRITE_ACK_LOST'}
 if($script:fixtureScenario -ceq 'recover-seal-ack' -and $Destination.EndsWith('\committed.json')){throw 'TEST_WRITE_ACK_LOST'}
 if($script:fixtureScenario -ceq 'mutate-original-after-ref' -and $Destination.EndsWith('\lifetime.json')){[IO.File]::AppendAllText((Join-Path $script:fixtureState ('maintenance\'+('a'*64)+'\lease.json')),' ')}
}
function Get-MaintenanceColdWriterIdentity {return [ordered]@{ownerSid=$script:fixtureSid;protectedRoot=$script:fixtureStorage;profile=$script:testRoot;hostname='FIXTURE';sessionId=1}}
function Get-MaintenanceColdNativeIdentity {return @{ownerSid=$script:fixtureSid;protectedRoot=$script:fixtureStorage}}
function Assert-MaintenanceColdWriterNative {return $script:fixtureManifest}
function Assert-MaintenanceColdContext {}
function Assert-AdminControlActive {if($script:fixtureScenario -ceq 'owner-control'){throw 'OWNER_CONTROL_STOPPED'}}
function Read-CompletedMaintenanceLifetime($State,$Storage,$Owner,$Binding,[switch]$OriginalOutcomeOnly){if(-not $OriginalOutcomeOnly -and $Binding.id -ceq ('a'*64) -and (Test-Path -LiteralPath (Join-Path $Storage ('runs\'+$Binding.id+'\lifetime.json')))){throw 'TEST_INCOMPLETE_GRAPH_RECURSION'};$completed=$Binding.id -ceq ('c'*64);$state=if($completed){'completed'}elseif($Binding.id -ceq ('b'*64)){'absent'}else{'unknown'};return @{state=$state;completed=$completed;executionEnded=$completed}}
function Read-MaintenanceColdWriterInitiator {return $script:fixtureInitiator}
$script:fixtureSid=$sid;$script:fixtureStorage=$storage;$script:fixtureState=$state
$script:fixtureSources=@{writer=(Get-FileHash -LiteralPath $writer -Algorithm SHA256).Hash.ToLowerInvariant();scanner=(Get-FileHash -LiteralPath $scanner -Algorithm SHA256).Hash.ToLowerInvariant()}
function Get-MaintenanceColdSources {return $script:fixtureSources}
function WriteJson([string]$Path,$Value){[IO.File]::WriteAllBytes($Path,(ConvertTo-MaintenanceColdJsonBytes $Value))}
$a='a'*64;$b='b'*64;$c='c'*64
foreach($id in @($a,$b)){
 $q=Join-Path $state ('maintenance\'+$id);[void][IO.Directory]::CreateDirectory($q)
 WriteJson (Join-Path $q 'request.json') @{version=1;id=$id;ownerHash=('f'*64);createdAt='2099-01-01T00:00:00Z';deadline=1;parentPid=2;parentStartTicks='639289495648607598';executorBasis='existing_enrolled_executor';leaseRequired=$true;helperSha256=('e'*64);stopPaths=@();plan='probe';fingerprint=('d'*64)};WriteJson (Join-Path $q 'dispatch.json') @{id=$id;version=2};WriteJson (Join-Path $q 'lease.json') @{id=$id;expiresAt=10}
}
$job=Join-Path $storage ('runs\'+$a);[void][IO.Directory]::CreateDirectory($job)
WriteJson (Join-Path $job 'request.json') @{id=$a;originalRequest=$true};WriteJson (Join-Path $job 'result.json') @{id=$a;state='unknown';originalOutcome=$true}
if($Scenario -ceq 'orphan-preserved'){
 $orphanJob=Join-Path $storage ('runs\'+$b);[void][IO.Directory]::CreateDirectory($orphanJob)
 WriteJson (Join-Path $orphanJob 'orphan-claim.json') @{version=1;id=$b;state='reconciliation_required';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt='2026-11-15T04:59:13.007Z'}
 $script:orphanBefore=(Get-FileHash -LiteralPath (Join-Path $orphanJob 'orphan-claim.json') -Algorithm SHA256).Hash
}
$history=Get-MaintenanceColdHistoryInventory $state $storage $sid
$memberA=@($history.members|Where-Object {$_.id -ceq $a})[0];$memberB=@($history.members|Where-Object {$_.id -ceq $b})[0]
$members=@([pscustomobject][ordered]@{id=$a;mode='claimed_terminal';originalState='unknown';queueFiles=$memberA.queueFiles;protectedFiles=$memberA.protectedFiles},[pscustomobject][ordered]@{id=$b;mode='fenced_unclaimed';originalState='absent';queueFiles=$memberB.queueFiles;protectedFiles=$memberB.protectedFiles})
# Initiating job is explicit and separate from the original finite histories.
$q=Join-Path $state ('maintenance\'+$c);[void][IO.Directory]::CreateDirectory($q);WriteJson (Join-Path $q 'request.json') @{id=$c}
$j=Join-Path $storage ('runs\'+$c);[void][IO.Directory]::CreateDirectory($j);WriteJson (Join-Path $j 'request.json') @{version=2;id=$c;tool='system.admin.exec';resultOwnerSid=$sid;authorityRoot=$q;cloudFingerprint=('f'*64);cloudRequestId=$batch};WriteJson (Join-Path $j 'result.json') @{version=2;id=$c;state='completed';exitCode=0;fingerprint=('f'*64);cloudRequestId=$batch;elevatedObserved=$true;payloadBytesVerified=$true}
WriteJson (Join-Path $transaction 'arm-prepared.json') @{context='fixture'}
$script:fixtureInitiator=[ordered]@{binding=[ordered]@{id=$c;requestSha256=(Get-FileHash -LiteralPath (Join-Path $q 'request.json') -Algorithm SHA256).Hash.ToLowerInvariant();resultSha256=(Get-FileHash -LiteralPath (Join-Path $j 'result.json') -Algorithm SHA256).Hash.ToLowerInvariant();contextSha256=(Get-FileHash -LiteralPath (Join-Path $transaction 'arm-prepared.json') -Algorithm SHA256).Hash.ToLowerInvariant()};context=@{retiredBrokerPid=200;retiredBrokerStartTicks='639289495648607598'};goSha256=('e'*64)}
$names=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
$hashes=[ordered]@{}
foreach($name in $names){$p=Join-Path $platform $name;[IO.File]::WriteAllText($p,('TEST PAYLOAD '+$name));$hashes[$name]=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant()}
$hostFile=Join-Path $transaction 'payload\bin\windows\ProcessHost.exe';[IO.File]::WriteAllText($hostFile,'TEST DATA NOT EXECUTED');$hostHash=(Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant()
$target=[pscustomobject][ordered]@{brokerSha256=$hashes['windows-maintenance-broker.ps1'];processHostSha256=$hostHash;payloadHashes=[pscustomobject]$hashes}
$old=ConvertFrom-Json -InputObject (ConvertTo-Json -InputObject $target -Depth 20 -Compress);$old.brokerSha256='f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8';$old.payloadHashes.'windows-maintenance-broker.ps1'=$old.brokerSha256
$script:fixtureManifest=@{adminPublicKey=@{kty='RSA';alg='RS256';n='TEST_PUBLIC';e='AQAB'};stateDirectory=$state}
$plan=[pscustomobject][ordered]@{stateDirectory=$state;nativeRecovery=[pscustomobject]@{version=1;mode='same-consumed-pre-updater-transaction';maximumAttempts=3;expiresAt=([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+1200000)};status='FROZEN_REVIEWED';nonce=$batch;deviceId=$device;ownerSid=$sid;hostname='FIXTURE';sessionId=1;protectedRoot=$storage;protectedTransactionRoot=$transaction;initiator=[pscustomobject]@{localId=$c};operatorScripts=[pscustomobject]@{continuation=[pscustomobject]@{sha256=('c'*64)}};systemPowerShell=[pscustomobject]@{sha256=('d'*64)};coldLifetime=[pscustomobject][ordered]@{batchId=$batch;writerSha256=$script:fixtureSources.writer;scannerSha256=$script:fixtureSources.scanner;readerSha256=(Get-FileHash -LiteralPath $reader -Algorithm SHA256).Hash.ToLowerInvariant();adminPublicKeySha256=(Get-MaintenanceColdValueHash $script:fixtureManifest.adminPublicKey);oldNative=$old;targetNative=$target;originalHistory=$history;members=$members}}
$planPath=Join-Path $transaction 'plan.json';WriteJson $planPath $plan;$planSha=(Get-FileHash -LiteralPath $planPath -Algorithm SHA256).Hash.ToLowerInvariant()
$go=[ordered]@{action='update-existing-native-broker-once';nonce=$batch;planSha256=$planSha;expiresAt=([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+60000);recoveryUntil=$plan.nativeRecovery.expiresAt;maximumRecoveryAttempts=3}
WriteJson (Join-Path $transaction 'native-go.json') $go
$script:fixtureInitiator.goSha256=(Get-FileHash -LiteralPath (Join-Path $transaction 'native-go.json') -Algorithm SHA256).Hash.ToLowerInvariant()
WriteJson (Join-Path $transaction 'consume.json') @{nonce=$batch;planSha256=$planSha;goSha256=$script:fixtureInitiator.goSha256;initiatorResultSha256=$script:fixtureInitiator.binding.resultSha256}
$initialScenario=$script:fixtureScenario;$script:fixtureScenario='setup'
Initialize-MaintenanceColdReplayBarriers $state $storage $sid $batch $planPath $planSha
$script:writes.Clear()
$script:fixtureScenario=$initialScenario
if($Scenario -ceq 'recover-partial-body'){
 $batchRoot=Join-Path $storage ('lifetimes\'+$batch);[void][IO.Directory]::CreateDirectory($batchRoot)
 $destination=Join-Path $batchRoot 'body.json';$tempName=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($destination));[IO.File]::WriteAllText((Join-Path $batchRoot ('pending-'+$tempName+'.tmp')),'torn original body temporary')
}
if($Scenario -ceq 'claim-after-fence'){WriteJson (Join-Path $storage ('runs\'+$b+'\request.json')) @{actualClaim=$true}}
$beforeResult=[IO.File]::ReadAllBytes((Join-Path $job 'result.json'));$beforeRequest=[IO.File]::ReadAllBytes((Join-Path $job 'request.json'))
$outcome=$null;$failure=$null;$failureStack=$null
try{$outcome=Write-MaintenanceColdLifetimeBatch -StateDirectory $state -Storage $storage -OwnerSid $sid -BatchId $batch -PlanPath $planPath -PlanSha256 $planSha -RetiredBrokerProcess ([Diagnostics.Process]::GetCurrentProcess())}catch{$failure=$_.Exception.Message;$failureStack=$_.ScriptStackTrace}
$seal=Join-Path $storage ('lifetimes\'+$batch+'\committed.json')
if($Scenario -cin @('recover-first-ref','recover-body-ack','recover-seal-ack')){
 if($null -eq $failure){throw 'FAULT_NOT_REACHED'}
 $bodyBefore=(Get-FileHash -LiteralPath (Join-Path (Split-Path $seal -Parent) 'body.json') -Algorithm SHA256).Hash
 $sealBefore=if(Test-Path -LiteralPath $seal){(Get-FileHash -LiteralPath $seal -Algorithm SHA256).Hash}else{''}
 $script:fixtureScenario='success';$script:kernelCalls=0
 $outcome=Write-MaintenanceColdLifetimeBatch -StateDirectory $state -Storage $storage -OwnerSid $sid -BatchId $batch -PlanPath $planPath -PlanSha256 $planSha
 if((Get-FileHash -LiteralPath (Join-Path (Split-Path $seal -Parent) 'body.json') -Algorithm SHA256).Hash -cne $bodyBefore -or ($sealBefore -cne '' -and (Get-FileHash -LiteralPath $seal -Algorithm SHA256).Hash -cne $sealBefore)){throw 'RECOVERY_REWROTE_CANONICAL'}
 $failure=$null
}
if($Scenario -ceq 'canonical-conflict'){
 if($null -ne $failure){throw $failure}
 $bodyPath=Join-Path (Split-Path $seal -Parent) 'body.json';[IO.File]::AppendAllText($bodyPath,' ');$conflictBefore=[IO.File]::ReadAllBytes($bodyPath)
 try{$null=Write-MaintenanceColdLifetimeBatch -StateDirectory $state -Storage $storage -OwnerSid $sid -BatchId $batch -PlanPath $planPath -PlanSha256 $planSha;throw 'CONFLICT_ACCEPTED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_COLD_CANONICAL_CONFLICT'){throw};$failure=$_.Exception.Message}
 if([Convert]::ToBase64String([IO.File]::ReadAllBytes($bodyPath)) -cne [Convert]::ToBase64String($conflictBefore)){throw 'CONFLICT_BYTES_CHANGED'}
}
if($Scenario -cin @('success','orphan-preserved','recover-first-ref','recover-body-ack','recover-seal-ack','recover-partial-body')){
 if($null -ne $failure){throw ($failure+' '+$failureStack)}
 if(-not (Test-Path -LiteralPath $seal) -or $outcome.memberCount -ne 2 -or $outcome.unclaimedFenceCount -ne 1){throw 'FIXTURE_PUBLICATION_FAILED'}
 $last=[string]$script:writes[$script:writes.Count-1];if($last -cne $seal -and $Scenario -cne 'recover-seal-ack'){throw 'SEAL_NOT_LAST'}
 if($Scenario -ceq 'recover-partial-body' -and @(Get-ChildItem -LiteralPath (Split-Path $seal -Parent) -Filter 'archived-*.bin').Count -ne 1){throw 'TORN_BYTES_NOT_ARCHIVED'}
 Reset-MaintenanceColdReadCache;$graph=Read-MaintenanceColdGraph $state $storage $sid $a;if($graph.member.originalState -cne 'unknown'){throw 'OUTCOME_RECLASSIFIED'}
 $fence=Read-MaintenanceColdGraph $state $storage $sid $b;if($fence.member.originalState -cne 'absent' -or (Test-Path -LiteralPath (Join-Path $storage ('runs\'+$b+'\request.json'))) -or (Test-Path -LiteralPath (Join-Path $storage ('runs\'+$b+'\result.json')))){throw 'FAKE_CLAIM_OR_RESULT'}
 if($Scenario -ceq 'orphan-preserved'){
  $orphanPath=Join-Path $storage ('runs\'+$b+'\orphan-claim.json')
  if((Get-FileHash -LiteralPath $orphanPath -Algorithm SHA256).Hash -cne $script:orphanBefore -or $fence.member.protectedFiles.Count -ne 1 -or $fence.member.protectedFiles[0].path -cne 'orphan-claim.json'){throw 'ORPHAN_NOT_FROZEN_AND_PRESERVED'}
 }
 $originalBody=(Get-FileHash -LiteralPath (Join-Path (Split-Path $seal -Parent) 'body.json') -Algorithm SHA256).Hash
 $null=Write-MaintenanceColdLifetimeBatch -StateDirectory $state -Storage $storage -OwnerSid $sid -BatchId $batch -PlanPath $planPath -PlanSha256 $planSha
 if((Get-FileHash -LiteralPath (Join-Path (Split-Path $seal -Parent) 'body.json') -Algorithm SHA256).Hash -cne $originalBody){throw 'IMMUTABLE_BODY_CHANGED'}
 if([Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $job 'result.json'))) -cne [Convert]::ToBase64String($beforeResult) -or [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $job 'request.json'))) -cne [Convert]::ToBase64String($beforeRequest)){throw 'ORIGINAL_BYTES_CHANGED'}
 if($Scenario -ceq 'orphan-preserved'){
  $orphanPath=Join-Path $storage ('runs\'+$b+'\orphan-claim.json')
  $changed=Get-Content -LiteralPath $orphanPath -Raw|ConvertFrom-Json;$changed.observedAt='2026-11-15T04:59:13.018Z';WriteJson $orphanPath $changed
  Reset-MaintenanceColdReadCache
  try{$null=Read-MaintenanceColdGraph $state $storage $sid $b;throw 'MUTATED_ORPHAN_ACCEPTED'}catch{if($_.Exception.Message -ceq 'MUTATED_ORPHAN_ACCEPTED'){throw}}
 }
}elseif($Scenario -cne 'canonical-conflict'){
 if($null -eq $failure -or (Test-Path -LiteralPath $seal)){throw 'REFUSAL_MISSING_OR_SEAL_PUBLISHED'}
 $wanted=@{'kernel-refusal'='MAINTENANCE_COLD_ACTOR_OPAQUE';'raw-kernel-error'='MAINTENANCE_COLD_PUBLICATION_UNCONFIRMED';'post-kernel-refusal'='MAINTENANCE_COLD_ACTOR_PRESENT';'lost-ref-ack'='MAINTENANCE_COLD_PUBLICATION_UNCONFIRMED';'mutate-original-after-ref'='MAINTENANCE_COLD_HISTORY_CHANGED';'owner-control'='OWNER_CONTROL_STOPPED';'claim-after-fence'='MAINTENANCE_COLD_HISTORY_CHANGED'}
 if($failure -cne $wanted[$Scenario]){throw ('WRONG_REFUSAL '+$failure+' '+$failureStack)}
 if($Scenario -ceq 'raw-kernel-error'){
  $diagnosticPath=Join-Path $transaction 'writer-failure.json'
  if(-not (Test-Path -LiteralPath $diagnosticPath)){throw 'MISSING_PRIVATE_DIAGNOSTIC'}
  $diagnostic=Get-Content -LiteralPath $diagnosticPath -Raw|ConvertFrom-Json
  if($diagnostic.kind -cne 'maintenance-cold-writer-failure-v1' -or $diagnostic.batchId -cne $batch -or
   $diagnostic.planSha256 -cne $planSha -or $diagnostic.exceptionType -notmatch 'InvalidOperationException' -or
   [string]$diagnostic.messageSha256 -cnotmatch '^[a-f0-9]{64}$' -or
   (Get-Content -LiteralPath $diagnosticPath -Raw).Contains('SENSITIVE_TEST_TOKEN')){throw 'PRIVATE_DIAGNOSTIC_INVALID'}
 }
 if($Scenario -cin @('kernel-refusal','owner-control') -and $script:writes.Count -ne 0){throw 'PREFLIGHT_REFUSAL_WROTE_PROTOCOL'}
 if($Scenario -ceq 'lost-ref-ack' -and -not (Test-Path -LiteralPath (Join-Path $job 'lifetime.json'))){throw 'LOST_ACK_NOT_PRESERVED'}
 if(Test-Path -LiteralPath (Join-Path $job 'lifetime.json')){Reset-MaintenanceColdReadCache;try{$null=Read-MaintenanceColdGraph $state $storage $sid $a;throw 'PARTIAL_GRAPH_ACCEPTED'}catch{if($_.Exception.Message -ceq 'PARTIAL_GRAPH_ACCEPTED'){throw}}}
}
@{scenario=$Scenario;committed=(Test-Path -LiteralPath $seal);failure=$failure;originalResultRetained=([Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $job 'result.json'))) -ceq [Convert]::ToBase64String($beforeResult));originalRequestRetained=([Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $job 'request.json'))) -ceq [Convert]::ToBase64String($beforeRequest));nativeHighBoundaryQualified=$false;realFilesystemAndExclusiveWrites=$true;kernelBackendInjected=$true;targetContacted=$false}|ConvertTo-Json -Compress
