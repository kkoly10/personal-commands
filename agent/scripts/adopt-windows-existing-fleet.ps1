param(
 [Parameter(Mandatory=$true)][string]$Offer,
 [Parameter(Mandatory=$true)][string]$AccountId,
 [Parameter(Mandatory=$true)][string]$InstallRoot,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedOfferSha256,
 [string]$StateDir=(Join-Path $env:USERPROFILE '.personal-commands-device')
)
# Local operator transaction for an already paired Windows computer. Launch it
# independently of the agent task: stopping a parent agent can kill its child.
# No command here changes Full, Stop, privacy, enrollment, or a task action.
$ErrorActionPreference='Stop'
$taskName='Personal Commands Device'
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+$sid))
$owned=$false
$stopped=$false
$stopConfirmed=$false
$started=$false
$bootstrapSha=$null
$receipt=$null
function Fail([string]$Code){throw $Code}
function Assert-Path([string]$Value){
 if(-not [IO.Path]::IsPathRooted($Value)){Fail 'FLEET_COLD_PATH_INVALID'}
 $cursor=[IO.Path]::GetFullPath($Value)
 while($cursor){
  if(Test-Path -LiteralPath $cursor){$item=Get-Item -LiteralPath $cursor -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){Fail 'FLEET_COLD_PATH_ALIAS'}}
  $parent=Split-Path $cursor -Parent;if(-not $parent -or $parent -eq $cursor){break};$cursor=$parent
 }
}
function Hash-Text([string]$Value){
 $bytes=[Text.Encoding]::UTF8.GetBytes($Value);$hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Write-DurableText([string]$Path,[string]$Value){
 $stream=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{$bytes=[Text.Encoding]::UTF8.GetBytes($Value);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
}
function Assert-ScheduledCaller {
 $name='PersonalCommands.FleetAdopt.'+$OperationKey
 $task=Get-ScheduledTask -TaskName $name -ErrorAction Stop
 $principal=[string]$task.Principal.UserId
 try{$taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{Fail 'FLEET_COLD_CALLER_UNVERIFIED'}
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$PSCommandPath+'" -Offer "'+$Offer+'" -AccountId '+$AccountId+' -InstallRoot "'+$InstallRoot+'" -OperationKey '+$OperationKey+' -ExpectedOfferSha256 '+$ExpectedOfferSha256+' -StateDir "'+$StateDir+'"'
 if($taskSid -cne $sid -or [string]$task.Principal.RunLevel -cne 'Limited' -or
    -not $task.Settings.Enabled -or @($task.Actions).Count -ne 1 -or
    $task.Actions[0].Execute -ine $exe -or $task.Actions[0].Arguments -cne $arguments -or
    $task.Actions[0].WorkingDirectory -ine $receipt){Fail 'FLEET_COLD_CALLER_UNVERIFIED'}
 try{
  $service=New-Object -ComObject Schedule.Service;$service.Connect()
  # The COM collection is one-based. Enumerate it explicitly and avoid the
  # automatic PowerShell $Matches regex variable, which the SID check above
  # also updates.
  for($observation=0;$observation -lt 10;$observation++){
   $running=$service.GetRunningTasks(0);$runningTaskRows=@()
   for($index=1;$index -le $running.Count;$index++){
    $instance=$running.Item($index)
    if([string]$instance.Path -ieq ('\'+$name)){$runningTaskRows+=@{enginePid=[int]$instance.EnginePID}}
   }
   if($runningTaskRows.Count -eq 1 -and $runningTaskRows[0].enginePid -eq $PID){return}
   Start-Sleep -Milliseconds 100
  }
  Fail 'FLEET_COLD_CALLER_UNVERIFIED'
 }catch{Fail 'FLEET_COLD_CALLER_UNVERIFIED'}
}
function Assert-IndependentCaller([int]$WorkerPid){
 Assert-ScheduledCaller
 $seen=@{};$current=$PID
 for($i=0;$i -lt 32;$i++){
  if($seen.ContainsKey($current)){Fail 'FLEET_COLD_CALLER_UNVERIFIED'};$seen[$current]=$true
  try{$process=Get-CimInstance Win32_Process -Filter ('ProcessId='+$current) -ErrorAction Stop}catch{Fail 'FLEET_COLD_CALLER_UNVERIFIED'}
  # Wininit's recorded parent can have exited before the scheduled task
  # inspects it. The exact Task Scheduler EnginePID proof above still binds
  # this live process to the one-use adoption task.
  if(-not $process){if($i -gt 0){return};Fail 'FLEET_COLD_CALLER_UNVERIFIED'}
  if($current -eq $WorkerPid -or [string]$process.CommandLine -match '(?i)(start-device|cloud-device|runtime-child)\.mjs'){Fail 'FLEET_COLD_CALLER_ATTACHED'}
  if($process.ParentProcessId -le 4){return}
  $current=[int]$process.ParentProcessId
 }
 Fail 'FLEET_COLD_CALLER_UNVERIFIED'
}
function Task-Snapshot {
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
 if(@($task.Actions).Count -ne 1){Fail 'FLEET_COLD_TASK_CHANGED'}
 $principal=[string]$task.Principal.UserId
 try{$principalSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{Fail 'FLEET_COLD_TASK_OWNER_UNVERIFIED'}
 if($principalSid -ne $sid){Fail 'FLEET_COLD_TASK_OWNER_MISMATCH'}
 $worker=Get-PcControlWorkerPath -StateDir $StateDir -TaskName $taskName
 if(-not $worker -or $worker -ine (Join-Path $InstallRoot 'scripts\start-device.mjs')){Fail 'FLEET_COLD_TASK_CHANGED'}
 return (Get-PcDeviceTaskSnapshot -TaskName $taskName)
}
function Assert-TaskIdentity([string]$Definition){
 $current=Task-Snapshot
 if($current.definition -cne $Definition){Fail 'FLEET_COLD_TASK_CHANGED'}
 return $current
}
function Assert-WatchdogReady([string]$Definition){
 if(Test-Path -LiteralPath (Join-Path $receipt 'watchdog-result.json')){Fail 'FLEET_COLD_WATCH_ALREADY_RAN'}
 $watch=Get-Content -LiteralPath (Join-Path $receipt 'watchdog.json') -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($watch.schemaVersion -ne 1 -or $watch.operationKey -cne $OperationKey -or $watch.taskName -cne $taskName -or $watch.ownerSid -cne $sid -or $watch.originalEnabled -ne $true -or $watch.taskDefinitionSha256 -cne (Hash-Text $Definition)){Fail 'FLEET_COLD_WATCH_CHANGED'}
 $xmlFile=Join-Path $receipt 'task-before.xml'
 if((Get-FileHash -LiteralPath $xmlFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $watch.taskXmlSha256){Fail 'FLEET_COLD_WATCH_CHANGED'}
 $name='PersonalCommands.FleetWatch.'+$OperationKey
 $task=Get-ScheduledTask -TaskName $name -ErrorAction Stop
 $principal=[string]$task.Principal.UserId
 try{$principalSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{Fail 'FLEET_COLD_WATCH_CHANGED'}
 $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $watchScript=Join-Path $InstallRoot 'scripts\watch-windows-existing-fleet.ps1'
 $arguments='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$watchScript+'" -OperationKey '+$OperationKey+' -StateDir "'+$StateDir+'"'
 if($principalSid -ne $sid -or @($task.Actions).Count -ne 1 -or $task.Actions[0].Execute -ine $exe -or $task.Actions[0].Arguments -cne $arguments -or $task.Actions[0].WorkingDirectory -ine $receipt -or
  -not $task.Settings.Enabled -or -not $task.Settings.StartWhenAvailable -or $task.State -ne 'Ready' -or @($task.Triggers).Count -ne 1 -or
  -not $task.Triggers[0].Enabled -or $task.Triggers[0].CimClass.CimClassName -ne 'MSFT_TaskTimeTrigger' -or
  $task.Triggers[0].Repetition.Interval -or $task.Triggers[0].Repetition.Duration){Fail 'FLEET_COLD_WATCH_CHANGED'}
 try{$limit=if($task.Settings.ExecutionTimeLimit -is [TimeSpan]){$task.Settings.ExecutionTimeLimit}else{[Xml.XmlConvert]::ToTimeSpan([string]$task.Settings.ExecutionTimeLimit)}}catch{Fail 'FLEET_COLD_WATCH_CHANGED'}
 if($limit -lt [TimeSpan]::FromMinutes(1) -or $limit -gt [TimeSpan]::FromMinutes(5)){Fail 'FLEET_COLD_WATCH_CHANGED'}
 try{$at=[DateTimeOffset]::Parse($task.Triggers[0].StartBoundary)}catch{Fail 'FLEET_COLD_WATCH_CHANGED'}
 if($at.UtcDateTime -le [DateTime]::UtcNow.AddSeconds(30) -or $at.UtcDateTime -gt [DateTime]::UtcNow.AddMinutes(5.5)){Fail 'FLEET_COLD_WATCH_EXPIRED'}
}
function Assert-OwnerControls {
 foreach($root in @($StateDir,(Join-Path $StateDir 'runtime'))){
  foreach($name in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED')){if(Test-Path -LiteralPath (Join-Path $root $name)){Fail 'FLEET_COLD_OWNER_CONTROL_ACTIVE'}}
  $remote=Join-Path $root 'PRIVATE_REMOTE.json'
  if(Test-Path -LiteralPath $remote){
   $item=Get-Item -LiteralPath $remote -Force
   if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint -or $item.Length -gt 4096){Fail 'FLEET_COLD_OWNER_CONTROL_UNKNOWN'}
   try{$value=Get-Content -LiteralPath $remote -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop}catch{Fail 'FLEET_COLD_OWNER_CONTROL_UNKNOWN'}
   if($value.version -ne 1 -or $value.active -isnot [bool] -or $value.epoch -isnot [long] -and $value.epoch -isnot [int]){Fail 'FLEET_COLD_OWNER_CONTROL_UNKNOWN'}
   if($value.active){Fail 'FLEET_COLD_OWNER_CONTROL_ACTIVE'}
  }
 }
}
function Invoke-Bootstrap([string]$Mode,[string]$ExpectedSha=''){
 $arguments=@($helper,'--mode',$Mode,'--offer',$Offer,'--account-id',$AccountId,'--installed-root',$InstallRoot,'--state-dir',(Join-Path $StateDir 'runtime'),'--connection-state-dir',$StateDir,'--kill-switch-file',(Join-Path $StateDir 'runtime\STOP'),'--runtime-role','desktop')
 if($ExpectedSha){$arguments+=@('--expected-bootstrap-sha256',$ExpectedSha)}
 $lines=@(& $node @arguments)
 if($lines.Count -ne 1){Fail 'FLEET_COLD_BOOTSTRAP_FAILED'}
 try{$result=$lines[0]|ConvertFrom-Json -ErrorAction Stop}catch{Fail 'FLEET_COLD_BOOTSTRAP_INVALID'}
 if($result.error){if($result.error.code -match '^[A-Z][A-Z0-9_]{0,95}$'){Fail $result.error.code};Fail 'FLEET_COLD_BOOTSTRAP_FAILED'}
 if($LASTEXITCODE -ne 0 -or $result.bootstrapSha256 -notmatch '^[a-f0-9]{64}$' -or $result.deviceId -notmatch '^[a-f0-9-]{36}$' -or $Mode -ne 'rollback' -and ($result.sourceCommit -cnotmatch '^[a-f0-9]{40}$' -or $result.releaseDigest -cnotmatch '^[a-f0-9]{64}$' -or $result.treeDigest -cnotmatch '^[a-f0-9]{64}$')){Fail 'FLEET_COLD_BOOTSTRAP_INVALID'}
 return $result
}
function Wait-Supervised([string]$Definition,$Expected,[int]$Seconds=50){
 $deadline=[DateTime]::UtcNow.AddSeconds($Seconds)
 do{
  $null=Assert-TaskIdentity $Definition
  Assert-OwnerControls
  $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
  $status=Read-PcConnectionStatus -StateDir $StateDir
  if($view.status -eq 'connected' -and $status.supervisor -and $status.deviceId -eq $Expected.deviceId -and
   $status.supervisor.sourceCommit -ceq $Expected.sourceCommit -and $status.supervisor.releaseDigest -ceq $Expected.releaseDigest -and
   $status.supervisor.treeDigest -ceq $Expected.treeDigest -and $status.supervisor.processId -gt 0 -and
   $status.control.effectiveMode -eq 'full'){return $view}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 Fail 'FLEET_COLD_SUPERVISED_CONNECTION_UNVERIFIED'
}
function Wait-Legacy([string]$Definition,[int]$OldPid,[DateTime]$RestartedAt,[int]$Seconds=50){
 $deadline=[DateTime]::UtcNow.AddSeconds($Seconds)
 do{
  $null=Assert-TaskIdentity $Definition
  $task=Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  $view=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
  $status=Read-PcConnectionStatus -StateDir $StateDir
  if($task.State -eq 'Running' -and $view.status -eq 'connected' -and $view.processId -ne $OldPid -and
   (ConvertTo-PcUtcTimestamp $view.updatedAt) -gt $RestartedAt -and -not $status.supervisor){return $view}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 Fail 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED'
}
function Write-Receipt([string]$Phase,[string]$Code=''){
 $body=@{schemaVersion=1;operationKey=$OperationKey;phase=$Phase;reasonCode=$Code;at=[DateTime]::UtcNow.ToString('o');taskName=$taskName;taskXmlSha256=$taskXmlSha;bootstrapSha256=$bootstrapSha;installRoot=$InstallRoot;oldTaskActionPreserved=$true;ownerControlsChanged=$false}
 [IO.File]::WriteAllText((Join-Path $receipt 'result.json'),($body|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 return $body
}
try{
 if($AccountId -cnotmatch '^[a-f0-9]{64}$'){Fail 'FLEET_COLD_ACCOUNT_INVALID'}
 foreach($name in @('InstallRoot','StateDir','Offer')){$value=Get-Variable -Name $name -ValueOnly;Assert-Path $value}
 $InstallRoot=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\');$StateDir=[IO.Path]::GetFullPath($StateDir).TrimEnd('\')
 if((Get-FileHash -LiteralPath $Offer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $ExpectedOfferSha256){Fail 'FLEET_COLD_OFFER_CHANGED'}
 if($InstallRoot -ieq $StateDir -or $InstallRoot.StartsWith($StateDir+'\',[StringComparison]::OrdinalIgnoreCase) -or $StateDir.StartsWith($InstallRoot+'\',[StringComparison]::OrdinalIgnoreCase)){Fail 'FLEET_COLD_STATE_CODE_OVERLAP'}
 $node=Join-Path $InstallRoot 'runtime\node.exe';$helper=Join-Path $InstallRoot 'scripts\windows-cold-fleet-bootstrap.mjs'
 foreach($file in @($node,$helper,$Offer)){if(-not (Test-Path -LiteralPath $file -PathType Leaf)){Fail 'FLEET_COLD_INPUT_MISSING'}}
 $receipt=Join-Path (Join-Path $StateDir 'fleet-cold-adoptions') $OperationKey
 if(-not (Test-Path -LiteralPath $receipt -PathType Container)){Fail 'FLEET_COLD_REQUEST_MISSING'}
 $request=Get-Content -LiteralPath (Join-Path $receipt 'request.json') -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($request.schemaVersion -ne 1 -or $request.operationKey -cne $OperationKey -or $request.offer -cne $Offer -or $request.offerSha256 -cne $ExpectedOfferSha256 -or $request.accountId -cne $AccountId -or $request.installRoot -cne $InstallRoot -or $request.stateDir -cne $StateDir){Fail 'FLEET_COLD_REQUEST_CHANGED'}
 if($request.runnerSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.runnerSha256){Fail 'FLEET_COLD_RUNNER_CHANGED'}
 if(Test-Path -LiteralPath (Join-Path $receipt 'result.json')){Fail 'FLEET_COLD_ALREADY_RUN'}
 . (Join-Path $InstallRoot 'native\windows\device-lifecycle.ps1')
 try{$owned=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
 if(-not $owned){Fail 'FLEET_COLD_SETUP_BUSY'}
 $before=Task-Snapshot
 if(-not $before.enabled){Fail 'FLEET_COLD_TASK_DISABLED'}
 Assert-OwnerControls
 $oldView=Get-PcConnectionView -StateDir $StateDir -WorkerPath (Join-Path $InstallRoot 'scripts\start-device.mjs')
 if($oldView.status -ne 'connected' -or $oldView.control.effectiveMode -ne 'full'){Fail 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED'}
 Assert-IndependentCaller ([int]$oldView.processId)
 $oldStatus=Read-PcConnectionStatus -StateDir $StateDir
 if($oldStatus.supervisor){Fail 'FLEET_COLD_ALREADY_SUPERVISED'}
 $originalXml=Export-ScheduledTask -TaskName $taskName
 $taskXmlSha=Hash-Text $originalXml
 $definition=$before.definition
 $xmlFile=Join-Path $receipt 'task-before.xml'
 if((Get-FileHash -LiteralPath $xmlFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $taskXmlSha){Fail 'FLEET_COLD_TASK_CHANGED'}
 Assert-WatchdogReady $definition
 Disable-ScheduledTask -TaskName $taskName|Out-Null
 $stopped=$true
 Stop-PcDeviceTaskAndWait -TaskName $taskName
 $stopConfirmed=$true
 $afterStop=Assert-TaskIdentity $definition
 if($afterStop.enabled){Fail 'FLEET_COLD_TASK_STOP_UNVERIFIED'}
 Assert-OwnerControls
 $preflight=Invoke-Bootstrap 'preflight'
 if(-not $preflight.preflight -or $preflight.configured){Fail 'FLEET_COLD_PREFLIGHT_INVALID'}
 $bootstrapSha=[string]$preflight.bootstrapSha256
 Write-DurableText (Join-Path $receipt 'preflight.json') (@{schemaVersion=1;operationKey=$OperationKey;bootstrapSha256=$bootstrapSha;deviceId=$preflight.deviceId;sourceCommit=$preflight.sourceCommit;releaseDigest=$preflight.releaseDigest;treeDigest=$preflight.treeDigest}|ConvertTo-Json -Compress)
 $committed=Invoke-Bootstrap 'commit'
 if(-not $committed.configured -or $committed.bootstrapSha256 -cne $bootstrapSha -or $committed.deviceId -ne $preflight.deviceId){Fail 'FLEET_COLD_COMMIT_INVALID'}
 $null=Assert-TaskIdentity $definition;Assert-OwnerControls
 Enable-ScheduledTask -TaskName $taskName|Out-Null
 $started=$true
 Start-ScheduledTask -TaskName $taskName
 $null=Wait-Supervised $definition $preflight
 $result=Write-Receipt 'verified_supervised'
 $result|ConvertTo-Json -Compress
}catch{
 $code=if($_.Exception.Message -match '^[A-Z][A-Z0-9_]{0,95}$'){$_.Exception.Message}else{'FLEET_COLD_ADOPTION_FAILED'}
 if($receipt -and $stopped){
  if(-not $stopConfirmed){
   $result=Write-Receipt 'recovery_required' $code
   $result|ConvertTo-Json -Compress
   exit 2
  }
  if($started){
   # Start-ScheduledTask can report failure after starting the new monitor.
   # It may already have selected a release or admitted work. Leave it running
   # for the independent watchdog to inspect instead of cutting its only
   # connection before this process can prove the cold rollback boundary.
   $result=Write-Receipt 'recovery_required' $code
   $result|ConvertTo-Json -Compress
   exit 2
  }
  try{
   $null=Assert-TaskIdentity $definition
   Assert-OwnerControls
   $bootstrap=Join-Path $StateDir 'runtime\fleet-updater\bootstrap.json'
   if($bootstrapSha -and (Test-Path -LiteralPath $bootstrap)){$null=Invoke-Bootstrap 'rollback' $bootstrapSha}
   $null=Assert-TaskIdentity $definition
   Enable-ScheduledTask -TaskName $taskName|Out-Null
   $legacyRestartedAt=[DateTime]::UtcNow
   Start-ScheduledTask -TaskName $taskName
   $null=Wait-Legacy $definition ([int]$oldView.processId) $legacyRestartedAt
   $result=Write-Receipt 'rolled_back' $code
   $result|ConvertTo-Json -Compress
   exit 1
  }catch{
   # A selected/custodied release or changed owner control forbids deleting the
   # bootstrap. Keep the exact task/offer/receipt for local reconciliation.
   $rollbackCode=if($_.Exception.Message -match '^[A-Z][A-Z0-9_]{0,95}$'){$_.Exception.Message}else{'FLEET_COLD_RECOVERY_UNVERIFIED'}
   if($rollbackCode -eq 'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'){
    try{$null=Assert-TaskIdentity $definition;Assert-OwnerControls;Enable-ScheduledTask -TaskName $taskName|Out-Null;Start-ScheduledTask -TaskName $taskName}catch{}
   }
   $result=Write-Receipt 'recovery_required' $rollbackCode
   $result|ConvertTo-Json -Compress
   exit 2
  }
 }
 if($receipt -and -not (Test-Path -LiteralPath (Join-Path $receipt 'result.json'))){
  $result=Write-Receipt 'not_started' $code
  $result|ConvertTo-Json -Compress
  exit 1
 }
 throw
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
