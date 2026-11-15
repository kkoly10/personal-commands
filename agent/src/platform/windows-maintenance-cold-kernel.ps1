# Fixed in-process High kernel observation. No caller-provided idle/boot flags,
# process termination, clock comparison, command output or raw argv projection.
function Get-MaintenanceColdCommandArguments([string]$CommandLine) {
 if(-not ('PCMaintenanceCold.CommandLineV1' -as [type])){Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
namespace PCMaintenanceCold {public static class CommandLineV1 {
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr CommandLineToArgvW(string command,out int count);
 [DllImport("kernel32.dll")]static extern IntPtr LocalFree(IntPtr memory);
 public static string[] Read(string command){int count;var memory=CommandLineToArgvW(command,out count);if(memory==IntPtr.Zero||count<1||count>256)throw new InvalidOperationException("MAINTENANCE_COLD_ARGV_UNAVAILABLE");try{var args=new string[count-1];for(int i=1;i<count;i++)args[i-1]=Marshal.PtrToStringUni(Marshal.ReadIntPtr(memory,i*IntPtr.Size));return args;}finally{LocalFree(memory);}}
}}
'@}
 return ,([PCMaintenanceCold.CommandLineV1]::Read($CommandLine))
}
function Add-MaintenanceColdScriptRoot($Roots,[string]$Argument) {
 # Windows Path APIs reject characters that are ordinary command-line data.
 # Only arguments naming script files can add a root to the actor census.
 if($Argument -inotmatch '\.(ps1|mjs|cjs|js|py)$'){return}
 try{
  if([IO.Path]::IsPathRooted($Argument)){[void]$Roots.Add([IO.Path]::GetFullPath($Argument))}
 }catch{throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
}
function Get-MaintenanceColdActorBindings([string]$State,[string]$Storage,[string]$ContinuationPath,[string]$PlanSha256) {
 $transaction=Split-Path $ContinuationPath -Parent;$planFile=Read-MaintenanceColdProtected (Join-Path $transaction 'plan.json') 1048576
 if($planFile.sha256 -cne $PlanSha256){throw 'MAINTENANCE_COLD_PLAN_INVALID'}
 $plan=$planFile.value;$payloads=New-Object Collections.ArrayList;$roots=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 foreach($root in @($Storage,($State+'\maintenance'),(Join-Path $transaction 'payload'))){[void]$roots.Add($root)}
 $system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
 foreach($member in $plan.coldLifetime.members){
  if([string]$member.id -cnotmatch '^[a-f0-9]{64}$' -or $member.mode -cnotin @('claimed_terminal','fenced_unclaimed')){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  if($member.mode -ceq 'fenced_unclaimed'){continue} # No claim ever launched.
  $job=Join-Path $Storage ('runs\'+$member.id)
  $requestFile=Read-MaintenanceColdProtected (Join-Path $job 'request.json') 131072
  $expected=@($member.protectedFiles|Where-Object {$_.path -ceq 'request.json'})
  if($expected.Count -ne 1 -or $requestFile.sha256 -cne $expected[0].sha256){throw 'MAINTENANCE_COLD_IDENTITY_CHANGED'}
  $request=$requestFile.value
  # Two exact hosts have reviewed atomic JOB_LIST/kill-on-close/no-breakaway
  # containment. The older e7b9 host has a pre-assignment suspended-root gap;
  # permit ONLY its reviewed helper + three fixed DISM/SFC plans below. All
  # matching fixed images (including opaque/suspended ones) still block.
  # No other old host/helper inherits this finite-launch proof.
  $legacyFixed=$request.version -eq 1 -and $request.processHostSha256 -ceq 'e7b9a642fefe654f606574c375cbee02537b42610230f5274e8e0a291ac29d00' -and $request.helperSha256 -ceq '85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59' -and $request.plan -cin @('system_verify','image_scan','image_check') -and $request.portableLibrarySha256 -ceq 'c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97'
  if(-not $legacyFixed -and $request.processHostSha256 -cnotin @('ae5112ea767094ab89ce95374db90d11179f58a160c8f859747cb8c4f5a4185d','ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef')){throw 'MAINTENANCE_COLD_HISTORICAL_HOST_UNSUPPORTED'}
  if($request.version -eq 2){
   if($request.helperSha256 -cne '41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c'){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
   $argsValue=ConvertFrom-Json -InputObject ([string]$request.adminArgsCanonical)
   if($argsValue.executable -isnot [string] -or -not [IO.Path]::IsPathRooted($argsValue.executable) -or $argsValue.arguments -isnot [array] -or $argsValue.arguments.Count -gt 128){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
   [void]$payloads.Add([ordered]@{executable=[IO.Path]::GetFullPath($argsValue.executable);argumentsSha256=(Get-MaintenanceColdValueHash @($argsValue.arguments));sharedInterpreter=([IO.Path]::GetFileName($argsValue.executable) -imatch '^(powershell|pwsh|node|python(?:3)?)\.exe$')})
   foreach($argument in $argsValue.arguments){if($argument -isnot [string]){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'};Add-MaintenanceColdScriptRoot $roots $argument}
  }elseif($request.version -eq 1){
   if(-not $legacyFixed -and $request.helperSha256 -cne '0fbcb4d6490d08ef284b92cc53e43ab20c73b9b05897d2bf57137e950ee7740d'){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
   if($request.plan -ceq 'portable_os_reset' -and $request.portableLibrarySha256 -cne 'c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97'){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
   if($request.plan -ceq 'upgrade_diagnostics' -and $request.upgradeLibrarySha256 -cne 'b991c86849ef7140617c26009a29960e7bff38d6b16f4bd268ebde0004e7025c'){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
   if($request.plan -ceq 'signed_driver_install' -and ($request.driverLibrarySha256 -cnotin @('1bddea12f0b32e2c0b313e48361993285a17dccfed62c2302cf098b93e83efc6','c3715306cb35bd8da38a88c4ad42b440016bc9518ef7e1c6ac0c2b0617e1dea2') -or $request.driverUpdateSha256 -cne '68217ca6556924dc65b82aa8dbe72093ecf9a63446e459f64c1f6089e4b9620d')){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
   if($request.plan -ceq 'admin_operation'){
    if($request.adminOperationsSha256 -cne '5fb96636a5f8c683a5741d265b10fdfdbdb802653a311b3f4803803eb483a14a' -or $request.adminOperationJson -isnot [string] -or [Text.Encoding]::UTF8.GetByteCount($request.adminOperationJson) -gt 8192){throw 'MAINTENANCE_COLD_HISTORICAL_HELPER_UNSUPPORTED'}
    $operation=ConvertFrom-Json -InputObject $request.adminOperationJson
    if($operation.kind -cnotin @('network_adapter','service_control','driver_package_remove')){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
   }
   # ProcessHost deletes a launch request before CreateProcess. Fixed v1
   # images therefore remain covered even if that launch file is absent.
   # The driver updater's PowerShell argv always references the protected
   # storage root; the other typed native API branches spawn no child here.
   $images=switch -CaseSensitive ($request.plan){'probe'{@()};'image_check'{@('dism.exe')};'image_scan'{@('dism.exe')};'image_repair'{@('dism.exe')};'system_verify'{@('sfc.exe')};'system_repair'{@('dism.exe','sfc.exe')};'portable_os_reset'{@()};'upgrade_diagnostics'{@()};'signed_driver_install'{@()};'admin_operation'{@('pnputil.exe')};default{throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}}
   foreach($image in $images){[void]$payloads.Add([ordered]@{executable=(Join-Path $system $image);argumentsSha256=$null;sharedInterpreter=$false})}
  }else{throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
  foreach($launchRow in @($member.protectedFiles|Where-Object {$_.path -cmatch '(^|/)(process|step-[0-9]+|export-driver|remove-driver)\.request\.json$'})){
   $launchFile=Read-MaintenanceColdProtected (Join-Path $job ([string]$launchRow.path).Replace('/','\')) 131072
   if($launchFile.sha256 -cne $launchRow.sha256){throw 'MAINTENANCE_COLD_IDENTITY_CHANGED'}
   $launch=$launchFile.value
   if($launch.executable -isnot [string] -or -not [IO.Path]::IsPathRooted($launch.executable) -or $launch.args -isnot [array] -or $launch.args.Count -gt 128){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
   [void]$payloads.Add([ordered]@{executable=[IO.Path]::GetFullPath($launch.executable);argumentsSha256=(Get-MaintenanceColdValueHash @($launch.args));sharedInterpreter=([IO.Path]::GetFileName($launch.executable) -imatch '^(powershell|pwsh|node|python(?:3)?)\.exe$')})
   foreach($argument in $launch.args){if($argument -isnot [string]){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'};Add-MaintenanceColdScriptRoot $roots $argument}
  }
 }
 return [ordered]@{roots=@($roots);payloads=@($payloads.ToArray())}
}
function Assert-MaintenanceColdKernelRows($Rows,[string]$OwnerSid,[string]$Storage,[string]$StateDirectory,$Self,$Retired,[ValidateSet('stopped','prestop')][string]$Phase='stopped',$Bindings=$null) {
 if(@($Rows).Count -lt 1 -or @($Rows).Count -gt 16384){throw 'MAINTENANCE_COLD_KERNEL_UNAVAILABLE'}
 $seen=New-Object 'Collections.Generic.HashSet[int]';$related=New-Object 'Collections.Generic.HashSet[int]'
 $public=New-Object 'Collections.Generic.List[object]';$own=$null;$allowedBroker=$null;$allowedConsole=New-Object 'Collections.Generic.HashSet[int]'
 foreach($row in $Rows){
  if(($row.pid -isnot [int] -and $row.pid -isnot [long]) -or $row.pid -lt 0 -or -not $seen.Add([int]$row.pid) -or ($row.parentPid -isnot [int] -and $row.parentPid -isnot [long]) -or $row.parentPid -lt 0){throw 'MAINTENANCE_COLD_KERNEL_UNAVAILABLE'}
  $image=[string]$row.executable;$line=[string]$row.arguments;$name=[string]$row.name
  # Path references have Windows separator aliases. Exact argv identity does
  # not: URLs, switches and script literals may contain meaningful slashes.
  $pathLine=$line.Replace('/','\')
  if($image.Length -gt 32768 -or $line.Length -gt 1048576 -or $name.Length -gt 256){throw 'MAINTENANCE_COLD_KERNEL_UNAVAILABLE'}
  $known=$name -imatch '^(ProcessHost|powershell|pwsh|cmd|wscript|cscript|conhost|OpenConsole)\.exe$'
  $reference=$false
  $boundRoots=@($Storage,($StateDirectory+'\maintenance'));if($null -ne $Bindings){$boundRoots+=@($Bindings.roots)}
  foreach($root in $boundRoots){if($image.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $pathLine.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0){$reference=$true}}
  $payloadMatch=$false
  if($null -ne $Bindings){foreach($payload in $Bindings.payloads){
   if([string]::IsNullOrEmpty($image) -and $name -ieq [IO.Path]::GetFileName($payload.executable) -and ([string]::IsNullOrEmpty([string]$row.ownerSid) -or $row.ownerSid -ceq $OwnerSid)){throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
   if($image -ieq $payload.executable){if([string]::IsNullOrEmpty($line)){throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'};if(-not $payload.sharedInterpreter -or (Get-MaintenanceColdValueHash (Get-MaintenanceColdCommandArguments $line)) -ceq $payload.argumentsSha256){$payloadMatch=$true}}
  }}
  $helper=$line -imatch 'windows-(maintenance(?:-broker)?|admin-exec)\.ps1'
  $isProcessHost=$name -ieq 'ProcessHost.exe'
  if($row.pid -eq $Self.pid){
   if($null -ne $own -or $row.ownerSid -cne $OwnerSid -or $row.creationTicks -cne $Self.creationTicks -or $image -ine $Self.executable -or $line.Replace('/','\').Trim() -inotmatch $Self.argumentPattern){throw 'MAINTENANCE_COLD_CONTINUATION_CHANGED'}
   $own=$row
  }elseif($Phase -ceq 'prestop' -and $row.pid -eq $Retired.pid){
   if($row.ownerSid -cne $OwnerSid -or $image -ine $Self.executable -or $line.Trim() -inotmatch $Retired.argumentPattern){throw 'MAINTENANCE_COLD_BROKER_CHANGED'}
   $allowedBroker=$row
  }elseif($Phase -ceq 'prestop' -and $row.parentPid -eq $Retired.pid -and $name -ieq 'conhost.exe' -and $row.ownerSid -ceq $OwnerSid -and $image -ieq (Join-Path (Split-Path (Split-Path (Split-Path $Self.executable -Parent) -Parent) -Parent) 'conhost.exe') -and -not [string]::IsNullOrEmpty($line)){
   [void]$allowedConsole.Add([int]$row.pid)
  }elseif($reference -or $helper -or $payloadMatch -or ($isProcessHost -and $row.ownerSid -ceq $OwnerSid)){
   if([string]::IsNullOrEmpty([string]$row.ownerSid) -or [string]::IsNullOrEmpty($image) -or [string]::IsNullOrEmpty($line)){throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
   [void]$related.Add([int]$row.pid)
  }elseif($known -and ([string]::IsNullOrEmpty($image) -or [string]::IsNullOrEmpty($line))){
   # A possibly relevant owner actor is not silently treated as absent.
   if([string]::IsNullOrEmpty([string]$row.ownerSid) -or $row.ownerSid -ceq $OwnerSid){throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
  }
  $public.Add([ordered]@{pid=[int]$row.pid;parentPid=[int]$row.parentPid;name=$name;ownerSid=[string]$row.ownerSid;creationTicks=[string]$row.creationTicks;imageReadable=(-not [string]::IsNullOrEmpty($image));argumentsReadable=(-not [string]::IsNullOrEmpty($line))})
 }
 if($null -eq $own){throw 'MAINTENANCE_COLD_CONTINUATION_CHANGED'}
 if($Phase -ceq 'prestop' -and $null -eq $allowedBroker){throw 'MAINTENANCE_COLD_BROKER_CHANGED'}
 # A retained native process HANDLE proves the captured broker exited. Parent
 # PID descendants are conservatively rejected even if a PID was later reused;
 # generation dates are never ordered to manufacture a disappearance proof.
 [void]$related.Add([int]$Retired.pid)
 $changed=$true
 while($changed){$changed=$false;foreach($row in $Rows){if($row.pid -ne $Self.pid -and $related.Contains([int]$row.parentPid) -and -not $related.Contains([int]$row.pid)){[void]$related.Add([int]$row.pid);$changed=$true}}}
 foreach($row in $Rows){if($row.pid -ne $Self.pid -and $related.Contains([int]$row.pid) -and -not ($Phase -ceq 'prestop' -and ($row.pid -eq $Retired.pid -or $allowedConsole.Contains([int]$row.pid)))){throw 'MAINTENANCE_COLD_ACTOR_PRESENT'}}
 $basis=if($Retired.Contains('observationBasis')){[string]$Retired.observationBasis}else{'retained_handle_exit'}
 return [ordered]@{version=1;kind=$(if($Phase -ceq 'prestop'){'maintenance-cold-prestop-v1'}else{'maintenance-cold-kernel-v1'});ownerSid=$OwnerSid;continuation=[ordered]@{pid=$Self.pid;creationTicks=$Self.creationTicks;executableSha256=$Self.executableSha256;scriptSha256=$Self.scriptSha256;sessionId=$Self.sessionId};retiredBroker=[ordered]@{pid=$Retired.pid;creationTicks=$Retired.creationTicks;retainedHandleExited=($Phase -ceq 'stopped' -and $basis -ceq 'retained_handle_exit');observationBasis=$basis};processCount=@($Rows).Count;inventorySha256=(Get-MaintenanceColdValueHash @($public|Sort-Object pid));maintenanceActorCount=0}
}
function ConvertTo-MaintenanceColdKernelRows($Native,$Bindings,[int]$SelfPid,[string]$SelfCreationTicks,[int]$RetiredBrokerPid) {
 if(@($Native).Count -lt 1 -or @($Native).Count -gt 16384){throw 'MAINTENANCE_COLD_KERNEL_UNAVAILABLE'}
 $rows=New-Object 'Collections.Generic.List[object]'
 foreach($item in $Native){
  $image=([string]$item.ExecutablePath).Replace('/','\');$line=[string]$item.CommandLine;$name=[string]$item.Name
  $pathLine=$line.Replace('/','\')
  $candidate=$item.ProcessId -eq $SelfPid -or $item.ProcessId -eq $RetiredBrokerPid -or $name -imatch '^(ProcessHost|powershell|pwsh|cmd|wscript|cscript|conhost|OpenConsole)\.exe$'
  foreach($root in $Bindings.roots){if($image.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $pathLine.IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0){$candidate=$true}}
  foreach($payload in $Bindings.payloads){if($image -ieq $payload.executable -or ([string]::IsNullOrEmpty($image) -and $name -ieq [IO.Path]::GetFileName($payload.executable))){$candidate=$true}}
  $owner=''
  if($candidate){try{$answer=Invoke-CimMethod -InputObject $item -MethodName GetOwnerSid -ErrorAction Stop;if($answer.ReturnValue -ne 0 -or [string]::IsNullOrEmpty([string]$answer.Sid)){throw 'OWNER'};$owner=[string]$answer.Sid}catch{throw 'MAINTENANCE_COLD_ACTOR_OPAQUE'}}
  $ticks=if($null -eq $item.CreationDate){''}else{$item.CreationDate.ToUniversalTime().Ticks.ToString()}
  # CIM's microsecond CreationDate is NOT used as exact .NET generation data
  # for the retained self/broker handles. Read the actual self handle instead.
  if($item.ProcessId -eq $SelfPid){$ticks=$SelfCreationTicks}
  $rows.Add([ordered]@{pid=[int]$item.ProcessId;parentPid=[int]$item.ParentProcessId;name=$name;executable=$image;arguments=$line;ownerSid=$owner;creationTicks=$ticks})
 }
 return ,$rows.ToArray()
}
function Assert-MaintenanceColdGenerationAbsent([int]$ProcessId,[string]$StartTicks) {
 if($ProcessId -lt 2 -or $StartTicks -cnotmatch '^[0-9]{17,19}$'){throw 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'}
 $observed=$null
 try{
  try{$observed=[Diagnostics.Process]::GetProcessById($ProcessId)}catch [ArgumentException]{return}
  $null=$observed.Handle
  if($observed.StartTime.ToUniversalTime().Ticks.ToString() -ceq $StartTicks -and -not $observed.HasExited){throw 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'}
 }finally{if($null -ne $observed){$observed.Dispose()}}
}
function Assert-MaintenanceColdRecoveryWindow($Plan,$Go) {
 if(-not (Test-MaintenanceColdExact $Plan.nativeRecovery @('version','mode','maximumAttempts','expiresAt')) -or $Plan.nativeRecovery.version -ne 1 -or $Plan.nativeRecovery.mode -cne 'same-consumed-pre-updater-transaction' -or $Plan.nativeRecovery.maximumAttempts -ne 3 -or ($Plan.nativeRecovery.expiresAt -isnot [long] -and $Plan.nativeRecovery.expiresAt -isnot [int]) -or ($Go.recoveryUntil -isnot [long] -and $Go.recoveryUntil -isnot [int]) -or ($Go.expiresAt -isnot [long] -and $Go.expiresAt -isnot [int]) -or $Go.recoveryUntil -ne $Plan.nativeRecovery.expiresAt -or $Go.maximumRecoveryAttempts -ne 3 -or $Go.recoveryUntil -le $Go.expiresAt -or $Go.recoveryUntil -gt ([long]$Go.expiresAt+1800000) -or [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$Go.recoveryUntil){throw 'MAINTENANCE_COLD_RECOVERY_EXPIRED'}
}
function Read-MaintenanceColdStopIntent([string]$Transaction,[string]$PlanSha256,[string]$GoSha256,[string]$OwnerSid,[int]$RetiredBrokerPid,[string]$RetiredBrokerStartTicks) {
 $planFile=Read-MaintenanceColdProtected (Join-Path $Transaction 'plan.json');$plan=$planFile.value
 $goFile=Read-MaintenanceColdProtected (Join-Path $Transaction 'native-go.json') 16384;$go=$goFile.value
 $consume=(Read-MaintenanceColdProtected (Join-Path $Transaction 'consume.json') 16384).value
 $file=Read-MaintenanceColdProtected (Join-Path $Transaction 'broker-stop-intent.json') 16384;$intent=$file.value
 if($planFile.sha256 -cne $PlanSha256 -or $goFile.sha256 -cne $GoSha256 -or $plan.status -cne 'FROZEN_REVIEWED' -or $plan.ownerSid -cne $OwnerSid -or $plan.protectedTransactionRoot -ine $Transaction -or $go.action -cne 'update-existing-native-broker-once' -or $go.planSha256 -cne $PlanSha256 -or $go.nonce -cne $plan.nonce -or $consume.planSha256 -cne $PlanSha256 -or $consume.goSha256 -cne $GoSha256 -or $consume.nonce -cne $plan.nonce){throw 'MAINTENANCE_COLD_RECOVERY_SCOPE_INVALID'}
 Assert-MaintenanceColdRecoveryWindow $plan $go
 $expected=[ordered]@{version=1;kind='maintenance-cold-stop-intent-v1';batchId=$plan.nonce;ownerSid=$OwnerSid;deviceId=$plan.deviceId;planSha256=$PlanSha256;goSha256=$GoSha256;writerSha256=$plan.coldLifetime.writerSha256;scannerSha256=$plan.coldLifetime.scannerSha256;initiatorResultSha256=$consume.initiatorResultSha256;retiredBrokerPid=$RetiredBrokerPid;retiredBrokerStartTicks=$RetiredBrokerStartTicks;fencedIds=@($plan.coldLifetime.members|Where-Object {$_.mode -ceq 'fenced_unclaimed'}|ForEach-Object {$_.id});originalHistorySha256=(Get-MaintenanceColdValueHash $plan.coldLifetime.originalHistory)}
 if((Get-MaintenanceColdValueHash $intent) -cne $file.sha256 -or $file.sha256 -cne (Get-MaintenanceColdValueHash $expected)){throw 'MAINTENANCE_COLD_STOP_INTENT_INVALID'}
 Assert-AdminControlActive $plan.stateDirectory
 return $file
}
function Get-MaintenanceColdKernelSnapshot([string]$OwnerSid,[string]$Storage,[string]$StateDirectory,[string]$ContinuationPath,[string]$ContinuationSha256,[string]$SystemPowerShellSha256,[string]$PlanSha256,[string]$GoSha256,[int]$ExpectedSessionId,[Diagnostics.Process]$RetiredBrokerProcess,[int]$RetiredBrokerPid,[string]$RetiredBrokerStartTicks,[switch]$BeforeBrokerStop) {
 $identity=[Security.Principal.WindowsIdentity]::GetCurrent()
 if($identity.User.Value -cne $OwnerSid -or -not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'MAINTENANCE_COLD_HIGH_REQUIRED'}
 foreach($hash in @($ContinuationSha256,$SystemPowerShellSha256,$PlanSha256,$GoSha256)){if($hash -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_BINDING_INVALID'}}
 $basis='retained_handle_exit'
 if($RetiredBrokerPid -lt 2 -or $RetiredBrokerStartTicks -cnotmatch '^[0-9]{17,19}$'){throw 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'}
 if($null -eq $RetiredBrokerProcess){
  if($BeforeBrokerStop){throw 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'}
  $null=Read-MaintenanceColdStopIntent (Split-Path $ContinuationPath -Parent) $PlanSha256 $GoSha256 $OwnerSid $RetiredBrokerPid $RetiredBrokerStartTicks
  Assert-MaintenanceColdGenerationAbsent $RetiredBrokerPid $RetiredBrokerStartTicks
  $basis='exact_generation_absent'
 }elseif($RetiredBrokerProcess.Id -ne $RetiredBrokerPid -or $RetiredBrokerProcess.StartTime.ToUniversalTime().Ticks.ToString() -cne $RetiredBrokerStartTicks -or ($BeforeBrokerStop -and $RetiredBrokerProcess.HasExited) -or (-not $BeforeBrokerStop -and -not $RetiredBrokerProcess.HasExited)){throw 'MAINTENANCE_COLD_BROKER_NOT_RETIRED'}
 $process=[Diagnostics.Process]::GetCurrentProcess();$null=$process.Handle
 $system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
 if($process.Id -eq $RetiredBrokerPid -or $process.SessionId -ne $ExpectedSessionId -or $process.MainModule.FileName -ine $system){throw 'MAINTENANCE_COLD_CONTINUATION_CHANGED'}
 foreach($entry in @(@($system,$SystemPowerShellSha256),@($ContinuationPath,$ContinuationSha256))){Assert-MaintenanceCanonicalPath $entry[0];if((Get-FileHash -LiteralPath $entry[0] -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry[1]){throw 'MAINTENANCE_COLD_CONTINUATION_CHANGED'}}
 if(-not (Test-AdministratorOwnedPath $ContinuationPath)){throw 'MAINTENANCE_COLD_SOURCE_UNPROTECTED'}
 $tail='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$ContinuationPath+'" -PlanSha256 '+$PlanSha256+' -GoSha256 '+$GoSha256
 $pattern='^(?:'+[regex]::Escape('"'+$system+'"')+'|'+[regex]::Escape($system)+') '+[regex]::Escape($tail)+'$'
 $self=[ordered]@{pid=$process.Id;creationTicks=$process.StartTime.ToUniversalTime().Ticks.ToString();executable=$system;executableSha256=$SystemPowerShellSha256;scriptSha256=$ContinuationSha256;sessionId=$process.SessionId;argumentPattern=$pattern}
 $bindings=Get-MaintenanceColdActorBindings $StateDirectory $Storage $ContinuationPath $PlanSha256
 $native=@(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)
 $rows=ConvertTo-MaintenanceColdKernelRows $native $bindings $process.Id $self.creationTicks $RetiredBrokerPid
 $brokerEvidence=[ordered]@{pid=$RetiredBrokerPid;creationTicks=$RetiredBrokerStartTicks;observationBasis=$basis}
 if($BeforeBrokerStop){
  $brokerPath=Join-Path $Storage 'src\platform\windows-maintenance-broker.ps1'
  if(-not (Test-AdministratorOwnedPath $brokerPath) -or (Get-FileHash -LiteralPath $brokerPath -Algorithm SHA256).Hash.ToLowerInvariant() -cne 'f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8' -or $RetiredBrokerProcess.MainModule.FileName -ine $system){throw 'MAINTENANCE_COLD_BROKER_CHANGED'}
  $brokerTail='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$brokerPath+'" -InstallRoot "'+$Storage+'"'
  $brokerEvidence.argumentPattern='^(?:'+[regex]::Escape('"'+$system+'"')+'|'+[regex]::Escape($system)+') '+[regex]::Escape($brokerTail)+'$'
 }
 # The prestop observation permits only the fixed enrolled broker and its
 # OS console. It cannot be submitted as a final lifetime proof: the writer
 # calls this function itself WITHOUT this switch after the retained exit.
 $phase=if($BeforeBrokerStop){'prestop'}else{'stopped'}
 return Assert-MaintenanceColdKernelRows $rows $OwnerSid $Storage $StateDirectory $self $brokerEvidence $phase $bindings
}
