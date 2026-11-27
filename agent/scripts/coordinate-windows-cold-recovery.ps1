param(
 [Parameter(Mandatory=$true)][ValidateSet('Prepare','Arm','Run','Watchdog','Status')][string]$Action,
 [Parameter(Mandatory=$true)][string]$RequestPath,
 [string]$RequestSha256='',
 [string]$CoordinatorSha256=''
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version 2
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')

# Only a short, ticketed administrator job prepares and arms this transaction.
# The on-demand Scheduler task runs this protected copy independently of the
# old agent, whose task and administrator broker it must stop before recovery.
function Deny([string]$Code){throw $Code}
function Elevated(){
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 return ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Digest([string]$File){return (Get-FileHash -LiteralPath $File -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()}
function Digest-Bytes([byte[]]$Bytes){$sha=[Security.Cryptography.SHA256]::Create();try{return ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}}
function Full([string]$Value){
 if([string]::IsNullOrWhiteSpace($Value) -or -not [IO.Path]::IsPathRooted($Value)){Deny 'COLD_COORDINATOR_PATH_INVALID'}
 $normal=[IO.Path]::GetFullPath($Value)
 if($normal -ine $Value -or $Value -match '[\x00-\x1f]'){Deny 'COLD_COORDINATOR_PATH_INVALID'}
 return $normal
}
function Canonical([string]$Value){
 $current=Full $Value
 while($true){
  $item=Get-Item -LiteralPath $current -Force -ErrorAction Stop
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){Deny 'COLD_COORDINATOR_REPARSE_DENIED'}
  $parent=[IO.Directory]::GetParent($current);if($null -eq $parent){break};$current=$parent.FullName
 }
}
function Protected([string]$Value){
 Canonical $Value
 $acl=Get-Acl -LiteralPath $Value
 if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin @('S-1-5-18','S-1-5-32-544')){Deny 'COLD_COORDINATOR_ACL_INVALID'}
 $write=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Delete
 foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
  if($rule.AccessControlType -eq 'Allow' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($rule.FileSystemRights -band $write) -ne 0 -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544')){Deny 'COLD_COORDINATOR_ACL_INVALID'}
 }
}
function Security([bool]$Directory,[string]$ReaderSid){
 $acl=if($Directory){New-Object Security.AccessControl.DirectorySecurity}else{New-Object Security.AccessControl.FileSecurity}
 $acl.SetAccessRuleProtection($true,$false);$acl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544')
 $inherit=if($Directory){[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'}else{[Security.AccessControl.InheritanceFlags]::None}
 foreach($entry in @(@('S-1-5-32-544','FullControl'),@('S-1-5-18','FullControl'),@($ReaderSid,'ReadAndExecute'))){
  $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$entry[0]),$entry[1],$inherit,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)))
 }
 return $acl
}
function Make-Directory([string]$Value,[string]$ReaderSid){
 if(Test-Path -LiteralPath $Value){Protected $Value;return}
 Canonical ([IO.Path]::GetDirectoryName($Value))
 $null=[IO.Directory]::CreateDirectory($Value,(Security $true $ReaderSid));Protected $Value
}
function Put-File([string]$Value,[byte[]]$Bytes,[string]$ReaderSid){
 Protected ([IO.Path]::GetDirectoryName($Value))
 $stream=New-Object IO.FileStream($Value,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::Write,[IO.FileShare]::None,4096,[IO.FileOptions]::WriteThrough,(Security $false $ReaderSid))
 try{$stream.Write($Bytes,0,$Bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()};Protected $Value
}
function Put-Json([string]$Value,$Body,[string]$ReaderSid){
 $bytes=[Text.Encoding]::UTF8.GetBytes(($Body|ConvertTo-Json -Depth 12 -Compress))
 $temp=Join-Path ([IO.Path]::GetDirectoryName($Value)) ('pc-'+[Guid]::NewGuid().ToString('N')+'.tmp')
 Put-File $temp $bytes $ReaderSid
 if(Test-Path -LiteralPath $Value){Protected $Value;[IO.File]::Replace($temp,$Value,[NullString]::Value)}else{[IO.File]::Move($temp,$Value)}
 Protected $Value
}
function Read-Json([string]$Value,[int]$Limit=65536){
 Canonical $Value
 $item=Get-Item -LiteralPath $Value -Force
 if($item.PSIsContainer -or $item.Length -gt $Limit){Deny 'COLD_COORDINATOR_FILE_INVALID'}
 return (ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($Value,[Text.Encoding]::UTF8)) -ErrorAction Stop)
}
function Exact($Value,[string[]]$Keys){
 if($null -eq $Value -or $Value -isnot [pscustomobject] -or (@($Value.PSObject.Properties.Name|Sort-Object) -join ',') -cne (@($Keys|Sort-Object) -join ',')){Deny 'COLD_COORDINATOR_REQUEST_INVALID'}
}
function Same([string]$A,[string]$B){return [IO.Path]::GetFullPath($A) -ieq [IO.Path]::GetFullPath($B)}
function Require-FileHash([string]$Value,[string]$Expected){
 Canonical $Value
 $item=Get-Item -LiteralPath $Value -Force
 if($item.PSIsContainer -or (Digest $Value) -cne $Expected){Deny 'COLD_COORDINATOR_INPUT_CHANGED'}
}
function Check-Plan($Plan,[string]$RetainedOfferFile=''){
 $fields=@('schemaVersion','repairId','deviceId','ownerSid','oldRoot','targetRoot','stateDir','connectionStateDir','killSwitchFile','offerFile','offerSha256','accountId','expectedChannelSha256','nodeSha256','recoverySha256','lifecycleSha256')
 if($Plan.schemaVersion -eq 2){$fields+=@('mode')}
 Exact $Plan $fields
 if($Plan.schemaVersion -notin @(1,2) -or ($Plan.schemaVersion -eq 2 -and $Plan.mode -cne 'already-offline') -or [string]$Plan.repairId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$' -or [string]$Plan.deviceId -cnotmatch '^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$' -or [string]$Plan.ownerSid -cnotmatch '^S-1-5-(?:\d+-){1,13}\d+$'){Deny 'COLD_COORDINATOR_REQUEST_INVALID'}
 foreach($field in @('offerSha256','accountId','expectedChannelSha256','nodeSha256','recoverySha256','lifecycleSha256')){if([string]$Plan.$field -cnotmatch '^[a-f0-9]{64}$'){Deny 'COLD_COORDINATOR_REQUEST_INVALID'}}
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 if($Plan.ownerSid -cne $sid){Deny 'COLD_COORDINATOR_OWNER_CHANGED'}
 $profile=Full ([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile))
 foreach($field in @('oldRoot','targetRoot','stateDir','connectionStateDir','killSwitchFile','offerFile')){
  $value=Full ([string]$Plan.$field)
  if(-not $value.StartsWith($profile.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){Deny 'COLD_COORDINATOR_OWNER_PATH_REQUIRED'}
 }
 if((Same $Plan.oldRoot $Plan.targetRoot) -or -not (Same $Plan.killSwitchFile (Join-Path $Plan.stateDir 'KILL_SWITCH')) -or
    -not (Same $Plan.connectionStateDir (Join-Path $profile '.personal-commands-device')) -or
    -not (Same $Plan.stateDir (Join-Path $Plan.connectionStateDir 'runtime'))){Deny 'COLD_COORDINATOR_REQUEST_INVALID'}
 foreach($value in @($Plan.oldRoot,$Plan.targetRoot,$Plan.stateDir,$Plan.connectionStateDir)){Canonical $value}
 if([string]::IsNullOrWhiteSpace($RetainedOfferFile)){$RetainedOfferFile=$Plan.offerFile}
 Require-FileHash $RetainedOfferFile $Plan.offerSha256
 Require-FileHash (Join-Path $Plan.targetRoot 'runtime\node.exe') $Plan.nodeSha256
 Require-FileHash (Join-Path $Plan.targetRoot 'scripts\recover-windows-custody.mjs') $Plan.recoverySha256
 Require-FileHash (Join-Path $Plan.targetRoot 'native\windows\device-lifecycle.ps1') $Plan.lifecycleSha256
}
function Controls($Plan){
 foreach($base in @($Plan.stateDir,$Plan.connectionStateDir)){
  foreach($name in @('KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED')){if(Test-Path -LiteralPath (Join-Path $base $name)){Deny 'COLD_COORDINATOR_OWNER_CONTROL_ACTIVE'}}
  $remote=Join-Path $base 'PRIVATE_REMOTE.json'
  if(Test-Path -LiteralPath $remote){$privacy=Read-Json $remote 4096;if($privacy.version -ne 1 -or $privacy.active -ne $false){Deny 'COLD_COORDINATOR_OWNER_CONTROL_ACTIVE'}}
 }
 $control=Read-Json (Join-Path $Plan.stateDir 'full-control.json') 2048
 Exact $control @('version','mode','noticeVersion','confirmedOnDevice','updatedAt')
 if($control.version -ne 1 -or $control.mode -cne 'full' -or $control.noticeVersion -ne 1 -or $control.confirmedOnDevice -ne $true){Deny 'COLD_COORDINATOR_FULL_REQUIRED'}
}
function Channel($Plan){
 $file=Join-Path $Plan.connectionStateDir 'release-channel.json'
 Canonical $file
 $before=Get-Item -LiteralPath $file -Force
 if($before.PSIsContainer -or $before.Length -gt 262144){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 $bytes=[IO.File]::ReadAllBytes($file)
 $after=Get-Item -LiteralPath $file -Force
 $hash=Digest-Bytes $bytes
 if($before.Length -ne $bytes.Length -or $after.Length -ne $bytes.Length -or $before.LastWriteTimeUtc.Ticks -ne $after.LastWriteTimeUtc.Ticks -or (Digest $file) -cne $hash){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 $state=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes)) -ErrorAction Stop
 if($state.deviceId -cne $Plan.deviceId -or $state.accountId -cne $Plan.accountId){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 return @{file=$file;sha256=$hash;state=$state}
}
function Snapshot([string]$Name,[bool]$Optional=$false){
 $task=Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
 if($null -eq $task){if($Optional){return $null};Deny 'COLD_COORDINATOR_TASK_MISSING'}
 if(@($task.Actions).Count -ne 1){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
 $security=[string]$service.GetFolder('\').GetTask($Name).GetSecurityDescriptor(5)
 if([string]::IsNullOrWhiteSpace($security)){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 return @{name=$Name;xml=[string](Export-ScheduledTask -TaskName $Name -ErrorAction Stop);sddl=$security;enabled=[bool]$task.Settings.Enabled;state=[string]$task.State}
}
function Assert-Coordinator-Security([string]$Sddl,[string]$OwnerSid){
 $raw=[Security.AccessControl.RawSecurityDescriptor]::new($Sddl)
 if($raw.Owner.Value -cne 'S-1-5-32-544' -or $null -eq $raw.DiscretionaryAcl -or
    ($raw.ControlFlags -band [Security.AccessControl.ControlFlags]::DiscretionaryAclProtected) -eq 0 -or
    $raw.DiscretionaryAcl.Count -ne 3){Deny 'COLD_COORDINATOR_TASK_ACL_INVALID'}
 $expected=@{'S-1-5-18'=0x1f01ff;'S-1-5-32-544'=0x1f01ff}
 $expected[$OwnerSid]=0x1200a9
 $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
 foreach($ace in $raw.DiscretionaryAcl){
  if($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed -or
     -not $expected.ContainsKey($ace.SecurityIdentifier.Value) -or
     $ace.AccessMask -ne $expected[$ace.SecurityIdentifier.Value] -or
     -not $seen.Add($ace.SecurityIdentifier.Value)){Deny 'COLD_COORDINATOR_TASK_ACL_INVALID'}
 }
 if($seen.Count -ne $expected.Count){Deny 'COLD_COORDINATOR_TASK_ACL_INVALID'}
}
function Check-Snapshot($Saved){
 if($null -eq $Saved){return}
 $now=Snapshot $Saved.name
 if($now.xml -cne $Saved.xml -or $now.enabled -ne $Saved.enabled -or $now.sddl -cne $Saved.sddl){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
}
function Check-Disabled-Snapshot($Saved){
 if($null -eq $Saved){return}
 $now=Snapshot $Saved.name
 if($now.enabled -or $now.sddl -cne $Saved.sddl){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $a=[xml]$Saved.xml;$b=[xml]$now.xml
 foreach($doc in @($a,$b)){
  $settings=$doc.SelectSingleNode("//*[local-name()='Settings']")
  if($null -eq $settings){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
  foreach($enabled in @($settings.SelectNodes("*[local-name()='Enabled']"))){[void]$settings.RemoveChild($enabled)}
 }
 if($a.OuterXml -cne $b.OuterXml){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
}
function Check-Original-Or-Disabled($Saved){
 if($null -eq $Saved){return}
 $now=Snapshot $Saved.name
 if($now.sddl -cne $Saved.sddl){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 if($now.xml -cne $Saved.xml -or $now.enabled -ne $Saved.enabled){Check-Disabled-Snapshot $Saved}
}
function Check-Status-Task($Prepared,[string]$TaskName){
 # Run disarms its one-use task in finally. Status may observe that exact
 # Enabled-only transition; execution paths still require the prepared XML.
 if((Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($Prepared.taskXml))) -cne $Prepared.taskXmlSha256){Deny 'COLD_COORDINATOR_STAGED_CHANGED'}
 Check-Original-Or-Disabled @{name=$TaskName;xml=$Prepared.taskXml;sddl=$Prepared.taskSddl;enabled=$true}
}
function Task-Root($Snapshot,[string]$Script,[string]$ExpectedState){
 $xml=[xml]$Snapshot.xml
 $execute=[string]$xml.Task.Actions.Exec.Command
 $args=[string]$xml.Task.Actions.Exec.Arguments
 $pattern='^-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "([^"\r\n]+\\native\\windows\\launch-device\.ps1)" -NodePath "([^"\r\n]+)" -WorkerPath "([^"\r\n]+\\scripts\\start-device\.mjs)" -StateDir "([^"\r\n]+)"$'
 $match=[regex]::Match($args,$pattern,[Text.RegularExpressions.RegexOptions]::IgnoreCase)
 if(-not $match.Success -or $execute -ine (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -or [IO.Path]::GetFileName($match.Groups[1].Value) -ine $Script){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $scriptPath=Full $match.Groups[1].Value
 Canonical $scriptPath
 $root=[IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($scriptPath)))
 if($match.Groups[2].Value -ine (Join-Path $root 'runtime\node.exe') -or
    $match.Groups[3].Value -ine (Join-Path $root 'scripts\start-device.mjs') -or
    $match.Groups[4].Value -ine $ExpectedState){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 return $root
}
function Check-OfflinePrimary($Snapshot,[string]$OwnerSid){
 $xml=[xml]$Snapshot.xml
 $principal=@($xml.Task.Principals.Principal)
 if($Snapshot.name -cne 'Personal Commands Device' -or $principal.Count -ne 1 -or $principal[0].LogonType -cne 'InteractiveToken'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $level=$principal[0].SelectSingleNode("*[local-name()='RunLevel']")
 if($null -ne $level -and $level.InnerText -cne 'LeastPrivilege'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $user=[string]$principal[0].UserId
 if($user -notmatch '^S-1-'){$user=([Security.Principal.NTAccount]$user).Translate([Security.Principal.SecurityIdentifier]).Value}
 if($user -cne $OwnerSid){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
}
function Mesh-Root($Snapshot,[string]$ExpectedState){
 $xml=[xml]$Snapshot.xml
 $execute=[string]$xml.Task.Actions.Exec.Command
 $args=[string]$xml.Task.Actions.Exec.Arguments
 $legacy=$execute -ieq (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
 $pattern=if($legacy){'^-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "([^"\r\n]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)" -NodePath "([^"\r\n]+)" -WorkerPath "([^"\r\n]+\\scripts\\start-mesh-kvm-sidecar\.mjs)" -StateDir "([^"\r\n]+)"$'}else{'^--mesh-kvm-task "([^"\r\n]+\\native\\windows\\launch-mesh-kvm-sidecar\.ps1)" "([^"\r\n]+)" "([^"\r\n]+\\scripts\\start-mesh-kvm-sidecar\.mjs)" "([^"\r\n]+)"$'}
 $match=[regex]::Match($args,$pattern,[Text.RegularExpressions.RegexOptions]::IgnoreCase)
 if(-not $match.Success){Deny 'COLD_COORDINATOR_MESH_FOREIGN'}
 $launcher=Full $match.Groups[1].Value;Canonical $launcher
 $root=[IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($launcher)))
 if(($legacy -and $execute -ine (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')) -or
    (-not $legacy -and $execute -ine (Join-Path $root 'bin\windows\MeshKvmHost.exe')) -or
    $match.Groups[2].Value -ine (Join-Path $root 'runtime\node.exe') -or
    $match.Groups[3].Value -ine (Join-Path $root 'scripts\start-mesh-kvm-sidecar.mjs') -or
    $match.Groups[4].Value -ine $ExpectedState){Deny 'COLD_COORDINATOR_MESH_FOREIGN'}
 return $root
}
function Stage-Root($Plan){
 $base=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) 'PersonalCommandsColdRecovery'
 return (Join-Path (Join-Path $base $Plan.ownerSid) $Plan.repairId)
}
function Receipt([string]$Root,[string]$Sid,[string]$Phase,[string]$Reason='',$Diagnostic=$null){
 $body=[ordered]@{schemaVersion=1;phase=$Phase;reasonCode=$Reason;at=[DateTime]::UtcNow.ToString('o')}
 if($null -ne $Diagnostic){$body.diagnostic=$Diagnostic}
 Put-Json (Join-Path $Root 'receipt.json') $body $Sid
}
function Failure-Diagnostic($Record,[string]$Stage,$Native=$null){
 $stages=@('initial','wait-idle','check-controls','check-channel','check-tasks','validate-offline-generation','validate-offer','retire-disable','retire-verify','retire-generation','retire-mesh','retire-primary','retire-broker','retire-wait','repair-controls','repair-channel','repair-invoke','repair-classify','complete-target')
 $safeStage=if($Stage -cin $stages){$Stage}else{'unclassified'}
 $types=@('System.Management.Automation.RuntimeException','System.Management.Automation.RemoteException','System.Management.Automation.MethodInvocationException','System.Management.Automation.PropertyNotFoundException','System.Management.Automation.ParameterBindingException','System.Management.Automation.ParameterBindingValidationException','System.ComponentModel.Win32Exception','System.UnauthorizedAccessException','System.IO.IOException','System.InvalidOperationException')
 $type=[string]$Record.Exception.GetType().FullName
 if($type -cnotin $types){$type='OtherException'}
 $id=[string]$Record.FullyQualifiedErrorId
 if($id -cnotmatch '^COLD_COORDINATOR_[A-Z_]{1,96}$' -and $id -cnotin @('NativeCommandError','PropertyNotFoundStrict','InvokeMethodOnNull','MethodNotFound','MethodInvocationException','CommandNotFoundException','ParameterArgumentValidationError','NamedParameterNotFound','PositionalParameterNotFound')){$id='unclassified'}
 $line=[int]$Record.InvocationInfo.ScriptLineNumber
 if($line -lt 0 -or $line -gt 100000){$line=0}
 $result=[ordered]@{stage=$safeStage;exceptionType=$type;errorId=$id;line=$line}
 if($null -ne $Native){
  $result.nativeStarted=[bool]$Native.started;$result.nativeExited=[bool]$Native.exited
  if($Native.exited){$result.nativeExitCode=[int]$Native.exitCode}
  $code=[string]$Native.reasonCode
  if($code -cmatch '^[A-Z][A-Z0-9_]{0,95}$'){$result.nativeReasonCode=$code}
  if($Native -is [Collections.IDictionary] -and $Native.Contains('details')){
   $details=Recovery-Native-Details $Native['details']
   if($null -ne $details){$result.nativeDetails=$details}
  }
 }
 return $result
}
function Invoke-Recovery-Native([string]$Node,[string[]]$Arguments){
 # Windows PowerShell 5.1 turns redirected native stderr into NativeCommandError
 # under ErrorActionPreference=Stop. Use direct pipes and fixed-size byte drains.
 # Both drains continue after the retention limit, so a long line cannot grow
 # memory or block the child. The existing Scheduler lifetime remains the bound;
 # this helper never kills a child to manufacture a cold/quiet boundary.
 if($null -eq ('PersonalCommands.ColdRecoveryNativeCapture' -as [type])){
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
namespace PersonalCommands {
 public sealed class ColdRecoveryNativeResult {
  public bool Started, Exited, CaptureFailed, Overflow, EncodingInvalid;
  public int ExitCode;
  public string Stdout = "", Stderr = "";
 }
 public static class ColdRecoveryNativeCapture {
  private static readonly List<Process> UnconfirmedProcesses = new List<Process>();
  private sealed class DrainResult {
   public string Text = "";
   public bool Overflow, Failed, EncodingInvalid;
  }
  private static DrainResult Drain(Stream stream) {
   var result = new DrainResult();
   var retained = new MemoryStream();
   var chunk = new byte[4096];
   try {
    int count;
    while ((count = stream.Read(chunk, 0, chunk.Length)) != 0) {
     int keep = Math.Min(count, 65536 - (int)retained.Length);
     if (keep != count) result.Overflow = true;
     if (keep != 0) retained.Write(chunk, 0, keep);
    }
    try { result.Text = new UTF8Encoding(false, true).GetString(retained.ToArray()); }
    catch (DecoderFallbackException) { result.EncodingInvalid = true; }
   } catch (Exception) { result.Failed = true; }
   finally { retained.Dispose(); }
   return result;
  }
  private static string Quote(string value) {
   if (value == null) throw new ArgumentNullException("value");
   var text = new StringBuilder("\"");
   int slashes = 0;
   foreach (char character in value) {
    if (character == '\\') { slashes++; continue; }
    if (character == '"') { text.Append('\\', slashes * 2 + 1); text.Append('"'); slashes = 0; continue; }
    text.Append('\\', slashes); slashes = 0; text.Append(character);
   }
   text.Append('\\', slashes * 2); text.Append('"');
   return text.ToString();
  }
  public static ColdRecoveryNativeResult Run(string executable, string[] arguments, string directory) {
   var result = new ColdRecoveryNativeResult();
   var process = new Process();
   bool startAttempted = false;
   try {
    var escaped = new List<string>();
    foreach (string argument in arguments) escaped.Add(Quote(argument));
    process.StartInfo = new ProcessStartInfo(executable, String.Join(" ", escaped.ToArray()));
    process.StartInfo.WorkingDirectory = directory;
    process.StartInfo.UseShellExecute = false;
    process.StartInfo.CreateNoWindow = true;
    process.StartInfo.RedirectStandardOutput = true;
    process.StartInfo.RedirectStandardError = true;
    startAttempted = true;
    result.Started = process.Start();
    if (!result.Started) { result.CaptureFailed = true; return result; }
    var output = Task.Factory.StartNew(() => Drain(process.StandardOutput.BaseStream), TaskCreationOptions.LongRunning);
    var error = Task.Factory.StartNew(() => Drain(process.StandardError.BaseStream), TaskCreationOptions.LongRunning);
    process.WaitForExit();
    result.Exited = true; result.ExitCode = process.ExitCode;
    Task.WaitAll(output, error);
    result.Stdout = output.Result.Text; result.Stderr = error.Result.Text;
    result.Overflow = output.Result.Overflow || error.Result.Overflow;
    result.EncodingInvalid = output.Result.EncodingInvalid || error.Result.EncodingInvalid;
    result.CaptureFailed = output.Result.Failed || error.Result.Failed;
   } catch (Exception) {
    result.CaptureFailed = true;
    if (startAttempted) {
     try { result.Exited = process.HasExited; if (result.Exited) result.ExitCode = process.ExitCode; }
     catch (Exception) { result.Exited = false; }
    }
   } finally {
    // Do not close a live child's pipes after an uncertain capture failure.
    // Its exact process remains for the existing independent watchdog to see.
    if (!startAttempted || result.Exited) process.Dispose();
    else { lock (UnconfirmedProcesses) UnconfirmedProcesses.Add(process); }
   }
   return result;
  }
 }
}
'@ -ErrorAction Stop
 }
 $capture=[PersonalCommands.ColdRecoveryNativeCapture]::Run($Node,$Arguments,(Get-Location).ProviderPath)
 return (Recovery-Native-Result $capture)
}
function Recovery-Native-Result($Capture){
 $result=[ordered]@{started=[bool]$Capture.Started;exited=[bool]$Capture.Exited;exitCode=[int]$Capture.ExitCode;outputValid=$false;reasonCode='COLD_COORDINATOR_NATIVE_OUTPUT_INVALID'}
 if(-not $result.started){$result.reasonCode='COLD_COORDINATOR_NATIVE_START_FAILED';return $result}
 if(-not $result.exited){$result.reasonCode='COLD_COORDINATOR_NATIVE_OUTCOME_UNCONFIRMED';return $result}
 if($Capture.CaptureFailed -or $Capture.Overflow -or $Capture.EncodingInvalid){return $result}
 if($result.exitCode -eq 0){
  # The channel/commit and signed-offer checks are the success authority.
  # Native output is never copied into a receipt or used as commit proof.
  if([string]::IsNullOrWhiteSpace($Capture.Stderr)){$result.outputValid=$true;$result.reasonCode=''}
  return $result
 }
 try{
  $body=ConvertFrom-Json -InputObject ([string]$Capture.Stderr) -ErrorAction Stop
  if($body -isnot [pscustomobject]){return $result}
  $errorProperty=$body.PSObject.Properties['error']
  if($null -eq $errorProperty -or $errorProperty.Value -isnot [pscustomobject]){return $result}
  $codeProperty=$errorProperty.Value.PSObject.Properties['code']
  if($null -eq $codeProperty -or $codeProperty.Value -isnot [string] -or $codeProperty.Value -cnotmatch '^[A-Z][A-Z0-9_]{0,95}$'){return $result}
  # Only reviewed public refusal identifiers may cross into the receipt.
  # Unknown structured codes remain a refusal, with their value redacted.
  $knownCodes=@(
   'CONFIG_INVALID','CONFIG_REQUIRED','CONNECTION_FILE_INVALID',
   'CONNECTION_STATE_INVALID','DEVICE_ALREADY_CONNECTED_ELSEWHERE','DEVICE_AUTHORITY_BUSY',
   'DEVICE_AUTHORITY_UNAVAILABLE','FLEET_BOOTSTRAP_INVALID','FLEET_BUNDLED_TRUST_INVALID',
   'FLEET_CONFIGURATION_INVALID','FLEET_CONNECTION_INVALID','FLEET_EXISTING_BOOTSTRAP_CHANGED',
   'FLEET_EXISTING_BOOTSTRAP_MISMATCH','FLEET_EXISTING_BOOTSTRAP_MISSING','FLEET_EXISTING_CONFIGURATION_INVALID',
   'FLEET_EXISTING_CONNECTION_CHANGED','FLEET_EXISTING_CONNECTION_MISMATCH','FLEET_EXISTING_EXACT_DEVICE_REQUIRED',
   'FLEET_EXISTING_FRESH_INTENT_EXISTS','FLEET_EXISTING_OWNER_CONTROL_ACTIVE','FLEET_EXISTING_PRIOR_SELECTION_EXISTS',
   'FLEET_EXISTING_ROLLBACK_CONFLICT','FLEET_EXISTING_ROLLBACK_INVALID','FLEET_EXISTING_STATE_CODE_OVERLAP',
   'FLEET_EXISTING_STATE_INVALID','FLEET_FEED_INCONSISTENT','FLEET_FRESH_BOOTSTRAP_MISMATCH',
   'FLEET_FRESH_CONFIGURATION_INVALID','FLEET_FRESH_CONNECTION_MISMATCH','FLEET_FRESH_INTENT_INVALID',
   'FLEET_FRESH_INTENT_MISMATCH','FLEET_FRESH_INTENT_REQUIRED','FLEET_FRESH_OWNER_CONTROL_ACTIVE',
   'FLEET_FRESH_PACKAGE_STALE','FLEET_FRESH_PRIOR_SELECTION_EXISTS','FLEET_FRESH_RELEASE_PENDING',
   'FLEET_FRESH_RESUME_REQUIRED','FLEET_FRESH_STATE_CODE_OVERLAP','FLEET_FRESH_STATE_INVALID',
   'FLEET_FRESH_WORKER_ALREADY_OBSERVED','FLEET_LEGACY_OWNER_MISMATCH','FLEET_LOCAL_STATE_CHANGED',
   'FLEET_LOCAL_STATE_INVALID','FLEET_NATIVE_PINS_INVALID','FLEET_PUBLICATION_QUALIFICATION_REQUIRED',
   'FLEET_RUNTIME_ROLE_INVALID','FLEET_SELECTED_STATE_INVALID','FLEET_TRUST_INVALID',
   'INVALID_CONNECTION_URL','MAINTENANCE_LIFETIME_UNAVAILABLE','OFFLINE_REPAIR_COLD_PROOF_REQUIRED',
   'OFFLINE_REPAIR_IDENTITY_MISMATCH','OFFLINE_REPAIR_SERVICE_USER_REQUIRED','OFFLINE_REPAIR_USAGE',
   'OFFLINE_REPAIR_VERIFIED_PACKAGE_REQUIRED','PAIRING_INPUT_INVALID','PAIRING_INVALID_OR_EXPIRED',
   'PAIRING_OUTCOME_UNKNOWN','RELEASE_ACCOUNT_MISMATCH','RELEASE_ARCHIVE_CHANGED',
   'RELEASE_ARCHIVE_INVALID','RELEASE_ARCHIVE_PATH_INVALID','RELEASE_ARTIFACT_ALREADY_STAGED',
   'RELEASE_ARTIFACT_AMBIGUOUS','RELEASE_ARTIFACT_CORRUPT','RELEASE_ARTIFACT_INVALID',
   'RELEASE_ARTIFACT_ORIGIN_DENIED','RELEASE_ARTIFACT_SIZE_INVALID','RELEASE_BOTH_PLATFORMS_REQUIRED',
   'RELEASE_BUILD_INPUT_INVALID','RELEASE_BUILD_SOURCE_MISMATCH','RELEASE_CHANNEL_MISMATCH',
   'RELEASE_COMPATIBILITY_BLOCKED','RELEASE_CONTENT_MISMATCH','RELEASE_DEVICE_MISMATCH',
   'RELEASE_DOWNGRADE_REJECTED','RELEASE_DOWNLOAD_FAILED','RELEASE_ENTRYPOINT_INVALID',
   'RELEASE_ENVELOPE_INVALID','RELEASE_EQUIVOCATION_REJECTED','RELEASE_EXECUTABLE_ALREADY_PREPARED',
   'RELEASE_EXECUTABLE_BUILD_INSIDE_SOURCE','RELEASE_EXECUTABLE_BUILD_INVALID','RELEASE_EXECUTABLE_DIRECTORY_INVALID',
   'RELEASE_EXECUTABLE_FILE_CHANGED','RELEASE_EXECUTABLE_FILE_INVALID','RELEASE_EXECUTABLE_LINK_DENIED',
   'RELEASE_EXECUTABLE_MODE_DRIFT','RELEASE_EXECUTABLE_MODE_TABLE_INVALID','RELEASE_EXECUTABLE_NATIVE_INVALID',
   'RELEASE_EXECUTABLE_PATH_COLLISION','RELEASE_EXECUTABLE_PATH_INVALID','RELEASE_EXECUTABLE_PROFILE_INVALID',
   'RELEASE_EXECUTABLE_REQUIRED_FILE','RELEASE_EXECUTABLE_SOURCE_MISMATCH','RELEASE_EXECUTABLE_STAGE_BUSY',
   'RELEASE_EXECUTABLE_STAGE_INVALID','RELEASE_EXECUTABLE_STAGE_LIMIT','RELEASE_EXPIRED',
   'RELEASE_METADATA_INVALID','RELEASE_NATIVE_PINS_REQUIRED','RELEASE_NATIVE_PIN_INVALID',
   'RELEASE_NATIVE_PIN_MISMATCH','RELEASE_PLATFORM_UNSUPPORTED','RELEASE_PUBLISHER_FORMAT_UNSUPPORTED',
   'RELEASE_PUBLISHER_INPUT_CHANGED','RELEASE_PUBLISHER_INPUT_INVALID','RELEASE_RETAINED_DIGEST_MISMATCH',
   'RELEASE_RETAINED_NOT_STAGABLE','RELEASE_SELECTION_INVALID','RELEASE_SIGNATURE_INVALID',
   'RELEASE_SIGNER_INVALID','RELEASE_SIGNER_UNTRUSTED','RELEASE_STAGE_DIRECTORY_INVALID',
   'RELEASE_TRUST_CONFIG_INVALID','RELEASE_UNEXPECTED_CONFIG','RELEASE_VERIFICATION_REQUIRED',
   'RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID','UPDATE_ACCOUNT_MISMATCH','UPDATE_ARTIFACT_AMBIGUOUS',
   'UPDATE_ARTIFACT_INVALID','UPDATE_ARTIFACT_ORIGIN_DENIED','UPDATE_COMPATIBILITY_BLOCKED',
   'UPDATE_DEVICE_MISMATCH','UPDATE_ENVELOPE_INVALID','UPDATE_METADATA_EXPIRED',
   'UPDATE_METADATA_INVALID','UPDATE_PLATFORM_UNSUPPORTED','UPDATE_SIGNATURE_INVALID',
   'UPDATE_SIGNER_UNTRUSTED','WINDOWS_COLD_COORDINATOR_OBSERVATION_REQUIRED','WINDOWS_COLD_COORDINATOR_PROOF_MISMATCH',
   'WINDOWS_COLD_COORDINATOR_PROOF_REQUIRED','WINDOWS_COLD_EXECUTABLE_MISMATCH','WINDOWS_COLD_GLOBAL_PORT_ACTIVE',
   'WINDOWS_COLD_HELPER_MISMATCH','WINDOWS_COLD_IDENTITY_MISMATCH','WINDOWS_COLD_LAUNCHER_NOT_VERIFIED',
   'WINDOWS_COLD_OBSERVATION_UNAVAILABLE','WINDOWS_COLD_OLD_GENERATION_ALIVE','WINDOWS_COLD_OWNED_PROCESS_ALIVE',
   'WINDOWS_COLD_PARENT_NOT_VERIFIED','WINDOWS_COLD_PROFILE_PROCESS_ALIVE','WINDOWS_COLD_PROOF_CODE_MISMATCH',
   'WINDOWS_COLD_PROOF_REQUIRED','WINDOWS_COLD_TERMINAL_PROCESS_ALIVE','WINDOWS_COLD_WINDOWS_REQUIRED',
   'WINDOWS_CUSTODY_RECOVERY_FAILED','WINDOWS_FROZEN_CHECKPOINT_CHANGED','WINDOWS_FROZEN_CHECKPOINT_INVALID',
   'WINDOWS_REPAIR_AUTHORITY_KEY_MISMATCH','WINDOWS_REPAIR_BOOTSTRAP_INVALID','WINDOWS_REPAIR_BROWSER_HISTORY_CAPACITY',
   'WINDOWS_REPAIR_BROWSER_NOT_CLOSED','WINDOWS_REPAIR_CHANNEL_CHANGED','WINDOWS_REPAIR_CHANNEL_INVALID',
   'WINDOWS_REPAIR_COMMIT_UNCONFIRMED','WINDOWS_REPAIR_DESKTOP_REQUIRED','WINDOWS_REPAIR_DIRECTORY_INVALID',
   'WINDOWS_REPAIR_DOCUMENT_UNCONFIRMED','WINDOWS_REPAIR_DOWNLOAD_NOT_TERMINAL','WINDOWS_REPAIR_FILE_CHANGED',
   'WINDOWS_REPAIR_FILE_INVALID','WINDOWS_REPAIR_FULL_CONTROL_REQUIRED','WINDOWS_REPAIR_HISTORY_CHANGED',
   'WINDOWS_REPAIR_HISTORY_INVALID','WINDOWS_REPAIR_IDENTITY_MISMATCH','WINDOWS_REPAIR_INPUT_INVALID',
   'WINDOWS_REPAIR_INTENT_CHANGED','WINDOWS_REPAIR_MAINTENANCE_INVALID','WINDOWS_REPAIR_MAINTENANCE_UNCONFIRMED',
   'WINDOWS_REPAIR_MESH_REQUEST_UNCONFIRMED','WINDOWS_REPAIR_NATIVE_REQUEST_UNCONFIRMED','WINDOWS_REPAIR_OFFLINE_HISTORY_UNCONFIRMED',
   'WINDOWS_REPAIR_OPERATION_ACTIVE_OR_UNCONFIRMED','WINDOWS_REPAIR_OWNER_CONTROL_ACTIVE','WINDOWS_REPAIR_PRIOR_SELECTION_INVALID',
   'WINDOWS_REPAIR_PROFILE_OWNER_ALIVE','WINDOWS_REPAIR_PROFILE_OWNER_UNCONFIRMED','WINDOWS_REPAIR_RECORD_TOO_LARGE',
   'WINDOWS_REPAIR_ROUTINES_NOT_IDLE','WINDOWS_REPAIR_RPC_UNCONFIRMED','WINDOWS_REPAIR_SOURCE_UNSUPPORTED',
   'WINDOWS_REPAIR_STARTUP_CHANGED','WINDOWS_REPAIR_STARTUP_INVALID','WINDOWS_REPAIR_STARTUP_TRANSITION_INVALID',
   'WINDOWS_REPAIR_STATE_CHANGED','WINDOWS_REPAIR_TARGET_INVALID','WINDOWS_REPAIR_TASK_NOT_TERMINAL'
  )
  if($codeProperty.Value -cnotin $knownCodes){$result.reasonCode='COLD_COORDINATOR_NATIVE_ERROR_UNCLASSIFIED';return $result}
  $result.outputValid=$true;$result.reasonCode=$codeProperty.Value
  if($codeProperty.Value -ceq 'WINDOWS_COLD_OBSERVATION_UNAVAILABLE'){
   $detailsProperty=$errorProperty.Value.PSObject.Properties['details']
   if($null -ne $detailsProperty){
    $details=Recovery-Native-Details $detailsProperty.Value
    if($null -ne $details){$result.details=$details}
   }
  }
 }catch{}
 return $result
}
function Recovery-Native-Details($Value){
 if($null -eq $Value -or $Value -isnot [pscustomobject]){return $null}
 $keys=@($Value.PSObject.Properties.Name|Sort-Object) -join ','
 if($keys -ceq 'stage' -and $Value.stage -cin @('helper_launch','helper_timeout')){return [pscustomobject]@{stage=[string]$Value.stage}}
 $stages=@('input_validation','coordinator_proof','kernel_query','owner_query','role_projection','socket_query')
 $types=@('System.Management.Automation.RuntimeException','System.Management.Automation.MethodInvocationException','System.Management.Automation.ParameterBindingException','System.UnauthorizedAccessException','System.ArgumentException','Microsoft.Management.Infrastructure.CimException','UNCLASSIFIED')
 $ids=@('INPUT','PARENT','CALLER','PROCESS_LIMIT','OWNER_UNAVAILABLE','CREATION_UNAVAILABLE','CODE_UNAVAILABLE','ROOT','NATIVE_ACTOR_UNCONFIRMED','COORDINATOR_PROOF','COORDINATOR_TASK','UNCLASSIFIED')
 if($keys -ceq 'errorId,exceptionType,line,stage' -and $Value.stage -cin $stages -and $Value.exceptionType -cin $types -and $Value.errorId -cin $ids -and
    ($Value.line -is [int] -or $Value.line -is [long]) -and $Value.line -ge 0 -and $Value.line -lt 20000){
  return [pscustomobject]@{stage=[string]$Value.stage;exceptionType=[string]$Value.exceptionType;errorId=[string]$Value.errorId;line=[int]$Value.line}
 }
 return $null
}
function Register-Watchdog($Plan,[string]$Root,[string]$RequestHash,[string]$ScriptHash){
 $name='PersonalCommands-ColdRecovery-Watchdog-'+$Plan.repairId
 $record=Join-Path $Root 'watchdog.json'
 $existing=Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
 if($null -ne $existing){
  if(-not (Test-Path -LiteralPath $record)){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
  $prior=Read-Json $record 8192
  $snapshot=Snapshot $name
  Assert-Coordinator-Security $snapshot.sddl $Plan.ownerSid
  if($prior.taskName -cne $name -or $prior.requestSha256 -cne $RequestHash -or
     $prior.scriptSha256 -cne $ScriptHash -or $prior.taskXmlSha256 -cne (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($snapshot.xml))) -or
     $prior.taskSddl -cne $snapshot.sddl -or $snapshot.state -ne 'Ready'){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
  $trigger=([xml]$snapshot.xml).Task.Triggers.TimeTrigger
  if($null -eq $trigger -or [DateTimeOffset]::Parse($trigger.StartBoundary) -le [DateTimeOffset]::Now.AddMinutes(5)){Deny 'COLD_COORDINATOR_WATCHDOG_EXPIRED'}
  return
 }
 if(Test-Path -LiteralPath $record){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
 $powerShell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $args='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+(Join-Path $Root 'coordinator.ps1')+'" -Action Watchdog -RequestPath "'+(Join-Path $Root 'request.json')+'" -RequestSha256 '+$RequestHash+' -CoordinatorSha256 '+$ScriptHash
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
 $definition=$service.NewTask(0)
 $definition.RegistrationInfo.Description='One exact signed repair: interrupted precommit restore or committed target continuation; disarms after verification.'
 $definition.Principal.UserId=$Plan.ownerSid;$definition.Principal.LogonType=3;$definition.Principal.RunLevel=1
 $definition.Settings.Enabled=$true;$definition.Settings.ExecutionTimeLimit='PT5M';$definition.Settings.MultipleInstances=2
 $definition.Settings.StartWhenAvailable=$true;$definition.Settings.DisallowStartIfOnBatteries=$false;$definition.Settings.StopIfGoingOnBatteries=$false
 $trigger=$definition.Triggers.Create(1)
 $trigger.StartBoundary=[DateTimeOffset]::Now.AddMinutes(18).ToString('yyyy-MM-ddTHH:mm:sszzz')
 # Keep exact-repair continuation available after owner Private/Stop, including
 # a later sign-in. The hash-bound task disables itself after verified recovery.
 $trigger.Repetition.Interval='PT5M'
 $taskAction=$definition.Actions.Create(0);$taskAction.Path=$powerShell;$taskAction.Arguments=$args;$taskAction.WorkingDirectory=$Root
 $descriptor='O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$Plan.ownerSid+')'
 $null=$folder.RegisterTaskDefinition($name,$definition,18,$Plan.ownerSid,$null,3,$descriptor)
 $snapshot=Snapshot $name
 Assert-Coordinator-Security $snapshot.sddl $Plan.ownerSid
 $xml=[xml]$snapshot.xml
 if($snapshot.state -ne 'Ready' -or [string]$xml.Task.Actions.Exec.Command -ine $powerShell -or
    [string]$xml.Task.Actions.Exec.Arguments -cne $args -or [string]$xml.Task.Actions.Exec.WorkingDirectory -ine $Root -or
    [string]$xml.Task.Principals.Principal.UserId -cne $Plan.ownerSid -or
    [string]$xml.Task.Principals.Principal.RunLevel -cne 'HighestAvailable' -or
    $null -eq $xml.Task.Triggers.TimeTrigger){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
 Put-Json $record ([ordered]@{schemaVersion=1;taskName=$name;requestSha256=$RequestHash;scriptSha256=$ScriptHash;taskXmlSha256=(Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($snapshot.xml)));taskSddl=$snapshot.sddl}) $Plan.ownerSid
}

if($Action -eq 'Prepare'){
 if(-not (Elevated)){Deny 'COLD_COORDINATOR_ADMIN_REQUIRED'}
 $plan=Read-Json $RequestPath;Check-Plan $plan;Controls $plan
 if(-not (Same $plan.targetRoot ([IO.Path]::GetDirectoryName($PSScriptRoot)))){Deny 'COLD_COORDINATOR_SOURCE_MISMATCH'}
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256 -or -not (Same $channel.state.selected.input.root $plan.oldRoot) -or $channel.state.transition -ne $null){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 $primary=Snapshot 'Personal Commands Device'
 if($plan.schemaVersion -eq 2){Check-OfflinePrimary $primary $plan.ownerSid;if($primary.state -notin @('Ready','Disabled','Running')){Deny 'COLD_COORDINATOR_TASK_CHANGED'}}
 elseif($primary.state -ne 'Running'){Deny 'COLD_COORDINATOR_PRIMARY_NOT_RUNNING'}
 $taskRoot=Task-Root $primary 'launch-device.ps1' $plan.connectionStateDir
 if($plan.schemaVersion -eq 2 -and -not (Same $taskRoot $plan.oldRoot)){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 if(-not (Same $taskRoot $plan.oldRoot)){
  $node=Join-Path $taskRoot 'runtime\node.exe';Canonical $node
 }
 $mesh=Snapshot 'Personal Commands Mesh KVM' $true
 if($null -ne $mesh -and -not (Same (Mesh-Root $mesh $plan.connectionStateDir) $plan.oldRoot)){Deny 'COLD_COORDINATOR_MESH_FOREIGN'}
 if($plan.schemaVersion -eq 2 -and $null -ne $mesh -and $mesh.state -eq 'Running'){Deny 'COLD_COORDINATOR_OFFLINE_GENERATION_VISIBLE'}
 $enrollment=Read-Json (Join-Path $plan.stateDir 'maintenance-executor.json') 8192
 if($enrollment.ownerSid -cne $plan.ownerSid -or $enrollment.taskName -cne ('PersonalCommands-Maintenance-'+$plan.ownerSid)){Deny 'COLD_COORDINATOR_BROKER_CHANGED'}
 $broker=Snapshot $enrollment.taskName
 if($broker.state -ne 'Running' -or [string]([xml]$broker.xml).Task.Actions.Exec.Arguments -notlike ('*'+$enrollment.installRoot+'*')){Deny 'COLD_COORDINATOR_BROKER_NOT_IDLE'}
 $root=Stage-Root $plan
 $base=[IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($root));Make-Directory $base $plan.ownerSid
 Make-Directory ([IO.Path]::GetDirectoryName($root)) $plan.ownerSid
 $taskName='PersonalCommands-ColdRecovery-'+$plan.repairId
 if(Test-Path -LiteralPath $root){
  Protected $root
  $stageRequest=Join-Path $root 'request.json';$stageScript=Join-Path $root 'coordinator.ps1';$stagePrepared=Join-Path $root 'prepared.json'
  if((Test-Path -LiteralPath $stagePrepared) -and (Test-Path -LiteralPath $stageRequest) -and (Test-Path -LiteralPath $stageScript)){
   $prior=Read-Json $stagePrepared 32768
   if($prior.repairId -cne $plan.repairId -or $prior.requestSha256 -cne (Digest $RequestPath) -or $prior.scriptSha256 -cne (Digest $PSCommandPath) -or
      $prior.targetTaskXmlSha256 -cne (Digest (Join-Path $root 'target-task.xml')) -or
      $prior.taskName -cne $taskName -or (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes((Snapshot $taskName).xml))) -cne $prior.taskXmlSha256 -or
      (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($prior.taskXml))) -cne $prior.taskXmlSha256 -or
      (Snapshot $taskName).sddl -cne $prior.taskSddl){Deny 'COLD_COORDINATOR_PREPARE_UNCERTAIN'}
   @{prepared=$true;alreadyPrepared=$true;repairId=$plan.repairId;taskName=$taskName;requestSha256=$prior.requestSha256;coordinatorSha256=$prior.scriptSha256}|ConvertTo-Json -Compress
   return
  }
  if((Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $root 'arm.json')) -or (Test-Path -LiteralPath (Join-Path $root 'run.lock'))){Deny 'COLD_COORDINATOR_PREPARE_UNCERTAIN'}
  $allowed=@('coordinator.ps1','request.json','offer.json','tasks.json','target-task.xml','receipt.json')
  foreach($item in @(Get-ChildItem -LiteralPath $root -Force)){
   if($item.PSIsContainer -or $item.Name -cnotin $allowed){Deny 'COLD_COORDINATOR_PREPARE_UNCERTAIN'}
   Protected $item.FullName
  }
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop
 }
 Make-Directory $root $plan.ownerSid
 $coordinator=[IO.File]::ReadAllBytes($PSCommandPath)
 $request=[IO.File]::ReadAllBytes($RequestPath)
 Put-File (Join-Path $root 'coordinator.ps1') $coordinator $plan.ownerSid
 Put-File (Join-Path $root 'request.json') $request $plan.ownerSid
 Put-File (Join-Path $root 'offer.json') ([IO.File]::ReadAllBytes($plan.offerFile)) $plan.ownerSid
 if((Digest (Join-Path $root 'request.json')) -cne (Digest $RequestPath) -or
    (Digest (Join-Path $root 'coordinator.ps1')) -cne (Digest $PSCommandPath) -or
    (Digest (Join-Path $root 'offer.json')) -cne $plan.offerSha256){Deny 'COLD_COORDINATOR_INPUT_CHANGED'}
 Put-Json (Join-Path $root 'tasks.json') ([ordered]@{primary=$primary;mesh=$mesh;broker=$broker;trampolineRoot=$taskRoot}) $plan.ownerSid
 . (Join-Path $plan.targetRoot 'native\windows\device-lifecycle.ps1')
 $targetXml=New-PcDeviceTaskXml -InstallRoot $plan.targetRoot -NodePath (Join-Path $plan.targetRoot 'runtime\node.exe') -StateDir $plan.connectionStateDir -TaskName $primary.name
 if($plan.schemaVersion -eq 2){
  # Preserve the scheduler engine setting from the exact enrolled task.
  $engine=([xml]$primary.xml).SelectSingleNode("//*[local-name()='Settings']/*[local-name()='UseUnifiedSchedulingEngine']")
  if($null -ne $engine){
   $target=[xml]$targetXml
   $settings=$target.SelectSingleNode("//*[local-name()='Settings']")
   $replacement=$settings.SelectSingleNode("*[local-name()='UseUnifiedSchedulingEngine']")
   if($null -eq $replacement){$replacement=$target.CreateElement('UseUnifiedSchedulingEngine',$settings.NamespaceURI);[void]$settings.AppendChild($replacement)}
   $replacement.InnerText=$engine.InnerText
   $targetXml=$target.OuterXml
  }
 }
 Put-File (Join-Path $root 'target-task.xml') ([Text.Encoding]::UTF8.GetBytes($targetXml)) $plan.ownerSid
 $scriptHash=Digest (Join-Path $root 'coordinator.ps1');$requestHash=Digest (Join-Path $root 'request.json')
 $powerShell=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
 $args='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+(Join-Path $root 'coordinator.ps1')+'" -Action Run -RequestPath "'+(Join-Path $root 'request.json')+'" -RequestSha256 '+$requestHash+' -CoordinatorSha256 '+$scriptHash
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
 if(Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue){Deny 'COLD_COORDINATOR_TASK_EXISTS'}
 $definition=$service.NewTask(0)
 $definition.RegistrationInfo.Description='One-use owner-authorized signed Personal Commands cold recovery; no recurring trigger.'
 $definition.Principal.UserId=$plan.ownerSid;$definition.Principal.LogonType=3;$definition.Principal.RunLevel=1
 $definition.Settings.Enabled=$true;$definition.Settings.ExecutionTimeLimit='PT15M';$definition.Settings.MultipleInstances=2
 $definition.Settings.DisallowStartIfOnBatteries=$false;$definition.Settings.StopIfGoingOnBatteries=$false
 $taskAction=$definition.Actions.Create(0);$taskAction.Path=$powerShell;$taskAction.Arguments=$args;$taskAction.WorkingDirectory=$root
 $descriptor='O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$plan.ownerSid+')'
 $null=$folder.RegisterTaskDefinition($taskName,$definition,18,$plan.ownerSid,$null,3,$descriptor)
 $registered=Snapshot $taskName
 Assert-Coordinator-Security $registered.sddl $plan.ownerSid
 $registeredXml=[xml]$registered.xml
 if($registered.state -ne 'Ready' -or [string]$registeredXml.Task.Actions.Exec.Command -ine $powerShell -or
    [string]$registeredXml.Task.Actions.Exec.Arguments -cne $args -or
    [string]$registeredXml.Task.Actions.Exec.WorkingDirectory -ine $root -or
    [string]$registeredXml.Task.Principals.Principal.UserId -cne $plan.ownerSid -or
    [string]$registeredXml.Task.Principals.Principal.RunLevel -cne 'HighestAvailable' -or
    ($registeredXml.Task.Triggers -and $registeredXml.Task.Triggers.HasChildNodes)){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 Put-Json (Join-Path $root 'prepared.json') ([ordered]@{schemaVersion=1;repairId=$plan.repairId;requestSha256=$requestHash;scriptSha256=$scriptHash;taskName=$taskName;taskXml=$registered.xml;taskXmlSha256=(Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($registered.xml)));taskSddl=$registered.sddl;targetTaskXmlSha256=(Digest (Join-Path $root 'target-task.xml'));preparedAt=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
 Receipt $root $plan.ownerSid 'prepared'
 @{prepared=$true;repairId=$plan.repairId;taskName=$taskName;requestSha256=$requestHash;coordinatorSha256=$scriptHash}|ConvertTo-Json -Compress
 return
}

$path=Full $RequestPath
 $root=[IO.Path]::GetDirectoryName($path)
Protected $root;Protected $path;Protected $PSCommandPath
if(-not (Same $PSCommandPath (Join-Path $root 'coordinator.ps1')) -or -not (Same $path (Join-Path $root 'request.json')) -or $RequestSha256 -cnotmatch '^[a-f0-9]{64}$' -or $CoordinatorSha256 -cnotmatch '^[a-f0-9]{64}$' -or (Digest $path) -cne $RequestSha256 -or (Digest $PSCommandPath) -cne $CoordinatorSha256){Deny 'COLD_COORDINATOR_STAGED_CHANGED'}
$plan=Read-Json $path;Check-Plan $plan (Join-Path $root 'offer.json')
if(-not (Same $root (Stage-Root $plan))){Deny 'COLD_COORDINATOR_STAGED_CHANGED'}
Protected (Join-Path $root 'offer.json');Require-FileHash (Join-Path $root 'offer.json') $plan.offerSha256
$prepared=Read-Json (Join-Path $root 'prepared.json') 32768
if($prepared.repairId -cne $plan.repairId -or $prepared.requestSha256 -cne $RequestSha256 -or $prepared.scriptSha256 -cne $CoordinatorSha256){Deny 'COLD_COORDINATOR_STAGED_CHANGED'}
Require-FileHash (Join-Path $root 'target-task.xml') $prepared.targetTaskXmlSha256
$taskName=$prepared.taskName
if($Action -eq 'Status'){
 Check-Status-Task $prepared $taskName
 Read-Json (Join-Path $root 'receipt.json') 8192|ConvertTo-Json -Depth 4 -Compress
 return
}
if($Action -ne 'Watchdog' -and (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes((Snapshot $taskName).xml))) -cne $prepared.taskXmlSha256){Deny 'COLD_COORDINATOR_TASK_CHANGED'}

if($Action -eq 'Arm'){
 if(-not (Elevated)){Deny 'COLD_COORDINATOR_ADMIN_REQUIRED'}
 if(Test-Path -LiteralPath (Join-Path $root 'arm.json')){Deny 'COLD_COORDINATOR_ALREADY_ARMED'}
 Controls $plan
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256 -or -not (Same $channel.state.selected.input.root $plan.oldRoot)){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 $saved=Read-Json (Join-Path $root 'tasks.json') 1048576
 foreach($task in @($saved.primary,$saved.mesh,$saved.broker)){Check-Snapshot $task}
 if((Snapshot $taskName).state -ne 'Ready'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 Register-Watchdog $plan $root $RequestSha256 $CoordinatorSha256
 Put-Json (Join-Path $root 'arm.json') ([ordered]@{schemaVersion=1;repairId=$plan.repairId;requestSha256=$RequestSha256;armedAt=[DateTime]::UtcNow.ToString('o');expiresAt=[DateTime]::UtcNow.AddMinutes(5).ToString('o')}) $plan.ownerSid
 Receipt $root $plan.ownerSid 'armed'
 Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
 @{armed=$true;repairId=$plan.repairId;taskName=$taskName}|ConvertTo-Json -Compress
 return
}

if($Action -notin @('Run','Watchdog')){Deny 'COLD_COORDINATOR_ACTION_INVALID'}
if(-not (Elevated)){Deny 'COLD_COORDINATOR_ADMIN_REQUIRED'}
if($Action -eq 'Run'){
 $arm=Read-Json (Join-Path $root 'arm.json') 8192
 if($arm.schemaVersion -ne 1 -or $arm.repairId -cne $plan.repairId -or $arm.requestSha256 -cne $RequestSha256 -or [DateTimeOffset]::UtcNow -gt [DateTimeOffset]::Parse($arm.expiresAt)){Deny 'COLD_COORDINATOR_ARM_INVALID'}
 if((Snapshot $taskName).state -ne 'Running'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 Put-File (Join-Path $root 'run.lock') ([Text.Encoding]::UTF8.GetBytes($plan.repairId)) $plan.ownerSid
}

function Wait-Quiet([string]$OwnerSid){
 $deadline=[DateTime]::UtcNow.AddSeconds(45)
 do{
  $active=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {$_.Name -ieq 'ProcessHost.exe'})
  $ours=@($active|Where-Object {Owner-ProcessHost-Active $_ $OwnerSid})
  if($ours.Count -eq 0){
   Start-Sleep -Seconds 2
   $again=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {$_.Name -ieq 'ProcessHost.exe'})
   $oursAgain=@($again|Where-Object {Owner-ProcessHost-Active $_ $OwnerSid})
   if($oursAgain.Count -eq 0){return}
  }
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $deadline)
 Deny 'COLD_COORDINATOR_ADMIN_JOB_ACTIVE'
}
function Owner-ProcessHost-Active($Row,[string]$OwnerSid){
 try{
  $owner=Invoke-CimMethod -InputObject $Row -MethodName GetOwnerSid -ErrorAction Stop
  if($owner.ReturnValue -ne 0 -or [string]::IsNullOrWhiteSpace([string]$owner.Sid)){return $true}
  return $owner.Sid -ceq $OwnerSid
 }catch{return $true}
}
function Capture-Proof($Plan,$Saved){
 $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
 $rows=@(Get-CimInstance Win32_Process -ErrorAction Stop)
 $candidates=@();$launcherPids=@()
 foreach($row in $rows){
  $code=[string]$row.ExecutablePath;$line=[string]$row.CommandLine
  $old=$code.IndexOf($Plan.oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $line.IndexOf($Plan.oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0
  $trampoline=$code.IndexOf($Saved.trampolineRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $line.IndexOf($Saved.trampolineRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0
  $broker=$line.IndexOf('windows-maintenance-broker.ps1',[StringComparison]::OrdinalIgnoreCase) -ge 0 -and $line.IndexOf('PersonalCommandsMaintenance',[StringComparison]::OrdinalIgnoreCase) -ge 0
  if(-not $old -and -not $trampoline -and -not $broker){continue}
  $owner=Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid -ErrorAction Stop
  if($owner.ReturnValue -ne 0 -or $owner.Sid -cne $Plan.ownerSid -or $null -eq $row.CreationDate){Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
  $role='';$exe=$code
  $oldNode=Join-Path $Plan.oldRoot 'runtime\node.exe';$trampolineNode=Join-Path $Saved.trampolineRoot 'runtime\node.exe'
  if($broker){$role='opaque_owner_actor';$exe=$null}
  elseif($code -ieq (Join-Path $Plan.oldRoot 'bin\windows\MeshKvmHost.exe') -and $line -match '(?i)^"?[^"\r\n]+MeshKvmHost\.exe"? --mesh-kvm-task '){$role='opaque_owner_actor';$exe=$null}
  elseif($row.Name -in @('ProcessHost.exe','DesktopAgent.exe','UtilityAgent.exe') -and
         $code -ieq (Join-Path $Plan.oldRoot ('bin\windows\'+$row.Name))){$role='opaque_owner_actor';$exe=$null}
  elseif($code -ieq $trampolineNode -and $line -match '(?i)[\\/]scripts[\\/]start-device\.mjs'){$role=if(Same $Saved.trampolineRoot $Plan.oldRoot){'monitor'}else{'trampoline_monitor'}}
  elseif($code -ieq $oldNode -and $line -match '(?i)[\\/]scripts[\\/]start-device\.mjs'){$role='monitor'}
  elseif($code -ieq $oldNode){$role='runtime'}
  elseif($row.Name -ieq 'powershell.exe' -and $line -match '(?i)[\\/]native[\\/]windows[\\/]launch-(device|mesh-kvm-sidecar)\.ps1'){$role='launcher';$launcherPids+=@([int]$row.ProcessId)}
  else{Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
  $candidates+=@([ordered]@{pid=[int]$row.ProcessId;creationTicks=$row.CreationDate.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture);ownerSid=$Plan.ownerSid;executable=$exe;role=$role})
 }
 foreach($row in $rows){
  if($row.Name -notin @('conhost.exe','OpenConsole.exe') -or $launcherPids -notcontains [int]$row.ParentProcessId){continue}
  $owner=Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid -ErrorAction Stop
  if($owner.ReturnValue -ne 0 -or $owner.Sid -cne $Plan.ownerSid -or $null -eq $row.CreationDate -or [string]::IsNullOrWhiteSpace($row.ExecutablePath)){Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
  $candidates+=@([ordered]@{pid=[int]$row.ProcessId;creationTicks=$row.CreationDate.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture);ownerSid=$Plan.ownerSid;executable=[string]$row.ExecutablePath;role='console'})
 }
 if($candidates.Count -lt 2 -or $candidates.Count -gt 16 -or @($candidates|Where-Object {$_.role -in @('monitor','trampoline_monitor')}).Count -lt 1 -or @($candidates|Where-Object {$_.role -in @('runtime','host')}).Count -lt 1){Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
 return [ordered]@{schemaVersion=1;kind='windows-cold-process-proof-v1';ownerSid=$Plan.ownerSid;sessionId=$session;retiredProcesses=@($candidates)}
}
function Confirm-OfflineGeneration($Plan,$Saved){
 $session=[Diagnostics.Process]::GetCurrentProcess().SessionId
 if($session -lt 1){Deny 'COLD_COORDINATOR_OWNER_CHANGED'}
 $primary=Snapshot $Saved.primary.name;Check-OfflinePrimary $primary $Plan.ownerSid
 if($primary.state -notin @('Ready','Disabled','Running') -or -not (Same (Task-Root $primary 'launch-device.ps1' $Plan.connectionStateDir) $Saved.trampolineRoot)){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $exec=([xml]$primary.xml).Task.Actions.Exec
 $command=[string]$exec.Command;$args=[string]$exec.Arguments
 $launchers=0
 foreach($row in @(Get-CimInstance Win32_Process -ErrorAction Stop)){
  $code=([string]$row.ExecutablePath).Replace('/','\');$line=([string]$row.CommandLine).Replace('/','\')
  $related=$false
  foreach($oldRoot in @($Plan.oldRoot,$Saved.trampolineRoot)){
   if($code.IndexOf($oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $line.IndexOf($oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0){$related=$true;break}
  }
  if(-not $related -and -not ($row.Name -ieq 'node.exe' -and (-not $code -or -not $line))){continue}
  if(-not $related -or $code -ine $command -or
     ($line -ine ('"'+$command+'" '+$args) -and $line -ine ($command+' '+$args))){Deny 'COLD_COORDINATOR_OFFLINE_GENERATION_VISIBLE'}
  $owner=Invoke-CimMethod -InputObject $row -MethodName GetOwnerSid -ErrorAction Stop
  if($owner.ReturnValue -ne 0 -or $owner.Sid -cne $Plan.ownerSid -or $row.SessionId -ne $session -or $null -eq $row.CreationDate){Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
  $launchers++
  if($launchers -ne 1){Deny 'COLD_COORDINATOR_PROCESS_UNCONFIRMED'}
 }
 return $session
}
function Stop-Wait([string]$Name){
 Stop-ScheduledTask -TaskName $Name -ErrorAction Stop
 $until=[DateTime]::UtcNow.AddSeconds(30)
 do{$current=Get-ScheduledTask -TaskName $Name -ErrorAction Stop;if($current.State -in @('Ready','Disabled')){return};Start-Sleep -Milliseconds 200}while([DateTime]::UtcNow -lt $until)
 Deny 'COLD_COORDINATOR_TASK_STILL_RUNNING'
}
function Wait-Retired($Proof){
 $until=[DateTime]::UtcNow.AddSeconds(45)
 do{
  $rows=@(Get-CimInstance Win32_Process -ErrorAction Stop)
  $live=$false
  foreach($actor in $Proof.retiredProcesses){
   $row=$rows|Where-Object {$_.ProcessId -eq $actor.pid}|Select-Object -First 1
   if($null -ne $row -and $null -ne $row.CreationDate -and $row.CreationDate.ToUniversalTime().Ticks.ToString() -ceq $actor.creationTicks){$live=$true;break}
  }
  if(-not $live){return}
  Start-Sleep -Milliseconds 250
 }while([DateTime]::UtcNow -lt $until)
 Deny 'COLD_COORDINATOR_OLD_GENERATION_ALIVE'
}
function Restore-Precommit($Plan,$Saved){
 $channel=Channel $Plan
 if($channel.sha256 -cne $Plan.expectedChannelSha256){Deny 'COLD_COORDINATOR_NO_POSTCOMMIT_ROLLBACK'}
 # Only Enabled may differ from the original XML. The repeating primary/Mesh
 # triggers were disabled before Stop, so they cannot reappear mid-repair.
 foreach($task in @($Saved.primary,$Saved.mesh,$Saved.broker)){Check-Original-Or-Disabled $task}
 $controlsActive=$false
 try{Controls $Plan}catch{$controlsActive=$true}
 foreach($task in @($Saved.primary,$Saved.mesh,$Saved.broker)){
  if($null -eq $task){continue}
  # Registration would replace Task Scheduler's out-of-band task SDDL,
  # including the protected maintenance broker security descriptor.
  $current=Snapshot $task.name
  if($task.enabled -and -not $current.enabled){Enable-ScheduledTask -TaskName $task.name -ErrorAction Stop|Out-Null}
  Check-Snapshot $task
 }
 if($controlsActive){return 'owner_control_active'}
 foreach($task in @($Saved.broker,$Saved.primary,$Saved.mesh)){
  if($Plan.schemaVersion -eq 2 -and $null -ne $task -and $task.name -ceq $Saved.primary.name){continue}
  if($null -ne $task -and $task.enabled -and $task.state -eq 'Running' -and (Snapshot $task.name).state -ne 'Running'){
   Start-ScheduledTask -TaskName $task.name -ErrorAction Stop
  }
 }
 return 'old_tasks_restart_dispatched_unverified'
}
function Classify-Commit($Plan,$Observed){
 if($Observed.sha256 -ceq $Plan.expectedChannelSha256){return 'precommit'}
 $selected=$Observed.state.selected
 $marker=if($null -ne $selected){$selected.PSObject.Properties['operatorRepairId']}else{$null}
 if($null -eq $selected -or -not (Same $selected.input.root $Plan.targetRoot)){return 'ambiguous'}
 if($null -eq $marker){
  # Startup can consume the marker before a delayed observer runs. Its
  # durable signed-recovery record must still bind the exact repair.
  $recordPath=Join-Path (Join-Path $Plan.connectionStateDir 'operator-cold-repairs-windows') ($Plan.repairId+'.json')
  if(-not (Test-Path -LiteralPath $recordPath)){return 'ambiguous'}
  $record=Read-Json $recordPath 1048576
  if($record.repairId -cne $Plan.repairId -or $record.previousChannelSha256 -cne $Plan.expectedChannelSha256 -or
     -not (Same $record.target.input.root $Plan.targetRoot)){return 'ambiguous'}
 }elseif($marker.Value -cne $Plan.repairId){return 'ambiguous'}
 $envelope=Read-Json (Join-Path (Stage-Root $Plan) 'offer.json') 65536
 $manifest=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($envelope.payload)))
 $digest=Digest-Bytes ([Convert]::FromBase64String($envelope.payload))
 if($Observed.state.highestSequence -eq $manifest.sequence -and
    $Observed.state.highestDigest -ceq $digest -and $selected.digest -ceq $digest -and
    $selected.input.envelope.keyId -ceq $envelope.keyId -and
    $selected.input.envelope.payload -ceq $envelope.payload -and
    $selected.input.envelope.signature -ceq $envelope.signature){return 'committed'}
 return 'ambiguous'
}
function Property-Value($Object,[string]$Name){
 if($null -eq $Object){return $null}
 # Native lifecycle views are dictionaries; JSON channel records are objects.
 if($Object -is [Collections.IDictionary]){
  if($Object.Contains($Name)){return $Object[$Name]}
  return $null
 }
 $property=$Object.PSObject.Properties[$Name]
 if($null -eq $property){return $null}
 return $property.Value
}
function Target-Ready($View,$Channel,[string]$DeviceId,[string]$SourceCommit){
 return ((Property-Value $View 'status') -ceq 'connected' -and
  (Property-Value $View 'deviceId') -ceq $DeviceId -and
  (Property-Value (Property-Value $View 'supervisor') 'sourceCommit') -ceq $SourceCommit -and
  (Property-Value (Property-Value $View 'control') 'sourceCommit') -ceq $SourceCommit -and
  $null -eq (Property-Value (Property-Value $Channel.state 'selected') 'operatorRepairId'))
}
function Check-OfflineTarget($Current,[string]$XmlPath,[string]$OldSddl){
 if($Current.sddl -cne $OldSddl){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
 $expected=[xml]([IO.File]::ReadAllText($XmlPath,[Text.Encoding]::UTF8))
 $enabled=$expected.SelectSingleNode("//*[local-name()='Settings']/*[local-name()='Enabled']")
 if($null -eq $enabled){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
 if(-not $Current.enabled){$enabled.InnerText='false'}
 $actual=[xml]$Current.xml
 foreach($doc in @($expected,$actual)){
  foreach($user in @($doc.SelectNodes("//*[local-name()='UserId']"))){
   if($user.InnerText -notmatch '^S-1-'){$user.InnerText=([Security.Principal.NTAccount]$user.InnerText).Translate([Security.Principal.SecurityIdentifier]).Value}
  }
 }
 $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
 $planned=$service.NewTask(0);$planned.XmlText=$expected.OuterXml
 $observed=$service.NewTask(0);$observed.XmlText=$actual.OuterXml
 if(([xml]$planned.XmlText).Task.OuterXml -cne ([xml]$observed.XmlText).Task.OuterXml){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
}

function Complete-Target($plan,$saved,$root,$prepared){
 $channel=Channel $plan
 if((Classify-Commit $plan $channel) -cne 'committed'){Deny 'COLD_COORDINATOR_CHANNEL_AMBIGUOUS'}
 Receipt $root $plan.ownerSid 'committed'
 $controlsActive=$false
 try{Controls $plan}catch{$controlsActive=$true}
 $node=Join-Path $plan.targetRoot 'runtime\node.exe'
 Require-FileHash $node $plan.nodeSha256
 Require-FileHash (Join-Path $plan.targetRoot 'native\windows\device-lifecycle.ps1') $plan.lifecycleSha256
 . (Join-Path $plan.targetRoot 'native\windows\device-lifecycle.ps1')
 $xmlPath=Join-Path $root 'target-task.xml'
 Require-FileHash $xmlPath $prepared.targetTaskXmlSha256
 Protected $xmlPath
 $current=Snapshot $saved.primary.name
 $currentRoot=Task-Root $current 'launch-device.ps1' $plan.connectionStateDir
 if(Same $currentRoot $plan.oldRoot){
  Check-Disabled-Snapshot $saved.primary
  $xml=[IO.File]::ReadAllText($xmlPath,[Text.Encoding]::UTF8)
  if($controlsActive -or $plan.schemaVersion -eq 2){
   $doc=[xml]$xml
   $enabled=$doc.SelectSingleNode("//*[local-name()='Settings']/*[local-name()='Enabled']")
   if($null -eq $enabled){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
   $enabled.InnerText='false';$xml=$doc.OuterXml
  }
  if($plan.schemaVersion -eq 2){
   $service=New-Object -ComObject 'Schedule.Service';$service.Connect()
   $folder=$service.GetFolder('\')
   $definition=$service.NewTask(0);$definition.XmlText=$xml
   # Update the exact owned task using its saved descriptor. Flags are
   # CREATE_OR_UPDATE, DONT_ADD_PRINCIPAL_ACE and IGNORE_REGISTRATION_TRIGGERS.
   $null=$folder.RegisterTaskDefinition($saved.primary.name,$definition,54,$plan.ownerSid,$null,3,$saved.primary.sddl)
  }else{
   Register-ScheduledTask -TaskName $saved.primary.name -Xml $xml -Force -ErrorAction Stop|Out-Null
  }
 }elseif(-not (Same $currentRoot $plan.targetRoot)){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
 $current=Snapshot $saved.primary.name
 if(-not (Same (Task-Root $current 'launch-device.ps1' $plan.connectionStateDir) $plan.targetRoot)){Deny 'COLD_COORDINATOR_TARGET_TASK_UNVERIFIED'}
 if($plan.schemaVersion -eq 2){Check-OfflineTarget $current $xmlPath $saved.primary.sddl}
 if($controlsActive){
  if($current.state -eq 'Running'){Stop-Wait $saved.primary.name}
  if($current.enabled){Disable-ScheduledTask -TaskName $saved.primary.name -ErrorAction Stop|Out-Null}
  Receipt $root $plan.ownerSid 'committed_owner_control_held'
  return 'held'
 }
 if(-not $current.enabled){Enable-ScheduledTask -TaskName $saved.primary.name -ErrorAction Stop|Out-Null}
 if($plan.schemaVersion -eq 2){Check-OfflineTarget (Snapshot $saved.primary.name) $xmlPath $saved.primary.sddl}
 if($current.state -ne 'Running'){Start-ScheduledTask -TaskName $saved.primary.name -ErrorAction Stop}
 $offer=Read-Json (Join-Path $root 'offer.json') 65536
 $manifest=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($offer.payload)))
 $until=[DateTime]::UtcNow.AddMinutes(3)
 $view=$null
 do{
  Start-Sleep -Seconds 1
  try{$view=Get-PcConnectionView -StateDir $plan.connectionStateDir -WorkerPath (Join-Path $plan.targetRoot 'scripts\start-device.mjs')}catch{$view=$null}
  $channel=Channel $plan
  if(Target-Ready $view $channel $plan.deviceId $manifest.sourceCommit){break}
 }while([DateTime]::UtcNow -lt $until)
 if(-not (Target-Ready $view $channel $plan.deviceId $manifest.sourceCommit)){Deny 'COLD_COORDINATOR_TARGET_UNVERIFIED'}
 Controls $plan
 if($saved.broker.enabled -and $saved.broker.state -eq 'Running'){
  Check-Original-Or-Disabled $saved.broker
  $broker=Snapshot $saved.broker.name
  if(-not $broker.enabled){Enable-ScheduledTask -TaskName $saved.broker.name -ErrorAction Stop|Out-Null}
  Check-Snapshot $saved.broker
  if((Snapshot $saved.broker.name).state -ne 'Running'){Start-ScheduledTask -TaskName $saved.broker.name -ErrorAction Stop}
 }
 if($null -ne $saved.mesh){
  $meshCurrent=Snapshot $saved.mesh.name
  $meshRoot=Mesh-Root $meshCurrent $plan.connectionStateDir
  if(Same $meshRoot $plan.oldRoot){
   Check-Disabled-Snapshot $saved.mesh
   $meshXml=New-PcMeshKvmTaskXml -InstallRoot $plan.targetRoot -NodePath $node -StateDir $plan.connectionStateDir -TaskName $saved.mesh.name
   if(-not $saved.mesh.enabled){$doc=[xml]$meshXml;$doc.Task.Settings.Enabled='false';$meshXml=$doc.OuterXml}
   Register-ScheduledTask -TaskName $saved.mesh.name -Xml $meshXml -Force -ErrorAction Stop|Out-Null
  }elseif(-not (Same $meshRoot $plan.targetRoot)){Deny 'COLD_COORDINATOR_MESH_FOREIGN'}
  $meshCurrent=Snapshot $saved.mesh.name
  if(-not (Same (Mesh-Root $meshCurrent $plan.connectionStateDir) $plan.targetRoot)){Deny 'COLD_COORDINATOR_MESH_FOREIGN'}
  if($saved.mesh.enabled -and $saved.mesh.state -eq 'Running' -and $meshCurrent.state -ne 'Running' -and -not (Test-Path -LiteralPath (Join-Path $plan.connectionStateDir 'MESH_KVM_SUSPENDED'))){Start-ScheduledTask -TaskName $saved.mesh.name -ErrorAction Stop}
 }
 $desktopShortcut=New-PcControlShortcut -InstallRoot $plan.targetRoot -StateDir $plan.connectionStateDir -TaskName $saved.primary.name -PreviousInstallRoot $plan.oldRoot
 $programs=[Environment]::GetFolderPath([Environment+SpecialFolder]::Programs)
 $startShortcut=New-PcControlShortcut -InstallRoot $plan.targetRoot -StateDir $plan.connectionStateDir -TaskName $saved.primary.name -Desktop $programs -PreviousInstallRoot $plan.oldRoot
 $shell=New-Object -ComObject WScript.Shell
 $shortcutReadback=@()
 foreach($entry in @($desktopShortcut,$startShortcut)){
  $shortcut=Full ([string]$entry.path);Canonical $shortcut
  $link=$shell.CreateShortcut($shortcut)
  $control=Join-Path $plan.targetRoot 'scripts\device-control.ps1'
  if($link.TargetPath -ine (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -or
     $link.Arguments.IndexOf($control,[StringComparison]::OrdinalIgnoreCase) -lt 0 -or
     $link.Arguments.IndexOf($plan.connectionStateDir,[StringComparison]::OrdinalIgnoreCase) -lt 0 -or
     $link.WorkingDirectory -ine $plan.targetRoot){Deny 'COLD_COORDINATOR_SHORTCUT_UNVERIFIED'}
  $shortcutReadback+=@([ordered]@{path=$shortcut;sha256=(Digest $shortcut)})
 }
 Put-Json (Join-Path $root 'shortcuts.json') ([ordered]@{schemaVersion=1;readback=$shortcutReadback}) $plan.ownerSid
 Receipt $root $plan.ownerSid 'verified'
 Disable-ScheduledTask -TaskName ('PersonalCommands-ColdRecovery-Watchdog-'+$plan.repairId) -ErrorAction Stop|Out-Null
 return 'verified'
}
function Disarm-Unstarted($plan,$root,$prepared,[string]$TaskName,[string]$WatchdogName,[bool]$ArmValid){
 if(Test-Path -LiteralPath (Join-Path $root 'run.lock')){Deny 'COLD_COORDINATOR_ARM_INVALID'}
 $unarmedChannel=Channel $plan
 $coordinator=Snapshot $TaskName
 if($unarmedChannel.sha256 -cne $plan.expectedChannelSha256 -or $coordinator.state -notin @('Ready','Disabled') -or
    (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($prepared.taskXml))) -cne $prepared.taskXmlSha256){Deny 'COLD_COORDINATOR_ARM_INVALID'}
 Check-Original-Or-Disabled @{name=$TaskName;xml=$prepared.taskXml;sddl=$prepared.taskSddl;enabled=$true}
 $unarmedTasks=Read-Json (Join-Path $root 'tasks.json') 1048576
 foreach($task in @($unarmedTasks.primary,$unarmedTasks.mesh,$unarmedTasks.broker)){Check-Snapshot $task}
 $phase=if($ArmValid){'no_run_disarmed'}else{'unarmed_disarmed'}
 Put-Json (Join-Path $root 'watchdog-receipt.json') ([ordered]@{phase=$phase;repairId=$plan.repairId;at=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
 Disable-ScheduledTask -TaskName $WatchdogName -ErrorAction Stop|Out-Null
}

if($Action -eq 'Watchdog'){
 if(-not (Elevated)){Deny 'COLD_COORDINATOR_ADMIN_REQUIRED'}
 $watchdog=Read-Json (Join-Path $root 'watchdog.json') 8192
 $watchdogName='PersonalCommands-ColdRecovery-Watchdog-'+$plan.repairId
 $watchdogTask=Snapshot $watchdogName
 if($watchdog.schemaVersion -ne 1 -or $watchdog.taskName -cne $watchdogName -or
    $watchdog.requestSha256 -cne $RequestSha256 -or $watchdog.scriptSha256 -cne $CoordinatorSha256 -or
    $watchdog.taskXmlSha256 -cne (Digest-Bytes ([Text.Encoding]::UTF8.GetBytes($watchdogTask.xml))) -or
    $watchdog.taskSddl -cne $watchdogTask.sddl -or $watchdogTask.state -ne 'Running'){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
 $armValid=$false
 try{
  $arm=Read-Json (Join-Path $root 'arm.json') 8192
  $armValid=$arm.schemaVersion -eq 1 -and $arm.repairId -ceq $plan.repairId -and $arm.requestSha256 -ceq $RequestSha256
 }catch{}
 $runLockPresent=Test-Path -LiteralPath (Join-Path $root 'run.lock')
 if(-not $armValid -or -not $runLockPresent){
  # Arm may have lost power before its durable arm file or before Run began.
  # Disarm only when no task was retired and the exact old channel remains.
  Disarm-Unstarted $plan $root $prepared $taskName $watchdogName $armValid
  return
 }
 Protected (Join-Path $root 'run.lock')
 if([IO.File]::ReadAllText((Join-Path $root 'run.lock')) -cne $plan.repairId){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
 $watchdogReceipt=Join-Path $root 'watchdog-receipt.json'
 $coordinator=Snapshot $taskName
 if($coordinator.state -eq 'Running'){return}
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256){
  $classification=Classify-Commit $plan $channel
  if($classification -ne 'committed'){
   Put-Json $watchdogReceipt ([ordered]@{phase='ambiguous_no_old_task_restore';repairId=$plan.repairId;at=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
   Disable-ScheduledTask -TaskName $watchdogName -ErrorAction Stop|Out-Null
   return
  }
  $recovering=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {
   $args=[string]$_.CommandLine
   $args.IndexOf($plan.targetRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and
   $args.IndexOf('recover-windows-custody.mjs',[StringComparison]::OrdinalIgnoreCase) -ge 0
  })
  if($recovering.Count -ne 0){return}
  Start-Sleep -Seconds 2
  if((Snapshot $taskName).state -eq 'Running' -or (Channel $plan).sha256 -cne $channel.sha256){return}
  $saved=Read-Json (Join-Path $root 'tasks.json') 1048576
  try{
   $targetState=Complete-Target $plan $saved $root $prepared
   $phase=if($targetState -eq 'verified'){'committed_target_verified'}else{'committed_owner_control_held'}
   Put-Json $watchdogReceipt ([ordered]@{phase=$phase;repairId=$plan.repairId;at=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
  }catch{
   Put-Json $watchdogReceipt ([ordered]@{phase='committed_target_unverified';repairId=$plan.repairId;at=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
   throw
  }
  return
 }
 if(-not (Same $channel.state.selected.input.root $plan.oldRoot)){Deny 'COLD_COORDINATOR_WATCHDOG_UNCERTAIN'}
 $saved=Read-Json (Join-Path $root 'tasks.json') 1048576
 # A surviving recovery child can commit after this observer's first read.
 # Require two quiet observations before attempting the old-task restore.
 for($pass=0;$pass -lt 2;$pass++){
  $actors=@(Get-CimInstance Win32_Process -ErrorAction Stop|Where-Object {
   $path=[string]$_.ExecutablePath;$args=[string]$_.CommandLine
   $path.IndexOf($plan.targetRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
   $args.IndexOf($plan.targetRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
   $path.IndexOf($plan.oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
   $args.IndexOf($plan.oldRoot,[StringComparison]::OrdinalIgnoreCase) -ge 0
  })
  if($actors.Count -ne 0 -or (Snapshot $taskName).state -eq 'Running'){return}
  if($pass -eq 0){Start-Sleep -Seconds 2}
 }
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256){return}
 $result=Restore-Precommit $plan $saved
 Put-Json $watchdogReceipt ([ordered]@{phase=$result;repairId=$plan.repairId;at=[DateTime]::UtcNow.ToString('o')}) $plan.ownerSid
 if($result -ne 'owner_control_active'){Disable-ScheduledTask -TaskName $watchdogName -ErrorAction Stop|Out-Null}
 return
}

$saved=Read-Json (Join-Path $root 'tasks.json') 1048576
$committed=$false;$channelChanged=$false;$stopped=$false
$failureStage='initial';$nativeResult=$null;$nativeOutstanding=$false
try{
 $failureStage='wait-idle'
 Wait-Quiet $plan.ownerSid
 $failureStage='check-controls'
 Controls $plan
 $failureStage='check-channel'
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256 -or -not (Same $channel.state.selected.input.root $plan.oldRoot)){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 $failureStage='check-tasks'
 foreach($task in @($saved.primary,$saved.mesh,$saved.broker)){Check-Snapshot $task}
 if((Snapshot $saved.broker.name).state -ne 'Running'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
 $node=Join-Path $plan.targetRoot 'runtime\node.exe';$cli=Join-Path $plan.targetRoot 'scripts\recover-windows-custody.mjs'
 $proofFile=Join-Path $root 'cold-process-proof.json'
 $args=@($cli,'--offer',(Join-Path $root 'offer.json'),'--account-id',$plan.accountId,'--installed-root',$plan.targetRoot,'--state-dir',$plan.stateDir,'--connection-state-dir',$plan.connectionStateDir,'--connection-file',(Join-Path $plan.connectionStateDir 'cloud-connection.dpapi'),'--kill-switch-file',$plan.killSwitchFile,'--expected-channel-sha256',$plan.expectedChannelSha256,'--repair-id',$plan.repairId,'--cold-process-proof',$proofFile)
 if($plan.schemaVersion -eq 2){
  $failureStage='validate-offline-generation'
  $session=Confirm-OfflineGeneration $plan $saved
  $proof=[ordered]@{schemaVersion=2;kind='windows-already-offline-coordinator-proof-v2';ownerSid=$plan.ownerSid;sessionId=$session;repairId=$plan.repairId;deviceId=$plan.deviceId;accountId=$plan.accountId;oldRoot=$plan.oldRoot;trampolineRoot=$saved.trampolineRoot;targetRoot=$plan.targetRoot;channelSha256=$plan.expectedChannelSha256;offerSha256=$plan.offerSha256;requestSha256=$RequestSha256;coordinatorSha256=$CoordinatorSha256}
  Put-Json $proofFile $proof $plan.ownerSid
  $validation=@($cli,'--validate-coordinator-offer')+$args[1..($args.Count-1)]
  $failureStage='validate-offer'
  $nativeResult=Invoke-Recovery-Native $node $validation
  if(-not $nativeResult.started -or -not $nativeResult.exited -or -not $nativeResult.outputValid -or $nativeResult.exitCode -ne 0){Deny 'COLD_COORDINATOR_SIGNED_OFFER_REFUSED'}
  $nativeResult=$null
  foreach($task in @($saved.primary,$saved.mesh,$saved.broker)){Check-Snapshot $task}
  if((Confirm-OfflineGeneration $plan $saved) -ne $session){Deny 'COLD_COORDINATOR_OWNER_CHANGED'}
 }else{
  if((Snapshot 'Personal Commands Device').state -ne 'Running'){Deny 'COLD_COORDINATOR_TASK_CHANGED'}
  $proof=Capture-Proof $plan $saved
  Put-Json $proofFile $proof $plan.ownerSid
 }
 Receipt $root $plan.ownerSid 'retiring'
 $stopped=$true
 $primaryWasRunning=(Snapshot $saved.primary.name).state -eq 'Running'
 $failureStage='retire-disable'
 foreach($task in @($saved.mesh,$saved.primary,$saved.broker)){
  if($null -ne $task -and $task.enabled){Disable-ScheduledTask -TaskName $task.name -ErrorAction Stop|Out-Null}
 }
 $failureStage='retire-verify'
 foreach($task in @($saved.mesh,$saved.primary,$saved.broker)){Check-Disabled-Snapshot $task}
 $failureStage='retire-generation'
 if($plan.schemaVersion -eq 2 -and (Confirm-OfflineGeneration $plan $saved) -ne $session){Deny 'COLD_COORDINATOR_OWNER_CHANGED'}
 $failureStage='retire-mesh'
 if($null -ne $saved.mesh -and $saved.mesh.state -eq 'Running'){Stop-Wait $saved.mesh.name}
 $failureStage='retire-primary'
 if($plan.schemaVersion -eq 1 -or $primaryWasRunning -or (Snapshot $saved.primary.name).state -eq 'Running'){Stop-Wait $saved.primary.name}
 $failureStage='retire-broker'
 Stop-Wait $saved.broker.name
 $failureStage='retire-wait'
 if($plan.schemaVersion -eq 1){Wait-Retired $proof}
 $failureStage='repair-controls'
 Controls $plan
 $failureStage='repair-channel'
 $channel=Channel $plan
 if($channel.sha256 -cne $plan.expectedChannelSha256){Deny 'COLD_COORDINATOR_CHANNEL_CHANGED'}
 Receipt $root $plan.ownerSid 'repairing'
 $failureStage='repair-invoke'
 # Until direct-child exit is observed, the watchdog owns reconciliation.
 # An unexpected capture/launch exception must not restore old tasks while a
 # recovery child could still commit. There is no force-kill fallback here.
 $nativeOutstanding=$true
 $nativeResult=Invoke-Recovery-Native $node $args
 # Process.Start may throw after creating a child but before returning success.
 # Absence of an observed exit is uncertainty, not evidence no child exists.
 $nativeOutstanding=-not $nativeResult.exited
 if($nativeOutstanding){Deny 'COLD_COORDINATOR_NATIVE_OUTCOME_UNCONFIRMED'}
 $exit=$nativeResult.exitCode
 $failureStage='repair-classify'
 $channel=Channel $plan
 $channelChanged=$channel.sha256 -cne $plan.expectedChannelSha256
 $classification=Classify-Commit $plan $channel
 if($classification -eq 'precommit'){Deny $(if($nativeResult.started -and $nativeResult.exited -and $nativeResult.outputValid -and $exit -eq 0){'COLD_COORDINATOR_COMMIT_UNVERIFIED'}else{'COLD_COORDINATOR_REPAIR_REFUSED'})}
 if($classification -ne 'committed'){Deny 'COLD_COORDINATOR_CHANNEL_AMBIGUOUS'}
 $committed=$true
 $failureStage='complete-target'
 Complete-Target $plan $saved $root $prepared
}catch{
 $failureRecord=$_
 $reason=if([string]$_.Exception.Message -match '^COLD_COORDINATOR_[A-Z_]+$'){[string]$_.Exception.Message}else{'COLD_COORDINATOR_UNCONFIRMED'}
 $diagnostic=Failure-Diagnostic $failureRecord $failureStage $nativeResult
 if($nativeOutstanding){
  Receipt $root $plan.ownerSid 'native_outcome_unconfirmed' $reason $diagnostic
 }elseif(-not $committed -and -not $channelChanged){
  try{
   if($stopped){
    $restored=Restore-Precommit $plan $saved
    Receipt $root $plan.ownerSid $(if($restored -eq 'owner_control_active'){'precommit_held'}else{'precommit_restart_dispatched'}) $reason $diagnostic
    if($restored -ne 'owner_control_active'){Disable-ScheduledTask -TaskName ('PersonalCommands-ColdRecovery-Watchdog-'+$plan.repairId) -ErrorAction Stop|Out-Null}
   }else{Receipt $root $plan.ownerSid 'refused' $reason $diagnostic}
  }
  catch{Receipt $root $plan.ownerSid 'precommit_unconfirmed' $reason $diagnostic}
 }elseif($committed){Receipt $root $plan.ownerSid 'committed_unverified' $reason $diagnostic}
 else{Receipt $root $plan.ownerSid 'channel_ambiguous' $reason $diagnostic}
 exit 1
}finally{
 # A task that outlives its purpose must not provide a reusable admin lane.
 try{Disable-ScheduledTask -TaskName $taskName -ErrorAction Stop|Out-Null}catch{}
}
