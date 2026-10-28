# Scheduled-task principal names may be returned as account names rather than
# the SID used during registration. Resolve identity; never weaken owner checks.
function Resolve-MaintenanceAccountSid([string]$UserId) {
  if([string]::IsNullOrWhiteSpace($UserId) -or $UserId.Length -gt 512 -or $UserId -cne $UserId.Trim() -or $UserId -match '[\x00-\x1f\x7f]'){
    throw 'MAINTENANCE_TASK_PRINCIPAL_UNRESOLVED'
  }
  try {
    if($UserId -match '^S-[0-9]+-'){
      return ([Security.Principal.SecurityIdentifier]$UserId).Value
    }
    return ([Security.Principal.NTAccount]$UserId).Translate([Security.Principal.SecurityIdentifier]).Value
  } catch {throw 'MAINTENANCE_TASK_PRINCIPAL_UNRESOLVED'}
}
function Assert-MaintenanceTaskDefinition($Definition,[string]$ExpectedSid,[string]$InstallRoot) {
  $resolved=Resolve-MaintenanceAccountSid ([string]$Definition.Principal.UserId)
  if($resolved -cne $ExpectedSid){throw 'MAINTENANCE_TASK_OWNER_CHANGED'}
  if($Definition.Principal.RunLevel -ne 1 -or $Definition.Principal.LogonType -ne 3){throw 'MAINTENANCE_TASK_PRIVILEGES_CHANGED'}
  if($Definition.Actions.Count -ne 1){throw 'MAINTENANCE_TASK_ACTION_CHANGED'}
  $action=$Definition.Actions.Item(1)
  $systemPowerShell=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
  $broker=Join-Path $InstallRoot 'src\platform\windows-maintenance-broker.ps1'
  # The historical action differs only in console visibility. Both refer to
  # the same protected broker; a display-name rewrite is neither needed nor safe.
  $legacy='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$InstallRoot+'"'
  $canonical='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$InstallRoot+'"'
  if([string]$action.Path -ine $systemPowerShell -or [string]$action.Arguments -cnotin @($legacy,$canonical)){
    throw 'MAINTENANCE_TASK_ACTION_CHANGED'
  }
}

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
  $storage=$null
  if([string]::IsNullOrWhiteSpace($StateDirectory)){return $notReady}
  $enrollmentPath=Join-Path $StateDirectory 'maintenance-executor.json'
  if(-not (Test-Path -LiteralPath $enrollmentPath)){return $notReady}
  try {
    $item=Get-Item -LiteralPath $enrollmentPath -Force
    if($item.Length -gt 16384 -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'INVALID_ENROLLMENT'}
    $enrollment=Read-MaintenanceJson $enrollmentPath 16384
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $expectedRoot=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
    if($enrollment.version -ne 1 -or $enrollment.ownerSid -cne $sid -or [IO.Path]::GetFullPath($enrollment.installRoot) -ine $expectedRoot){throw 'INVALID_ENROLLMENT'}
    foreach($entry in @((Split-Path $expectedRoot -Parent),$expectedRoot,(Join-Path $expectedRoot 'broker-manifest.json'),(Join-Path $expectedRoot 'status.json'))){if(-not (Test-AdministratorOwnedPath $entry)){throw 'BROKER_NOT_PROTECTED'}}
    Assert-MaintenanceCanonicalPath $expectedRoot
    $manifest=Read-MaintenanceJson (Join-Path $expectedRoot 'broker-manifest.json')
    if($manifest.version -ne 2 -or $manifest.processHostContractVersion -ne 2 -or $manifest.ownerSid -cne $sid -or [IO.Path]::GetFullPath($manifest.stateDirectory) -ine [IO.Path]::GetFullPath($StateDirectory)){throw 'BROKER_BINDING_CHANGED'}
    $core=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1')
    $supportsSignedDriver=$manifest.hashes.'windows-signed-driver.ps1' -match '^[a-f0-9]{64}$' -and $manifest.hashes.'windows-driver-update.ps1' -match '^[a-f0-9]{64}$'
    $supportsUpgradeDiagnostics=$manifest.hashes.'windows-upgrade-evidence.ps1' -match '^[a-f0-9]{64}$'
    $adminProperty=$manifest.hashes.PSObject.Properties['windows-admin-operations.ps1'];$supportsAdminOperations=($null -ne $adminProperty -and $adminProperty.Value -match '^[a-f0-9]{64}$')
    $names=@($core);if($supportsSignedDriver){$names+=@('windows-signed-driver.ps1','windows-driver-update.ps1')};if($supportsUpgradeDiagnostics){$names+=@('windows-upgrade-evidence.ps1')};if($supportsAdminOperations){$names+=@('windows-admin-operations.ps1')}
    foreach($name in $names){
      $file=Join-Path $expectedRoot ('src\platform\'+$name)
      if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'BROKER_SOURCE_CHANGED'}
    }
    $hostFile=Join-Path $expectedRoot 'bin\windows\ProcessHost.exe'
    if(-not (Test-AdministratorOwnedPath $hostFile) -or -not (Test-AdministratorOwnedPath (Join-Path $expectedRoot 'runs')) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'BROKER_PROCESS_HOST_CHANGED'}
    $storage=$expectedRoot
    $statusFile=Join-Path $expectedRoot 'status.json'
    if((Get-Item -LiteralPath $statusFile).Length -gt 8192){throw 'BROKER_STATUS_INVALID'}
    $status=Read-MaintenanceJson $statusFile 8192
    $age=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()-[long]$status.observedAt
    if($status.version -ne 1 -or $status.ownerSid -cne $sid -or $age -lt 0 -or $age -gt 6000){throw 'BROKER_STALE'}
    $process=[Diagnostics.Process]::GetProcessById([int]$status.pid)
    if($process.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$status.startTicks -or -not (Get-ProcessElevation $process.Id)){throw 'BROKER_NOT_ELEVATED'}
    $adminEnabled=$false;$adminHelperSha256=$null
    if($manifest.adminTicketVersion -eq 1){
      if($manifest.adminDeviceId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
       $manifest.adminPublicKey.kty -cne 'RSA' -or $manifest.adminPublicKey.alg -cne 'RS256' -or
       [string]$manifest.adminPublicKey.n -notmatch '^[A-Za-z0-9_-]{512,}$' -or [string]$manifest.adminPublicKey.e -notmatch '^[A-Za-z0-9_-]{4,}$' -or
       -not (Test-AdministratorOwnedPath (Join-Path $expectedRoot 'admin-nonces'))){throw 'ADMIN_ENROLLMENT_INVALID'}
      foreach($name in @('windows-admin-ticket.ps1','windows-admin-exec.ps1')){
       $file=Join-Path $expectedRoot ('src\platform\'+$name)
       if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'ADMIN_SOURCE_CHANGED'}
      }
      $adminEnabled=$true;$adminHelperSha256=$manifest.hashes.'windows-admin-exec.ps1'
    }
    $driverSha=if($supportsSignedDriver){$manifest.hashes.'windows-signed-driver.ps1'}else{$null}
    $driverUpdateSha=if($supportsSignedDriver){$manifest.hashes.'windows-driver-update.ps1'}else{$null}
    $upgradeSha=if($supportsUpgradeDiagnostics){$manifest.hashes.'windows-upgrade-evidence.ps1'}else{$null}
    $adminSha=if($supportsAdminOperations){$manifest.hashes.'windows-admin-operations.ps1'}else{$null}
    return [ordered]@{ready=$true;storageVerified=$true;installRoot=$expectedRoot;reasonCode='VERIFIED_EXISTING_ADMINISTRATOR_EXECUTOR';pid=$process.Id;sourceSha256=$manifest.hashes.'windows-maintenance.ps1';portableLibrarySha256=$manifest.hashes.'windows-portable-os.ps1';processHostSha256=$manifest.processHostSha256;supportsSignedDriver=[bool]$supportsSignedDriver;driverLibrarySha256=$driverSha;driverUpdateSha256=$driverUpdateSha;supportsUpgradeDiagnostics=[bool]$supportsUpgradeDiagnostics;upgradeLibrarySha256=$upgradeSha;supportsAdminOperations=[bool]$supportsAdminOperations;adminOperationsSha256=$adminSha;adminTicketEnabled=$adminEnabled;adminHelperSha256=$adminHelperSha256;adminDeviceId=$(if($adminEnabled){$manifest.adminDeviceId}else{$null})}
  } catch {
    if($null -ne $storage){return [ordered]@{ready=$false;storageVerified=$true;installRoot=$storage;reasonCode='WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}}
    return [ordered]@{ready=$false;storageVerified=$false;reasonCode='WINDOWS_ADMINISTRATOR_EXECUTOR_UNVERIFIED'}
  }
}

function Assert-MaintenanceCanonicalPath([string]$Path) {
  $current=[IO.Path]::GetFullPath($Path)
  while(-not [string]::IsNullOrEmpty($current)) {
    $item=Get-Item -LiteralPath $current -Force -ErrorAction Stop
    if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_REPARSE_PATH_DENIED'}
    $parent=[IO.Directory]::GetParent($current)
    if($null -eq $parent){break}
    $current=$parent.FullName
  }
}
function Read-MaintenanceBytes([string]$Path,[int]$Maximum=32768) {
  Assert-MaintenanceCanonicalPath $Path
  $handle=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
  try {
    if($handle.Length -gt $Maximum){throw 'MAINTENANCE_INPUT_TOO_LARGE'}
    $memory=New-Object IO.MemoryStream
    try {
      $buffer=New-Object byte[] 4096
      while(($count=$handle.Read($buffer,0,$buffer.Length)) -gt 0){if($memory.Length+$count -gt $Maximum){throw 'MAINTENANCE_INPUT_TOO_LARGE'};$memory.Write($buffer,0,$count)}
      return ,$memory.ToArray()
    } finally {$memory.Dispose()}
  } finally {$handle.Dispose()}
}
function Get-MaintenanceBytesHash([byte[]]$Bytes) {
  $sha=[Security.Cryptography.SHA256]::Create()
  try{return ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
}
function Read-MaintenanceJson([string]$Path,[int]$Maximum=32768) {
  $bytes=Read-MaintenanceBytes -Path $Path -Maximum $Maximum
  return ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))
}

function New-MaintenanceSecurity([bool]$Directory,[string]$ReaderSid) {
  $security=if($Directory){New-Object Security.AccessControl.DirectorySecurity}else{New-Object Security.AccessControl.FileSecurity}
  $security.SetAccessRuleProtection($true,$false)
  $security.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544')
  $inheritance=if($Directory){[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'}else{[Security.AccessControl.InheritanceFlags]::None}
  foreach($entry in @(@('S-1-5-32-544','FullControl'),@('S-1-5-18','FullControl'),@($ReaderSid,'ReadAndExecute'))) {
    $rule=New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$entry[0]),$entry[1],$inheritance,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)
    $security.AddAccessRule($rule)
  }
  return $security
}
function New-MaintenanceProtectedDirectory([string]$Path,[string]$ReaderSid) {
  Assert-MaintenanceCanonicalPath ([IO.Path]::GetDirectoryName($Path))
  if(Test-Path -LiteralPath $Path){throw 'MAINTENANCE_DESTINATION_EXISTS'}
  $security=New-MaintenanceSecurity -Directory $true -ReaderSid $ReaderSid
  $null=[IO.Directory]::CreateDirectory($Path,$security)
  if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_DIRECTORY_UNPROTECTED'}
}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid) {
  $parent=[IO.Path]::GetDirectoryName($Path)
  Assert-MaintenanceCanonicalPath $parent
  if(-not (Test-AdministratorOwnedPath $parent)){throw 'MAINTENANCE_DIRECTORY_UNPROTECTED'}
  $security=New-MaintenanceSecurity -Directory $false -ReaderSid $ReaderSid
  # Set the administrator owner and DACL at creation, not after a writable gap.
  $handle=New-Object IO.FileStream($Path,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::Write,[IO.FileShare]::None,4096,[IO.FileOptions]::WriteThrough,$security)
  try{$handle.Write($Bytes,0,$Bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
  if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_FILE_UNPROTECTED'}
}
function Write-MaintenanceProtectedJson([string]$Path,$Value,[string]$ReaderSid,[switch]$Replace) {
  $bytes=[Text.Encoding]::UTF8.GetBytes(($Value | ConvertTo-Json -Depth 10 -Compress))
  if(-not $Replace){Write-MaintenanceProtectedBytes -Path $Path -Bytes $bytes -ReaderSid $ReaderSid;return}
  $temporary=Join-Path ([IO.Path]::GetDirectoryName($Path)) ('pc-'+[Guid]::NewGuid().ToString('N')+'.tmp')
  Write-MaintenanceProtectedBytes -Path $temporary -Bytes $bytes -ReaderSid $ReaderSid
  # Windows PowerShell converts $null to an empty string for this .NET string
  # parameter. NullString supplies a real null backup path to File.Replace.
  if(Test-Path -LiteralPath $Path){if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_FILE_UNPROTECTED'};[IO.File]::Replace($temporary,$Path,[NullString]::Value)}else{[IO.File]::Move($temporary,$Path)}
}
