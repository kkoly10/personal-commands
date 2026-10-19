// Acceptance-only synthetic credential. Never enumerates or reads user entries.
using System;using System.Text;using System.Runtime.InteropServices;
public static class CredentialFixture {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]struct CREDENTIAL{public uint flags,type;public string target,comment;public long written;public uint size;public IntPtr blob;public uint persist,count;public IntPtr attributes;public string alias,user;}
 [DllImport("advapi32.dll",EntryPoint="CredWriteW",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool Write(ref CREDENTIAL c,uint flags);
 [DllImport("advapi32.dll",EntryPoint="CredDeleteW",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool Delete(string target,uint type,uint flags);
 public static int Main(string[] a){if(a.Length<2||!a[1].StartsWith("PersonalCommands.Acceptance."))return 2;if(a[0]=="delete")return Delete(a[1],1,0)?0:1;byte[] bytes=Encoding.Unicode.GetBytes(a[2]);IntPtr p=Marshal.AllocHGlobal(bytes.Length);try{Marshal.Copy(bytes,0,p,bytes.Length);var c=new CREDENTIAL{type=1,target=a[1],size=(uint)bytes.Length,blob=p,persist=1,user="synthetic-test-user"};return Write(ref c,0)?0:1;}finally{Marshal.FreeHGlobal(p);}}
}
