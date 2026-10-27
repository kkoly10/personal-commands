# This file is installed under an administrator-owned, hash-pinned directory.
# Queue files are transport only; neither their claimed policy nor arguments
# confer authority. The cloud signature binds one exact command to one device.
function ConvertFrom-AdminBase64Url([string]$Value) {
 if($Value -notmatch '^[A-Za-z0-9_-]+$'){throw 'ADMIN_TICKET_INVALID'}
 $base=$Value.Replace('-','+').Replace('_','/')
 $base=$base.PadRight($base.Length+((4-($base.Length%4))%4),'=')
 $bytes=[Convert]::FromBase64String($base)
 if((ConvertTo-AdminBase64Url $bytes) -cne $Value){throw 'ADMIN_TICKET_INVALID'}
 return ,$bytes
}
function ConvertTo-AdminBase64Url([byte[]]$Bytes) {
 return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
function Assert-AdminControlActive([string]$StateDirectory) {
 Assert-MaintenanceCanonicalPath $StateDirectory
 foreach($name in @('KILL_SWITCH','PRIVATE_HUMAN')){if(Test-Path -LiteralPath (Join-Path $StateDirectory $name)){throw 'OWNER_CONTROL_STOPPED'}}
 $selection=Join-Path $StateDirectory 'full-control.json'
 $bytes=Read-MaintenanceBytes $selection 2048
 $choiceText=[Text.Encoding]::UTF8.GetString($bytes);if($choiceText.StartsWith([string][char]0xFEFF,[StringComparison]::Ordinal)){$choiceText=$choiceText.Substring(1)}
 $choice=ConvertFrom-Json -InputObject $choiceText
 $names=@($choice.PSObject.Properties.Name)
 if($choice.confirmedOnDevice -isnot [bool] -or ($choice.version -isnot [int] -and $choice.version -isnot [long]) -or ($choice.noticeVersion -isnot [int] -and $choice.noticeVersion -isnot [long]) -or $choice.updatedAt -isnot [string]){throw 'OWNER_FULL_CONTROL_REQUIRED'}
 try{$null=[DateTimeOffset]::Parse($choice.updatedAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'OWNER_FULL_CONTROL_REQUIRED'}
 $remote=Join-Path $StateDirectory 'PRIVATE_REMOTE.json'
 if(Test-Path -LiteralPath $remote){
  try{$privacy=Read-MaintenanceJson $remote 4096}catch{throw 'OWNER_CONTROL_STOPPED'}
  if($privacy.version -ne 1 -or $privacy.active -isnot [bool] -or ($privacy.epoch -isnot [int] -and $privacy.epoch -isnot [long]) -or $privacy.epoch -lt 0 -or $privacy.active){throw 'OWNER_CONTROL_STOPPED'}
 }
 if($names.Count -ne 5 -or @($names|Where-Object {$_ -notin @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')}).Count -ne 0 -or
  $choice.version -ne 1 -or $choice.noticeVersion -ne 1 -or $choice.mode -cne 'full' -or $choice.confirmedOnDevice -cne $true -or
  [string]$choice.updatedAt -notmatch '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$'){throw 'OWNER_FULL_CONTROL_REQUIRED'}
}
function Assert-AdminTicket([object]$Request,[object]$Manifest,[long]$Now) {
 if($Manifest.adminTicketVersion -ne 1 -or $Manifest.adminPublicKey.kty -cne 'RSA' -or $Manifest.adminPublicKey.alg -cne 'RS256' -or
  [string]$Manifest.adminDeviceId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){throw 'ADMIN_TICKET_NOT_ENROLLED'}
 if($Request.version -ne 2 -or $Request.tool -cne 'system.admin.exec' -or [string]$Request.id -notmatch '^[a-f0-9]{64}$' -or
  [string]$Request.cloudRequestId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  [string]$Request.deviceId -cne [string]$Manifest.adminDeviceId -or [string]$Request.principal -notmatch '^[a-f0-9]{64}$' -or
  [string]$Request.cloudFingerprint -notmatch '^[a-f0-9]{64}$' -or [string]$Request.adminTicket -notmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or
  ([string]$Request.adminTicket).Length -gt 8192 -or ([string]$Request.adminArgsCanonical).Length -gt 65536){throw 'ADMIN_TICKET_INVALID'}
 $parts=([string]$Request.adminTicket).Split('.')
 if($parts.Count -ne 2){throw 'ADMIN_TICKET_INVALID'}
 $claimsBytes=ConvertFrom-AdminBase64Url $parts[0]
 $signature=ConvertFrom-AdminBase64Url $parts[1]
 if($claimsBytes.Length -gt 4096){throw 'ADMIN_TICKET_INVALID'}
 $utf8=New-Object Text.UTF8Encoding($false,$true)
 $claims=ConvertFrom-Json -InputObject ($utf8.GetString($claimsBytes))
 $fields=@('v','aud','deviceId','principal','requestId','tool','argsSha256','fingerprint','issuedAt','expiresAt','executionDeadline','nonce')
 $names=@($claims.PSObject.Properties.Name)
 if($names.Count -ne $fields.Count -or @($names|Where-Object {$_ -notin $fields}).Count -ne 0){throw 'ADMIN_TICKET_INVALID'}
 $argsBytes=$utf8.GetBytes([string]$Request.adminArgsCanonical)
 if($argsBytes.Length -gt 65536 -or $argsBytes.Length -eq 0){throw 'ADMIN_TICKET_INVALID'}
 $argsSha256=Get-MaintenanceBytesHash $argsBytes
 if($claims.v -ne 1 -or $claims.aud -cne 'personal-commands-admin-broker' -or $claims.deviceId -cne $Manifest.adminDeviceId -or
  $claims.principal -cne $Request.principal -or $claims.requestId -cne $Request.cloudRequestId -or $claims.tool -cne 'system.admin.exec' -or
  $claims.argsSha256 -cne $argsSha256 -or $claims.fingerprint -cne $Request.cloudFingerprint -or
  [string]$claims.nonce -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
  [long]$claims.issuedAt -gt $Now+30000 -or [long]$claims.expiresAt -le $Now -or
  [long]$claims.expiresAt -gt [long]$claims.issuedAt+60000 -or [long]$claims.expiresAt -ne [long]$Request.dispatchDeadline -or
  [long]$claims.executionDeadline -ne [long]$Request.deadline -or [long]$claims.executionDeadline -lt [long]$claims.expiresAt -or
  [long]$claims.executionDeadline -gt $Now+1815000){throw 'ADMIN_TICKET_INVALID'}
 # This is exact, signed JSON produced by the cloud issuer; execution may use
 # only the parsed canonical arguments, never a second queue-supplied object.
 $args=ConvertFrom-Json -InputObject ([string]$Request.adminArgsCanonical)
 $argFields=@('operationId','executable','expectedExecutableSha256','arguments','cwd','timeoutMs','inputFiles')
 $argNames=@($args.PSObject.Properties.Name)
 if($argNames.Count -lt 4 -or @($argNames|Where-Object {$_ -notin $argFields}).Count -ne 0 -or
  [string]$args.operationId -notmatch '^[a-zA-Z0-9][a-zA-Z0-9:_.-]{7,127}$' -or
  [string]::IsNullOrWhiteSpace($args.executable) -or -not [IO.Path]::IsPathRooted([string]$args.executable) -or
  [string]$args.executable -match '[\r\n"]' -or ([string]$args.executable).Length -gt 1024 -or
  [string]$args.expectedExecutableSha256 -cnotmatch '^[a-f0-9]{64}$' -or
  $args.arguments -isnot [array] -or $args.arguments.Count -gt 128 -or
  @($args.arguments|Where-Object {$_ -isnot [string] -or $_.Length -gt 8192 -or $_.Contains([char]0)}).Count -ne 0 -or
  ($null -ne $args.cwd -and (-not [IO.Path]::IsPathRooted([string]$args.cwd) -or ([string]$args.cwd).Length -gt 1024)) -or
  ($null -ne $args.timeoutMs -and ([long]$args.timeoutMs -lt 1000 -or [long]$args.timeoutMs -gt 1800000))){throw 'ADMIN_ARGUMENTS_INVALID'}
 if($null -ne $args.inputFiles){
  if($args.inputFiles -isnot [array] -or $args.inputFiles.Count -gt 32){throw 'ADMIN_ARGUMENTS_INVALID'}
  $seen=@(([string]$args.executable).ToLowerInvariant())
  foreach($file in $args.inputFiles){
   if(@($file.PSObject.Properties.Name).Count -ne 2 -or @($file.PSObject.Properties.Name|Where-Object {$_ -notin @('path','sha256')}).Count -ne 0 -or $file.path -isnot [string] -or $file.path.Length -gt 1024 -or $file.path -notmatch '^[A-Za-z]:\\' -or $file.path -match '[\x00-\x1f"<>|?*]' -or $file.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $file.path.ToLowerInvariant() -in $seen){throw 'ADMIN_ARGUMENTS_INVALID'}
   $seen+=@($file.path.ToLowerInvariant())
  }
 }
 $expectedId=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(('hub-'+$Request.principal+[char]0+$args.operationId)))
 $expectedOwner=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(('hub-'+$Request.principal)))
 if($Request.id -cne $expectedId -or $Request.ownerHash -cne $expectedOwner){throw 'ADMIN_OWNER_BINDING_INVALID'}
 $modulus=ConvertFrom-AdminBase64Url ([string]$Manifest.adminPublicKey.n)
 $exponent=ConvertFrom-AdminBase64Url ([string]$Manifest.adminPublicKey.e)
 if($modulus.Length -lt 384 -or $exponent.Length -lt 3 -or $signature.Length -ne $modulus.Length){throw 'ADMIN_TICKET_KEY_INVALID'}
 $parameters=New-Object Security.Cryptography.RSAParameters
 $parameters.Modulus=$modulus;$parameters.Exponent=$exponent
 # PROV_RSA_AES (24) supports SHA-256 on Windows PowerShell 5.1/.NET Framework.
 $provider=[Security.Cryptography.CspParameters]::new(24)
 $rsa=[Security.Cryptography.RSACryptoServiceProvider]::new($provider)
 try{$rsa.ImportParameters($parameters);if(-not $rsa.VerifyData($claimsBytes,'SHA256',$signature)){throw 'ADMIN_TICKET_SIGNATURE_INVALID'}}finally{$rsa.Dispose()}
 return [ordered]@{claims=$claims;args=$args;ticketSha256=(Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$Request.adminTicket)))}
}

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
 if($Arguments.PSObject.Properties['inputFiles'] -and $null -ne $Arguments.inputFiles){$files+=@($Arguments.inputFiles)}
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
