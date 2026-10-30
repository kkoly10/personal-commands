using System;using System.Diagnostics;using System.Text;using System.Linq;using System.Runtime.InteropServices;using System.Web.Script.Serialization;using System.Threading;using System.IO;
// One kernel job per managed session, assigned atomically by CreateProcess.
// A separately assigned suspended child could survive a host killed between
// creation and assignment, retaining its pipes and workspace indefinitely.
public static class ProcessHost {
 public class Request {public string executable;public string[] args;public string workingDirectory;public int memoryLimitMb;public bool visible;public int ownerPid;public string ownerStartTimeUtcTicks;}
 [StructLayout(LayoutKind.Sequential)]struct BASIC {public long processTime,jobTime;public uint flags;public UIntPtr min,max;public uint active;public UIntPtr affinity;public uint priority,scheduling;}
 [StructLayout(LayoutKind.Sequential)]struct IO {public ulong ro,wo,oo,rb,wb,ob;}
 [StructLayout(LayoutKind.Sequential)]struct LIMITS {public BASIC basic;public IO io;public UIntPtr processMemory,jobMemory,peakProcess,peakJob;}
 [StructLayout(LayoutKind.Sequential)]struct ACCOUNTING {public long user,kernel,periodUser,periodKernel;public uint faults,total,active,terminated;}
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]struct STARTUP {public uint cb;public string reserved,desktop,title;public uint x,y,xSize,ySize,xCount,yCount,fill,flags;public ushort show,reservedSize;public IntPtr reservedPointer,input,output,error;}
 [StructLayout(LayoutKind.Sequential)]struct STARTUPEX {public STARTUP startup;public IntPtr attributes;}
 [StructLayout(LayoutKind.Sequential)]struct PROCESS {public IntPtr process,thread;public uint pid,tid;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr CreateJobObject(IntPtr attributes,string name);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool SetInformationJobObject(IntPtr job,int kind,ref LIMITS limits,uint size);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool QueryInformationJobObject(IntPtr job,int kind,out ACCOUNTING info,uint size,IntPtr length);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateProcess(string app,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr environment,string cwd,ref STARTUPEX startup,out PROCESS process);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool InitializeProcThreadAttributeList(IntPtr attributes,int count,uint flags,ref IntPtr bytes);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool UpdateProcThreadAttribute(IntPtr attributes,uint flags,IntPtr attribute,IntPtr value,UIntPtr bytes,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")]static extern void DeleteProcThreadAttributeList(IntPtr attributes);
 [DllImport("kernel32.dll")]static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")]static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
 [DllImport("kernel32.dll")]static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")]static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")]static extern IntPtr GetStdHandle(int handle);
 [DllImport("kernel32.dll")]static extern IntPtr GetConsoleWindow();
 [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
 public static string Quote(string value){if(value.IndexOf('\0')>=0)throw new Exception("Invalid argument");var b=new StringBuilder("\"");int slashes=0;foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='\"'){b.Append('\\',slashes*2+1);b.Append(c);slashes=0;continue;}b.Append('\\',slashes);slashes=0;b.Append(c);}b.Append('\\',slashes*2);return b.Append('"').ToString();}
 public static int Main(string[] args){IntPtr job=IntPtr.Zero,attributes=IntPtr.Zero,jobList=IntPtr.Zero;bool attributesReady=false;PROCESS child=new PROCESS();Process owner=null;try{
#if MESH_KVM_TASK_HOST
  // This separately compiled GUI-subsystem host owns the hidden PowerShell
  // supervisor in a kill-on-close job. Task Scheduler can stop this process
  // without leaving a detached screen-control child behind.
  if(args.Length==1&&args[0]=="--self-check")return GetConsoleWindow()==IntPtr.Zero?0:126;
  if(args.Length!=5||args[0]!="--mesh-kvm-task"||GetConsoleWindow()!=IntPtr.Zero)throw new Exception("MESH_KVM_TASK_ARGUMENTS_INVALID");
  for(int i=1;i<args.Length;i++)if(!Path.IsPathRooted(args[i])||args[i].IndexOf('\0')>=0)throw new Exception("MESH_KVM_TASK_ARGUMENTS_INVALID");
  string launcher=Path.GetFullPath(args[1]),node=Path.GetFullPath(args[2]),worker=Path.GetFullPath(args[3]),state=Path.GetFullPath(args[4]);
  string root=Path.GetFullPath(Path.Combine(Path.GetDirectoryName(launcher),"..",".."));
  if(!string.Equals(Path.GetFileName(launcher),"launch-mesh-kvm-sidecar.ps1",StringComparison.OrdinalIgnoreCase)||
     !string.Equals(worker,Path.Combine(root,"scripts","start-mesh-kvm-sidecar.mjs"),StringComparison.OrdinalIgnoreCase)||
     !File.Exists(launcher)||!File.Exists(node)||!File.Exists(worker)||!Directory.Exists(state))throw new Exception("MESH_KVM_TASK_FILES_INVALID");
  string powershell=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");
  if(!File.Exists(powershell))throw new Exception("MESH_KVM_POWERSHELL_MISSING");
  var r=new Request{executable=powershell,args=new[]{"-NoProfile","-NonInteractive","-WindowStyle","Hidden","-ExecutionPolicy","Bypass","-File",launcher,"-NodePath",node,"-WorkerPath",worker,"-StateDir",state},workingDirectory=Path.GetDirectoryName(worker),visible=false};
#else
  if(args.Length==1&&args[0]=="--capabilities"){Console.WriteLine("{\"version\":2,\"ownerLifetimeBinding\":true,\"atomicJobAssignment\":true,\"workingDirectory\":true}");return 0;}
  if(args.Length!=2||args[0]!="--request-file")throw new Exception("PROCESS_REQUEST_REQUIRED");string json=File.ReadAllText(args[1],Encoding.UTF8);File.Delete(args[1]);var r=new JavaScriptSerializer().Deserialize<Request>(json);if(r.ownerPid!=0||r.ownerStartTimeUtcTicks!=null){long expected;if(r.ownerPid<2||!long.TryParse(r.ownerStartTimeUtcTicks,out expected)||expected<=0)throw new Exception("PROCESS_OWNER_BINDING_INVALID");owner=Process.GetProcessById(r.ownerPid);IntPtr ownerHandle=owner.Handle;if(owner.HasExited||owner.StartTime.ToUniversalTime().Ticks!=expected)throw new Exception("PROCESS_OWNER_CHANGED");}job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw new Exception("JOB_CREATE_FAILED");var limits=new LIMITS();limits.basic.flags=0x2000;if(r.memoryLimitMb>0){limits.basic.flags|=0x200;limits.jobMemory=new UIntPtr((ulong)r.memoryLimitMb*1024*1024);}if(!SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(LIMITS))))throw new Exception("JOB_CONFIG_FAILED");
#endif
#if MESH_KVM_TASK_HOST
  job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw new Exception("JOB_CREATE_FAILED");var hostLimits=new LIMITS();hostLimits.basic.flags=0x2000;if(!SetInformationJobObject(job,9,ref hostLimits,(uint)Marshal.SizeOf(typeof(LIMITS))))throw new Exception("JOB_CONFIG_FAILED");
#endif
  IntPtr attributeBytes=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref attributeBytes);if(attributeBytes.ToInt64()<=0)throw new Exception("JOB_ATTRIBUTE_SIZE_FAILED");attributes=Marshal.AllocHGlobal(attributeBytes);
  if(!InitializeProcThreadAttributeList(attributes,1,0,ref attributeBytes))throw new Exception("JOB_ATTRIBUTE_INIT_FAILED");attributesReady=true;jobList=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobList,job);
  // PROC_THREAD_ATTRIBUTE_JOB_LIST is supported on Windows 10 and newer.
  // No fallback may recreate the create-then-assign cancellation window.
  if(!UpdateProcThreadAttribute(attributes,0,new IntPtr(0x0002000D),jobList,new UIntPtr((uint)IntPtr.Size),IntPtr.Zero,IntPtr.Zero))throw new Exception("JOB_ATTRIBUTE_CONFIG_FAILED");
  var startup=new STARTUPEX();startup.startup.cb=(uint)Marshal.SizeOf(typeof(STARTUPEX));startup.attributes=attributes;
#if !MESH_KVM_TASK_HOST
  if(!r.visible){startup.startup.flags=0x100;startup.startup.input=GetStdHandle(-10);startup.startup.output=GetStdHandle(-11);startup.startup.error=GetStdHandle(-12);}
#endif
  var command=new StringBuilder(Quote(r.executable)+" "+string.Join(" ",(r.args??new string[0]).Select(Quote)));
  if(!CreateProcess(null,command,IntPtr.Zero,IntPtr.Zero,
#if MESH_KVM_TASK_HOST
   false,
#else
   !r.visible,
#endif
   (r.visible?0x14u:0x08000004u)|0x00080000u,IntPtr.Zero,r.workingDirectory,ref startup,out child))throw new Exception("PROCESS_CREATE_FAILED_"+Marshal.GetLastWin32Error());
  if(owner!=null&&owner.HasExited)throw new Exception("PROCESS_OWNER_GONE");if(ResumeThread(child.thread)==0xffffffff){TerminateProcess(child.process,125);throw new Exception("PROCESS_RESUME_FAILED");}
  while(WaitForSingleObject(child.process,50)==0x102){if(owner!=null&&owner.HasExited)throw new Exception("PROCESS_OWNER_GONE");}uint code;if(!GetExitCodeProcess(child.process,out code))code=125;
  while(true){if(owner!=null&&owner.HasExited)throw new Exception("PROCESS_OWNER_GONE");ACCOUNTING accounting;if(!QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero))throw new Exception("JOB_QUERY_FAILED");if(accounting.active==0)break;Thread.Sleep(50);}return unchecked((int)code);
 }catch(Exception error){Console.Error.WriteLine("Personal Commands process host: "+error.Message);return 125;}finally{if(owner!=null)owner.Dispose();if(attributesReady)DeleteProcThreadAttributeList(attributes);if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);if(jobList!=IntPtr.Zero)Marshal.FreeHGlobal(jobList);if(job!=IntPtr.Zero)CloseHandle(job);if(child.thread!=IntPtr.Zero)CloseHandle(child.thread);if(child.process!=IntPtr.Zero)CloseHandle(child.process);}}
}
