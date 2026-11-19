param([ValidateSet('launch','run')][string]$Action='launch',[Parameter(Mandatory=$true)][string]$StateDir,[string]$KillSwitchFile,[string]$Target,[string]$DeviceStateDir,[switch]$SilentUpdate,[string]$ExpectedSha256,[string]$ExpectedSourceCommit,[Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$StateDir=[IO.Path]::GetFullPath($StateDir).TrimEnd('\')
if($DeviceStateDir){$DeviceStateDir=[IO.Path]::GetFullPath($DeviceStateDir).TrimEnd('\')}
if(-not $KillSwitchFile){$KillSwitchFile=Join-Path $StateDir 'KILL_SWITCH'}
$KillSwitchFile=[IO.Path]::GetFullPath($KillSwitchFile)
$directory=Join-Path (Join-Path $StateDir 'installer-handoffs') $OperationKey
$recordPath=Join-Path $directory 'request.json';$statusPath=Join-Path $directory 'status.json'
$runner=Join-Path $directory 'runner.ps1';$staged=Join-Path $directory 'installer.exe'
$jobScript=Join-Path $directory 'process-job.ps1';$lifecycle=Join-Path $directory 'device-lifecycle.ps1';$jobHandle=[IntPtr]::Zero
$taskName='PersonalCommands.Installer.'+$OperationKey
$watchName='PersonalCommands.InstallerWatch.'+$OperationKey
$stageOwned=$false;$launchLock=$null;$lockOwned=$false;$script:remoteSeen=$false;$launchDispatched=$false
function Held {
 try{
  if((Test-Path -LiteralPath $KillSwitchFile) -or (Test-Path -LiteralPath (Join-Path $StateDir 'PRIVATE_HUMAN'))){return $true}
  $remote=Join-Path $StateDir 'PRIVATE_REMOTE.json'
  if(-not (Test-Path -LiteralPath $remote)){return $script:remoteSeen}
  $info=Get-Item -LiteralPath $remote -Force
  if($info.PSIsContainer -or $info.Length -gt 4096 -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $true}
  $privacy=Get-Content -LiteralPath $remote -Raw -Encoding UTF8|ConvertFrom-Json
  if($privacy.version -ne 1 -or $privacy.active -isnot [bool] -or ($privacy.epoch -isnot [long] -and $privacy.epoch -isnot [int]) -or $privacy.epoch -lt 0){return $true}
  if($privacy.epoch -gt 0){$script:remoteSeen=$true}
  return $privacy.active
 }catch{return $true}
}
function SilentModeAllowed {
 # The initial app.install_file call already required Full. A later explicit
 # local Restricted selection must still stop an unattended installation.
 $file=Join-Path $StateDir 'full-control.json'
 try{
  if(-not (Test-Path -LiteralPath $file)){return $false}
  $item=Get-Item -LiteralPath $file -Force
  if($item.PSIsContainer -or $item.Length -gt 2048 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){return $false}
  $value=Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json
  $keys=@($value.PSObject.Properties.Name)
  if($keys.Count -ne 5 -or @($keys|Where-Object {$_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')}).Count){return $false}
  if($value.version -isnot [int] -and $value.version -isnot [long] -and $value.version -isnot [double]){return $false}
  if($value.noticeVersion -isnot [int] -and $value.noticeVersion -isnot [long] -and $value.noticeVersion -isnot [double]){return $false}
  if($value.updatedAt -isnot [string] -or $value.updatedAt -notmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$'){return $false}
  [void][DateTimeOffset]::Parse($value.updatedAt,[Globalization.CultureInfo]::InvariantCulture)
  return ($value.version -eq 1 -and $value.noticeVersion -eq 1 -and $value.confirmedOnDevice -is [bool] -and $value.confirmedOnDevice -eq $true -and $value.mode -ceq 'full')
 }catch{return $false}
}
function Save([string]$Phase,[string]$Reason='', $ProcessId=$null, $ExitCode=$null, $Verified=$false, $SourceCommit=$null, $InstallRoot=$null, $Connection=$null, $RollbackVerified=$false){
 $v=@{schemaVersion=1;operationKey=$OperationKey;phase=$Phase;reason=$Reason;processId=$ProcessId;exitCode=$ExitCode;taskName=$taskName;at=[DateTime]::UtcNow.ToString('o');installationVerified=[bool]$Verified;sourceCommit=$SourceCommit;installRoot=$InstallRoot;connection=$Connection;rollbackVerified=[bool]$RollbackVerified}
 $temp=$statusPath+'.'+[Guid]::NewGuid().ToString()+'.tmp'
 [IO.File]::WriteAllText($temp,($v|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
 for($attempt=0;$attempt -lt 30;$attempt++){
  try{
   if(Test-Path -LiteralPath $statusPath){[IO.File]::Replace($temp,$statusPath,[NullString]::Value)}else{[IO.File]::Move($temp,$statusPath)}
   return
  }catch{
   $nativeCode=$_.Exception.GetBaseException().HResult -band 0xffff
   if($nativeCode -notin @(5,32,33)){throw}
   if($attempt -eq 29){throw 'INSTALLER_STATUS_WRITE_BUSY'}
   Start-Sleep -Milliseconds 10
  }
 }
}
function Read-Status {
 for($attempt=0;$attempt -lt 30;$attempt++){
  $stream=$null
  try{
   $stream=[IO.File]::Open($statusPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
   if($stream.Length -gt 16384){throw 'INSTALLER_STATUS_INVALID'}
   $memory=New-Object IO.MemoryStream
   try{$buffer=New-Object byte[] 1024;while(($read=$stream.Read($buffer,0,$buffer.Length)) -gt 0){if($memory.Length+$read -gt 16384){throw 'INSTALLER_STATUS_INVALID'};$memory.Write($buffer,0,$read)};$text=[Text.Encoding]::UTF8.GetString($memory.ToArray());return ($text|ConvertFrom-Json)}finally{$memory.Dispose()}
  }catch{
   $nativeCode=$_.Exception.GetBaseException().HResult -band 0xffff
   if($nativeCode -notin @(2,5,32,33)){throw}
   if($attempt -eq 29){throw 'INSTALLER_STATUS_READ_BUSY'}
  }finally{if($stream){$stream.Dispose()}}
  Start-Sleep -Milliseconds 10
 }
}
function OwnedTask {
 $t=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($t -and ($t.Actions.Count -ne 1 -or -not $t.Actions[0].Arguments.Contains('"'+$runner+'"'))){throw 'INSTALLER_TASK_CHANGED'}
 return $t
}
function Is-Missing-Scheduler-Task($ErrorRecord){
 $exception=$ErrorRecord.Exception
 for($depth=0;$depth -lt 4 -and $exception;$depth++){
  if($exception -is [Runtime.InteropServices.COMException] -and $exception.HResult -eq -2147024894){return $true} # ERROR_FILE_NOT_FOUND
  $exception=$exception.InnerException
 }
 return $false
}
function Remove-Unstarted-Owned-Task([string]$Name,[string]$ScriptPath){
 try{$service=New-Object -ComObject Schedule.Service;$service.Connect();$folder=$service.GetFolder('\')}
 catch{throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'}
 try{$null=$folder.GetTask($Name)}catch{
  if(Is-Missing-Scheduler-Task $_){return}
  throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'
 }
 try{$task=Get-ScheduledTask -TaskName $Name -ErrorAction Stop}catch{throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'}
 $principal=[string]$task.Principal.UserId
 try{$sid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'}
 if($sid -cne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value -or
    @($task.Actions).Count -ne 1 -or $task.Actions[0].Arguments.IndexOf(('"'+$ScriptPath+'"'),[StringComparison]::OrdinalIgnoreCase) -lt 0 -or
    $task.State -notin @('Ready','Disabled')){throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'}
 Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction Stop
 for($observation=0;$observation -lt 20;$observation++){
  try{$null=$folder.GetTask($Name)}catch{
   if(Is-Missing-Scheduler-Task $_){return}
   throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'
  }
  Start-Sleep -Milliseconds 100
 }
 throw 'INSTALLER_PREDISPATCH_TASK_UNVERIFIED'
}
function WorkerPath($Task){
 if(-not $Task -or $Task.Actions.Count -ne 1){return $null}
 return [regex]::Match([string]$Task.Actions[0].Arguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"').Groups[1].Value
}
function Hash-Text([string]$Value){
 $hash=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($Value)))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
}
function Protect-Watchdog-Task([string]$Name,[string]$OwnerSid,[string]$RunLevel){
 if($Name -cnotmatch '^PersonalCommands\.InstallerWatch\.[a-f0-9]{64}$' -or
    $OwnerSid -cnotmatch '^S-1-5-(?:\d+-){1,13}\d+$' -or
    $RunLevel -notin @('Limited','Highest')){throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
 # The broker registers this task while elevated. Its default DACL can leave
 # the same owner's Limited token with read/execute but no right to disable
 # its own PT1M trigger. Grant task-file write only for a Limited watchdog;
 # a Highest watchdog retains read/execute so it cannot be reprogrammed by a
 # non-elevated process.
 $ownerMask=if($RunLevel -eq 'Limited'){0x1201bf}else{0x1200a9}
 $descriptor='O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x'+$ownerMask.ToString('x')+';;;'+$OwnerSid+')'
 try{
  $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
  $registered=$service.GetFolder('\').GetTask($Name)
  $registered.SetSecurityDescriptor($descriptor,16) # TASK_DONT_ADD_PRINCIPAL_ACE
  $actual=[string]$registered.GetSecurityDescriptor(5) # owner + DACL
  $raw=New-Object Security.AccessControl.RawSecurityDescriptor($actual)
  if($raw.Owner.Value -cne 'S-1-5-32-544' -or $null -eq $raw.DiscretionaryAcl -or
     ($raw.ControlFlags -band [Security.AccessControl.ControlFlags]::DiscretionaryAclProtected) -eq 0 -or
     $raw.DiscretionaryAcl.Count -ne 3){throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
  $expected=@{'S-1-5-18'=0x1f01ff;'S-1-5-32-544'=0x1f01ff};$expected[$OwnerSid]=$ownerMask
  $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  foreach($ace in $raw.DiscretionaryAcl){
   if($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed -or
      -not $expected.ContainsKey($ace.SecurityIdentifier.Value) -or
      $ace.AccessMask -ne $expected[$ace.SecurityIdentifier.Value] -or
      -not $seen.Add($ace.SecurityIdentifier.Value)){throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
  }
  if($seen.Count -ne 3){throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
 }catch{throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
}
function Owner-Control-Digest {
 $rows=@()
 foreach($base in @($StateDir,$DeviceStateDir,(Join-Path $DeviceStateDir 'runtime'))){
  foreach($name in @('STOP','KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED','PRIVATE_REMOTE.json','full-control.json')){
   $file=Join-Path $base $name
   if(Test-Path -LiteralPath $file){
    $item=Get-Item -LiteralPath $file -Force
    if($item.PSIsContainer -or $item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'CONTROL_STATE_CHANGED_AFTER_LAUNCH'}
    $rows+=($file+'='+(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash)
   }else{$rows+=($file+'=<absent>')}
  }
 }
 return (Hash-Text ($rows -join [Environment]::NewLine))
}
function Verify-SilentResult($Request,$ExitCode,$ProcessId){
 if(-not $Request.silentUpdate){Save 'exited' '' $ProcessId $ExitCode;return}
 if((Held) -or -not (SilentModeAllowed)){Save 'unverified' 'CONTROL_STATE_CHANGED_AFTER_LAUNCH' $ProcessId $ExitCode;return}
 if(-not $DeviceStateDir){Save 'unverified' 'DEVICE_STATE_MISSING' $ProcessId $ExitCode;return}
 $journal=Join-Path $DeviceStateDir 'installation.json'
 try{
  $file=Get-Item -LiteralPath $journal -Force -ErrorAction Stop
  if($file.PSIsContainer -or $file.Length -gt 8192 -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'INSTALLER_JOURNAL_INVALID'}
  $record=Get-Content -LiteralPath $journal -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  $at=[DateTimeOffset]::Parse([string]$record.at,[Globalization.CultureInfo]::InvariantCulture)
  $started=[DateTimeOffset]::Parse([string]$Request.at,[Globalization.CultureInfo]::InvariantCulture)
  if($at -lt $started){throw 'INSTALLER_JOURNAL_STALE'}
  # NSIS receives the complete source commit as RELEASE. The abbreviated
  # filename prefix binds the artifact, but is not its default install root.
  $expectedRelease=[string]$Request.expectedSourceCommit
  if($record.schemaVersion -ne 1 -or [string]$record.taskName -ne 'Personal Commands Device' -or
     ([string]$record.sourceCommit) -cne ([string]$Request.expectedSourceCommit)){throw 'INSTALLER_JOURNAL_CONTRADICTORY'}
  $expectedRoot=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE ('PersonalCommands\releases\'+$expectedRelease+'\agent')))
  if([IO.Path]::GetFullPath([string]$record.installRoot) -ine $expectedRoot){throw 'INSTALLER_TARGET_MISMATCH'}
  $task=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
  $worker=WorkerPath $task
  if($record.phase -eq 'rolled_back'){
   if($Request.previousWorkerPath -and $worker -ieq [string]$Request.previousWorkerPath){
    $old=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $worker
    $snapshot=Get-PcDeviceTaskSnapshot -TaskName 'Personal Commands Device'
    $principal=[string]$task.Principal.UserId
    try{$sid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{$sid=''}
    $restored=($old.status -eq 'connected' -and $old.processId -gt 0 -and $old.processId -ne $Request.previousProcessId -and
       $old.deviceId -ceq $Request.previousDeviceId -and $old.control.effectiveMode -ceq $Request.previousMode -and
       (ConvertTo-PcUtcTimestamp $old.updatedAt) -gt $started.UtcDateTime -and $snapshot.enabled -and
       (Hash-Text $snapshot.definition) -ceq $Request.previousTaskDefinitionSha256 -and $sid -ceq $Request.ownerSid)
    if($restored){Save 'rolled_back' 'INSTALLER_ROLLBACK_OBSERVED' $ProcessId $ExitCode $false $null $null $old.status $true}
    else{Save 'unverified' 'INSTALLER_ROLLBACK_UNVERIFIED' $ProcessId $ExitCode}
   }else{Save 'unverified' 'INSTALLER_ROLLBACK_UNVERIFIED' $ProcessId $ExitCode}
   return
  }
  if($ExitCode -ne 0 -or $record.phase -ne 'verified' -or $worker -ine (Join-Path $expectedRoot 'scripts\start-device.mjs')){throw 'INSTALLER_RESULT_UNVERIFIED'}
  $view=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $worker
  if($view.status -ne 'connected' -or -not $view.processId -or
     $view.processId -eq $Request.previousProcessId -or $view.deviceId -cne $Request.previousDeviceId -or
     $view.control.effectiveMode -cne $Request.previousMode -or
     (ConvertTo-PcUtcTimestamp $view.updatedAt) -le $started.UtcDateTime){throw 'INSTALLER_CONNECTION_UNVERIFIED'}
  # The new task can reconnect while the signed channel still selects the
  # previous supervisor/runtime. A connected task alone cannot verify that
  # the expected release is active.
  if(([string]$view.control.sourceCommit) -cne $expectedRelease){throw 'INSTALLER_ACTIVE_RELEASE_UNVERIFIED'}
  if($view.supervisor){
   if(([string]$view.supervisor.sourceCommit) -cne $expectedRelease){throw 'INSTALLER_ACTIVE_RELEASE_UNVERIFIED'}
  }elseif((Test-Path -LiteralPath (Join-Path $DeviceStateDir 'runtime\fleet-updater\bootstrap.json')) -or
          (Test-Path -LiteralPath (Join-Path $DeviceStateDir 'release-channel.json'))){
   # A fleet-capable installation must not be reported as verified if its
   # selected supervisor is absent. A legacy paired connection has no fleet
   # bootstrap yet; the separate cold adoption transaction installs one.
   throw 'INSTALLER_ACTIVE_RELEASE_UNVERIFIED'
  }
  Save 'verified' '' $ProcessId $ExitCode $true ([string]$record.sourceCommit) $expectedRoot $view.status
 }catch{
  $reason=if([string]$_.Exception.Message -match '^INSTALLER_[A-Z_]+$'){$_.Exception.Message}else{'INSTALLER_RESULT_UNVERIFIED'}
  Save 'unverified' $reason $ProcessId $ExitCode
 }
}
try{
 if($Action -eq 'launch'){
  $launchLock=New-Object Threading.Mutex($false,('Local\PersonalCommands.Installer.'+$OperationKey))
  try{$lockOwned=$launchLock.WaitOne(0)}catch [Threading.AbandonedMutexException]{$lockOwned=$true}
  if(-not $lockOwned){throw 'INSTALLER_OPERATION_BUSY'}
  if(-not $Target -or [IO.Path]::GetFileName($Target) -notmatch '^PersonalCommands-Setup-[a-f0-9]{12}-x64\.exe$'){throw 'INSTALLER_TYPE_INVALID'}
  $Target=[IO.Path]::GetFullPath($Target);$info=Get-Item -LiteralPath $Target
  if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'INSTALLER_SOURCE_INVALID'}
  $releasePrefix=[regex]::Match([IO.Path]::GetFileName($Target),'^PersonalCommands-Setup-([a-f0-9]{12})-x64\.exe$','IgnoreCase').Groups[1].Value.ToLowerInvariant()
  if($SilentUpdate -and -not $DeviceStateDir){throw 'DEVICE_STATE_MISSING'}
  if($SilentUpdate -and ($ExpectedSha256 -cnotmatch '^[a-f0-9]{64}$' -or $ExpectedSourceCommit -cnotmatch '^[a-f0-9]{40}$' -or -not $ExpectedSourceCommit.StartsWith($releasePrefix))){throw 'INSTALLER_EXPECTATION_INVALID'}
  $hash=(Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
  if($SilentUpdate -and $hash -cne $ExpectedSha256){throw 'INSTALLER_SOURCE_CHANGED'}
  if(Test-Path -LiteralPath $recordPath){
   $old=Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8|ConvertFrom-Json
   if($old.schemaVersion -ne 1 -or $old.operationKey -ne $OperationKey -or $old.originalPath -ne $Target -or $old.sha256 -ne $hash -or $old.killSwitchFile -ne $KillSwitchFile -or [bool]$old.silentUpdate -ne [bool]$SilentUpdate -or ($SilentUpdate -and ($old.deviceStateDir -ne $DeviceStateDir -or $old.expectedSourceCommit -ne $ExpectedSourceCommit))){throw 'INSTALLER_OPERATION_CHANGED'}
   Read-Status|ConvertTo-Json -Compress;return
  }
  if($SilentUpdate){
   if((Held) -or -not (SilentModeAllowed)){throw 'CONTROL_STATE_HOLD_ACTIVE'}
   $deviceTask=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
   $previousWorkerPath=WorkerPath $deviceTask
   if(-not $previousWorkerPath){throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
   . (Join-Path $PSScriptRoot 'device-lifecycle.ps1')
   $previousView=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $previousWorkerPath
   if($previousView.status -ne 'connected' -or -not $previousView.processId -or -not $previousView.deviceId){throw 'INSTALLER_PREVIOUS_CONNECTION_UNVERIFIED'}
   $previousProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$previousView.processId) -ErrorAction Stop
   if(-not $previousProcess -or $previousProcess.SessionId -lt 0){throw 'INSTALLER_PREVIOUS_CONNECTION_UNVERIFIED'}
   if(-not $deviceTask.Settings.Enabled){throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
   $previousSnapshot=Get-PcDeviceTaskSnapshot -TaskName 'Personal Commands Device'
   $previousTaskXml=Export-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
   $ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
   $taskPrincipal=[string]$deviceTask.Principal.UserId
   try{$taskSid=if($taskPrincipal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($taskPrincipal)).Value}else{(New-Object Security.Principal.NTAccount($taskPrincipal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
   if($taskSid -ne $ownerSid){throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
   $runLevel=[string]$deviceTask.Principal.RunLevel
   if($runLevel -notin @('Limited','Highest')){throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
   $controlDigest=Owner-Control-Digest
  }
  if(Held){throw 'CONTROL_STATE_HOLD_ACTIVE'}
  if(Test-Path -LiteralPath $directory){throw 'INSTALLER_STAGING_COLLISION'}
  New-Item -ItemType Directory -Path $directory | Out-Null
  $stageOwned=$true
  Copy-Item -LiteralPath $PSCommandPath -Destination $runner
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'process-job.ps1') -Destination $jobScript
  if($SilentUpdate){Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'device-lifecycle.ps1') -Destination $lifecycle}
  if($SilentUpdate){
   $watchScript=Join-Path $directory 'installer-watchdog.ps1'
   $oldXml=Join-Path $directory 'task-before.xml'
   Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'installer-watchdog.ps1') -Destination $watchScript
   [IO.File]::WriteAllText($oldXml,$previousTaskXml,(New-Object Text.UTF8Encoding($false)))
  }
  Copy-Item -LiteralPath $Target -Destination $staged
  if((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash){throw 'INSTALLER_SOURCE_CHANGED'}
  $request=@{schemaVersion=1;operationKey=$OperationKey;originalPath=$Target;sha256=$hash;bytes=$info.Length;killSwitchFile=$KillSwitchFile;runnerSha256=(Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant();jobSha256=(Get-FileHash -LiteralPath $jobScript -Algorithm SHA256).Hash.ToLowerInvariant();silentUpdate=[bool]$SilentUpdate;deviceStateDir=$DeviceStateDir;releasePrefix=$releasePrefix;expectedSourceCommit=$ExpectedSourceCommit;previousWorkerPath=$previousWorkerPath;previousProcessId=if($SilentUpdate){$previousView.processId}else{$null};previousSessionId=if($SilentUpdate){$previousProcess.SessionId}else{$null};previousDeviceId=if($SilentUpdate){$previousView.deviceId}else{$null};previousMode=if($SilentUpdate){$previousView.control.effectiveMode}else{$null};ownerSid=if($SilentUpdate){$ownerSid}else{$null};previousRunLevel=if($SilentUpdate){$runLevel}else{$null};previousTaskDefinitionSha256=if($SilentUpdate){Hash-Text $previousSnapshot.definition}else{$null};previousTaskXmlSha256=if($SilentUpdate){(Get-FileHash -LiteralPath $oldXml -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null};ownerControlDigest=if($SilentUpdate){$controlDigest}else{$null};watchdogSha256=if($SilentUpdate){(Get-FileHash -LiteralPath $watchScript -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null};at=[DateTime]::UtcNow.ToString('o');lifecycleSha256=if($SilentUpdate){(Get-FileHash -LiteralPath $lifecycle -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null}}
  [IO.File]::WriteAllText($recordPath,($request|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  Save 'prepared'
  if(OwnedTask){throw 'INSTALLER_TASK_ALREADY_EXISTS'}
  $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$runner+'" -Action run -StateDir "'+$StateDir+'" -KillSwitchFile "'+$KillSwitchFile+'" -OperationKey '+$OperationKey
  if($SilentUpdate){$arguments+=' -DeviceStateDir "'+$DeviceStateDir+'" -SilentUpdate -ExpectedSha256 '+$ExpectedSha256+' -ExpectedSourceCommit '+$ExpectedSourceCommit}
  $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel $(if($SilentUpdate){$runLevel}else{'Limited'})
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  if($SilentUpdate){
   if(Get-ScheduledTask -TaskName $watchName -ErrorAction SilentlyContinue){throw 'INSTALLER_TASK_ALREADY_EXISTS'}
   $watchArgs='-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$watchScript+'" -StateDir "'+$StateDir+'" -DeviceStateDir "'+$DeviceStateDir+'" -OperationKey '+$OperationKey
   $watchSettings=New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::FromMinutes(5)) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
   $watchTrigger=New-ScheduledTaskTrigger -Once -At ([DateTime]::Now.AddMinutes(2)) -RepetitionInterval ([TimeSpan]::FromMinutes(1)) -RepetitionDuration ([TimeSpan]::FromDays(1))
   Register-ScheduledTask -TaskName $watchName -Action (New-ScheduledTaskAction -Execute $exe -Argument $watchArgs -WorkingDirectory $directory) -Principal $principal -Trigger $watchTrigger -Settings $watchSettings -ErrorAction Stop|Out-Null
   $watchTask=Get-ScheduledTask -TaskName $watchName -ErrorAction Stop
   $watchPrincipal=[string]$watchTask.Principal.UserId
   try{$watchSid=if($watchPrincipal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($watchPrincipal)).Value}else{(New-Object Security.Principal.NTAccount($watchPrincipal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{$watchSid=''}
   if(-not $watchTask.Settings.Enabled -or -not $watchTask.Settings.StartWhenAvailable -or $watchTask.State -ne 'Ready' -or
      $watchSid -cne $ownerSid -or [string]$watchTask.Principal.RunLevel -cne $runLevel -or
      @($watchTask.Actions).Count -ne 1 -or $watchTask.Actions[0].Execute -ine $exe -or
      $watchTask.Actions[0].Arguments -cne $watchArgs -or $watchTask.Actions[0].WorkingDirectory -ine $directory -or
      @($watchTask.Triggers).Count -ne 1 -or -not $watchTask.Triggers[0].Enabled -or
      $watchTask.Triggers[0].Repetition.Interval -ne 'PT1M'){throw 'INSTALLER_WATCHDOG_UNVERIFIED'}
   Protect-Watchdog-Task $watchName $ownerSid $runLevel
  }
  Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $directory) -Principal $principal -Settings $settings | Out-Null
  Save 'queued';$launchDispatched=$true;Start-ScheduledTask -TaskName $taskName
  for($i=0;$i -lt 30;$i++){$s=Read-Status;if($s.phase -notin @('prepared','queued')){break};Start-Sleep -Milliseconds 100}
  Read-Status|ConvertTo-Json -Compress;return
 }
 $request=Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8|ConvertFrom-Json
 if($request.schemaVersion -ne 1 -or $request.operationKey -ne $OperationKey -or $request.killSwitchFile -ne $KillSwitchFile -or [bool]$request.silentUpdate -ne [bool]$SilentUpdate -or ($SilentUpdate -and ($request.deviceStateDir -ne $DeviceStateDir -or $request.expectedSourceCommit -ne $ExpectedSourceCommit)) -or (Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.runnerSha256 -or (Get-FileHash -LiteralPath $jobScript -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.jobSha256 -or (Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.sha256){throw 'INSTALLER_STAGED_BYTES_CHANGED'}
 if($SilentUpdate){
  if((Get-FileHash -LiteralPath $lifecycle -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.lifecycleSha256){throw 'INSTALLER_STAGED_BYTES_CHANGED'}
  . $lifecycle
 }
 if(-not (OwnedTask)){throw 'INSTALLER_TASK_MISSING'}
 if((Held) -or ($SilentUpdate -and -not (SilentModeAllowed))){Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE';return}
 if($SilentUpdate){
  $current=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
  $principal=[string]$current.Principal.UserId
  try{$taskSid=if($principal -match '^S-1-'){(New-Object Security.Principal.SecurityIdentifier($principal)).Value}else{(New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value}}catch{$taskSid=''}
  $currentSnapshot=Get-PcDeviceTaskSnapshot -TaskName 'Personal Commands Device'
  $currentView=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath ([string]$request.previousWorkerPath)
  if($taskSid -cne $request.ownerSid -or [string]$current.Principal.RunLevel -cne $request.previousRunLevel -or
     -not $currentSnapshot.enabled -or (Hash-Text $currentSnapshot.definition) -cne $request.previousTaskDefinitionSha256 -or
     (Owner-Control-Digest) -cne $request.ownerControlDigest -or $currentView.status -ne 'connected' -or
     $currentView.processId -ne $request.previousProcessId -or $currentView.deviceId -cne $request.previousDeviceId -or
     $currentView.control.effectiveMode -cne $request.previousMode){Save 'failed' 'INSTALLER_PREVIOUS_TASK_CHANGED';return}
 }
 . $jobScript
 $jobHandle=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)
 if($jobHandle -eq [IntPtr]::Zero){throw 'INSTALLER_HANDOFF_FAILED'}
 $limits=New-Object PcWorkerJob+ExtendedLimits;$basic=New-Object PcWorkerJob+BasicLimits;$basic.Flags=0x2000;$limits.Basic=$basic
 if(-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'INSTALLER_HANDOFF_FAILED'}
 if($SilentUpdate){$env:PC_DEVICE_STATE=$DeviceStateDir} # NSIS invokes install-windows-device.ps1 without a -StateDir argument.
 $child=[PcWorkerJob]::LaunchInstaller($jobHandle,$staged,[IO.Path]::GetDirectoryName($request.originalPath),[bool]$request.silentUpdate)
 Save 'running' '' $child.Id
 while(-not $child.WaitForExit(200)){
  if((Held) -or ($SilentUpdate -and -not (SilentModeAllowed))){
   # This terminates only our independent installation task and its children;
   # it never changes, invents, or clears the owner's stop/privacy selection.
   Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE' $child.Id
   [void][PcWorkerJob]::CloseHandle($jobHandle);$jobHandle=[IntPtr]::Zero
   return
  }
 }
 Verify-SilentResult $request $child.ExitCode $child.Id
}catch{
 $nativeFailure=$_.Exception.GetBaseException()
 $nativeLaunchCode=if($nativeFailure -is [ComponentModel.Win32Exception]){$nativeFailure.NativeErrorCode}else{0}
 $known=@('INSTALLER_TYPE_INVALID','INSTALLER_SOURCE_INVALID','INSTALLER_OPERATION_CHANGED','CONTROL_STATE_HOLD_ACTIVE','INSTALLER_STAGING_COLLISION','INSTALLER_SOURCE_CHANGED','INSTALLER_TASK_ALREADY_EXISTS','INSTALLER_TASK_CHANGED','INSTALLER_STAGED_BYTES_CHANGED','INSTALLER_TASK_MISSING','INSTALLER_OPERATION_BUSY','DEVICE_STATE_MISSING','INSTALLER_PREVIOUS_TASK_INVALID','INSTALLER_PREVIOUS_TASK_CHANGED','INSTALLER_PREVIOUS_CONNECTION_UNVERIFIED','INSTALLER_WATCHDOG_UNVERIFIED','INSTALLER_EXPECTATION_INVALID')
 $code=if($Action -eq 'launch' -and ($launchDispatched -or [string]$_.Exception.Message -eq 'INSTALLER_STATUS_READ_BUSY')){'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'}elseif($nativeLaunchCode -in @(4551,1260,577)){'WINDOWS_NATIVE_POLICY_BLOCK'}elseif($nativeLaunchCode -eq 5){'WINDOWS_NATIVE_LAUNCH_DENIED'}elseif([string]$_.Exception.Message -in $known){[string]$_.Exception.Message}else{'INSTALLER_HANDOFF_FAILED'}
 if($Action -eq 'launch' -and $stageOwned -and -not $launchDispatched){
  try{
   Remove-Unstarted-Owned-Task $taskName $runner
   if($SilentUpdate){Remove-Unstarted-Owned-Task $watchName (Join-Path $directory 'installer-watchdog.ps1')}
  }catch{$code='INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'}
 }
 if($code -ne 'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN' -and ($stageOwned -or $Action -eq 'run') -and (Test-Path -LiteralPath $directory)){
  try{if($child){Save 'unverified' $code $child.Id $null}else{Save 'failed' $code}}catch{}
 }
 @{error=@{code=$code;diagnostic=@{nativeErrorCode=$nativeLaunchCode;hresult=[int]$nativeFailure.HResult;exceptionType=$nativeFailure.GetType().Name;scriptLine=[int]$_.InvocationInfo.ScriptLineNumber;action=$Action}}}|ConvertTo-Json -Compress -Depth 4;exit 1
}finally{
 if($jobHandle -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($jobHandle)}
 if($lockOwned){$launchLock.ReleaseMutex()};if($launchLock){$launchLock.Dispose()}
 if($Action -eq 'run'){
  try{if(OwnedTask){Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}}catch{}
  try{if($child){[void]$child.WaitForExit(5000)};if(-not $child -or $child.HasExited){Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue};if($child){$child.Dispose()}}catch{}
 }
}
