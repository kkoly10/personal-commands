param([Parameter(Mandatory=$true)][string]$NodePath, [Parameter(Mandatory=$true)][string]$WorkerPath)
$ErrorActionPreference = 'Stop'
# A task stop/crash closes the job handle and terminates this worker's process
# tree. The interactive user's other processes are never assigned to this job.
Add-Type @'
using System;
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
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attrs, string name);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr job, int type, ref ExtendedLimits info, uint length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
$restartDelay = 1
while ($true) {
$startedAt = [DateTime]::UtcNow
$jobHandle = [PcWorkerJob]::CreateJobObject([IntPtr]::Zero, $null)
if ($jobHandle -eq [IntPtr]::Zero) { throw 'Device process job unavailable' }
$childProcess = $null
try {
  $limits = New-Object PcWorkerJob+ExtendedLimits
  $basicLimits = New-Object PcWorkerJob+BasicLimits
  $basicLimits.Flags = 0x2000
  $limits.Basic = $basicLimits
  if (-not [PcWorkerJob]::SetInformationJobObject($jobHandle,9,[ref]$limits,[Runtime.InteropServices.Marshal]::SizeOf($limits))) { throw 'Device process job could not be configured' }
  $startInfo = New-Object Diagnostics.ProcessStartInfo
  $startInfo.FileName = $NodePath
  $startInfo.Arguments = '"' + $WorkerPath + '"'
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $startInfo.WorkingDirectory = Split-Path $WorkerPath -Parent
  $childProcess = [Diagnostics.Process]::Start($startInfo)
  if (-not [PcWorkerJob]::AssignProcessToJobObject($jobHandle,$childProcess.Handle)) {
    if (-not $childProcess.HasExited) { $childProcess.Kill() }
    throw 'Device process job assignment failed'
  }
  $childProcess.WaitForExit()
  $workerExitCode = $childProcess.ExitCode
} finally {
  [void][PcWorkerJob]::CloseHandle($jobHandle)
  if ($null -ne $childProcess) { $childProcess.Dispose() }
}
if ($workerExitCode -eq 0) { exit 0 }
# Recovery belongs to the launcher too: Task Scheduler restart behavior varies
# for manually started tasks. The live parent retries a crashed worker itself.
if (([DateTime]::UtcNow - $startedAt).TotalSeconds -gt 30) { $restartDelay = 1 }
Start-Sleep -Seconds $restartDelay
$restartDelay = [Math]::Min(30, $restartDelay * 2)
}
