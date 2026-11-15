param([Parameter(Mandatory=$true)][string]$Source,[Parameter(Mandatory=$true)][string]$Scratch)
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$tree=[Management.Automation.Language.Parser]::ParseFile($Source,[ref]$tokens,[ref]$errors)
if($errors.Count -ne 0){throw 'SOURCE_PARSE_FAILED'}
foreach($name in @('Fail','Sha','HasProtectedHashCandidate','Get-FailedUpdaterCandidates','Get-PendingUpdaterJournal',
 'AssertColdBatchCommitted','ConfirmOldBrokerAvailable','ConfirmTargetBrokerAvailable')){
 $node=@($tree.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq $name},$true))
 if($node.Count -ne 1){throw ('MISSING_FUNCTION_'+$name)}
 . ([scriptblock]::Create($node[0].Extent.Text))
}
function Assert-MaintenanceCanonicalPath([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force
 if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'TEST_REPARSE'}
}
function Test-AdministratorOwnedPath([string]$Path){return Test-Path -LiteralPath $Path}
$script:ownerControlActive=$true
function Assert-AdminControlActive([string]$StateDirectory){
 if($StateDirectory -cne 'C:\Users\Owner\state' -or -not $script:ownerControlActive){throw 'OWNER_CONTROL_STOPPED'}
}
function Read-MaintenanceColdProtected([string]$Path,[int]$Maximum=1048576){
 $item=Get-Item -LiteralPath $Path -Force
 if($item.Length -gt $Maximum){throw 'TEST_FILE_TOO_LARGE'}
 return @{value=(ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Path)));sha256=(Sha $Path)}
}
function Read-MaintenanceJson([string]$Path,[int]$Maximum=32768){
 return (Read-MaintenanceColdProtected $Path $Maximum).value
}
function Test-MaintenanceColdExact($Value,[string[]]$Keys){
 $actual=@($Value.PSObject.Properties.Name)
 return $actual.Count -eq $Keys.Count -and @($actual|Where-Object {$_ -cnotin $Keys}).Count -eq 0
}
function Get-MaintenanceColdValueHash($Value){
 $bytes=[Text.Encoding]::UTF8.GetBytes(($Value|ConvertTo-Json -Depth 20 -Compress))
 $sha=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
}
function Put([string]$Path,[string]$Text){
 $parent=Split-Path $Path -Parent
 if(-not (Test-Path -LiteralPath $parent)){[void](New-Item -ItemType Directory -Path $parent -Force)}
 [IO.File]::WriteAllText($Path,$Text,[Text.Encoding]::UTF8)
}
function Expect([scriptblock]$Action,[string]$Code){
 $actual=$null
 try{& $Action}catch{$actual=$_.Exception.Message}
 if($actual -cne $Code){throw ('EXPECTED_'+$Code+'_GOT_'+$actual)}
}

if(Test-Path -LiteralPath $Scratch){throw 'SCRATCH_EXISTS'}
try{
 [void](New-Item -ItemType Directory -Path $Scratch)
 $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 $names=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1',
  'windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1',
  'windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
 $tx=Join-Path $Scratch 'updates\tx1';$backup=Join-Path $tx 'backup';$staged=Join-Path $tx 'staged'
 [void](New-Item -ItemType Directory -Path $backup -Force)
 [void](New-Item -ItemType Directory -Path $staged -Force)
 $oldHashes=[ordered]@{};$targetHashes=[ordered]@{}
 for($i=0;$i -lt $names.Count;$i++){
  $name=$names[$i]
  $oldPath=Join-Path $Scratch ('old-'+$name);$targetPath=Join-Path $Scratch ('target-'+$name)
  Put $oldPath ('old-'+$name);Put $targetPath ('target-'+$name)
  $oldHashes[$name]=Sha $oldPath;$targetHashes[$name]=Sha $targetPath
  if($i -lt 4){
   Put (Join-Path $backup $name) ('old-'+$name)
   Put (Join-Path $Scratch ('src\platform\'+$name)) ('target-'+$name)
  }else{
   Put (Join-Path $Scratch ('src\platform\'+$name)) ('old-'+$name)
   Put (Join-Path $staged $name) ('target-'+$name)
  }
 }
 Put (Join-Path $backup 'ProcessHost.exe') 'old-host'
 Put (Join-Path $Scratch 'bin\windows\ProcessHost.exe') 'target-host'
 $oldHost=Sha (Join-Path $backup 'ProcessHost.exe')
 $targetHost=Sha (Join-Path $Scratch 'bin\windows\ProcessHost.exe')
 $oldManifestPath=Join-Path $backup 'broker-manifest.json'
 Put $oldManifestPath '{"old":true}'
 $oldManifestHash=Sha $oldManifestPath
 $device='168acccf-016e-492c-8543-26b8b33c7049'
 $newManifest=[ordered]@{version=2;ownerSid=$owner;adminDeviceId=$device;
  previousManifestSha256=$oldManifestHash;processHostSha256=$targetHost;hashes=$targetHashes}
 $newManifestPath=Join-Path $staged 'broker-manifest.json'
 Put $newManifestPath ($newManifest|ConvertTo-Json -Depth 10 -Compress)
 $newManifestHash=Sha $newManifestPath
 $journal=[ordered]@{version=1;state='pending';ownerSid=$owner;
  taskName=('PersonalCommands-Maintenance-'+$owner);installRoot=$Scratch;oldNames=$names;
  oldManifestSha256=$oldManifestHash;newManifestSha256=$newManifestHash;createdAt='2026-11-06T00:00:00Z'}
 $journalPath=Join-Path $tx 'journal.json'
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 $plan=[pscustomobject]@{oldManifestSha256=$oldManifestHash;deviceId=$device;
  coldLifetime=[pscustomobject]@{oldNative=[pscustomobject]@{processHostSha256=$oldHost;payloadHashes=[pscustomobject]$oldHashes};
   targetNative=[pscustomobject]@{processHostSha256=$targetHost;payloadHashes=[pscustomobject]$targetHashes}}}
 $installedManifestPath=Join-Path $Scratch 'broker-manifest.json'
 $found=Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath
 if($found.directory -ine $tx){throw 'MIXED_JOURNAL_NOT_FOUND'}
 $sourceTarget=Join-Path $staged $names[9]
 $failedExact=Join-Path $tx ('failed-'+$names[9])
 Move-Item -LiteralPath $sourceTarget -Destination $failedExact
 if((Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath).directory -ine $tx){throw 'FAILED_SLOT_NOT_ACCEPTED'}
 $failedGuid=Join-Path $tx ('failed-'+$names[9]+'-0123456789abcdef0123456789abcdef')
 Move-Item -LiteralPath $failedExact -Destination $failedGuid
 if((Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath).directory -ine $tx){throw 'FAILED_GUID_NOT_ACCEPTED'}
 Put $failedGuid 'corrupted-target'
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_TARGET_CHANGED'
 Remove-Item -LiteralPath $failedGuid -Force
 Put $sourceTarget ('target-'+$names[9])
 $failedManifest=Join-Path $tx 'failed-broker-manifest.json'
 Move-Item -LiteralPath $newManifestPath -Destination $failedManifest
 if((Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath).directory -ine $tx){throw 'FAILED_MANIFEST_NOT_ACCEPTED'}
 Move-Item -LiteralPath $failedManifest -Destination $newManifestPath
 Put (Join-Path $staged $names[9]) 'corrupted-target'
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_SOURCE_MISSING'
 Put (Join-Path $staged $names[9]) ('target-'+$names[9])
 $journal.oldManifestSha256='f'*64
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_FOREIGN'
 $journal.oldManifestSha256=$oldManifestHash
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 $tx2=Join-Path $Scratch 'updates\tx2'
 Put (Join-Path $tx2 'journal.json') ($journal|ConvertTo-Json -Depth 10 -Compress)
 Expect {Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath} 'MAINTENANCE_COLD_RECOVERY_AMBIGUOUS'
 Remove-Item -LiteralPath $tx2 -Recurse -Force
 $journal.state='recovered'
 Put $journalPath ($journal|ConvertTo-Json -Depth 10 -Compress)
 if($null -ne (Get-PendingUpdaterJournal $plan $Scratch $owner $installedManifestPath)){throw 'RECOVERED_JOURNAL_RESELECTED'}
 $nonce='38a8dfbd-2466-4d07-8cf8-c996f9420efa'
 $planHash='a'*64;$goHash='b'*64;$contextHash='c'*64;$resultHash='d'*64;$writerHash='e'*64
 $plan|Add-Member -NotePropertyName nonce -NotePropertyValue $nonce
 $plan|Add-Member -NotePropertyName initiator -NotePropertyValue ([pscustomobject]@{localId='1'*64})
 $plan.coldLifetime|Add-Member -NotePropertyName writerSha256 -NotePropertyValue $writerHash
 $plan.coldLifetime|Add-Member -NotePropertyName members -NotePropertyValue @([pscustomobject]@{id='2'*64})
 $transaction=Join-Path $Scratch 'operator-handoffs\test'
 $consume=[ordered]@{version=1;planSha256=$planHash;goSha256=$goHash;nonce=$nonce;initiatorResultSha256=$resultHash}
 Put (Join-Path $transaction 'consume.json') ($consume|ConvertTo-Json -Depth 10 -Compress)
 $batchRoot=Join-Path $Scratch ('lifetimes\'+$nonce)
 $body=[ordered]@{version=1;kind='maintenance-cold-lifetime-body-v1';batchId=$nonce;ownerSid=$owner;deviceId=$device;
  initiator=[ordered]@{id=$plan.initiator.localId;resultSha256=$resultHash;contextSha256=$contextHash};
  oldNative=$plan.coldLifetime.oldNative;targetNative=$plan.coldLifetime.targetNative}
 $bodyPath=Join-Path $batchRoot 'body.json'
 Put $bodyPath ($body|ConvertTo-Json -Depth 20 -Compress)
 $seal=[ordered]@{version=1;kind='maintenance-cold-lifetime-seal-v1';state='COMMITTED';batchId=$nonce;
  bodySha256=(Sha $bodyPath);writerSha256=$writerHash;memberReferences=@([ordered]@{id='2'*64})}
 $sealPath=Join-Path $batchRoot 'committed.json'
 Put $sealPath ($seal|ConvertTo-Json -Depth 10 -Compress)
 AssertColdBatchCommitted $plan $transaction $Scratch $owner $planHash $goHash $contextHash
 $seal.bodySha256='f'*64
 Put $sealPath ($seal|ConvertTo-Json -Depth 10 -Compress)
 Expect {AssertColdBatchCommitted $plan $transaction $Scratch $owner $planHash $goHash $contextHash} 'MAINTENANCE_COLD_RECOVERY_BATCH_INVALID'
 $seal.bodySha256=Sha $bodyPath
 Put $sealPath ($seal|ConvertTo-Json -Depth 10 -Compress)
 $body.initiator.id='3'*64
 Put $bodyPath ($body|ConvertTo-Json -Depth 20 -Compress)
 $seal.bodySha256=Sha $bodyPath
 Put $sealPath ($seal|ConvertTo-Json -Depth 10 -Compress)
 Expect {AssertColdBatchCommitted $plan $transaction $Scratch $owner $planHash $goHash $contextHash} 'MAINTENANCE_COLD_RECOVERY_BATCH_INVALID'
 Put $installedManifestPath '{"old":true}'
 $script:readySource=$oldHashes['windows-maintenance.ps1']
 $script:readyHost=$oldHost;$script:readyDevice=$device;$script:reportedReady=$true
 function Get-MaintenanceBrokerReadiness([string]$StateDirectory){
  return [pscustomobject]@{ready=$script:reportedReady;sourceSha256=$script:readySource;
   processHostSha256=$script:readyHost;adminTicketEnabled=$true;adminDeviceId=$script:readyDevice}
 }
 $task=[pscustomobject]@{State=3;runCount=0}
 $task|Add-Member -MemberType ScriptMethod -Name Run -Value {param($ignored) $this.runCount++;return $null}
 $script:ownerControlActive=$false
 Expect {ConfirmOldBrokerAvailable $plan 'C:\Users\Owner\state' $installedManifestPath $task} 'OWNER_CONTROL_STOPPED'
 if($task.runCount -ne 0){throw 'OLD_BROKER_RESTARTED_WITH_OWNER_CONTROL_STOPPED'}
 $script:ownerControlActive=$true
 ConfirmOldBrokerAvailable $plan 'C:\Users\Owner\state' $installedManifestPath $task
 if($task.runCount -ne 1){throw 'OLD_BROKER_NOT_RESTARTED'}
 $badPlan=ConvertFrom-Json -InputObject ($plan|ConvertTo-Json -Depth 20 -Compress)
 $badPlan.oldManifestSha256='f'*64
 Expect {ConfirmOldBrokerAvailable $badPlan 'C:\Users\Owner\state' $installedManifestPath $task} 'MAINTENANCE_COLD_OLD_BROKER_CHANGED'
 $script:readySource=$targetHashes['windows-maintenance.ps1'];$script:readyHost=$targetHost
 ConfirmTargetBrokerAvailable $plan 'C:\Users\Owner\state'
 function Start-Sleep([int]$Milliseconds){}
 $script:reportedReady=$false
 Expect {ConfirmTargetBrokerAvailable $plan 'C:\Users\Owner\state'} 'MAINTENANCE_COLD_TARGET_BROKER_UNCONFIRMED'
 [pscustomobject]@{mixedJournalAccepted=$true;corruptTargetRejected=$true;foreignJournalRejected=$true;
  ambiguousJournalRejected=$true;recoveredJournalIgnored=$true;matchingBatchAccepted=$true;
  tamperedBatchRejected=$true;ownerControlStopRejected=$true;oldBrokerRestartVerified=$true;changedOldBrokerRejected=$true;
  rollbackCatchAccepted=$true;recoveryGuidAccepted=$true;failedTargetTamperRejected=$true;
  targetBrokerReadyAccepted=$true;stoppedTargetBrokerRejected=$true}|ConvertTo-Json -Compress
}finally{
 if(Test-Path -LiteralPath $Scratch){Remove-Item -LiteralPath $Scratch -Recurse -Force}
}
