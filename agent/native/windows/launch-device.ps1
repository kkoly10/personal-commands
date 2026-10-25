param([Parameter(Mandatory=$true)][string]$NodePath, [Parameter(Mandatory=$true)][string]$WorkerPath,[string]$StateDir,[ValidateRange(15,3600)][int]$HeartbeatTimeoutSeconds=180)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'device-lifecycle.ps1')
if(-not $StateDir){$StateDir=Get-PcDeviceStateDir}
$StateDir=[IO.Path]::GetFullPath($StateDir)
New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
$env:PC_DEVICE_STATE=$StateDir
$env:PATH=(Split-Path $NodePath -Parent)+';'+$env:PATH
if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){exit 0}
if((Read-PcConnectionStatus $StateDir).status -in @('revoked_or_invalid','replaced')){exit 0}
# IgnoreNew protects scheduled invocations; the mutex also protects direct
# starts and multiple user sessions. Include the state directory for fixtures.
$hasher=[Security.Cryptography.SHA256]::Create()
try{$stateHash=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($StateDir.ToLowerInvariant())))).Replace('-','')}finally{$hasher.Dispose()}
$supervisorMutex=New-Object Threading.Mutex($false,('Global\PersonalCommands.Device.'+[Security.Principal.WindowsIdentity]::GetCurrent().User.Value+'.'+$stateHash))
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
if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){Write-PcSupervisorEvent $StateDir 'disconnected';exit 0}
$startedAt = [DateTime]::UtcNow
$jobHandle = [IntPtr]::Zero
$childProcess = $null
$workerExitCode = $null
$terminalStatus=$false
try {
  $jobHandle = [PcWorkerJob]::CreateJobObject([IntPtr]::Zero, $null)
  if ($jobHandle -eq [IntPtr]::Zero) { throw 'Device process job unavailable' }
  $limits = New-Object PcWorkerJob+ExtendedLimits
  $basicLimits = New-Object PcWorkerJob+BasicLimits
  $basicLimits.Flags = 0x2000
  $limits.Basic = $basicLimits
  if (-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))) { throw 'Device process job could not be configured' }
  $childProcess = [PcWorkerJob]::Launch($jobHandle,$NodePath,$WorkerPath)
  Write-PcSupervisorEvent $StateDir 'worker_started' @{workerPid=$childProcess.Id}
  $progress=[Diagnostics.Stopwatch]::StartNew();$lastStamp=$null;$lastTick=[DateTime]::UtcNow
  while(-not $childProcess.WaitForExit(1000)) {
   if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){break}
   # Resume from sleep is not proof of a hung worker. Give it a fresh window.
   if(([DateTime]::UtcNow-$lastTick).TotalSeconds -gt 30){$progress.Restart()};$lastTick=[DateTime]::UtcNow
   $status=Read-PcConnectionStatus $StateDir
   if($status.processId -eq $childProcess.Id -and $status.updatedAt -ne $lastStamp){
    try{if([Math]::Abs(([DateTime]::UtcNow-(ConvertTo-PcUtcTimestamp $status.updatedAt)).TotalSeconds) -lt 120){$progress.Restart();$lastStamp=$status.updatedAt}}catch{}
   }
   if($progress.Elapsed.TotalSeconds -ge $HeartbeatTimeoutSeconds){Write-PcSupervisorEvent $StateDir 'worker_unresponsive' @{workerPid=$childProcess.Id};break}
  }
  if($childProcess.HasExited){
   $workerExitCode = $childProcess.ExitCode
   $status=Read-PcConnectionStatus $StateDir
   # Known terminal worker codes survive an unavailable status file. All other
   # exits, including zero, remain recoverable. Never inspect another PID.
   $terminalStatus=($workerExitCode -in @(77,78)) -or ($status.processId -eq $childProcess.Id -and $status.status -in @('revoked_or_invalid','replaced'))
   Write-PcSupervisorEvent $StateDir 'worker_exited' @{workerPid=$childProcess.Id;exitCode=$workerExitCode}
  }
} catch {
  Write-PcSupervisorEvent $StateDir 'worker_start_failed' @{errorType=$_.Exception.GetType().Name}
} finally {
  if($jobHandle -ne [IntPtr]::Zero){[void][PcWorkerJob]::CloseHandle($jobHandle)}
  if ($null -ne $childProcess) { $childProcess.Dispose() }
}
if($terminalStatus){Write-PcSupervisorEvent $StateDir 'connection_requires_attention';exit 0}
# Clean worker exit is recoverable too. Only explicit Disconnect or a terminal
# enrollment/session state suppresses recovery; privacy/stop markers stay put.
if (([DateTime]::UtcNow - $startedAt).TotalSeconds -gt 30) { $restartDelay = 1 }
Write-PcSupervisorEvent $StateDir 'retry_scheduled' @{delaySeconds=$restartDelay}
for($wait=0;$wait -lt $restartDelay;$wait++){if(Test-Path -LiteralPath (Join-Path $StateDir 'CONNECTION_PAUSED')){exit 0};Start-Sleep -Seconds 1}
$restartDelay = [Math]::Min(30, $restartDelay * 2)
}
} catch {
 Write-PcSupervisorEvent $StateDir 'supervisor_failed' @{errorType=$_.Exception.GetType().Name}
 exit 1
} finally {if($mutexOwned){$supervisorMutex.ReleaseMutex()};$supervisorMutex.Dispose()}
