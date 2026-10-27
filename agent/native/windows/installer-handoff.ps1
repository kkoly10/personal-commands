param([ValidateSet('launch','run')][string]$Action='launch',[Parameter(Mandatory=$true)][string]$StateDir,[string]$KillSwitchFile,[string]$Target,[string]$DeviceStateDir,[switch]$SilentUpdate,[string]$ExpectedSha256,[string]$ExpectedSourceCommit,[Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$StateDir=[IO.Path]::GetFullPath($StateDir)
if($DeviceStateDir){$DeviceStateDir=[IO.Path]::GetFullPath($DeviceStateDir)}
if(-not $KillSwitchFile){$KillSwitchFile=Join-Path $StateDir 'KILL_SWITCH'}
$KillSwitchFile=[IO.Path]::GetFullPath($KillSwitchFile)
$directory=Join-Path (Join-Path $StateDir 'installer-handoffs') $OperationKey
$recordPath=Join-Path $directory 'request.json';$statusPath=Join-Path $directory 'status.json'
$runner=Join-Path $directory 'runner.ps1';$staged=Join-Path $directory 'installer.exe'
$jobScript=Join-Path $directory 'process-job.ps1';$lifecycle=Join-Path $directory 'device-lifecycle.ps1';$jobHandle=[IntPtr]::Zero
$taskName='PersonalCommands.Installer.'+$OperationKey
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
function SilentModeFailure {
 if((SilentModeAllowed)){return ''}
 # An older, connected Full installation can predate the first-party local
 # selector. Do not invent a Full selection for it; identify the one local
 # action needed before an unattended update. A present but invalid or
 # Restricted record remains a control hold.
 try{
  if(-not (Test-Path -LiteralPath (Join-Path $StateDir 'full-control.json') -ErrorAction Stop)){return 'LOCAL_FULL_SELECTION_REQUIRED'}
 }catch{return 'CONTROL_STATE_HOLD_ACTIVE'}
 return 'CONTROL_STATE_HOLD_ACTIVE'
}
function SilentUpdateGate {
 if((Held)){return 'CONTROL_STATE_HOLD_ACTIVE'}
 return (SilentModeFailure)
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
function WorkerPath($Task){
 if(-not $Task -or $Task.Actions.Count -ne 1){return $null}
 return [regex]::Match([string]$Task.Actions[0].Arguments,'-WorkerPath "([^"]+\\scripts\\start-device\.mjs)"').Groups[1].Value
}
function Verify-SilentResult($Request,$ExitCode,$ProcessId){
 if(-not $Request.silentUpdate){Save 'exited' '' $ProcessId $ExitCode;return}
 $modeFailure=SilentUpdateGate
 if($modeFailure){Save 'unverified' $(if($modeFailure -eq 'LOCAL_FULL_SELECTION_REQUIRED'){$modeFailure}else{'CONTROL_STATE_CHANGED_AFTER_LAUNCH'}) $ProcessId $ExitCode;return}
 if(-not $DeviceStateDir){Save 'unverified' 'DEVICE_STATE_MISSING' $ProcessId $ExitCode;return}
 $journal=Join-Path $DeviceStateDir 'installation.json'
 try{
  $file=Get-Item -LiteralPath $journal -Force -ErrorAction Stop
  if($file.PSIsContainer -or $file.Length -gt 8192 -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'INSTALLER_JOURNAL_INVALID'}
  $record=Get-Content -LiteralPath $journal -Raw -Encoding UTF8|ConvertFrom-Json -ErrorAction Stop
  $at=[DateTimeOffset]::Parse([string]$record.at,[Globalization.CultureInfo]::InvariantCulture)
  $started=[DateTimeOffset]::Parse([string]$Request.at,[Globalization.CultureInfo]::InvariantCulture)
  if($at -lt $started){throw 'INSTALLER_JOURNAL_STALE'}
  $expectedPrefix=[string]$Request.releasePrefix
  if($record.schemaVersion -ne 1 -or [string]$record.taskName -ne 'Personal Commands Device' -or
     ([string]$record.sourceCommit) -cne ([string]$Request.expectedSourceCommit)){throw 'INSTALLER_JOURNAL_CONTRADICTORY'}
  $expectedRoot=[IO.Path]::GetFullPath((Join-Path $env:USERPROFILE ('PersonalCommands\releases\'+$expectedPrefix+'\agent')))
  if([IO.Path]::GetFullPath([string]$record.installRoot) -ine $expectedRoot){throw 'INSTALLER_TARGET_MISMATCH'}
  $task=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
  $worker=WorkerPath $task
  if($record.phase -eq 'rolled_back'){
   if($Request.previousWorkerPath -and $worker -ieq [string]$Request.previousWorkerPath){
    $old=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $worker
    Save 'rolled_back' 'INSTALLER_ROLLBACK_OBSERVED' $ProcessId $ExitCode $false $null $null $old.status ($old.status -eq 'connected')
   }else{Save 'unverified' 'INSTALLER_ROLLBACK_UNVERIFIED' $ProcessId $ExitCode}
   return
  }
  if($ExitCode -ne 0 -or $record.phase -ne 'verified' -or $worker -ine (Join-Path $expectedRoot 'scripts\start-device.mjs')){throw 'INSTALLER_RESULT_UNVERIFIED'}
  $view=Get-PcConnectionView -StateDir $DeviceStateDir -WorkerPath $worker
  if($view.status -ne 'connected' -or -not $view.processId){throw 'INSTALLER_CONNECTION_UNVERIFIED'}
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
   $modeFailure=SilentUpdateGate
   if($modeFailure){throw $modeFailure}
   $deviceTask=Get-ScheduledTask -TaskName 'Personal Commands Device' -ErrorAction Stop
   $previousWorkerPath=WorkerPath $deviceTask
   if(-not $previousWorkerPath){throw 'INSTALLER_PREVIOUS_TASK_INVALID'}
  }
  if(Held){throw 'CONTROL_STATE_HOLD_ACTIVE'}
  if(Test-Path -LiteralPath $directory){throw 'INSTALLER_STAGING_COLLISION'}
  New-Item -ItemType Directory -Path $directory | Out-Null
  $stageOwned=$true
  Copy-Item -LiteralPath $PSCommandPath -Destination $runner
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'process-job.ps1') -Destination $jobScript
  if($SilentUpdate){Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'device-lifecycle.ps1') -Destination $lifecycle}
  Copy-Item -LiteralPath $Target -Destination $staged
  if((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash){throw 'INSTALLER_SOURCE_CHANGED'}
  $request=@{schemaVersion=1;operationKey=$OperationKey;originalPath=$Target;sha256=$hash;bytes=$info.Length;killSwitchFile=$KillSwitchFile;runnerSha256=(Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant();jobSha256=(Get-FileHash -LiteralPath $jobScript -Algorithm SHA256).Hash.ToLowerInvariant();silentUpdate=[bool]$SilentUpdate;deviceStateDir=$DeviceStateDir;releasePrefix=$releasePrefix;expectedSourceCommit=$ExpectedSourceCommit;previousWorkerPath=$previousWorkerPath;at=[DateTime]::UtcNow.ToString('o');lifecycleSha256=if($SilentUpdate){(Get-FileHash -LiteralPath $lifecycle -Algorithm SHA256).Hash.ToLowerInvariant()}else{$null}}
  [IO.File]::WriteAllText($recordPath,($request|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  Save 'prepared'
  if(OwnedTask){throw 'INSTALLER_TASK_ALREADY_EXISTS'}
  $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$runner+'" -Action run -StateDir "'+$StateDir+'" -KillSwitchFile "'+$KillSwitchFile+'" -OperationKey '+$OperationKey
  if($SilentUpdate){$arguments+=' -DeviceStateDir "'+$DeviceStateDir+'" -SilentUpdate -ExpectedSha256 '+$ExpectedSha256+' -ExpectedSourceCommit '+$ExpectedSourceCommit}
  $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel Limited
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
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
 $modeFailure=if($SilentUpdate){SilentUpdateGate}elseif((Held)){'CONTROL_STATE_HOLD_ACTIVE'}else{''}
 if($modeFailure){Save 'blocked' $modeFailure;return}
 . $jobScript
 $jobHandle=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)
 if($jobHandle -eq [IntPtr]::Zero){throw 'INSTALLER_HANDOFF_FAILED'}
 $limits=New-Object PcWorkerJob+ExtendedLimits;$basic=New-Object PcWorkerJob+BasicLimits;$basic.Flags=0x2000;$limits.Basic=$basic
 if(-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'INSTALLER_HANDOFF_FAILED'}
 if($SilentUpdate){$env:PC_DEVICE_STATE=$DeviceStateDir} # NSIS invokes install-windows-device.ps1 without a -StateDir argument.
 $child=[PcWorkerJob]::LaunchInstaller($jobHandle,$staged,[IO.Path]::GetDirectoryName($request.originalPath),[bool]$request.silentUpdate)
 Save 'running' '' $child.Id
 while(-not $child.WaitForExit(200)){
  $modeFailure=if($SilentUpdate){SilentUpdateGate}elseif((Held)){'CONTROL_STATE_HOLD_ACTIVE'}else{''}
  if($modeFailure){
   # This terminates only our independent installation task and its children;
   # it never changes, invents, or clears the owner's stop/privacy selection.
   Save 'blocked' $modeFailure $child.Id
   [void][PcWorkerJob]::CloseHandle($jobHandle);$jobHandle=[IntPtr]::Zero
   return
  }
 }
 Verify-SilentResult $request $child.ExitCode $child.Id
}catch{
 $nativeFailure=$_.Exception.GetBaseException()
 $nativeLaunchCode=if($nativeFailure -is [ComponentModel.Win32Exception]){$nativeFailure.NativeErrorCode}else{0}
 $known=@('INSTALLER_TYPE_INVALID','INSTALLER_SOURCE_INVALID','INSTALLER_OPERATION_CHANGED','CONTROL_STATE_HOLD_ACTIVE','LOCAL_FULL_SELECTION_REQUIRED','INSTALLER_STAGING_COLLISION','INSTALLER_SOURCE_CHANGED','INSTALLER_TASK_ALREADY_EXISTS','INSTALLER_TASK_CHANGED','INSTALLER_STAGED_BYTES_CHANGED','INSTALLER_TASK_MISSING','INSTALLER_OPERATION_BUSY','DEVICE_STATE_MISSING','INSTALLER_PREVIOUS_TASK_INVALID','INSTALLER_EXPECTATION_INVALID')
 $code=if($Action -eq 'launch' -and ($launchDispatched -or [string]$_.Exception.Message -eq 'INSTALLER_STATUS_READ_BUSY')){'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'}elseif($nativeLaunchCode -in @(4551,1260,577)){'WINDOWS_NATIVE_POLICY_BLOCK'}elseif($nativeLaunchCode -eq 5){'WINDOWS_NATIVE_LAUNCH_DENIED'}elseif([string]$_.Exception.Message -in $known){[string]$_.Exception.Message}else{'INSTALLER_HANDOFF_FAILED'}
 if($code -ne 'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN' -and ($stageOwned -or $Action -eq 'run') -and (Test-Path -LiteralPath $directory)){
  try{if($child){Save 'unverified' $code $child.Id $null}else{Save 'failed' $code}}catch{}
 }
 @{error=@{code=$code}}|ConvertTo-Json -Compress;exit 1
}finally{
 if($jobHandle -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($jobHandle)}
 if($lockOwned){$launchLock.ReleaseMutex()};if($launchLock){$launchLock.Dispose()}
 if($Action -eq 'run'){
  try{if(OwnedTask){Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}}catch{}
  try{if($child){[void]$child.WaitForExit(5000)};if(-not $child -or $child.HasExited){Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue};if($child){$child.Dispose()}}catch{}
 }
}
