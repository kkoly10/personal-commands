param(
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey,
 [Parameter(Mandatory=$true)][string]$StateDir
)
# This one-shot Task Scheduler watchdog is registered before the adoption task
# can stop the only connected worker. It never changes an owner control, task
# action, connection identity, selected release, dispatch or custody record.
$ErrorActionPreference='Stop'
$taskName='Personal Commands Device'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+$sid))
$owned=$false
$receipt=$null
function Fail([string]$Code){throw $Code}
function Hash-Text([string]$Text){
 $hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Assert-Path([string]$Value){
 if(-not [IO.Path]::IsPathRooted($Value) -or $Value.Contains('"') -or $Value.Contains([char]10) -or $Value.Contains([char]13)){Fail 'FLEET_COLD_WATCH_PATH_INVALID'}
 $cursor=[IO.Path]::GetFullPath($Value)
 while($cursor){
  if(Test-Path -LiteralPath $cursor){$item=Get-Item -LiteralPath $cursor -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){Fail 'FLEET_COLD_WATCH_PATH_ALIAS'}}
  $parent=Split-Path $cursor -Parent;if(-not $parent -or $parent -eq $cursor){break};$cursor=$parent
 }
}
function Write-Result([string]$Phase,[string]$Code=''){
 $body=@{schemaVersion=1;operationKey=$OperationKey;phase=$Phase;reasonCode=$Code;at=[DateTime]::UtcNow.ToString('o');taskName=$taskName;taskActionChanged=$false;ownerControlsChanged=$false}
 $target=Join-Path $receipt 'watchdog-result.json'
 if(-not (Test-Path -LiteralPath $target)){
  $temp=$target+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  [IO.File]::WriteAllText($temp,($body|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  Move-Item -LiteralPath $temp -Destination $target -ErrorAction Stop
 }
 return $body
}
function Assert-OwnerControls {
 foreach($root in @($StateDir,(Join-Path $StateDir 'runtime'))){
  foreach($name in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED')){if(Test-Path -LiteralPath (Join-Path $root $name)){Fail 'FLEET_COLD_OWNER_CONTROL_ACTIVE'}}
  $remote=Join-Path $root 'PRIVATE_REMOTE.json'
  if(Test-Path -LiteralPath $remote){
   $item=Get-Item -LiteralPath $remote -Force
   if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -gt 4096){Fail 'FLEET_COLD_OWNER_CONTROL_UNKNOWN'}
   try{$value=Get-Content -LiteralPath $remote -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop}catch{Fail 'FLEET_COLD_OWNER_CONTROL_UNKNOWN'}
   if($value.version -ne 1 -or $value.active -isnot [bool] -or $value.epoch -isnot [long] -and $value.epoch -isnot [int] -or $value.active){Fail 'FLEET_COLD_OWNER_CONTROL_ACTIVE'}
  }
 }
}
function Assert-TaskIdentity {
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 if(@($task.Actions).Count -ne 1){Fail 'FLEET_COLD_TASK_CHANGED'}
 $principal=[string]$task.Principal.UserId
 try{$principalSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{Fail 'FLEET_COLD_TASK_OWNER_UNVERIFIED'}
 if($principalSid -ne $sid){Fail 'FLEET_COLD_TASK_OWNER_MISMATCH'}
 if((Get-PcControlWorkerPath -StateDir $StateDir -TaskName $taskName) -ine (Join-Path $InstallRoot 'scripts\start-device.mjs')){Fail 'FLEET_COLD_TASK_CHANGED'}
 $snapshot=Get-PcDeviceTaskSnapshot -TaskName $taskName
 if((Hash-Text $snapshot.definition) -cne $watch.taskDefinitionSha256){Fail 'FLEET_COLD_TASK_CHANGED'}
 return $task
}
function Assert-NoSelection {
 foreach($file in @((Join-Path $StateDir 'release-channel.json'),(Join-Path $StateDir 'supervisor-handoff.json'),(Join-Path $StateDir 'fresh-fleet-bootstrap.json'))){if(Test-Path -LiteralPath $file){Fail 'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'}}
 foreach($directory in @((Join-Path $StateDir 'runtime-dispatch'),(Join-Path $StateDir 'runtime-custody'),(Join-Path $StateDir 'runtime\fleet-updater\staging'))){
  if(Test-Path -LiteralPath $directory){
   $item=Get-Item -LiteralPath $directory -Force
   if(-not $item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or @(Get-ChildItem -LiteralPath $directory -Force|Select-Object -First 1).Count){Fail 'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'}
  }
 }
}
function Invoke-Rollback([string]$ExpectedSha){
 $arguments=@((Join-Path $InstallRoot 'scripts\windows-cold-fleet-bootstrap.mjs'),'--mode','rollback','--offer',$Offer,'--account-id',$AccountId,'--installed-root',$InstallRoot,'--state-dir',(Join-Path $StateDir 'runtime'),'--connection-state-dir',$StateDir,'--kill-switch-file',(Join-Path $StateDir 'runtime\STOP'),'--runtime-role','desktop','--expected-bootstrap-sha256',$ExpectedSha)
 $lines=@(& (Join-Path $InstallRoot 'runtime\node.exe') @arguments)
 if($lines.Count -ne 1){Fail 'FLEET_COLD_WATCH_ROLLBACK_UNVERIFIED'}
 try{$value=$lines[0]|ConvertFrom-Json -ErrorAction Stop}catch{Fail 'FLEET_COLD_WATCH_ROLLBACK_UNVERIFIED'}
 if($LASTEXITCODE -ne 0 -or $value.rolledBack -ne $true -or $value.bootstrapSha256 -cne $ExpectedSha){Fail 'FLEET_COLD_WATCH_ROLLBACK_UNVERIFIED'}
}
function Read-Preflight {
 $file=Join-Path $receipt 'preflight.json'
 Assert-Path $file
 if(-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file -Force).Length -gt 4096){Fail 'FLEET_COLD_WATCH_PREFLIGHT_MISSING'}
 $value=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($value.schemaVersion -ne 1 -or $value.operationKey -cne $OperationKey -or $value.bootstrapSha256 -cnotmatch '^[a-f0-9]{64}$' -or
  $value.deviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  $value.sourceCommit -cnotmatch '^[a-f0-9]{40}$' -or $value.releaseDigest -cnotmatch '^[a-f0-9]{64}$' -or
  $value.treeDigest -cnotmatch '^[a-f0-9]{64}$'){Fail 'FLEET_COLD_WATCH_PREFLIGHT_CHANGED'}
 return $value
}
function Observe-Supervised($Expected){
 Assert-OwnerControls
 $task=Assert-TaskIdentity
 $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
 $status=Read-PcConnectionStatus -StateDir $StateDir
 if($task.State -ne 'Running' -or -not $task.Settings.Enabled -or $view.status -ne 'connected' -or
  $status.deviceId -cne $Expected.deviceId -or $status.processId -ne $view.processId -or $view.processId -le 0 -or
  $status.supervisor.processId -le 0 -or $status.supervisor.sourceCommit -cne $Expected.sourceCommit -or
  $status.supervisor.releaseDigest -cne $Expected.releaseDigest -or $status.supervisor.treeDigest -cne $Expected.treeDigest -or
  $status.control.effectiveMode -cne 'full'){Fail 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED'}
 $child=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$status.supervisor.processId) -ErrorAction Stop
 $entry=Join-Path $InstallRoot 'src\devices\runtime-child.mjs'
 if(-not $child -or $child.ParentProcessId -ne $view.processId -or -not $child.CommandLine -or
  $child.CommandLine.IndexOf($entry,[StringComparison]::OrdinalIgnoreCase) -lt 0 -or
  $child.CreationDate.ToUniversalTime() -gt (ConvertTo-PcUtcTimestamp $status.updatedAt)){Fail 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED'}
 return @{monitorPid=$view.processId;childPid=$status.supervisor.processId}
}
try{
 Assert-Path $StateDir;$StateDir=[IO.Path]::GetFullPath($StateDir).TrimEnd('\')
 $receipt=Join-Path (Join-Path $StateDir 'fleet-cold-adoptions') $OperationKey
 Assert-Path $receipt
 $requestFile=Join-Path $receipt 'request.json';$watchFile=Join-Path $receipt 'watchdog.json';$xmlFile=Join-Path $receipt 'task-before.xml'
 foreach($file in @($requestFile,$watchFile,$xmlFile)){Assert-Path $file;if(-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file -Force).Length -gt 262144){Fail 'FLEET_COLD_WATCH_EVIDENCE_MISSING'}}
 $request=Get-Content -LiteralPath $requestFile -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 $watch=Get-Content -LiteralPath $watchFile -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($request.schemaVersion -ne 1 -or $watch.schemaVersion -ne 1 -or $request.operationKey -cne $OperationKey -or $watch.operationKey -cne $OperationKey -or $request.stateDir -cne $StateDir -or $watch.taskName -cne $taskName -or $watch.ownerSid -cne $sid -or $watch.originalEnabled -ne $true -or $watch.taskDefinitionSha256 -notmatch '^[a-f0-9]{64}$' -or $watch.taskXmlSha256 -notmatch '^[a-f0-9]{64}$'){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
 $InstallRoot=[string]$request.installRoot;$Offer=[string]$request.offer;$AccountId=[string]$request.accountId
 foreach($file in @($InstallRoot,$Offer)){Assert-Path $file}
 if($InstallRoot -ine (Split-Path $PSScriptRoot -Parent) -or $AccountId -cnotmatch '^[a-f0-9]{64}$' -or $request.offerSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Get-FileHash -LiteralPath $Offer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.offerSha256 -or (Get-FileHash -LiteralPath $xmlFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $watch.taskXmlSha256){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
 . (Join-Path $InstallRoot 'native\windows\device-lifecycle.ps1')
 $deadline=[DateTime]::UtcNow.AddSeconds(120)
 do{
  try{$owned=$mutex.WaitOne(1000)}catch [Threading.AbandonedMutexException]{$owned=$true}
  if($owned){break}
 }while([DateTime]::UtcNow -lt $deadline)
 if(-not $owned){Fail 'FLEET_COLD_WATCH_SETUP_BUSY'}
 $watchResult=Join-Path $receipt 'watchdog-result.json'
 if(Test-Path -LiteralPath $watchResult){
  Assert-Path $watchResult
  if((Get-Item -LiteralPath $watchResult -Force).Length -gt 16384){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
  $prior=Get-Content -LiteralPath $watchResult -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($prior.schemaVersion -ne 1 -or $prior.operationKey -cne $OperationKey -or $prior.taskName -cne $taskName -or $prior.phase -notin @('transaction_finished','supervised_verified','already_connected','restored_legacy','recovery_required')){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
  $prior|ConvertTo-Json -Compress
  exit 0
 }
 $transactionResult=Join-Path $receipt 'result.json'
 if(Test-Path -LiteralPath $transactionResult){
  Assert-Path $transactionResult
  if((Get-Item -LiteralPath $transactionResult -Force).Length -gt 16384){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
  $outcome=Get-Content -LiteralPath $transactionResult -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($outcome.schemaVersion -ne 1 -or $outcome.taskName -cne $taskName -or $outcome.phase -notin @('verified_supervised','rolled_back','not_started','recovery_required')){Fail 'FLEET_COLD_WATCH_EVIDENCE_CHANGED'}
  if($outcome.phase -eq 'verified_supervised'){
   $preflight=Read-Preflight
   $first=Observe-Supervised $preflight
   Start-Sleep -Milliseconds 1000
   $second=Observe-Supervised $preflight
   if($second.monitorPid -ne $first.monitorPid -or $second.childPid -ne $first.childPid){Fail 'FLEET_COLD_WATCH_SUPERVISED_UNSTABLE'}
   Write-Result 'supervised_verified'|ConvertTo-Json -Compress
   exit 0
  }
  if($outcome.phase -ne 'recovery_required'){Write-Result 'transaction_finished'|ConvertTo-Json -Compress;exit 0}
 }
 Assert-OwnerControls
 $task=Assert-TaskIdentity
 $status=Read-PcConnectionStatus -StateDir $StateDir
 $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
 if($view.status -eq 'connected'){
  if(-not $task.Settings.Enabled -or $task.State -ne 'Running'){Fail 'FLEET_COLD_WATCH_CONNECTED_NOT_TASK'}
  if($status.supervisor){
   $preflight=Read-Preflight
   $first=Observe-Supervised $preflight
   Start-Sleep -Milliseconds 1000
   $second=Observe-Supervised $preflight
   if($second.monitorPid -ne $first.monitorPid -or $second.childPid -ne $first.childPid){Fail 'FLEET_COLD_WATCH_SUPERVISED_UNSTABLE'}
   Write-Result 'supervised_verified'|ConvertTo-Json -Compress
   exit 0
  }
  $firstPid=$view.processId
  Start-Sleep -Milliseconds 1000
  Assert-OwnerControls
  $again=Assert-TaskIdentity
  $second=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
  $secondStatus=Read-PcConnectionStatus -StateDir $StateDir
  if($again.State -ne 'Running' -or -not $again.Settings.Enabled -or $second.status -ne 'connected' -or
   $second.processId -ne $firstPid -or $secondStatus.processId -ne $firstPid -or $secondStatus.supervisor){Fail 'FLEET_COLD_WATCH_CONNECTION_UNSTABLE'}
  Write-Result 'already_connected'|ConvertTo-Json -Compress;exit 0
 }
 # A selected or custodied release may have admitted commands. Leave every
 # byte and task state intact for explicit reconciliation.
 Assert-NoSelection
 if($task.State -eq 'Running'){Stop-PcDeviceTaskAndWait -TaskName $taskName}
 elseif($status.processId -is [int] -or $status.processId -is [long]){
  # An orphan worker with the same connected identity cannot be retired by
  # Task Scheduler. Do not start a second worker while it may still execute.
  if(Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$status.processId) -ErrorAction Stop){Fail 'FLEET_COLD_WATCH_ORPHAN_UNVERIFIED'}
 }
 $stoppedTask=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 if($stoppedTask.State -notin @('Ready','Disabled')){Fail 'FLEET_COLD_WATCH_STOP_UNVERIFIED'}
 $priorPid=if(($status.processId -is [int] -or $status.processId -is [long]) -and $status.processId -gt 0){[int]$status.processId}else{0}
 $null=Assert-TaskIdentity
 Assert-OwnerControls
 Assert-NoSelection
 $bootstrap=Join-Path $StateDir 'runtime\fleet-updater\bootstrap.json'
 if(Test-Path -LiteralPath $bootstrap){
  $preflight=Read-Preflight
  Invoke-Rollback $preflight.bootstrapSha256
 }
 $null=Assert-TaskIdentity
 Assert-OwnerControls
 if(-not (Get-PcDeviceTaskSnapshot -TaskName $taskName).enabled){Enable-ScheduledTask -TaskName $taskName|Out-Null}
 $restartStartedAt=[DateTime]::UtcNow
 Start-ScheduledTask -TaskName $taskName
 $deadline=[DateTime]::UtcNow.AddSeconds(50)
 do{
  $null=Assert-TaskIdentity
  Assert-OwnerControls
  $running=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
  $status=Read-PcConnectionStatus -StateDir $StateDir
  $fresh=$false
  try{$fresh=(ConvertTo-PcUtcTimestamp $status.updatedAt) -gt $restartStartedAt}catch{}
  if($running.State -eq 'Running' -and $view.status -eq 'connected' -and $fresh -and
   $view.processId -gt 0 -and $view.processId -ne $priorPid -and $status.processId -eq $view.processId -and
   -not $status.supervisor){Write-Result 'restored_legacy'|ConvertTo-Json -Compress;exit 0}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 Fail 'FLEET_COLD_WATCH_CONNECTION_UNVERIFIED'
}catch{
 $code=if($_.Exception.Message -match '^[A-Z][A-Z0-9_]{0,95}$'){$_.Exception.Message}else{'FLEET_COLD_WATCH_FAILED'}
 if($receipt -and (Test-Path -LiteralPath $receipt -PathType Container)){Write-Result 'recovery_required' $code|ConvertTo-Json -Compress}else{Write-Output (@{schemaVersion=1;phase='recovery_required';reasonCode=$code}|ConvertTo-Json -Compress)}
 exit 2
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
