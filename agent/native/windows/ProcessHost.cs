using System;using System.Diagnostics;using System.Text;using System.Linq;using System.Runtime.InteropServices;using System.Web.Script.Serialization;using System.Threading;using System.IO;
// One kernel job per managed session. The root starts suspended, so no child
// can escape ownership between launch and assignment. Closing this host kills
// its job only; unrelated applications and other sessions are unaffected.
public static class ProcessHost {
 public class Request {public string executable;public string[] args;public string workingDirectory;public int memoryLimitMb;public bool visible;public int ownerPid;public string ownerStartTimeUtcTicks;}
 [StructLayout(LayoutKind.Sequential)]struct BASIC {public long processTime,jobTime;public uint flags;public UIntPtr min,max;public uint active;public UIntPtr affinity;public uint priority,scheduling;}
 [StructLayout(LayoutKind.Sequential)]struct IO {public ulong ro,wo,oo,rb,wb,ob;}
 [StructLayout(LayoutKind.Sequential)]struct LIMITS {public BASIC basic;public IO io;public UIntPtr processMemory,jobMemory,peakProcess,peakJob;}
 [StructLayout(LayoutKind.Sequential)]struct ACCOUNTING {public long user,kernel,periodUser,periodKernel;public uint faults,total,active,terminated;}
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]struct STARTUP {public uint cb;public string reserved,desktop,title;public uint x,y,xSize,ySize,xCount,yCount,fill,flags;public ushort show,reservedSize;public IntPtr reservedPointer,input,output,error;}
 [StructLayout(LayoutKind.Sequential)]struct PROCESS {public IntPtr process,thread;public uint pid,tid;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr CreateJobObject(IntPtr attributes,string name);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool SetInformationJobObject(IntPtr job,int kind,ref LIMITS limits,uint size);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool QueryInformationJobObject(IntPtr job,int kind,out ACCOUNTING info,uint size,IntPtr length);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool CreateProcess(string app,StringBuilder command,IntPtr processAttributes,IntPtr threadAttributes,bool inherit,uint flags,IntPtr environment,string cwd,ref STARTUP startup,out PROCESS process);
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")]static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll")]static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
 [DllImport("kernel32.dll")]static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")]static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll")]static extern IntPtr GetStdHandle(int handle);
 [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
 public static string Quote(string value){if(value.IndexOf('\0')>=0)throw new Exception("Invalid argument");var b=new StringBuilder("\"");int slashes=0;foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='\"'){b.Append('\\',slashes*2+1);b.Append(c);slashes=0;continue;}b.Append('\\',slashes);slashes=0;b.Append(c);}b.Append('\\',slashes*2);return b.Append('"').ToString();}
 public static int Main(string[] args){IntPtr job=IntPtr.Zero;PROCESS child=new PROCESS();Process owner=null;try{
  if(args.Length==1&&args[0]=="--capabilities"){Console.WriteLine("{\"version\":2,\"ownerLifetimeBinding\":true}");return 0;}
  if(args.Length!=2||args[0]!="--request-file")throw new Exception("PROCESS_REQUEST_REQUIRED");string json=File.ReadAllText(args[1],Encoding.UTF8);File.Delete(args[1]);var r=new JavaScriptSerializer().Deserialize<Request>(json);if(r.ownerPid!=0||r.ownerStartTimeUtcTicks!=null){long expected;if(r.ownerPid<2||!long.TryParse(r.ownerStartTimeUtcTicks,out expected)||expected<=0)throw new Exception("PROCESS_OWNER_BINDING_INVALID");owner=Process.GetProcessById(r.ownerPid);IntPtr ownerHandle=owner.Handle;if(owner.HasExited||owner.StartTime.ToUniversalTime().Ticks!=expected)throw new Exception("PROCESS_OWNER_CHANGED");}job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw new Exception("JOB_CREATE_FAILED");var limits=new LIMITS();limits.basic.flags=0x2000;if(r.memoryLimitMb>0){limits.basic.flags|=0x200;limits.jobMemory=new UIntPtr((ulong)r.memoryLimitMb*1024*1024);}if(!SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(LIMITS))))throw new Exception("JOB_CONFIG_FAILED");
  var startup=new STARTUP();startup.cb=(uint)Marshal.SizeOf(typeof(STARTUP));if(!r.visible){startup.flags=0x100;startup.input=GetStdHandle(-10);startup.output=GetStdHandle(-11);startup.error=GetStdHandle(-12);}
  var command=new StringBuilder(Quote(r.executable)+" "+string.Join(" ",(r.args??new string[0]).Select(Quote)));
  if(!CreateProcess(null,command,IntPtr.Zero,IntPtr.Zero,!r.visible,r.visible?0x14u:0x08000004u,IntPtr.Zero,r.workingDirectory,ref startup,out child))throw new Exception("PROCESS_CREATE_FAILED_"+Marshal.GetLastWin32Error());
  if(!AssignProcessToJobObject(job,child.process)){TerminateProcess(child.process,125);throw new Exception("JOB_ASSIGN_FAILED");}if(ResumeThread(child.thread)==0xffffffff){TerminateProcess(child.process,125);throw new Exception("PROCESS_RESUME_FAILED");}
  while(WaitForSingleObject(child.process,50)==0x102){if(owner!=null&&owner.HasExited)throw new Exception("PROCESS_OWNER_GONE");}uint code;if(!GetExitCodeProcess(child.process,out code))code=125;
  while(true){if(owner!=null&&owner.HasExited)throw new Exception("PROCESS_OWNER_GONE");ACCOUNTING accounting;if(!QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero))throw new Exception("JOB_QUERY_FAILED");if(accounting.active==0)break;Thread.Sleep(50);}return unchecked((int)code);
 }catch(Exception error){Console.Error.WriteLine("Personal Commands process host: "+error.Message);return 125;}finally{if(owner!=null)owner.Dispose();if(job!=IntPtr.Zero)CloseHandle(job);if(child.thread!=IntPtr.Zero)CloseHandle(child.thread);if(child.process!=IntPtr.Zero)CloseHandle(child.process);}}
}
