function Open-AdminPayloadLocks($Arguments) {
 if(-not ('PCAdminPayload.Paths' -as [type])){
  Add-Type -TypeDefinition @'
using System;using System.Text;using System.IO;using System.Runtime.InteropServices;using Microsoft.Win32.SafeHandles;
namespace PCAdminPayload {public static class Paths {
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint mode,uint flags,IntPtr template);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern uint GetFinalPathNameByHandle(SafeFileHandle handle,StringBuilder path,uint count,uint flags);
 public static SafeFileHandle LockDirectory(string directory){
  var h=CreateFile(directory,0x80,3,IntPtr.Zero,3,0x02000000,IntPtr.Zero);
  if(h.IsInvalid){h.Dispose();throw new IOException("ADMIN_DIRECTORY_LOCK_FAILED");}
  try{AssertPath(h,directory);return h;}catch{h.Dispose();throw;}
 }
 public static void AssertPath(SafeFileHandle h,string expected){
  var b=new StringBuilder(32768);uint n=GetFinalPathNameByHandle(h,b,(uint)b.Capacity,0);
  if(n==0||n>=b.Capacity)throw new IOException("ADMIN_PAYLOAD_PATH_UNVERIFIED");
  string p=b.ToString();if(p.StartsWith("\\\\?\\"))p=p.Substring(4);
  if(!String.Equals(Path.GetFullPath(p).TrimEnd('\\'),Path.GetFullPath(expected).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase))throw new IOException("ADMIN_PAYLOAD_PATH_CHANGED");
 }
}}
'@
 }
 $locks=New-Object 'Collections.Generic.List[IDisposable]'
 $directories=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $files=@([pscustomobject]@{path=[string]$Arguments.executable;sha256=[string]$Arguments.expectedExecutableSha256})
 if($null -ne $Arguments.inputFiles){$files+=@($Arguments.inputFiles)}
 try{
  foreach($f in $files){
   if($f.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'ADMIN_ARGUMENTS_INVALID'}
   $full=[IO.Path]::GetFullPath([string]$f.path)
   Assert-MaintenanceCanonicalPath $full
   $parents=New-Object 'Collections.Generic.List[string]';$p=[IO.Path]::GetDirectoryName($full)
   while($p){$parents.Add($p);$next=[IO.Path]::GetDirectoryName($p);if($next -eq $p){break};$p=$next}
   for($i=$parents.Count-1;$i -ge 0;$i--){$dir=$parents[$i];if($directories.Add($dir)){$locks.Add([PCAdminPayload.Paths]::LockDirectory($dir))}}
   Assert-MaintenanceCanonicalPath $full
   $stream=[IO.File]::Open($full,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
   $locks.Add($stream);[PCAdminPayload.Paths]::AssertPath($stream.SafeFileHandle,$full)
   $sha=[Security.Cryptography.SHA256]::Create()
   try{$digest=([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
   if($digest -cne $f.sha256){throw 'ADMIN_PAYLOAD_CHANGED'}
  }
  return [pscustomobject]@{handles=$locks;fileCount=$files.Count;verified=$true}
 }catch{for($i=$locks.Count-1;$i -ge 0;$i--){$locks[$i].Dispose()};throw}
}
function Close-AdminPayloadLocks($Locks) {
 if($null -ne $Locks){for($i=$Locks.handles.Count-1;$i -ge 0;$i--){$Locks.handles[$i].Dispose()}}
}
