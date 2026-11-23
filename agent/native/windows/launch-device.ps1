param([Parameter(Mandatory=$true)][string]$NodePath, [Parameter(Mandatory=$true)][string]$WorkerPath,[string]$StateDir,[ValidateRange(15,3600)][int]$HeartbeatTimeoutSeconds=180,[ValidateRange(1,300)][int]$WatchdogDrainTimeoutSeconds=45)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'device-lifecycle.ps1')

function Request-WorkerDrain([string]$RequestPath,[int]$WorkerPid,[string]$Reason) {
 try {
  $request = [IO.File]::Open($RequestPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $request.Dispose()
  Write-PcSupervisorEvent $StateDir 'worker_drain_requested' @{workerPid=$WorkerPid;reason=$Reason}
  return $true
 } catch {
  Write-PcSupervisorEvent $StateDir 'worker_drain_request_failed' @{workerPid=$WorkerPid;reason=$Reason}
  return $false
 }
}

function Test-OwnerDrain {
 return (Test-Path -LiteralPath $pauseFile) -or [bool](Get-PcConnectionDrainRequest $StateDir)
}

function Get-WorkerFailureChannelHash([int]$WorkerPid,[string]$DrainPath,[datetime]$StartedAt,[string]$InitialHash) {
 $failure = Get-PcStartupFailure $StateDir
 if($failure.code -ceq 'UPDATE_CHANNEL_RECOVERY_REQUIRED' -and $failure.processId -eq $WorkerPid -and
   $failure.drainRequestBasename -ceq [IO.Path]::GetFileName($DrainPath) -and
   $failure.releaseChannelSha256 -cmatch '^[a-f0-9]{64}$' -and
   $failure.at -ge $StartedAt -and $failure.at -le [DateTime]::UtcNow.AddSeconds(1)){
  return $failure.releaseChannelSha256
 }
 return $InitialHash
}

function Write-WorkerCustodyRecovery([int]$WorkerPid,[string]$ChannelHash) {
 if(-not $ChannelHash -or $ChannelHash -cne (Get-PcReleaseChannelSha256 $StateDir) -or
   (Get-PcWorkerCustodyRecovery $StateDir)){return}
 $target = Join-Path $StateDir 'worker-custody-recovery.json'
 $temporary = $target+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
 $temporaryOwned = $false
 try {
  $existing = Get-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
  if($existing -and ($existing.PSIsContainer -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint))){return}
  $record = @{version=1;code='UPDATE_CHANNEL_RECOVERY_REQUIRED';at=[DateTime]::UtcNow.ToString('o');releaseChannelSha256=$ChannelHash;workerPid=$WorkerPid}
  $bytes = [Text.Encoding]::UTF8.GetBytes(($record | ConvertTo-Json -Compress))
  $file = [IO.File]::Open($temporary,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  $temporaryOwned = $true
  try {$file.Write($bytes,0,$bytes.Length);$file.Flush($true)} finally {$file.Dispose()}
  if($ChannelHash -cne (Get-PcReleaseChannelSha256 $StateDir)){return}
  if($existing){[IO.File]::Replace($temporary,$target,[NullString]::Value)}else{[IO.File]::Move($temporary,$target)}
 } catch {
  Write-PcSupervisorEvent $StateDir 'worker_recovery_record_failed' @{workerPid=$WorkerPid}
 } finally {
  if($temporaryOwned){Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue}
 }
}

if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$stateDirectory = Get-Item -LiteralPath $StateDir -Force
if(-not $stateDirectory.PSIsContainer -or ($stateDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint)){exit 1}
$env:PC_DEVICE_STATE=$StateDir
$env:PATH=(Split-Path $NodePath -Parent)+';'+$env:PATH
$pauseFile = Join-Path $StateDir 'CONNECTION_PAUSED'
if(Test-OwnerDrain){exit 0}
if((Read-PcConnectionStatus $StateDir).status -in @('revoked_or_invalid','replaced')){exit 0}
# IgnoreNew protects scheduled invocations; the mutex also protects direct
# starts and multiple user sessions. Include the state directory for fixtures.
$supervisorMutex=New-Object Threading.Mutex($false,(Get-PcDeviceSupervisorMutexName $StateDir))
$mutexOwned=$false
try {
try{$mutexOwned=$supervisorMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$mutexOwned=$true}
if(-not $mutexOwned){exit 0}
Write-PcSupervisorEvent $StateDir 'supervisor_started'
# A task stop/crash closes the job handle and terminates this worker's process
# tree. The interactive user's other processes are never assigned to this job.
. (Join-Path $PSScriptRoot 'process-job.ps1')
$restartDelay = 1
while ($true) {
if(Test-OwnerDrain){Write-PcSupervisorEvent $StateDir 'disconnected';exit 0}
$startedAt = [DateTime]::UtcNow
$jobHandle = [IntPtr]::Zero
$childProcess = $null
$workerExitCode = $null
$terminalStatus=$false
$failedChannelHash=$null
$releaseChannelHash = Get-PcReleaseChannelSha256 $StateDir
$drainRequest = Join-Path $StateDir ('.worker-drain-'+[Guid]::NewGuid().ToString('N'))
$drainRequestOwned = $false
$ownerDrainRequested = $false
$watchdogExpired = $false
try {
  $jobHandle = [PcWorkerJob]::CreateJobObject([IntPtr]::Zero, $null)
  if ($jobHandle -eq [IntPtr]::Zero) { throw 'Device process job unavailable' }
  $limits = New-Object PcWorkerJob+ExtendedLimits
  $basicLimits = New-Object PcWorkerJob+BasicLimits
  $basicLimits.Flags = 0x2000
  $limits.Basic = $basicLimits
  if (-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))) { throw 'Device process job could not be configured' }
  $env:PC_DEVICE_DRAIN_REQUEST = $drainRequest
  try {$childProcess = [PcWorkerJob]::Launch($jobHandle,$NodePath,$WorkerPath)}
  finally {Remove-Item Env:PC_DEVICE_DRAIN_REQUEST -ErrorAction SilentlyContinue}
  Write-PcSupervisorEvent $StateDir 'worker_started' @{workerPid=$childProcess.Id}
  $progress=[Diagnostics.Stopwatch]::StartNew();$lastStamp=$null;$lastTick=[DateTime]::UtcNow
  while(-not $childProcess.WaitForExit(1000)) {
   if(Test-OwnerDrain){
    $ownerDrainRequested = $true
    $drainRequestOwned = Request-WorkerDrain $drainRequest $childProcess.Id 'owner_pause'
    # An ordinary stop must not destroy the worker's ability to finish its
    # receipts. The external owner emergency controls still own the job.
    $childProcess.WaitForExit()
    break
   }
   # Resume from sleep is not proof of a hung worker. Give it a fresh window.
   if(([DateTime]::UtcNow-$lastTick).TotalSeconds -gt 30){$progress.Restart()};$lastTick=[DateTime]::UtcNow
   $status=Read-PcConnectionStatus $StateDir
   if($status.processId -eq $childProcess.Id -and $status.updatedAt -ne $lastStamp){
    try{if([Math]::Abs(([DateTime]::UtcNow-(ConvertTo-PcUtcTimestamp $status.updatedAt)).TotalSeconds) -lt 120){$progress.Restart();$lastStamp=$status.updatedAt}}catch{}
   }
   if($progress.Elapsed.TotalSeconds -ge $HeartbeatTimeoutSeconds){
    Write-PcSupervisorEvent $StateDir 'worker_unresponsive' @{workerPid=$childProcess.Id}
    $drainRequestOwned = Request-WorkerDrain $drainRequest $childProcess.Id 'watchdog'
    $watchdog = [Diagnostics.Stopwatch]::StartNew()
    $lastDrainTick = [DateTime]::UtcNow
    while($watchdog.Elapsed.TotalSeconds -lt $WatchdogDrainTimeoutSeconds -and -not $childProcess.WaitForExit(1000)){
     if(Test-OwnerDrain){$ownerDrainRequested = $true;$childProcess.WaitForExit();break}
     if(([DateTime]::UtcNow-$lastDrainTick).TotalSeconds -gt 30){$watchdog.Restart()}
     $lastDrainTick = [DateTime]::UtcNow
    }
    $watchdogExpired = -not $childProcess.HasExited
    break
   }
  }
} catch {
  Write-PcSupervisorEvent $StateDir 'worker_start_failed' @{errorType=$_.Exception.GetType().Name}
} finally {
  try {
   if($watchdogExpired -and -not $childProcess.HasExited){
    # An owner request arriving during the watchdog grace period still uses
    # ordinary retirement, even just before hard containment.
    if(Test-OwnerDrain){$ownerDrainRequested = $true;$childProcess.WaitForExit()}
    else{Write-PcSupervisorEvent $StateDir 'worker_drain_timed_out' @{workerPid=$childProcess.Id;reason='watchdog'}}
   }
   if($null -ne $childProcess -and $childProcess.HasExited){
    $workerExitCode = $childProcess.ExitCode
    $status=Read-PcConnectionStatus $StateDir
    # Known terminal worker codes survive an unavailable status file. All
    # other exits remain recoverable. Never inspect another process.
    $terminalStatus=($workerExitCode -in @(77,78)) -or ($status.processId -eq $childProcess.Id -and $status.status -in @('revoked_or_invalid','replaced'))
    Write-PcSupervisorEvent $StateDir 'worker_exited' @{workerPid=$childProcess.Id;exitCode=$workerExitCode}
    if($workerExitCode -eq 79){
     $failedChannelHash = Get-WorkerFailureChannelHash $childProcess.Id $drainRequest $startedAt $releaseChannelHash
     Write-WorkerCustodyRecovery $childProcess.Id $failedChannelHash
    }
   }
  } finally {
   if($jobHandle -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($jobHandle)}
   if ($null -ne $childProcess) { $childProcess.Dispose() }
   if($drainRequestOwned){Remove-Item -LiteralPath $drainRequest -Force -ErrorAction SilentlyContinue}
  }
}
if($terminalStatus){
 Write-PcSupervisorEvent $StateDir 'connection_requires_attention'
 exit 0
}
if($ownerDrainRequested -or (Test-OwnerDrain)){Write-PcSupervisorEvent $StateDir 'disconnected';exit 0}
# Clean worker exit is recoverable too. Only explicit Disconnect or a terminal
# enrollment/session state suppresses recovery; privacy/stop markers stay put.
if (([DateTime]::UtcNow - $startedAt).TotalSeconds -gt 30) { $restartDelay = 1 }
if($workerExitCode -eq 79){
 # The worker cannot admit requests without verified custody. Keep the normal
 # recovery path reachable, but throttle attempts bound to the failed channel.
 if($failedChannelHash -and $failedChannelHash -ceq (Get-PcReleaseChannelSha256 $StateDir)){
  Write-PcSupervisorEvent $StateDir 'connection_requires_attention' @{code='UPDATE_CHANNEL_RECOVERY_REQUIRED'}
  $restartDelay=30
 }else{$failedChannelHash=$null}
}
Write-PcSupervisorEvent $StateDir 'retry_scheduled' @{delaySeconds=$restartDelay}
for($wait=0;$wait -lt $restartDelay;$wait++){
 if(Test-OwnerDrain){exit 0}
 if($failedChannelHash -and $failedChannelHash -cne (Get-PcReleaseChannelSha256 $StateDir)){$restartDelay=1;break}
 Start-Sleep -Seconds 1
}
$restartDelay = [Math]::Min(30, $restartDelay * 2)
}
} catch {
 Write-PcSupervisorEvent $StateDir 'supervisor_failed' @{errorType=$_.Exception.GetType().Name}
 exit 1
} finally {if($mutexOwned){$supervisorMutex.ReleaseMutex()};$supervisorMutex.Dispose()}
