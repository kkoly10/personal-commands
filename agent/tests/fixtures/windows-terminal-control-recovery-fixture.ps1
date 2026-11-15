param(
 [Parameter(Mandatory=$true)][string]$ContinuationSource,
 [Parameter(Mandatory=$true)][string]$ReadinessSource,
 [Parameter(Mandatory=$true)][string]$TicketSource,
 [Parameter(Mandatory=$true)][string]$FixtureRoot
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
. $ReadinessSource
. $TicketSource
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile($ContinuationSource,[ref]$tokens,[ref]$errors)
if(@($errors).Count -ne 0){throw 'CONTINUATION_PARSE_FAILED'}
foreach($name in @('CheckOwnerControl','ConfirmOldBrokerAvailable','ReserveAttempt')){
 $found=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $name},$true))
 if($found.Count -ne 1){throw 'CONTINUATION_FUNCTION_MISSING'}
 Invoke-Expression $found[0].Extent.Text
}
function Sha([string]$Path){return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Fail([string]$Code){throw $Code}
$state=Join-Path $FixtureRoot 'state'
[void][IO.Directory]::CreateDirectory($state)
$selection=Join-Path $state 'full-control.json'
function WriteFull([string]$Mode){
 $value=[ordered]@{version=1;mode=$Mode;noticeVersion=1;confirmedOnDevice=$true;updatedAt='2026-11-06T08:00:00Z'}
 [IO.File]::WriteAllText($selection,($value|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
}
WriteFull 'full'
$manifest=Join-Path $FixtureRoot 'old-manifest.json'
[IO.File]::WriteAllText($manifest,'{"old":"verified fixture"}',[Text.UTF8Encoding]::new($false))
$device='168acccf-016e-492c-8543-26b8b33c7049'
$plan=[pscustomobject]@{oldManifestSha256=(Sha $manifest);deviceId=$device;coldLifetime=[pscustomobject]@{oldNative=[pscustomobject]@{payloadHashes=[pscustomobject]@{'windows-maintenance.ps1'=('a'*64)};processHostSha256=('b'*64)}}}
$script:runs=0
$task=[pscustomobject]@{State=1}
$task|Add-Member -MemberType ScriptMethod -Name Run -Value {param($unused) $script:runs++;return $true}
function Get-MaintenanceBrokerReadiness([string]$StateDirectory){return [pscustomobject]@{ready=($script:runs -gt 0);sourceSha256=('a'*64);processHostSha256=('b'*64);adminTicketEnabled=$true;adminDeviceId=$device}}
function Refuse([string]$Expected,[scriptblock]$Operation){
 try{& $Operation;throw 'UNEXPECTED_ACCEPT'}catch{if($_.Exception.Message -cne $Expected){throw}}
}
# The pre-arm Full bytes differ after an owner reselects Full, while current
# controls still permit restoring the unchanged old broker.
$oldContext=[pscustomobject]@{controlSha256=('0'*64);privateSha256=$null}
Refuse 'MAINTENANCE_COLD_CONTROL_CHANGED' {CheckOwnerControl $oldContext $state}
ConfirmOldBrokerAvailable $plan $state $manifest $task
if($script:runs -ne 1){throw 'OLD_BROKER_NOT_RESTARTED'}
$script:runs=0
[IO.File]::WriteAllText((Join-Path $state 'KILL_SWITCH'),'stop')
Refuse 'OWNER_CONTROL_STOPPED' {ConfirmOldBrokerAvailable $plan $state $manifest $task}
if($script:runs -ne 0){throw 'STOP_ALLOWED_RESTART'}
[IO.File]::Delete((Join-Path $state 'KILL_SWITCH'))
[IO.File]::WriteAllText((Join-Path $state 'PRIVATE_HUMAN'),'private')
Refuse 'OWNER_CONTROL_STOPPED' {ConfirmOldBrokerAvailable $plan $state $manifest $task}
if($script:runs -ne 0){throw 'PRIVATE_ALLOWED_RESTART'}
[IO.File]::Delete((Join-Path $state 'PRIVATE_HUMAN'))
[IO.File]::WriteAllText((Join-Path $state 'PRIVATE_REMOTE.json'),'{"version":1,"active":true,"epoch":1}')
Refuse 'OWNER_CONTROL_STOPPED' {ConfirmOldBrokerAvailable $plan $state $manifest $task}
if($script:runs -ne 0){throw 'REMOTE_PRIVATE_ALLOWED_RESTART'}
[IO.File]::Delete((Join-Path $state 'PRIVATE_REMOTE.json'))
WriteFull 'restricted'
Refuse 'OWNER_FULL_CONTROL_REQUIRED' {ConfirmOldBrokerAvailable $plan $state $manifest $task}
if($script:runs -ne 0){throw 'RESTRICTED_ALLOWED_RESTART'}
WriteFull 'full'
[IO.File]::AppendAllText($manifest,' ')
Refuse 'MAINTENANCE_COLD_OLD_BROKER_CHANGED' {ConfirmOldBrokerAvailable $plan $state $manifest $task}
if($script:runs -ne 0){throw 'CHANGED_BROKER_ALLOWED_RESTART'}

# The real pending-journal branch checks controls before ReserveAttempt. Use
# the actual extracted functions with a create-only fixture writer to prove
# three blocked restarts cannot exhaust its bounded attempt slots.
function Write-MaintenanceProtectedJson([string]$Path,$Value,[string]$ReaderSid){
 if(Test-Path -LiteralPath $Path){throw 'ATTEMPT_ALREADY_EXISTS'}
 [IO.File]::WriteAllText($Path,($Value|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
}
$attemptRoot=Join-Path $FixtureRoot 'attempts'
[void][IO.Directory]::CreateDirectory($attemptRoot)
$planHash='a'*64;$goHash='b'*64;$ownerSid='S-1-5-21-1-2-3-4'
WriteFull 'full'
$frozen=[pscustomobject]@{controlSha256=(Sha $selection);privateSha256=$null}
$changed=Get-Content -LiteralPath $selection -Raw|ConvertFrom-Json
$changed.updatedAt='2026-11-06T08:01:00Z'
[IO.File]::WriteAllText($selection,($changed|ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
for($i=0;$i -lt 3;$i++){
 Refuse 'MAINTENANCE_COLD_CONTROL_CHANGED' {CheckOwnerControl $frozen $state;$null=ReserveAttempt $attemptRoot $planHash $goHash $ownerSid}
}
WriteFull 'full'
foreach($marker in @('KILL_SWITCH','PRIVATE_HUMAN')){
 [IO.File]::WriteAllText((Join-Path $state $marker),'active')
 for($i=0;$i -lt 3;$i++){
  Refuse 'OWNER_CONTROL_STOPPED' {CheckOwnerControl $frozen $state;$null=ReserveAttempt $attemptRoot $planHash $goHash $ownerSid}
 }
 [IO.File]::Delete((Join-Path $state $marker))
}
[IO.File]::WriteAllText((Join-Path $state 'PRIVATE_REMOTE.json'),'{"version":1,"active":true,"epoch":1}')
for($i=0;$i -lt 3;$i++){
 Refuse 'OWNER_CONTROL_STOPPED' {CheckOwnerControl $frozen $state;$null=ReserveAttempt $attemptRoot $planHash $goHash $ownerSid}
}
[IO.File]::Delete((Join-Path $state 'PRIVATE_REMOTE.json'))
WriteFull 'restricted'
for($i=0;$i -lt 3;$i++){
 Refuse 'OWNER_FULL_CONTROL_REQUIRED' {CheckOwnerControl $frozen $state;$null=ReserveAttempt $attemptRoot $planHash $goHash $ownerSid}
}
if(@(Get-ChildItem -LiteralPath $attemptRoot -Force).Count -ne 0){throw 'BLOCKED_CONTROL_CONSUMED_ATTEMPT'}
WriteFull 'full'
CheckOwnerControl $frozen $state
if((ReserveAttempt $attemptRoot $planHash $goHash $ownerSid) -ne 1 -or
 @(Get-ChildItem -LiteralPath $attemptRoot -Force).Count -ne 1){throw 'FIRST_ATTEMPT_NOT_AVAILABLE'}
@{changedFullRecovered=$true;stopBlocked=$true;privateBlocked=$true;remotePrivateBlocked=$true;restrictedBlocked=$true;changedBrokerBlocked=$true;pendingAttemptsPreserved=$true;targetUpdaterContacted=$false}|ConvertTo-Json -Compress
