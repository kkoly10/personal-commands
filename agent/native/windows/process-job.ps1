# Shared suspended launch + kill-on-close job. No breakaway or elevation.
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
    return LaunchProcess(job,node,new StringBuilder("\""+node+"\" \""+worker+"\""),Path.GetDirectoryName(worker),0x08000004);
  }
  public static Process LaunchInstaller(IntPtr job,string executable,string cwd,bool silent) {
    return LaunchProcess(job,executable,new StringBuilder("\""+executable+"\""+(silent?" /S":"")),cwd,4);
  }
  static Process LaunchProcess(IntPtr job,string executable,StringBuilder command,string cwd,uint flags) {
    var startup=new Startup();startup.cb=(uint)Marshal.SizeOf(typeof(Startup));Child child;
    if(!CreateProcess(executable,command,IntPtr.Zero,IntPtr.Zero,false,flags,IntPtr.Zero,cwd,ref startup,out child))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"Owned process launch denied.");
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
