param(
 [Parameter(Mandatory=$true)][string]$StateDir,
 [Parameter(Mandatory=$true)][string]$DeviceStateDir,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey
)
# A bounded repeating Task Scheduler task registered before the independent
# installer starts. It can restart the exact old task only when setup never selected the
# new task. An uncertain new start is retained for reconciliation.
$ErrorActionPreference='Stop'
$primary='Personal Commands Device'
$directory=Join-Path (Join-Path $StateDir 'installer-handoffs') $OperationKey
$requestFile=Join-Path $directory 'request.json'
$resultFile=Join-Path $directory 'watchdog-result.json'
$deferLimitMinutes=23*60
$mutex=New-Object Threading.Mutex($false,('Local\PersonalCommands.Install.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value))
$owned=$false
function Hash-Text([string]$Value){
 $hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Owner-Control-Digest {
 $rows=@()
 foreach($base in @($StateDir,$DeviceStateDir,(Join-Path $DeviceStateDir 'runtime'))){
  foreach($name in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','PRIVATE_REMOTE.json','full-control.json')){
   $file=Join-Path $base $name
   if(Test-Path -LiteralPath $file){
    $item=Get-Item -LiteralPath $file -Force
    if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'INSTALLER_OWNER_CONTROL_CHANGED'}
    $rows+=($file+'='+(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash)
   }else{$rows+=($file+'=<absent>')}
  }
 }
 return (Hash-Text ($rows -join [Environment]::NewLine))
}
function Disarm-Watchdog {
 try{
  $name='PersonalCommands.InstallerWatch.'+$OperationKey
  $task=Get-ScheduledTask -TaskName $name -ErrorAction Stop
  if(@($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments.IndexOf(('"'+$PSCommandPath+'"'),[StringComparison]::OrdinalIgnoreCase) -lt 0){throw 'INSTALLER_WATCH_TASK_CHANGED'}
  $principal=[string]$task.Principal.UserId
  $taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}
  if($taskSid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){throw 'INSTALLER_WATCH_TASK_CHANGED'}
  $service=New-Object -ComObject Schedule.Service;$service.Connect()
  $folder=$service.GetFolder('\')
  # A failed or early CIM response does not establish the durable task state.
  # Report success only after the exact registered task reports Disabled.
  for($attempt=0;$attempt -lt 3;$attempt++){
   $registered=$folder.GetTask($name)
   if(-not $registered.Enabled){return}
   try{Disable-ScheduledTask -TaskName $name -ErrorAction Stop|Out-Null}catch{}
   for($observation=0;$observation -lt 10;$observation++){
    if(-not $folder.GetTask($name).Enabled){return}
    Start-Sleep -Milliseconds 100
   }
   # Recheck the action and owner before trying the direct COM setter.
   $current=Get-ScheduledTask -TaskName $name -ErrorAction Stop
   $currentPrincipal=[string]$current.Principal.UserId
   $currentSid=if($currentPrincipal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($currentPrincipal)).Value}else{(New-Object Security.Principal.NTAccount($currentPrincipal)).Translate([Security.Principal.SecurityIdentifier]).Value}
   if(@($current.Actions).Count -ne 1 -or $current.Actions[0].Arguments.IndexOf(('"'+$PSCommandPath+'"'),[StringComparison]::OrdinalIgnoreCase) -lt 0 -or
      $currentSid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value){throw 'INSTALLER_WATCH_TASK_CHANGED'}
   try{$folder.GetTask($name).Enabled=$false}catch{}
   if(-not $folder.GetTask($name).Enabled){return}
   Start-Sleep -Milliseconds 250
  }
  throw 'INSTALLER_WATCH_DISARM_UNVERIFIED'
 }catch{throw 'INSTALLER_WATCH_DISARM_UNVERIFIED'}
}
function Write-Result([string]$Phase,[string]$Reason=''){
 $result=@{schemaVersion=1;operationKey=$OperationKey;phase=$Phase;reasonCode=$Reason;taskName=$primary;requestSha256=(Get-FileHash -LiteralPath $requestFile -Algorithm SHA256).Hash.ToLowerInvariant();watchdogSha256=$request.watchdogSha256;at=[DateTime]::UtcNow.ToString('o')}
 if(-not (Test-Path -LiteralPath $resultFile)){
  $temporary=$resultFile+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  [IO.File]::WriteAllText($temporary,($result|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  Move-Item -LiteralPath $temporary -Destination $resultFile -ErrorAction Stop
 }
 Disarm-Watchdog
 $result|ConvertTo-Json -Compress
}
function Assert-Task([string]$ExpectedWorker,[string]$ExpectedRunLevel){
 $task=Get-ScheduledTask -TaskName $primary -ErrorAction Stop
 if(@($task.Actions).Count -ne 1){throw 'INSTALLER_TASK_CHANGED'}
 $principal=[string]$task.Principal.UserId
 try{$taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{throw 'INSTALLER_TASK_OWNER_UNVERIFIED'}
 if($taskSid -ne $request.ownerSid -or [string]$task.Principal.RunLevel -cne $ExpectedRunLevel -or
    (Get-PcControlWorkerPath -StateDir $DeviceStateDir -TaskName $primary) -ine $ExpectedWorker){throw 'INSTALLER_TASK_CHANGED'}
 return $task
}
function Wait-OldConnection([int]$PreviousPid,[DateTime]$RestartedAt){
 $deadline=[DateTime]::UtcNow.AddSeconds(50)
 do{
  $task=Assert-Task ([string]$request.previousWorkerPath) ([string]$request.previousRunLevel)
  $snapshot=Get-PcDeviceTaskSnapshot -TaskName $primary
  $view=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath ([string]$request.previousWorkerPath)
  if($task.State -eq 'Running' -and $snapshot.enabled -and (Hash-Text $snapshot.definition) -ceq $request.previousTaskDefinitionSha256 -and
     $view.status -eq 'connected' -and $view.processId -gt 0 -and $view.processId -ne $PreviousPid -and
     $view.deviceId -ceq $request.previousDeviceId -and $view.control.effectiveMode -ceq $request.previousMode -and
     (ConvertTo-PcUtcTimestamp $view.updatedAt) -gt $RestartedAt){return $true}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 throw 'INSTALLER_OLD_CONNECTION_UNVERIFIED'
}
try{
 $StateDir=[IO.Path]::GetFullPath($StateDir).TrimEnd('\');$DeviceStateDir=[IO.Path]::GetFullPath($DeviceStateDir).TrimEnd('\')
 foreach($location in @($StateDir,$DeviceStateDir,$directory)){
  $cursor=$location
  while($cursor){
   if(Test-Path -LiteralPath $cursor){$item=Get-Item -LiteralPath $cursor -Force;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'INSTALLER_WATCH_PATH_ALIAS'}}
   $parent=Split-Path $cursor -Parent;if(-not $parent -or $parent -eq $cursor){break};$cursor=$parent
  }
 }
 if(-not (Test-Path -LiteralPath $requestFile -PathType Leaf) -or (Get-Item -LiteralPath $requestFile -Force).Length -gt 8192){throw 'INSTALLER_WATCH_REQUEST_MISSING'}
 $request=Get-Content -LiteralPath $requestFile -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 $oldXml=Join-Path $directory 'task-before.xml';$lifecycle=Join-Path $directory 'device-lifecycle.ps1'
 if($request.schemaVersion -ne 1 -or $request.operationKey -cne $OperationKey -or $request.silentUpdate -ne $true -or
    $request.deviceStateDir -ine $DeviceStateDir -or $request.ownerSid -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -or
    $request.previousRunLevel -notin @('Limited','Highest') -or
    $request.expectedSourceCommit -cnotmatch '^[a-f0-9]{40}$' -or $request.previousTaskDefinitionSha256 -cnotmatch '^[a-f0-9]{64}$' -or
    $request.previousTaskXmlSha256 -cnotmatch '^[a-f0-9]{64}$' -or $request.previousDeviceId -cnotmatch '^[a-f0-9-]{36}$' -or
    $request.previousProcessId -le 0 -or $request.ownerControlDigest -cnotmatch '^[a-f0-9]{64}$' -or
    $request.previousSessionId -isnot [int] -and $request.previousSessionId -isnot [long] -or $request.previousSessionId -lt 0 -or
    (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.watchdogSha256 -or
    (Get-FileHash -LiteralPath $oldXml -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.previousTaskXmlSha256 -or
    (Get-FileHash -LiteralPath $lifecycle -Algorithm SHA256).Hash.ToLowerInvariant() -cne $request.lifecycleSha256){throw 'INSTALLER_WATCH_REQUEST_CHANGED'}
 . $lifecycle
 $deadline=[DateTime]::UtcNow.AddSeconds(120)
 do{
  try{$owned=$mutex.WaitOne(1000)}catch [Threading.AbandonedMutexException]{$owned=$true}
  if($owned){break}
 }while([DateTime]::UtcNow -lt $deadline)
 if(-not $owned){
  if(([DateTime]::UtcNow-(ConvertTo-PcUtcTimestamp $request.at)).TotalMinutes -lt $deferLimitMinutes){@{schemaVersion=1;phase='pending_setup';operationKey=$OperationKey}|ConvertTo-Json -Compress;exit 3}
  throw 'INSTALLER_WATCH_SETUP_BUSY'
 }
 if(Test-Path -LiteralPath $resultFile){
  $priorFile=Get-Item -LiteralPath $resultFile -Force
  if($priorFile.PSIsContainer -or $priorFile.Attributes -band [IO.FileAttributes]::ReparsePoint -or $priorFile.Length -gt 4096){throw 'INSTALLER_WATCH_RESULT_CHANGED'}
  $prior=Get-Content -LiteralPath $resultFile -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  if($prior.schemaVersion -ne 1 -or $prior.operationKey -cne $OperationKey -or $prior.taskName -cne $primary -or
     $prior.requestSha256 -cne (Get-FileHash -LiteralPath $requestFile -Algorithm SHA256).Hash.ToLowerInvariant() -or
     $prior.watchdogSha256 -cne $request.watchdogSha256 -or
     $prior.phase -notin @('new_legacy_connected','old_connected','old_restored','recovery_required')){throw 'INSTALLER_WATCH_RESULT_CHANGED'}
  Disarm-Watchdog
  $prior|ConvertTo-Json -Compress
  if($prior.phase -eq 'recovery_required'){exit 2}else{exit 0}
 }
 if((Owner-Control-Digest) -cne $request.ownerControlDigest){throw 'INSTALLER_OWNER_CONTROL_CHANGED'}
 $runnerTask=Get-ScheduledTask -TaskName ('PersonalCommands.Installer.'+$OperationKey) -ErrorAction SilentlyContinue
 if($runnerTask -and $runnerTask.State -eq 'Running'){
  if(([DateTime]::UtcNow-(ConvertTo-PcUtcTimestamp $request.at)).TotalMinutes -lt $deferLimitMinutes){@{schemaVersion=1;phase='pending_installer';operationKey=$OperationKey}|ConvertTo-Json -Compress;exit 3}
  throw 'INSTALLER_WATCH_INSTALLER_STILL_RUNNING'
 }
 $worker=Get-PcControlWorkerPath -StateDir $DeviceStateDir -TaskName $primary
 $oldWorker=[string]$request.previousWorkerPath
 $newWorker=Join-Path $env:USERPROFILE ('PersonalCommands\releases\'+$request.expectedSourceCommit+'\agent\scripts\start-device.mjs')
 $liveWorkers=@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop)
 foreach($candidate in $liveWorkers){
  if(-not $candidate.CommandLine -and $candidate.SessionId -eq $request.previousSessionId){throw 'INSTALLER_ORPHAN_WORKER_UNVERIFIED'}
 }
 if($worker -ieq $newWorker){
  $journal=Join-Path $DeviceStateDir 'installation.json'
  if(-not (Test-Path -LiteralPath $journal -PathType Leaf) -or (Get-Item -LiteralPath $journal -Force).Length -gt 8192){throw 'INSTALLER_JOURNAL_UNVERIFIED'}
  $record=Get-Content -LiteralPath $journal -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  foreach($candidate in $liveWorkers){if($candidate.CommandLine -and $candidate.CommandLine.IndexOf(('"'+$oldWorker+'"'),[StringComparison]::OrdinalIgnoreCase) -ge 0){throw 'INSTALLER_ORPHAN_WORKER_UNVERIFIED'}}
  $task=Assert-Task $newWorker 'Limited'
  $newSnapshot=Get-PcDeviceTaskSnapshot -TaskName $primary
  $view=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $newWorker
  if($record.schemaVersion -ne 1 -or $record.taskName -cne $primary -or
     $record.sourceCommit -cne $request.expectedSourceCommit -or $record.phase -notin @('verified','start_attempted','recovery_required') -or
     $record.newTaskDefinitionSha256 -cnotmatch '^[a-f0-9]{64}$' -or
     $record.newTaskDefinitionSha256 -cne (Hash-Text $newSnapshot.definition)){throw 'INSTALLER_NEW_TASK_UNVERIFIED'}
  if($task.State -eq 'Running' -and $task.Settings.Enabled -and $view.status -eq 'connected' -and
     $view.processId -gt 0 -and $view.processId -ne $request.previousProcessId -and
     $view.deviceId -ceq $request.previousDeviceId -and $view.control.effectiveMode -ceq $request.previousMode -and
     $view.control.sourceCommit -ceq $request.expectedSourceCommit -and
     -not $view.supervisor -and -not (Test-Path -LiteralPath (Join-Path $DeviceStateDir 'runtime\fleet-updater\bootstrap.json')) -and
     -not (Test-Path -LiteralPath (Join-Path $DeviceStateDir 'release-channel.json'))){
   Write-Result 'new_legacy_connected';exit 0
  }
  throw 'INSTALLER_NEW_CONNECTION_UNVERIFIED'
 }
 if($worker -ine $oldWorker){throw 'INSTALLER_TASK_CHANGED'}
 foreach($candidate in $liveWorkers){if($candidate.CommandLine -and $candidate.CommandLine.IndexOf(('"'+$newWorker+'"'),[StringComparison]::OrdinalIgnoreCase) -ge 0){throw 'INSTALLER_ORPHAN_WORKER_UNVERIFIED'}}
 $task=Assert-Task $oldWorker ([string]$request.previousRunLevel)
 $snapshot=Get-PcDeviceTaskSnapshot -TaskName $primary
 if((Hash-Text $snapshot.definition) -cne $request.previousTaskDefinitionSha256){throw 'INSTALLER_TASK_CHANGED'}
 $view=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $oldWorker
 if($task.State -eq 'Running' -and $snapshot.enabled -and $view.status -eq 'connected' -and $view.processId -gt 0 -and
    $view.deviceId -ceq $request.previousDeviceId -and $view.control.effectiveMode -ceq $request.previousMode){Write-Result 'old_connected';exit 0}
 $journal=Join-Path $DeviceStateDir 'installation.json'
 if(-not (Test-Path -LiteralPath $journal -PathType Leaf) -or (Get-Item -LiteralPath $journal -Force).Length -gt 8192){throw 'INSTALLER_JOURNAL_UNVERIFIED'}
 $record=Get-Content -LiteralPath $journal -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
 if($record.phase -notin @('activating','prestart_recovery_required') -or $record.sourceCommit -cne $request.expectedSourceCommit -or $record.taskName -cne $primary -or
    (ConvertTo-PcUtcTimestamp $record.at) -lt (ConvertTo-PcUtcTimestamp $request.at) -or $snapshot.enabled -or $task.State -notin @('Ready','Disabled')){throw 'INSTALLER_UNCERTAIN_ADMISSION'}
 foreach($candidate in $liveWorkers){
  if($candidate.CommandLine -and ($candidate.CommandLine.IndexOf(('"'+$oldWorker+'"'),[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
     $candidate.CommandLine.IndexOf(('"'+$newWorker+'"'),[StringComparison]::OrdinalIgnoreCase) -ge 0)){throw 'INSTALLER_ORPHAN_WORKER_UNVERIFIED'}
 }
 # The exact previous action remains selected and the installer never wrote
 # start_attempted. A restart cannot duplicate a new executor in this state.
 Enable-ScheduledTask -TaskName $primary -ErrorAction Stop|Out-Null
 $restartedAt=[DateTime]::UtcNow
 Start-ScheduledTask -TaskName $primary -ErrorAction Stop
 $null=Wait-OldConnection ([int]$request.previousProcessId) $restartedAt
 Write-Result 'old_restored';exit 0
}catch{
 $code=if($_.Exception.Message -match '^[A-Z][A-Z0-9_]{0,95}$'){$_.Exception.Message}else{'INSTALLER_WATCH_FAILED'}
 if(Test-Path -LiteralPath $resultFile -PathType Leaf){
  # The primary outcome was recorded, but this recurring task is still armed.
  # Keep its trigger for an idempotent retry and return a nonzero result.
  @{schemaVersion=1;phase='disarm_pending';operationKey=$OperationKey;reasonCode=$code}|ConvertTo-Json -Compress
 }elseif($request -and (Test-Path -LiteralPath $requestFile -PathType Leaf)){
  try{Write-Result 'recovery_required' $code}catch{@{schemaVersion=1;phase='disarm_pending';operationKey=$OperationKey;reasonCode='INSTALLER_WATCH_DISARM_UNVERIFIED'}|ConvertTo-Json -Compress}
 }else{@{schemaVersion=1;phase='recovery_required';reasonCode=$code}|ConvertTo-Json -Compress}
 exit 2
}finally{if($owned){$mutex.ReleaseMutex()};$mutex.Dispose()}
