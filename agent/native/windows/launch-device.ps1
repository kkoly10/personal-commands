param([Parameter(Mandatory=$true)][string]$NodePath, [Parameter(Mandatory=$true)][string]$WorkerPath)
$ErrorActionPreference = 'Stop'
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
  $childProcess = [PcWorkerJob]::Launch($jobHandle,$NodePath,$WorkerPath)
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
