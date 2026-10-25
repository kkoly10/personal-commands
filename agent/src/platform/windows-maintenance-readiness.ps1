# Independent OS observations, never caller-supplied administrator assertions.
function Get-ProcessElevation([int]$ProcessId) {
  if(-not ('PCMaintenance.TokenQuery' -as [type])) {
    Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
namespace PCMaintenance {
 public static class TokenQuery {
  [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint rights,bool inherit,int pid);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
  [DllImport("advapi32.dll",SetLastError=true)] static extern bool GetTokenInformation(IntPtr token,int cls,out int value,int size,out int length);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public static bool Elevated(int pid) {
   IntPtr process=OpenProcess(0x1000,false,pid); if(process==IntPtr.Zero)throw new InvalidOperationException("TOKEN_QUERY_FAILED");
   IntPtr token=IntPtr.Zero;
   try {if(!OpenProcessToken(process,8,out token))throw new InvalidOperationException("TOKEN_QUERY_FAILED");int value,length;if(!GetTokenInformation(token,20,out value,4,out length)||length!=4)throw new InvalidOperationException("TOKEN_QUERY_FAILED");return value!=0;}
   finally {if(token!=IntPtr.Zero)CloseHandle(token);CloseHandle(process);}
  }
 }
}
'@
  }
  return [PCMaintenance.TokenQuery]::Elevated($ProcessId)
}
function Test-AdministratorOwnedPath([string]$Path) {
  $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){return $false}
  $acl=Get-Acl -LiteralPath $Path
  $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  if($owner -notin @('S-1-5-18','S-1-5-32-544')){return $false}
  $writeMask=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Delete
  foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
    if($rule.AccessControlType -eq 'Allow' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($rule.FileSystemRights -band $writeMask) -ne 0 -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544')){return $false}
  }
  return $true
}
function Get-MaintenanceBrokerReadiness([string]$StateDirectory) {
  $notReady=[ordered]@{ready=$false;reasonCode='WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_ENROLLED'}
  if([string]::IsNullOrWhiteSpace($StateDirectory)){return $notReady}
  $enrollmentPath=Join-Path $StateDirectory 'maintenance-executor.json'
  if(-not (Test-Path -LiteralPath $enrollmentPath)){return $notReady}
  try {
    $item=Get-Item -LiteralPath $enrollmentPath -Force
    if($item.Length -gt 16384 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'INVALID_ENROLLMENT'}
    $enrollment=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($enrollmentPath))
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $expectedRoot=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
    if($enrollment.version -ne 1 -or $enrollment.ownerSid -cne $sid -or [IO.Path]::GetFullPath($enrollment.installRoot) -ine $expectedRoot){throw 'INVALID_ENROLLMENT'}
    foreach($entry in @((Split-Path $expectedRoot -Parent),$expectedRoot,(Join-Path $expectedRoot 'broker-manifest.json'),(Join-Path $expectedRoot 'status.json'))){if(-not (Test-AdministratorOwnedPath $entry)){throw 'BROKER_NOT_PROTECTED'}}
    $manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Join-Path $expectedRoot 'broker-manifest.json')))
    if($manifest.version -ne 1 -or $manifest.ownerSid -cne $sid -or [IO.Path]::GetFullPath($manifest.stateDirectory) -ine [IO.Path]::GetFullPath($StateDirectory)){throw 'BROKER_BINDING_CHANGED'}
    foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1')){
      $file=Join-Path $expectedRoot ('src\platform\'+$name)
      if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'BROKER_SOURCE_CHANGED'}
    }
    $statusFile=Join-Path $expectedRoot 'status.json'
    if((Get-Item -LiteralPath $statusFile).Length -gt 8192){throw 'BROKER_STATUS_INVALID'}
    $status=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($statusFile))
    $age=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-[long]$status.observedAt
    if($status.version -ne 1 -or $status.ownerSid -cne $sid -or $age -lt 0 -or $age -gt 6000){throw 'BROKER_STALE'}
    $process=[Diagnostics.Process]::GetProcessById([int]$status.pid)
    if($process.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$status.startTicks -or -not (Get-ProcessElevation $process.Id)){throw 'BROKER_NOT_ELEVATED'}
    return [ordered]@{ready=$true;reasonCode='VERIFIED_EXISTING_ADMINISTRATOR_EXECUTOR';pid=$process.Id;sourceSha256=$manifest.hashes.'windows-maintenance.ps1'}
  } catch {return [ordered]@{ready=$false;reasonCode='WINDOWS_ADMINISTRATOR_EXECUTOR_UNVERIFIED'}}
}
