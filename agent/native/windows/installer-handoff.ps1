param([ValidateSet('launch','run')][string]$Action='launch',[Parameter(Mandatory=$true)][string]$StateDir,[string]$KillSwitchFile,[string]$Target,[Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$OperationKey)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$StateDir=[IO.Path]::GetFullPath($StateDir)
if(-not $KillSwitchFile){$KillSwitchFile=Join-Path $StateDir 'KILL_SWITCH'}
$KillSwitchFile=[IO.Path]::GetFullPath($KillSwitchFile)
$directory=Join-Path (Join-Path $StateDir 'installer-handoffs') $OperationKey
$recordPath=Join-Path $directory 'request.json';$statusPath=Join-Path $directory 'status.json'
$runner=Join-Path $directory 'runner.ps1';$staged=Join-Path $directory 'installer.exe'
$jobScript=Join-Path $directory 'process-job.ps1';$jobHandle=[IntPtr]::Zero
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
function Save([string]$Phase,[string]$Reason='', $ProcessId=$null, $ExitCode=$null){
 $v=@{schemaVersion=1;operationKey=$OperationKey;phase=$Phase;reason=$Reason;processId=$ProcessId;exitCode=$ExitCode;taskName=$taskName;at=[DateTime]::UtcNow.ToString('o');installationVerified=$false}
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
try{
 if($Action -eq 'launch'){
  $launchLock=New-Object Threading.Mutex($false,('Local\PersonalCommands.Installer.'+$OperationKey))
  try{$lockOwned=$launchLock.WaitOne(0)}catch [Threading.AbandonedMutexException]{$lockOwned=$true}
  if(-not $lockOwned){throw 'INSTALLER_OPERATION_BUSY'}
  if(-not $Target -or [IO.Path]::GetFileName($Target) -notmatch '^PersonalCommands-Setup-[a-f0-9]{12}-x64\.exe$'){throw 'INSTALLER_TYPE_INVALID'}
  $Target=[IO.Path]::GetFullPath($Target);$info=Get-Item -LiteralPath $Target
  if($info.PSIsContainer -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'INSTALLER_SOURCE_INVALID'}
  $hash=(Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
  if(Test-Path -LiteralPath $recordPath){
   $old=Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8|ConvertFrom-Json
   if($old.schemaVersion -ne 1 -or $old.operationKey -ne $OperationKey -or $old.originalPath -ne $Target -or $old.sha256 -ne $hash -or $old.killSwitchFile -ne $KillSwitchFile){throw 'INSTALLER_OPERATION_CHANGED'}
   Read-Status|ConvertTo-Json -Compress;return
  }
  if(Held){throw 'CONTROL_STATE_HOLD_ACTIVE'}
  if(Test-Path -LiteralPath $directory){throw 'INSTALLER_STAGING_COLLISION'}
  New-Item -ItemType Directory -Path $directory | Out-Null
  $stageOwned=$true
  Copy-Item -LiteralPath $PSCommandPath -Destination $runner
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'process-job.ps1') -Destination $jobScript
  Copy-Item -LiteralPath $Target -Destination $staged
  if((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne $hash){throw 'INSTALLER_SOURCE_CHANGED'}
  $request=@{schemaVersion=1;operationKey=$OperationKey;originalPath=$Target;sha256=$hash;bytes=$info.Length;killSwitchFile=$KillSwitchFile;runnerSha256=(Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant();jobSha256=(Get-FileHash -LiteralPath $jobScript -Algorithm SHA256).Hash.ToLowerInvariant()}
  [IO.File]::WriteAllText($recordPath,($request|ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
  Save 'prepared'
  if(OwnedTask){throw 'INSTALLER_TASK_ALREADY_EXISTS'}
  $exe=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $arguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$runner+'" -Action run -StateDir "'+$StateDir+'" -KillSwitchFile "'+$KillSwitchFile+'" -OperationKey '+$OperationKey
  $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel Limited
  $settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $taskName -Action (New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $directory) -Principal $principal -Settings $settings | Out-Null
  Save 'queued';$launchDispatched=$true;Start-ScheduledTask -TaskName $taskName
  for($i=0;$i -lt 30;$i++){$s=Read-Status;if($s.phase -notin @('prepared','queued')){break};Start-Sleep -Milliseconds 100}
  Read-Status|ConvertTo-Json -Compress;return
 }
 $request=Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8|ConvertFrom-Json
 if($request.schemaVersion -ne 1 -or $request.operationKey -ne $OperationKey -or $request.killSwitchFile -ne $KillSwitchFile -or (Get-FileHash -LiteralPath $runner -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.runnerSha256 -or (Get-FileHash -LiteralPath $jobScript -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.jobSha256 -or (Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant() -ne $request.sha256){throw 'INSTALLER_STAGED_BYTES_CHANGED'}
 if(-not (OwnedTask)){throw 'INSTALLER_TASK_MISSING'}
 if(Held){Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE';return}
 . $jobScript
 $jobHandle=[PcWorkerJob]::CreateJobObject([IntPtr]::Zero,$null)
 if($jobHandle -eq [IntPtr]::Zero){throw 'INSTALLER_HANDOFF_FAILED'}
 $limits=New-Object PcWorkerJob+ExtendedLimits;$basic=New-Object PcWorkerJob+BasicLimits;$basic.Flags=0x2000;$limits.Basic=$basic
 if(-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'INSTALLER_HANDOFF_FAILED'}
 $child=[PcWorkerJob]::LaunchInstaller($jobHandle,$staged,[IO.Path]::GetDirectoryName($request.originalPath))
 Save 'running' '' $child.Id
 while(-not $child.WaitForExit(200)){
  if(Held){
   # This terminates only our independent installation task and its children;
   # it never changes, invents, or clears the owner's stop/privacy selection.
   Save 'blocked' 'CONTROL_STATE_HOLD_ACTIVE' $child.Id
   [void][PcWorkerJob]::CloseHandle($jobHandle);$jobHandle=[IntPtr]::Zero
   return
  }
 }
 Save 'exited' '' $child.Id $child.ExitCode
}catch{
 $nativeFailure=$_.Exception.GetBaseException()
 $nativeLaunchCode=if($nativeFailure -is [ComponentModel.Win32Exception]){$nativeFailure.NativeErrorCode}else{0}
 $known=@('INSTALLER_TYPE_INVALID','INSTALLER_SOURCE_INVALID','INSTALLER_OPERATION_CHANGED','CONTROL_STATE_HOLD_ACTIVE','INSTALLER_STAGING_COLLISION','INSTALLER_SOURCE_CHANGED','INSTALLER_TASK_ALREADY_EXISTS','INSTALLER_TASK_CHANGED','INSTALLER_STAGED_BYTES_CHANGED','INSTALLER_TASK_MISSING','INSTALLER_OPERATION_BUSY')
 $code=if($Action -eq 'launch' -and ($launchDispatched -or [string]$_.Exception.Message -eq 'INSTALLER_STATUS_READ_BUSY')){'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN'}elseif($nativeLaunchCode -in @(4551,1260,577)){'WINDOWS_NATIVE_POLICY_BLOCK'}elseif($nativeLaunchCode -eq 5){'WINDOWS_NATIVE_LAUNCH_DENIED'}elseif([string]$_.Exception.Message -in $known){[string]$_.Exception.Message}else{'INSTALLER_HANDOFF_FAILED'}
 if($code -ne 'INSTALLER_LAUNCH_OUTCOME_UNCERTAIN' -and ($stageOwned -or $Action -eq 'run') -and (Test-Path -LiteralPath $directory)){try{Save 'failed' $code}catch{}}
 @{error=@{code=$code}}|ConvertTo-Json -Compress;exit 1
}finally{
 if($jobHandle -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($jobHandle)}
 if($lockOwned){$launchLock.ReleaseMutex()};if($launchLock){$launchLock.Dispose()}
 if($Action -eq 'run'){
  try{if(OwnedTask){Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}}catch{}
  try{if($child){[void]$child.WaitForExit(5000)};if(-not $child -or $child.HasExited){Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue};if($child){$child.Dispose()}}catch{}
 }
}
