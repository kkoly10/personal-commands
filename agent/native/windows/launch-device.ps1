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
Add-Type @'
using System;
using System.Diagnostics;
using System.Text;
using System.IO;
using System.Runtime.InteropServices;
public static class PcWorkerJob {
  [StructLayout(LayoutKind.Sequential)] public struct BasicLimits {
    public long ProcessTime; public long JobTime; public uint Flags;
    public UIntPtr MinWorkingSet; public UIntPtr MaxWorkingSet;
    public uint ActiveProcessLimit; public UIntPtr Affinity;
    public uint PriorityClass; public uint SchedulingClass;
  }
  [StructLayout(LayoutKind.Sequential)] public struct IoCounters {
    public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
  }
  [StructLayout(LayoutKind.Sequential)] public struct ExtendedLimits {
    public BasicLimits Basic; public IoCounters Io;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {public uint cb;public string reserved,desktop,title;public uint x,y,xSize,ySize,xCount,yCount,fill,flags;public ushort show,reservedSize;public IntPtr reservedPointer,input,output,error;}
  [StructLayout(LayoutKind.Sequential)] struct Child {public IntPtr process,thread;public uint pid,tid;}
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref Startup startup,out Child child);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
  public static Process Launch(IntPtr job,string node,string worker) {
    var startup=new Startup();startup.cb=(uint)Marshal.SizeOf(typeof(Startup));Child child;
    var command=new StringBuilder("\""+node+"\" \""+worker+"\"");
    if(!CreateProcess(node,command,IntPtr.Zero,IntPtr.Zero,false,0x08000004,IntPtr.Zero,Path.GetDirectoryName(worker),ref startup,out child))throw new Exception("Worker launch failed");
    try {
      if(!AssignProcessToJobObject(job,child.process)){TerminateProcess(child.process,125);throw new Exception("Worker job assignment failed");}
      var process=Process.GetProcessById((int)child.pid);var held=process.Handle;
      if(ResumeThread(child.thread)==0xffffffff){process.Dispose();TerminateProcess(child.process,125);throw new Exception("Worker resume failed");}
      return process;
    } finally {CloseHandle(child.thread);CloseHandle(child.process);}
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attrs, string name);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr job, int type, ref ExtendedLimits info, uint length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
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
