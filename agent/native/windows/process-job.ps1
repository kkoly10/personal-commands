# Shared creation-time assignment + suspended launch + kill-on-close job.
# No breakaway, elevation or create-then-assign fallback.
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
  [StructLayout(LayoutKind.Sequential)] struct StartupEx {public Startup startup;public IntPtr attributes;}
  [StructLayout(LayoutKind.Sequential)] struct Child {public IntPtr process,thread;public uint pid,tid;}
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref StartupEx startup,out Child child);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr attributes,int count,uint flags,ref IntPtr bytes);
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr attributes,uint flags,IntPtr attribute,IntPtr value,UIntPtr bytes,IntPtr previous,IntPtr returned);
  [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr attributes);
  [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint code);
  public static Process Launch(IntPtr job,string node,string worker) {
    return LaunchProcess(job,node,new StringBuilder("\""+node+"\" \""+worker+"\""),Path.GetDirectoryName(worker),0x08000004);
  }
  public static Process LaunchInstaller(IntPtr job,string executable,string cwd,bool silent) {
    return LaunchProcess(job,executable,new StringBuilder("\""+executable+"\""+(silent?" /S":"")),cwd,4);
  }
  static Process LaunchProcess(IntPtr job,string executable,StringBuilder command,string cwd,uint flags) {
    IntPtr attributes=IntPtr.Zero,jobList=IntPtr.Zero;bool attributesReady=false;Child child=new Child();
    try {
      IntPtr bytes=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref bytes);
      if(bytes.ToInt64()<=0)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"Worker job attribute size failed.");
      attributes=Marshal.AllocHGlobal(bytes);
      if(!InitializeProcThreadAttributeList(attributes,1,0,ref bytes))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"Worker job attribute initialization failed.");
      attributesReady=true;jobList=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobList,job);
      if(!UpdateProcThreadAttribute(attributes,0,new IntPtr(0x0002000D),jobList,new UIntPtr((uint)IntPtr.Size),IntPtr.Zero,IntPtr.Zero))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"Worker job attribute configuration failed.");
      var startup=new StartupEx();startup.startup.cb=(uint)Marshal.SizeOf(typeof(StartupEx));startup.attributes=attributes;
      if(!CreateProcess(executable,command,IntPtr.Zero,IntPtr.Zero,false,flags|0x00080000u,IntPtr.Zero,cwd,ref startup,out child))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"Owned process launch denied.");
      var process=Process.GetProcessById((int)child.pid);var held=process.Handle;
      if(ResumeThread(child.thread)==0xffffffff){process.Dispose();TerminateProcess(child.process,125);throw new Exception("Worker resume failed");}
      return process;
    } finally {
      if(attributesReady)DeleteProcThreadAttributeList(attributes);
      if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);if(jobList!=IntPtr.Zero)Marshal.FreeHGlobal(jobList);
      if(child.thread!=IntPtr.Zero)CloseHandle(child.thread);if(child.process!=IntPtr.Zero)CloseHandle(child.process);
    }
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attrs, string name);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr job, int type, ref ExtendedLimits info, uint length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
