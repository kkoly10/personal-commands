param([Parameter(Mandatory=$true)][string]$BrokerFile,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
# Extract the actual broker functions without starting an elevated task. All
# storage below is an owned disposable fixture, never the installed broker.
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($BrokerFile,[ref]$tokens,[ref]$errors)
if(@($errors).Count -ne 0){throw 'BROKER_PARSE_FAILED'}
foreach($name in @('Publish-OrphanReceipt','Reconcile-OrphanJobs','Test-PendingProtectedUpdate','Try-ReconcileOrphans','Test-UnresolvedDriverEffect')){
 $definition=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name},$true))
 if($definition.Count -ne 1){throw 'BROKER_FUNCTION_MISSING'}
 Invoke-Expression $definition[0].Extent.Text
}
function Test-AdministratorOwnedPath([string]$Path){return (Test-Path -LiteralPath $Path)}
function Read-MaintenanceJson([string]$Path,[int]$Maximum=32768){return ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Path))}
function Read-MaintenanceBytes([string]$Path,[int]$Maximum=32768){return ,[IO.File]::ReadAllBytes($Path)}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid){[IO.File]::WriteAllBytes($Path,$Bytes)}
function Write-MaintenanceProtectedJson([string]$Path,$Value,[string]$ReaderSid,[switch]$Replace){[IO.File]::WriteAllText($Path,($Value|ConvertTo-Json -Depth 10 -Compress))}
$owner='fixture';$jobs=Join-Path $OutputRoot 'runs';$null=New-Item -ItemType Directory -Path $jobs -Force
$missingId='a'*64;$runningId='b'*64;$claimId='c'*64;$doneId='d'*64
foreach($id in @($missingId,$runningId,$claimId,$doneId)){$null=New-Item -ItemType Directory -Path (Join-Path $jobs $id)}
$missing=[ordered]@{version=1;id=$missingId;plan='image_scan';fingerprint='a'*64}
$running=[ordered]@{version=1;id=$runningId;plan='image_scan';fingerprint='b'*64}
$done=[ordered]@{version=1;id=$doneId;plan='image_scan';fingerprint='d'*64}
foreach($r in @($missing,$running,$done)){[IO.File]::WriteAllText((Join-Path (Join-Path $jobs $r.id) 'request.json'),($r|ConvertTo-Json -Compress))}
$prior=[ordered]@{version=1;id=$runningId;fingerprint=$running.fingerprint;plan='image_scan';state='running';steps=@([ordered]@{index=0;command='dism.exe';exitCode=0})}
[IO.File]::WriteAllText((Join-Path (Join-Path $jobs $runningId) 'result.json'),($prior|ConvertTo-Json -Depth 5 -Compress))
[IO.File]::WriteAllText((Join-Path (Join-Path $jobs $doneId) 'result.json'),([ordered]@{version=1;id=$doneId;fingerprint=$done.fingerprint;plan='image_scan';state='completed';steps=@()}|ConvertTo-Json -Compress))
Reconcile-OrphanJobs
$a=Read-MaintenanceJson (Join-Path (Join-Path $jobs $missingId) 'result.json')
$b=Read-MaintenanceJson (Join-Path (Join-Path $jobs $runningId) 'result.json')
$c=Read-MaintenanceJson (Join-Path (Join-Path $jobs $claimId) 'orphan-claim.json')
$d=Read-MaintenanceJson (Join-Path (Join-Path $jobs $doneId) 'result.json')
$InstallRoot=$OutputRoot;$updates=Join-Path $InstallRoot 'updates';$transaction=Join-Path $updates 'fixture';$null=New-Item -ItemType Directory -Path $transaction -Force
$journal=Join-Path $transaction 'journal.json'
$pending=[ordered]@{version=1;ownerSid=$owner;installRoot=$InstallRoot;state='pending'}
[IO.File]::WriteAllText($journal,($pending|ConvertTo-Json -Compress))
$pendingBlocks=Test-PendingProtectedUpdate
$brokerSource=[IO.File]::ReadAllText($BrokerFile)
$heartbeatIndex=$brokerSource.IndexOf('while($true) {')
$gateAfterHeartbeat=($heartbeatIndex -ge 0 -and $brokerSource.IndexOf('Publish-Heartbeat',$heartbeatIndex) -lt $brokerSource.IndexOf('if(Test-PendingProtectedUpdate)',$heartbeatIndex) -and $brokerSource.IndexOf('if(Test-PendingProtectedUpdate)',$heartbeatIndex) -lt $brokerSource.IndexOf('$orphansReconciled=Try-ReconcileOrphans',$heartbeatIndex))
$pending.state='committed';[IO.File]::WriteAllText($journal,($pending|ConvertTo-Json -Compress))
$commitUnblocks=-not (Test-PendingProtectedUpdate)
$readyFile=Join-Path $OutputRoot 'effect-lock-ready.txt'
$lockJob=Start-Job -ScriptBlock {param($path) $m=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance');$held=$m.WaitOne(5000);try{if(-not $held){throw 'LOCK_FAILED'};[IO.File]::WriteAllText($path,'ready');Start-Sleep -Seconds 4}finally{if($held){$m.ReleaseMutex()};$m.Dispose()}} -ArgumentList $readyFile
for($i=0;$i -lt 40 -and -not (Test-Path -LiteralPath $readyFile);$i++){Start-Sleep -Milliseconds 100}
if(-not (Test-Path -LiteralPath $readyFile)){throw 'LOCK_FIXTURE_NOT_READY'}
$busyNoReconcile=-not (Try-ReconcileOrphans)
$null=Wait-Job $lockJob -Timeout 10
$null=Receive-Job $lockJob
Remove-Job $lockJob
$afterReleaseReconciles=Try-ReconcileOrphans
$jobs=Join-Path $OutputRoot 'driver-history';$null=New-Item -ItemType Directory -Path $jobs
$driverId='e'*64;$driverJob=Join-Path $jobs $driverId;$null=New-Item -ItemType Directory -Path $driverJob
[IO.File]::WriteAllText((Join-Path $driverJob 'request.json'),([ordered]@{version=1;id=$driverId;plan='signed_driver_install'}|ConvertTo-Json -Compress))
[IO.File]::WriteAllText((Join-Path $driverJob 'result.json'),([ordered]@{version=1;id=$driverId;plan='signed_driver_install';state='cancelled';effectOutcome='unconfirmed';steps=@([ordered]@{attempted=$true;exitCode=-1})}|ConvertTo-Json -Depth 5 -Compress))
$unknownDriverBlocks=Test-UnresolvedDriverEffect
[IO.File]::WriteAllText((Join-Path $driverJob 'result.json'),([ordered]@{version=1;id=$driverId;plan='signed_driver_install';state='failed';effectOutcome='not_dispatched';steps=@()}|ConvertTo-Json -Depth 5 -Compress))
$cleanRefusalDoesNotBlock=-not (Test-UnresolvedDriverEffect)
[ordered]@{missingResultUnconfirmed=($a.state -eq 'failed' -and $a.effectOutcome -eq 'unconfirmed');runningResultPreserved=($b.state -eq 'failed' -and $b.effectOutcome -eq 'unconfirmed' -and @($b.steps).Count -eq 1 -and (Test-Path -LiteralPath (Join-Path (Join-Path (Join-Path $OutputRoot 'runs') $runningId) 'orphan-before.json')));incompleteClaimExplicit=($c.state -eq 'reconciliation_required' -and $c.effectOutcome -eq 'unconfirmed');completedUntouched=($d.state -eq 'completed');pendingUpdateBlocks=$pendingBlocks;committedUpdateUnblocks=$commitUnblocks;heartbeatBeforePendingGate=$gateAfterHeartbeat;busyEffectDefersReconciliation=$busyNoReconcile;releasedEffectReconciles=$afterReleaseReconciles;unknownDriverBlocksRetry=$unknownDriverBlocks;cleanRefusalDoesNotBlock=$cleanRefusalDoesNotBlock;installedBrokerChanged=$false} | ConvertTo-Json -Compress
