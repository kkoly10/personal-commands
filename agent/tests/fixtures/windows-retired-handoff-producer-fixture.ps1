param([Parameter(Mandatory=$true)][string]$ProducerSource,[Parameter(Mandatory=$true)][string]$FixtureRoot)
$ErrorActionPreference='Stop'
$tokens=$null;$errors=$null
$tree=[Management.Automation.Language.Parser]::ParseFile($ProducerSource,[ref]$tokens,[ref]$errors)
if($errors.Count -ne 0){throw 'PRODUCER_PARSE_FAILED'}
$found=@($tree.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq 'Assert-NativeUpgradeRetiredHandoffs'},$true))
if($found.Count -ne 1){throw 'TERMINAL_VERIFIER_MISSING'}
. ([scriptblock]::Create($found[0].Extent.Text))
function Assert-MaintenanceCanonicalPath([string]$Path){
 $item=Get-Item -LiteralPath $Path -Force
 if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'TEST_REPARSE'}
}
function Test-AdministratorOwnedPath([string]$Path){return Test-Path -LiteralPath $Path}
function Read-MaintenanceColdProtected([string]$Path,[int]$Maximum=1048576,[switch]$Raw){
 $item=Get-Item -LiteralPath $Path -Force
 if($item.Length -gt $Maximum){throw 'TEST_TOO_LARGE'}
 return @{value=$(if($Raw){$null}else{ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Path))});sha256=(Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
}
function Test-MaintenanceColdExact($Value,[string[]]$Keys){
 if($null -eq $Value -or $Value -isnot [pscustomobject]){return $false}
 $actual=@($Value.PSObject.Properties.Name)
 return $actual.Count -eq $Keys.Count -and @($actual|Where-Object {$_ -cnotin $Keys}).Count -eq 0
}
function Put([string]$Path,[string]$Text){
 $parent=Split-Path $Path -Parent
 if(-not (Test-Path -LiteralPath $parent)){[void](New-Item -ItemType Directory -Path $parent -Force)}
 [IO.File]::WriteAllText($Path,$Text,[Text.Encoding]::UTF8)
}
function Json([string]$Path,$Value){Put $Path ($Value|ConvertTo-Json -Depth 20 -Compress)}
function Hash([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Expect([scriptblock]$Action,[string]$Code){
 $actual=$null
 try{& $Action}catch{$actual=$_.Exception.Message}
 if($actual -cne $Code){throw ('EXPECTED_'+$Code+'_GOT_'+$actual)}
}

if(Test-Path -LiteralPath $FixtureRoot){throw 'FIXTURE_EXISTS'}
try{
 [void](New-Item -ItemType Directory -Path $FixtureRoot)
 $storage=Join-Path $FixtureRoot 'protected';$candidate=Join-Path $FixtureRoot 'candidate'
 $state=Join-Path $FixtureRoot 'state';$owner='S-1-5-21-111-222-333-1001'
 $device='168acccf-016e-492c-8543-26b8b33c7049';$manifest='a'*64
 $nonce='da5eae27-2912-46a7-9e2e-ca3946f08402';$transaction=Join-Path $storage ('operator-handoffs\'+$nonce)
 [void](New-Item -ItemType Directory -Path $state,$transaction -Force)
 $taskModule=Join-Path $candidate 'src\platform\windows-maintenance-cold-task.ps1'
 $protectedTaskModule=Join-Path $transaction 'payload\src\platform\windows-maintenance-cold-task.ps1'
 $taskText=@'
function Assert-MaintenanceColdTask([string]$TaskName,[string]$OwnerSid,[string]$SystemPowerShell,[string]$ContinuationPath,[string]$PlanSha256,[string]$GoSha256,[string]$TransactionRoot,[switch]$AllowDisabled){
 if($TaskName -cne ('PersonalCommands-ColdUpgrade-'+$script:nonce) -or $OwnerSid -cne $script:owner -or
  $PlanSha256 -cne $script:planHash -or $GoSha256 -cne $script:goHash -or
  $TransactionRoot -ine $script:transaction -or $ContinuationPath -ine (Join-Path $script:transaction 'continue-native-upgrade.ps1') -or
  -not $AllowDisabled){throw 'TEST_TASK_BINDING_CHANGED'}
 return [pscustomobject]@{Enabled=$script:taskEnabled;Definition=[pscustomobject]@{Settings=[pscustomobject]@{Enabled=$script:taskEnabled}}}
}
'@
 Put $taskModule $taskText;Put $protectedTaskModule $taskText
 $script:nonce=$nonce;$script:owner=$owner;$script:transaction=$transaction;$script:taskEnabled=$false
 $continuation=Join-Path $transaction 'continue-native-upgrade.ps1';Put $continuation '# frozen prior continuation'
 $system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
 $plan=[ordered]@{version=1;status='FROZEN_REVIEWED';nonce=$nonce;ownerSid=$owner;deviceId=$device;
  stateDirectory=$state;protectedRoot=$storage;protectedTransactionRoot=$transaction;oldManifestSha256=$manifest;
  operatorScripts=[ordered]@{task=[ordered]@{sha256=(Hash $taskModule)};continuation=[ordered]@{sha256=(Hash $continuation)}};
  systemPowerShell=[ordered]@{path=$system;sha256='b'*64};nativeRecovery=[ordered]@{expiresAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-1000}}
 $planPath=Join-Path $transaction 'plan.json';Json $planPath $plan;$script:planHash=Hash $planPath
 $go=[ordered]@{version=1;action='update-existing-native-broker-once';nonce=$nonce;planSha256=$script:planHash;
  expiresAt=[long]($plan.nativeRecovery.expiresAt-600000);recoveryUntil=[long]$plan.nativeRecovery.expiresAt;maximumRecoveryAttempts=3}
 $goPath=Join-Path $transaction 'native-go.json';Json $goPath $go;$script:goHash=Hash $goPath
 $outcome=[ordered]@{version=1;state='expired';reasonCode='MAINTENANCE_COLD_RECOVERY_EXPIRED';nonce=$nonce;
  planSha256=$script:planHash;goSha256=$script:goHash;observedManifestSha256=$manifest;pendingUpdater=$false;oldBrokerReady=$true}
 $outcomePath=Join-Path $transaction 'operator-result.json';Json $outcomePath $outcome
 Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate
 $script:taskEnabled=$true
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 $script:taskEnabled=$false
 $outcome.oldBrokerReady=$false;Json $outcomePath $outcome
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 $outcome.oldBrokerReady=$true;Json $outcomePath $outcome
 $outcome.pendingUpdater=$true;Json $outcomePath $outcome
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 $outcome.pendingUpdater=$false;Json $outcomePath $outcome
 $outcome.observedManifestSha256='c'*64;Json $outcomePath $outcome
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 $outcome.observedManifestSha256=$manifest;Json $outcomePath $outcome
 $journalPath=Join-Path $storage 'updates\historical\journal.json'
 Json $journalPath ([ordered]@{version=1;state='pending'})
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 Json $journalPath ([ordered]@{version=1;state='recovered'})
 Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate
 Remove-Item -LiteralPath $journalPath -Force
 Expect {Assert-NativeUpgradeRetiredHandoffs $storage $state $owner $device $manifest $candidate} 'NATIVE_UPGRADE_HANDOFF_EXISTS'
 [pscustomobject]@{expiredAccepted=$true;enabledTaskRejected=$true;unreadyBrokerRejected=$true;
  pendingOutcomeRejected=$true;manifestDriftRejected=$true;pendingUpdaterRejected=$true;
  recoveredJournalAccepted=$true;missingJournalRejected=$true;priorEvidenceRetained=(Test-Path -LiteralPath $outcomePath)}|ConvertTo-Json -Compress
}finally{
 if(Test-Path -LiteralPath $FixtureRoot){Remove-Item -LiteralPath $FixtureRoot -Recurse -Force}
}
