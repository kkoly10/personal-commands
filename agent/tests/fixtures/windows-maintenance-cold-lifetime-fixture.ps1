param([string]$LifetimeSource,[string]$ReadinessSource,[string]$BrokerSource,[string]$FixtureRoot)
$ErrorActionPreference='Stop'
foreach($source in @($ReadinessSource,$LifetimeSource)){
 $tokens=$null;$parseErrors=$null;$ast=[Management.Automation.Language.Parser]::ParseFile($source,[ref]$tokens,[ref]$parseErrors)
 if($parseErrors.Count){throw 'SOURCE_PARSE_FAILED'}
 foreach($function in $ast.FindAll({param($node)$node -is [Management.Automation.Language.FunctionDefinitionAst]},$true)){Invoke-Expression $function.Extent.Text}
}
$brokerAst=[Management.Automation.Language.Parser]::ParseFile($BrokerSource,[ref]$tokens,[ref]$parseErrors)
foreach($name in @('Publish-OrphanReceipt','Reconcile-OrphanJobs','Test-UnresolvedDriverEffect')){
 $function=$brokerAst.Find({param($node)$node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name},$true);Invoke-Expression $function.Extent.Text
}
# Explicit synthetic trust seams: no enrolled state, native process, task,
# elevation, real administrator storage, lease or effect is accessed.
$state=Join-Path $FixtureRoot 'state';$storage=Join-Path $FixtureRoot 'protected';$InstallRoot=$storage;$owner='S-1-5-21-fixture';$id='a'*64;$initiatorId='9'*64
$script:denied=$false;$script:reparse=$false;$script:wrongOwner=$false
function Assert-MaintenanceCanonicalPath([string]$Path){
 if($script:reparse){throw 'FIXTURE_REPARSE'}
 if([IO.Path]::GetFullPath($Path) -ine [IO.Path]::GetFullPath($FixtureRoot) -and -not [IO.Path]::GetFullPath($Path).StartsWith([IO.Path]::GetFullPath($FixtureRoot).TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'FIXTURE_ESCAPE'}
}
function Test-AdministratorOwnedPath([string]$Path){return -not $script:denied}
function Get-MaintenanceColdNativeIdentity {return @{ownerSid=$(if($script:wrongOwner){'other'}else{$owner});protectedRoot=$storage}}
function Get-MaintenanceColdSources {return @{writer=('1'*64);scanner=('2'*64)}}
function Save([string]$Path,$Value){[IO.File]::WriteAllBytes($Path,(ConvertTo-MaintenanceColdJsonBytes $Value))}
function Load([string]$Path){return Read-MaintenanceJson $Path 1048576}
function Write-MaintenanceProtectedJson([string]$Path,$Value,[string]$ReaderSid,[switch]$Replace){Save $Path $Value;$script:orphanWrites++}
function Reset([int]$Version=2,[string]$Status='unknown',[string]$Plan='probe',[switch]$Unclaimed){
 $script:denied=$false;$script:reparse=$false;$script:wrongOwner=$false;$script:orphanWrites=0;Reset-MaintenanceColdReadCache
 foreach($path in @($state,$storage)){
  if(-not [IO.Path]::GetFullPath($path).StartsWith([IO.Path]::GetFullPath($FixtureRoot).TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'FIXTURE_DELETE_ESCAPE'}
  if(Test-Path -LiteralPath $path){Remove-Item -LiteralPath $path -Recurse -Force}
 }
 $null=New-Item -ItemType Directory -Path (Join-Path $state ('maintenance\'+$id)),(Join-Path $storage 'runs'),(Join-Path $storage 'src\platform'),(Join-Path $storage 'bin\windows'),(Join-Path $storage 'lifetimes') -Force
 $script:queue=Join-Path $state ('maintenance\'+$id);$script:job=Join-Path $storage ('runs\'+$id);$script:jobs=Join-Path $storage 'runs'
 $local=[ordered]@{version=$Version;id=$id;ownerHash=('c'*64);executorBasis='existing_enrolled_executor';createdAt='2026-10-29T00:00:00.000Z';deadline=[long]1793232300000;parentPid=12372;parentStartTicks='639288451792773406';leaseRequired=$true;helperSha256='41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c';stopPaths=@()}
 if($Version -eq 2){$local.tool='system.admin.exec';$local.cloudRequestId='bcb00672-1a8b-4b6a-845a-034bacda1d97';$local.cloudFingerprint='d'*64;$local.deviceId='168acccf-016e-492c-8543-26b8b33c7049';$local.principal='e'*64;$local.adminTicket='payload.signature';$local.adminArgsCanonical='{"privateArguments":"must never emit"}';$local.dispatchDeadline=[long]1793232200000}else{$local.plan=$Plan;$local.fingerprint='d'*64}
 Save (Join-Path $queue 'request.json') $local;Save (Join-Path $queue 'dispatch.json') @{version=$Version;id=$id;createdAt='2026-10-29T00:00:01.000Z'};Save (Join-Path $queue 'lease.json') @{version=1;id=$id;expiresAt=[long]1793232005000}
 $script:binding=[pscustomobject]@{id=$id;requestSha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $queue 'request.json') 131072))}
 if(-not $Unclaimed){
  $null=New-Item -ItemType Directory -Path $job
  $request=Load (Join-Path $queue 'request.json');$request|Add-Member resultOwnerSid $owner;$request|Add-Member authorityRoot $queue;$request|Add-Member brokerPid 3080;$request|Add-Member brokerStartTicks '639288451713587477';$request|Add-Member processHostSha256 'ae5112ea767094ab89ce95374db90d11179f58a160c8f859747cb8c4f5a4185d'
  $result=[ordered]@{version=$Version;id=$id;state=$Status;reasonCode='ORIGINAL_UNCERTAIN_OUTCOME';elevatedObserved=$true;updatedAt='2026-10-29T00:03:00.0000000Z';requestedOutcomeVerified=$false}
  if($Version -eq 2){$request.adminTicket=$null;$request|Add-Member ticketSha256 (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes('payload.signature')));$result.cloudRequestId=$local.cloudRequestId;$result.fingerprint=$local.cloudFingerprint;$result.completionScope='ADMIN_PROCESS_EXIT';$result.exitCode=$null}else{$result.plan=$Plan;$result.fingerprint=$local.fingerprint;$result.steps=@()}
  Save (Join-Path $job 'request.json') $request;Save (Join-Path $job 'result.json') $result
 }
 $hashes=[ordered]@{}
 foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')){
  $file=Join-Path $storage ('src\platform\'+$name);if($name -ceq 'windows-maintenance-broker.ps1'){Copy-Item -LiteralPath $BrokerSource -Destination $file}else{[IO.File]::WriteAllText($file,('#owned-fixture-'+$name))};$hashes[$name]=Get-MaintenanceBytesHash (Read-MaintenanceBytes $file 262144)
 }
 [IO.File]::WriteAllText((Join-Path $storage 'bin\windows\ProcessHost.exe'),'inert fixture bytes; never executed')
 $script:key=[ordered]@{kty='RSA';alg='RS256';n=('a'*512);e='AQAB'}
 Save (Join-Path $storage 'broker-manifest.json') @{version=2;ownerSid=$owner;stateDirectory=$state;hashes=$hashes;processHostSha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $storage 'bin\windows\ProcessHost.exe')));processHostContractVersion=2;processHostWorkingDirectory=$true;createdAt='2026-10-29T00:00:00.000Z';adminTicketVersion=1;adminDeviceId='168acccf-016e-492c-8543-26b8b33c7049';adminPublicKey=$key}
 $script:targetNative=[ordered]@{brokerSha256=$hashes.'windows-maintenance-broker.ps1';processHostSha256=(Load (Join-Path $storage 'broker-manifest.json')).processHostSha256;payloadHashes=$hashes}
 $script:oldNative=Load (Join-Path $storage 'broker-manifest.json');$oldHashes=$hashes|ConvertTo-Json -Compress|ConvertFrom-Json;$oldHashes.'windows-maintenance-broker.ps1'='f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8';$script:oldNative=[ordered]@{brokerSha256=$oldHashes.'windows-maintenance-broker.ps1';processHostSha256=$targetNative.processHostSha256;payloadHashes=$oldHashes}
 $initiatorQueue=Join-Path $state ('maintenance\'+$initiatorId);$initiatorJob=Join-Path $storage ('runs\'+$initiatorId);$null=New-Item -ItemType Directory -Path $initiatorQueue,$initiatorJob
 Save (Join-Path $initiatorQueue 'request.json') @{version=2;id=$initiatorId}
 Save (Join-Path $initiatorJob 'request.json') @{version=2;id=$initiatorId;tool='system.admin.exec';resultOwnerSid=$owner;authorityRoot=$initiatorQueue;cloudFingerprint=('f'*64);cloudRequestId='2493af97-6c3e-4769-8c74-688abf3b99e3'}
 Save (Join-Path $initiatorJob 'result.json') @{version=2;id=$initiatorId;state='completed';fingerprint=('f'*64);cloudRequestId='2493af97-6c3e-4769-8c74-688abf3b99e3';elevatedObserved=$true;payloadBytesVerified=$true;exitCode=0}
 $script:initiator=@{id=$initiatorId;requestSha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $initiatorQueue 'request.json')));resultSha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $initiatorJob 'result.json')));contextSha256=('3'*64)}
 $script:unclaimed=[bool]$Unclaimed;$script:originalState=$Status
}
function Commit([switch]$WithoutSeal){
 $batchId='6f804acb-25e8-4ff4-9415-53640b215fbf';$script:batch=Join-Path $storage ('lifetimes\'+$batchId);$null=New-Item -ItemType Directory -Path $batch -Force
 $files=if($script:unclaimed){if(Test-Path -LiteralPath $job){Get-MaintenanceColdSnapshotFiles $job $true}else{@()}}else{Get-MaintenanceColdSnapshotFiles $job $true}
 $member=[ordered]@{id=$id;mode=$(if($script:unclaimed){'fenced_unclaimed'}else{'claimed_terminal'});originalState=$(if($script:unclaimed){'absent'}else{$script:originalState});queueFiles=(Get-MaintenanceColdSnapshotFiles $queue $false);protectedFiles=@($files)}
 $body=[ordered]@{version=1;kind='maintenance-cold-lifetime-body-v1';batchId=$batchId;ownerSid=$owner;deviceId='168acccf-016e-492c-8543-26b8b33c7049';adminPublicKeySha256=(Get-MaintenanceColdValueHash $key);stateDirectory=$state;protectedRoot=$storage;writerSha256=('1'*64);scannerSha256=('2'*64);oldNative=$oldNative;targetNative=$targetNative;initiator=$initiator;preKernelSha256=('4'*64);historySha256=('5'*64);members=@($member)}
 Save (Join-Path $batch 'body.json') $body
 if(-not (Test-Path -LiteralPath $job)){$null=New-Item -ItemType Directory -Path $job}
 $ref=[ordered]@{version=1;kind='maintenance-cold-lifetime-ref-v1';batchId=$batchId;batchBodySha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $batch 'body.json') 1048576));id=$id;mode=$member.mode;memberSha256=(Get-MaintenanceColdValueHash $member)}
 Save (Join-Path $job 'lifetime.json') $ref
 $seal=[ordered]@{version=1;kind='maintenance-cold-lifetime-seal-v1';batchId=$batchId;state='COMMITTED';bodySha256=$ref.batchBodySha256;memberReferences=@(@{id=$id;sha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'lifetime.json')))});postKernelSha256=('6'*64);postHistorySha256=$body.historySha256;writerSha256=$body.writerSha256}
 if(-not $WithoutSeal){Save (Join-Path $batch 'committed.json') $seal}
 Reset-MaintenanceColdReadCache
}
function Observe {$r=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;Assert-MaintenanceColdReadCacheUnchanged;return $r}
function Blocked {try{return (Observe).executionEnded -ne $true}catch{return $true}}
function Reseal-Body($Body){
 Save (Join-Path $batch 'body.json') $Body;$bodyHash=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $batch 'body.json') 1048576)
 $references=@(foreach($member in $Body.members){
  $path=Join-Path $storage ('runs\'+$member.id+'\lifetime.json')
  Save $path @{version=1;kind='maintenance-cold-lifetime-ref-v1';batchId=$Body.batchId;batchBodySha256=$bodyHash;id=$member.id;mode=$member.mode;memberSha256=(Get-MaintenanceColdValueHash $member)}
  @{id=$member.id;sha256=(Get-MaintenanceBytesHash (Read-MaintenanceBytes $path))}
 })
 Save (Join-Path $batch 'committed.json') @{version=1;kind='maintenance-cold-lifetime-seal-v1';batchId=$Body.batchId;state='COMMITTED';bodySha256=$bodyHash;memberReferences=$references;postKernelSha256=('6'*64);postHistorySha256=$Body.historySha256;writerSha256=$Body.writerSha256}
 Reset-MaintenanceColdReadCache
}
function Add-SecondMember {
 $secondId='b'*64;$q=Join-Path $state ('maintenance\'+$secondId);$j=Join-Path $storage ('runs\'+$secondId)
 Copy-Item -LiteralPath $queue -Destination $q -Recurse;Copy-Item -LiteralPath $job -Destination $j -Recurse
 foreach($path in @((Join-Path $q 'request.json'),(Join-Path $q 'dispatch.json'),(Join-Path $q 'lease.json'),(Join-Path $j 'request.json'),(Join-Path $j 'result.json'))){$value=Load $path;$value.id=$secondId;if($path -ceq (Join-Path $j 'request.json')){$value.authorityRoot=$q};Save $path $value}
 $body=Load (Join-Path $batch 'body.json');$body.members+=,[pscustomobject]@{id=$secondId;mode='claimed_terminal';originalState='unknown';queueFiles=(Get-MaintenanceColdSnapshotFiles $q $false);protectedFiles=(Get-MaintenanceColdSnapshotFiles $j $true)}
 Reseal-Body $body
}
function Advance-NativeContract {
 # Inert owned fixture data only. A later protected native patch changes the
 # current manifest/files while leaving every historical proof byte intact.
 $manifestPath=Join-Path $storage 'broker-manifest.json';$prior=Get-MaintenanceBytesHash (Read-MaintenanceBytes $manifestPath)
 $manifest=Load $manifestPath
 foreach($name in @('windows-maintenance-broker.ps1','windows-maintenance.ps1')){$file=Join-Path $storage ('src\platform\'+$name);[IO.File]::AppendAllText($file,'#later-protected-native-patch');$manifest.hashes.$name=Get-MaintenanceBytesHash (Read-MaintenanceBytes $file 262144)}
 [IO.File]::AppendAllText((Join-Path $storage 'bin\windows\ProcessHost.exe'),' later inert host bytes')
 $manifest.processHostSha256=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $storage 'bin\windows\ProcessHost.exe'))
 $manifest|Add-Member updatedAt '2026-11-02T00:00:00.000Z';$manifest|Add-Member previousManifestSha256 $prior
 Save $manifestPath $manifest;Reset-MaintenanceColdReadCache
}
$checks=New-Object Collections.ArrayList
function Check([string]$Name,[scriptblock]$Run){$ok=$false;$detail=$null;try{$ok=[bool](& $Run)}catch{$detail=$_.Exception.Message};[void]$checks.Add(@{name=$Name;passed=$ok;diagnostic=$detail})}
$cases=@(@(2,'unknown','probe'),@(2,'unknown','probe'),@(2,'unknown','probe'),@(1,'failed','signed_driver_install'),@(1,'failed','admin_operation'),@(1,'failed','admin_operation'),@(1,'failed','admin_operation'),@(2,'failed','probe'),@(2,'failed','probe'),@(1,'cancelled','system_verify'),@(1,'cancelled','image_scan'),@(1,'cancelled','image_scan'),@(1,'cancelled','system_verify'),@(1,'cancelled','image_check'))
$index=0;foreach($case in $cases){Reset $case[0] $case[1] $case[2];$before=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'result.json'));Check ('no_calendar_grant_'+$index) {Blocked};Commit;Check ('cold_legacy_'+$index) {$r=Observe;return $r.executionEnded -eq $true -and $r.completed -eq $false -and $r.state -ceq $case[1] -and $r.lifetimeBasis -ceq 'verified_cold_boundary' -and $before -ceq (Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'result.json')))};$index++}
for($i=0;$i -lt 2;$i++){Reset -Unclaimed;Check ('absent_not_evidence_'+$i) {Blocked};Commit;Check ('neverclaimed_fence_'+$i) {$r=Observe;return $r.state -ceq 'absent' -and $r.executionEnded -eq $true -and -not(Test-Path -LiteralPath (Join-Path $job 'request.json')) -and -not(Test-Path -LiteralPath (Join-Path $job 'result.json'))}}
foreach($change in @(
 @{name='missing_seal';run={Remove-Item -LiteralPath (Join-Path $batch 'committed.json')}},
 @{name='uncommitted_seal';run={$v=Load (Join-Path $batch 'committed.json');$v.state='PREPARED';Save (Join-Path $batch 'committed.json') $v}},
 @{name='wrong_body_hash';run={$v=Load (Join-Path $job 'lifetime.json');$v.batchBodySha256='0'*64;Save (Join-Path $job 'lifetime.json') $v}},
 @{name='request_changed';run={[IO.File]::AppendAllText((Join-Path $queue 'request.json'),' ');$script:binding.requestSha256=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $queue 'request.json'))}},
 @{name='protected_result_changed';run={[IO.File]::AppendAllText((Join-Path $job 'result.json'),' ')}},
 @{name='protected_request_changed';run={[IO.File]::AppendAllText((Join-Path $job 'request.json'),' ')}},
 @{name='wrong_admin_owner';run={$script:denied=$true}},
 @{name='reparse_path';run={$script:reparse=$true}},
 @{name='wrong_native_owner';run={$script:wrongOwner=$true}},
 @{name='wrong_native_payload';run={[IO.File]::AppendAllText((Join-Path $storage 'src\platform\windows-maintenance.ps1'),'#tamper')}},
 @{name='wrong_key';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.adminPublicKey.n='b'*512;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='wrong_device';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.adminDeviceId='13163a82-f6e2-4eb5-a355-138e515fc979';Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='initiator_no_longer_completed';run={$v=Load (Join-Path $storage ('runs\'+$initiatorId+'\result.json'));$v.state='unknown';Save (Join-Path $storage ('runs\'+$initiatorId+'\result.json')) $v}}
)){Reset;Commit;& $change.run;Check $change.name {Blocked}}
Reset;Commit;Check 'lease_and_dispatch_are_cold_audit_not_permanent_eligibility' {Save (Join-Path $queue 'lease.json') @{version=1;id=$id;expiresAt=[long]9999999999999};Save (Join-Path $queue 'dispatch.json') @{version=2;id=$id;createdAt='2099-01-01T00:00:00Z'};return (Observe).executionEnded -eq $true}
Reset;Commit;Check 'later_supported_native_patch_preserves_immutable_lifetime_proof' {
 $paths=@((Join-Path $batch 'body.json'),(Join-Path $batch 'committed.json'),(Join-Path $job 'lifetime.json'),(Join-Path $queue 'request.json'),(Join-Path $job 'request.json'),(Join-Path $job 'result.json'))
 $before=@($paths|ForEach-Object {Get-MaintenanceBytesHash (Read-MaintenanceBytes $_ 1048576)});Advance-NativeContract
 $r=Observe;$after=@($paths|ForEach-Object {Get-MaintenanceBytesHash (Read-MaintenanceBytes $_ 1048576)})
 return $r.executionEnded -eq $true -and $r.completed -eq $false -and $r.state -ceq 'unknown' -and ($before -join ',') -ceq ($after -join ',')
}
Reset -Unclaimed;Commit;Advance-NativeContract;Check 'later_native_patch_preserves_neverclaimed_replay_fence' {$r=Observe;return $r.executionEnded -eq $true -and $r.state -ceq 'absent' -and -not(Test-UnresolvedDriverEffect)}
foreach($change in @(
 @{name='later_native_patch_tampered_current_file';run={[IO.File]::AppendAllText((Join-Path $storage 'src\platform\windows-maintenance.ps1'),'#unbound')}},
 @{name='later_native_patch_tampered_current_host';run={[IO.File]::AppendAllText((Join-Path $storage 'bin\windows\ProcessHost.exe'),'unbound')}},
 @{name='later_native_patch_tampered_old_request';run={[IO.File]::AppendAllText((Join-Path $job 'request.json'),' ')}},
 @{name='later_native_patch_tampered_old_result';run={[IO.File]::AppendAllText((Join-Path $job 'result.json'),' ')}},
 @{name='later_native_patch_tampered_reference';run={[IO.File]::AppendAllText((Join-Path $job 'lifetime.json'),' ')}},
 @{name='later_native_patch_changed_owner';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.ownerSid='S-1-5-21-other';Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_changed_key';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.adminPublicKey.n='b'*512;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_unknown_manifest_field';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v|Add-Member skipUnknown $true;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_unknown_manifest_version';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.version=3;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_unknown_host_protocol';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.processHostContractVersion=3;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_unknown_admin_protocol';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.adminTicketVersion=2;Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_missing_hash';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.hashes.PSObject.Properties.Remove('windows-maintenance.ps1');Save (Join-Path $storage 'broker-manifest.json') $v}},
 @{name='later_native_patch_unknown_hash';run={$v=Load (Join-Path $storage 'broker-manifest.json');$v.hashes|Add-Member 'unrecognized.ps1' ('7'*64);Save (Join-Path $storage 'broker-manifest.json') $v}}
)){Reset;Commit;Advance-NativeContract;& $change.run;Check $change.name {Blocked}}
Reset;Commit;Remove-Item -LiteralPath (Join-Path $batch 'committed.json');Check 'partial_reference_original_outcome_can_be_validated_without_granting_lifetime' {$r=Read-CompletedMaintenanceLifetime $state $storage $owner $binding -OriginalOutcomeOnly;return $r.state -ceq 'unknown' -and -not $r.completed -and -not $r.executionEnded}
Check 'partial_reference_still_blocks_normal_lifetime_observation' {Blocked}
Reset;Commit;$body=Load (Join-Path $batch 'body.json');$body.writerSha256='91fa86252570dd4523456b07eeff0a3ce4618db761aadada1831d012e42ce8a3';$body.scannerSha256='38194682322f0a5424ff8c8ae3204728b8521078849924a57088b6051159695e';Reseal-Body $body;Check 'prior_exact_G1_writer_scanner_pair_remains_readable' {$r=Observe;return $r.executionEnded -eq $true -and -not $r.completed}
Reset;Commit;$body=Load (Join-Path $batch 'body.json');$body.writerSha256='91fa86252570dd4523456b07eeff0a3ce4618db761aadada1831d012e42ce8a3';Reseal-Body $body;Check 'prior_writer_cannot_mix_with_current_scanner' {Blocked}
Reset;Commit;$body=Load (Join-Path $batch 'body.json');$body.scannerSha256='38194682322f0a5424ff8c8ae3204728b8521078849924a57088b6051159695e';Reseal-Body $body;Check 'current_writer_cannot_mix_with_prior_scanner' {Blocked}
Reset;Commit;Check 'cache_final_recheck_catches_late_body_tamper' {$null=Read-CompletedMaintenanceLifetime $state $storage $owner $binding;[IO.File]::AppendAllText((Join-Path $batch 'body.json'),' ');try{Assert-MaintenanceColdReadCacheUnchanged;return $false}catch{return $true}}
Reset -Unclaimed;Commit;Check 'broker_typed_fence_skips_only_neverclaimed_driver_ambiguity' {return -not(Test-UnresolvedDriverEffect)}
Reset -Unclaimed;Commit;Check 'broker_typed_fence_skips_orphan_publication' {Reconcile-OrphanJobs;return $script:orphanWrites -eq 0}
Reset -Unclaimed;Commit;Save (Join-Path $job 'orphan-claim.json') @{version=1;id=$id;state='reconciliation_required';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt='2026-10-30T20:00:00Z'};Check 'rollback_old_broker_orphan_preserved_not_claimed_or_rewritten' {$before=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'orphan-claim.json'));$r=Observe;return $r.state -ceq 'absent' -and $r.executionEnded -eq $true -and -not(Test-UnresolvedDriverEffect) -and $before -ceq (Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'orphan-claim.json')))}
Reset -Unclaimed;$null=New-Item -ItemType Directory -Path $job;Save (Join-Path $job 'orphan-claim.json') @{version=1;id=$id;state='reconciliation_required';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt='2026-11-15T04:59:13.007Z'};Commit;Check 'frozen_orphan_claim_preserves_exact_uncertain_receipt' {$r=Observe;return $r.state -ceq 'absent' -and $r.executionEnded -eq $true -and (Load (Join-Path $batch 'body.json')).members[0].protectedFiles[0].path -ceq 'orphan-claim.json'}
Check 'frozen_orphan_claim_changed_bytes_refused' {$orphanPath=Join-Path $job 'orphan-claim.json';$claim=Load $orphanPath;$claim.observedAt='2026-11-15T04:59:13.018Z';Save $orphanPath $claim;return (Blocked) -and (Test-UnresolvedDriverEffect)}
Reset -Unclaimed;Commit;Save (Join-Path $job 'request.json') @{id=$id;plan='signed_driver_install'};Check 'late_real_request_never_qualifies_as_unclaimed' {return (Blocked) -and (Test-UnresolvedDriverEffect)}
Reset -Unclaimed;Commit;Save (Join-Path $job 'result.json') @{id=$id;state='unknown'};Check 'late_result_never_qualifies_as_unclaimed' {return (Blocked) -and (Test-UnresolvedDriverEffect)}
Reset -Unclaimed;Commit;Save (Join-Path $job 'orphan-claim.json') @{version=1;id=$id;state='completed';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt='2026-10-30T20:00:00Z'};Check 'wrong_orphan_shape_remains_conservative' {return (Blocked) -and (Test-UnresolvedDriverEffect)}
Reset 1 'failed' 'signed_driver_install';$v=Load (Join-Path $job 'result.json');$v|Add-Member effectOutcome 'unconfirmed';Save (Join-Path $job 'result.json') $v;Commit;Check 'real_uncertain_driver_effect_still_blocks_replay' {$r=Observe;return $r.executionEnded -eq $true -and $r.completed -eq $false -and (Test-UnresolvedDriverEffect)}
Reset;Commit;Add-SecondMember;Check 'complete_two_member_graph_accepts_both_exact_refs' {$r=Observe;return $r.executionEnded -eq $true}
Reset;Commit;Add-SecondMember;Remove-Item -LiteralPath (Join-Path $storage ('runs\'+('b'*64)+'\lifetime.json'));Check 'partial_member_set_never_grants_first_member' {Blocked}
Reset;Commit;Add-SecondMember;[IO.File]::AppendAllText((Join-Path $state ('maintenance\'+('b'*64)+'\request.json')),' ');Check 'other_member_immutable_identity_tamper_invalidates_graph' {Blocked}
Reset;Commit;$local=Load (Join-Path $queue 'request.json');$local|Add-Member skipUnknown $true;Save (Join-Path $queue 'request.json') $local;$protected=Load (Join-Path $job 'request.json');$protected|Add-Member skipUnknown $true;Save (Join-Path $job 'request.json') $protected;$script:binding.requestSha256=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $queue 'request.json'));$body=Load (Join-Path $batch 'body.json');$body.members[0].queueFiles=Get-MaintenanceColdSnapshotFiles $queue $false;$body.members[0].protectedFiles=Get-MaintenanceColdSnapshotFiles $job $true;Reseal-Body $body;Check 'unknown_request_schema_rejected_even_consistently_bound' {Blocked}
foreach($change in @(
 @{name='body_unknown_property_with_consistent_hashes';run={param($body)$body|Add-Member skipUnknown $true}},
 @{name='unsupported_writer_with_consistent_hashes';run={param($body)$body.writerSha256='7'*64}},
 @{name='unsupported_scanner_with_consistent_hashes';run={param($body)$body.scannerSha256='7'*64}},
 @{name='member_unknown_property_with_consistent_hashes';run={param($body)$body.members[0]|Add-Member executionEnded $true}},
 @{name='member_wrong_state_with_consistent_hashes';run={param($body)$body.members[0].originalState='running'}},
 @{name='member_relative_path_escape_with_consistent_hashes';run={param($body)$body.members[0].queueFiles[0].path='../escape'}},
 @{name='member_duplicate_file_with_consistent_hashes';run={param($body)$body.members[0].queueFiles+=,$body.members[0].queueFiles[0]}},
 @{name='duplicate_member_id_with_consistent_hashes';run={param($body)$body.members+=,$body.members[0]}},
 @{name='fence_mode_cannot_cover_claimed_history';run={param($body)$body.members[0].mode='fenced_unclaimed';$body.members[0].originalState='absent'}},
 @{name='wrong_owner_body_with_consistent_hashes';run={param($body)$body.ownerSid='S-1-5-21-other'}},
 @{name='wrong_key_body_with_consistent_hashes';run={param($body)$body.adminPublicKeySha256='7'*64}},
 @{name='wrong_initiator_body_with_consistent_hashes';run={param($body)$body.initiator.resultSha256='7'*64}}
)){Reset;Commit;$body=Load (Join-Path $batch 'body.json');& $change.run $body;Reseal-Body $body;Check $change.name {Blocked}}
$summary=[ordered]@{syntheticOnly=$true;actualOwnedFileHashes=$true;administratorAndKernelAuthorityStubbed=$true;deviceStateRead=$false;outcomesRewritten=$false;checks=$checks;passed=@($checks|Where-Object {$_.passed}).Count;failed=@($checks|Where-Object {-not $_.passed}).Count}
$summary|ConvertTo-Json -Depth 8 -Compress
if($summary.failed){exit 1}
