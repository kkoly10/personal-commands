param([Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$PlanSha256,
 [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$GoSha256)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')

function Fail([string]$Code) {throw $Code}
function Sha([string]$Path) {return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()}
function ReadExact([string]$Path,[int]$Maximum,[string]$Expected) {
 $item=Get-Item -LiteralPath $Path -Force
 if($item.PSIsContainer -or $item.Length -gt $Maximum -or (Sha $Path) -cne $Expected){Fail 'MAINTENANCE_COLD_SOURCE_CHANGED'}
 return [IO.File]::ReadAllBytes($Path)
}
function Actor([int]$Id) {
 if($Id -lt 2){Fail 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
 $process=[Diagnostics.Process]::GetProcessById($Id);$null=$process.Handle
 if($process.HasExited){$process.Dispose();Fail 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
 return $process
}
function Parent([int]$Id) {
 $row=Get-CimInstance Win32_Process -Filter ('ProcessId='+$Id) -ErrorAction Stop
 if($null -eq $row -or $row.ProcessId -ne $Id -or $row.ParentProcessId -lt 2){Fail 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
 return [int]$row.ParentProcessId
}
function CommandLine([int]$Id) {
 $row=Get-CimInstance Win32_Process -Filter ('ProcessId='+$Id) -ErrorAction Stop
 if($null -eq $row -or [string]::IsNullOrWhiteSpace([string]$row.CommandLine)){Fail 'MAINTENANCE_COLD_ACTOR_OPAQUE'}
 return [string]$row.CommandLine
}
function QuoteHostArgument([string]$Value){
 if($Value -match '[\x00"]'){Fail 'MAINTENANCE_COLD_ACTOR_CHANGED'}
 return ('"'+$Value+'"')
}

$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){Fail 'MAINTENANCE_COLD_HIGH_REQUIRED'}
$ownerSid=$identity.User.Value
$stage=[IO.Path]::GetFullPath($PSScriptRoot)
$planPath=Join-Path $stage 'plan.json';$goPath=Join-Path $stage 'native-go.json'
$preservationPath=Join-Path $stage 'preservation.json';$zipPath=Join-Path $stage 'native-source-package.zip'
$plan=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString((ReadExact $planPath 1048576 $PlanSha256)))
$go=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString((ReadExact $goPath 16384 $GoSha256)))
$now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$system=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$ownerSid)
$transaction=Join-Path $root ('operator-handoffs\'+$plan.nonce)
$nonce=[string]$plan.nonce
if($nonce -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
 $plan.status -cne 'FROZEN_REVIEWED' -or $plan.ownerSid -cne $ownerSid -or
 $plan.hostname -cne [Environment]::MachineName -or $plan.sessionId -ne ([Diagnostics.Process]::GetCurrentProcess().SessionId) -or
 $plan.protectedRoot -ine $root -or $plan.protectedTransactionRoot -ine $transaction -or
 $plan.userStagingRoot -ine $stage -or $plan.systemPowerShell.path -ine $system -or
 $plan.systemPowerShell.sha256 -cne (Sha $system) -or $plan.operatorScripts.arm.sha256 -cne (Sha $PSCommandPath) -or
 $plan.deviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or
 $plan.oldManifestSha256 -cnotmatch '^[a-f0-9]{64}$' -or $plan.preservationSnapshotSha256 -cnotmatch '^[a-f0-9]{64}$' -or
 $go.version -ne 1 -or $go.action -cne 'update-existing-native-broker-once' -or $go.nonce -cne $nonce -or
 $go.planSha256 -cne $PlanSha256 -or $go.expiresAt -le $now -or $go.recoveryUntil -le $go.expiresAt -or
 $go.recoveryUntil -gt ([long]$go.expiresAt+1800000) -or $go.maximumRecoveryAttempts -ne 3 -or
 $plan.nativeRecovery.version -ne 1 -or $plan.nativeRecovery.mode -cne 'same-consumed-pre-updater-transaction' -or
 $plan.nativeRecovery.maximumAttempts -ne 3 -or $plan.nativeRecovery.expiresAt -ne $go.recoveryUntil -or
 $plan.initiator.localId -cnotmatch '^[a-f0-9]{64}$' -or $plan.initiator.requestId -cnotmatch '^[a-f0-9-]{36}$'){
 Fail 'MAINTENANCE_COLD_PLAN_INVALID'
}
$manifestPath=Join-Path $root 'broker-manifest.json'
if((Sha $manifestPath) -cne $plan.oldManifestSha256){Fail 'MAINTENANCE_COLD_NATIVE_CHANGED'}
$manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($manifestPath,[Text.Encoding]::UTF8))
if($manifest.version -ne 2 -or $manifest.ownerSid -cne $ownerSid -or $manifest.adminDeviceId -cne $plan.deviceId -or
 $manifest.stateDirectory -ine $plan.stateDirectory -or $manifest.adminTicketVersion -ne 1 -or
 $manifest.processHostContractVersion -ne 2 -or $manifest.hashes.'windows-maintenance-broker.ps1' -cne $plan.coldLifetime.oldNative.brokerSha256 -or
 $manifest.processHostSha256 -cne $plan.coldLifetime.oldNative.processHostSha256){Fail 'MAINTENANCE_COLD_NATIVE_CHANGED'}
$readiness=Join-Path $root 'src\platform\windows-maintenance-readiness.ps1'
$ticket=Join-Path $root 'src\platform\windows-admin-ticket.ps1'
if((Sha $readiness) -cne $manifest.hashes.'windows-maintenance-readiness.ps1' -or
 (Sha $ticket) -cne $manifest.hashes.'windows-admin-ticket.ps1'){Fail 'MAINTENANCE_COLD_NATIVE_CHANGED'}
. $readiness;. $ticket
foreach($path in @($stage,$planPath,$goPath,$preservationPath,$zipPath,$root,$manifestPath,$readiness,$ticket)) {Assert-MaintenanceCanonicalPath $path}
foreach($path in @($root,$manifestPath,$readiness,$ticket)){if(-not (Test-AdministratorOwnedPath $path)){Fail 'MAINTENANCE_COLD_PATH_UNPROTECTED'}}
Assert-AdminControlActive $plan.stateDirectory
$controlSha=Sha (Join-Path $plan.stateDirectory 'full-control.json')
$privatePath=Join-Path $plan.stateDirectory 'PRIVATE_REMOTE.json'
$privateSha=if(Test-Path -LiteralPath $privatePath){Sha $privatePath}else{$null}
$preservation=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString((ReadExact $preservationPath 1048576 $plan.preservationSnapshotSha256)))
if($preservation.version -ne 1 -or $preservation.ownerSid -cne $ownerSid -or
 $preservation.deviceId -cne $plan.deviceId -or $preservation.oldManifestSha256 -cne $plan.oldManifestSha256 -or
 $preservation.fullControlSha256 -cne $controlSha -or $preservation.privateRemoteSha256 -cne $privateSha -or
 $preservation.packageSha256 -cne $plan.package.sha256 -or
 $preservation.enrollmentSha256 -cne (Sha (Join-Path $plan.stateDirectory 'maintenance-executor.json'))){
 Fail 'MAINTENANCE_COLD_PRESERVATION_CHANGED'
}
$service=New-Object -ComObject 'Schedule.Service';$service.Connect()
$enrolledTask=$service.GetFolder('\').GetTask('PersonalCommands-Maintenance-'+$ownerSid)
Assert-MaintenanceTaskDefinition -Definition $enrolledTask.Definition -ExpectedSid $ownerSid -InstallRoot $root
$taskXmlSha=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$enrolledTask.Xml))
if($taskXmlSha -cne $preservation.taskDefinitionSha256){Fail 'MAINTENANCE_COLD_PRESERVATION_CHANGED'}
if((Sha $zipPath) -cne $plan.package.sha256){Fail 'MAINTENANCE_COLD_PACKAGE_CHANGED'}

# The claimed request has no ticket by design. Reverify the local signed
# original and match its exact identity to the protected claimed request.
$localPath=Join-Path $plan.stateDirectory ('maintenance\'+$plan.initiator.localId+'\request.json')
$claimedPath=Join-Path $root ('runs\'+$plan.initiator.localId+'\request.json')
$local=Read-MaintenanceJson $localPath 131072;$claimed=Read-MaintenanceJson $claimedPath 131072
$verified=Assert-AdminTicket -Request $local -Manifest $manifest -Now $now
if($local.id -cne $plan.initiator.localId -or $claimed.id -cne $local.id -or
 $claimed.cloudRequestId -cne $plan.initiator.requestId -or $verified.claims.requestId -cne $plan.initiator.requestId -or
 $claimed.ticketSha256 -cne $verified.ticketSha256 -or $claimed.brokerPid -lt 2 -or
 $claimed.brokerStartTicks -cnotmatch '^[0-9]{17,19}$'){Fail 'MAINTENANCE_COLD_INITIATOR_INVALID'}

# Preserve exact process generations before the signed job exits. No PID alone
# and no calendar approximation can authorize the cold continuation.
$inner=Actor $PID;$hostActor=$null;$helper=$null;$broker=$null
try {
 $hostActor=Actor (Parent $inner.Id);$helper=Actor (Parent $hostActor.Id);$broker=Actor (Parent $helper.Id)
 $hostPath=Join-Path $root 'bin\windows\ProcessHost.exe'
 if($broker.Id -ne [int]$claimed.brokerPid -or $broker.StartTime.ToUniversalTime().Ticks.ToString() -cne [string]$claimed.brokerStartTicks -or
  $inner.MainModule.FileName -ine $system -or $helper.MainModule.FileName -ine $system -or
  $broker.MainModule.FileName -ine $system -or $hostActor.MainModule.FileName -ine $hostPath -or
  (Sha $hostPath) -cne $manifest.processHostSha256){Fail 'MAINTENANCE_COLD_ACTOR_CHANGED'}
 # ProcessHost deletes process.request.json before creating its child. Its
 # surviving exact command lines and parent chain bind the launched script.
 $expectedInner=(QuoteHostArgument ([string]$verified.args.executable))+' '+((@($verified.args.arguments)|ForEach-Object {QuoteHostArgument ([string]$_)}) -join ' ')
 $launchPath=Join-Path $root ('runs\'+$plan.initiator.localId+'\process.request.json')
 $hostTail=' --request-file "'+$launchPath+'"'
 $helperPath=Join-Path $root 'src\platform\windows-admin-exec.ps1'
 $requestHash=Sha $claimedPath
 $helperTail=' -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$helperPath+'" -TaskRoot "'+(Split-Path $claimedPath -Parent)+'" -RequestSha256 '+$requestHash
 if(-not (CommandLine $inner.Id).TrimEnd().Equals($expectedInner,[StringComparison]::OrdinalIgnoreCase) -or
  -not (CommandLine $hostActor.Id).TrimEnd().EndsWith($hostTail,[StringComparison]::OrdinalIgnoreCase) -or
  -not (CommandLine $helper.Id).TrimEnd().EndsWith($helperTail,[StringComparison]::OrdinalIgnoreCase)){
  Fail 'MAINTENANCE_COLD_ACTOR_CHANGED'
 }
 $context=[ordered]@{version=1;planSha256=$PlanSha256;goSha256=$GoSha256;nonce=$nonce;initiatorId=$plan.initiator.localId;
  ticketSha256=$verified.ticketSha256;claims=$verified.claims;innerPid=$inner.Id;innerStartTicks=$inner.StartTime.ToUniversalTime().Ticks.ToString();
  hostPid=$hostActor.Id;hostStartTicks=$hostActor.StartTime.ToUniversalTime().Ticks.ToString();helperPid=$helper.Id;
  helperStartTicks=$helper.StartTime.ToUniversalTime().Ticks.ToString();retiredBrokerPid=$broker.Id;
  retiredBrokerStartTicks=$broker.StartTime.ToUniversalTime().Ticks.ToString();controlSha256=$controlSha;privateSha256=$privateSha}
}finally{foreach($actor in @($broker,$helper,$hostActor,$inner)){if($null -ne $actor){$actor.Dispose()}}}

$handoffs=Join-Path $root 'operator-handoffs'
if(-not (Test-Path -LiteralPath $handoffs)){New-MaintenanceProtectedDirectory -Path $handoffs -ReaderSid $ownerSid}
if(-not (Test-AdministratorOwnedPath $handoffs) -or (Test-Path -LiteralPath $transaction)){Fail 'MAINTENANCE_COLD_TRANSACTION_EXISTS'}
New-MaintenanceProtectedDirectory -Path $transaction -ReaderSid $ownerSid
Write-MaintenanceProtectedBytes -Path (Join-Path $transaction 'plan.json') -Bytes (ReadExact $planPath 1048576 $PlanSha256) -ReaderSid $ownerSid
Write-MaintenanceProtectedBytes -Path (Join-Path $transaction 'native-go.json') -Bytes (ReadExact $goPath 16384 $GoSha256) -ReaderSid $ownerSid
Write-MaintenanceProtectedBytes -Path (Join-Path $transaction 'preservation.json') -Bytes (ReadExact $preservationPath 1048576 $plan.preservationSnapshotSha256) -ReaderSid $ownerSid

# The ZIP manifest is a closed inventory. Extract each file into protected,
# create-only storage; reject duplicates, traversal, extra entries and bombs.
Add-Type -AssemblyName System.IO.Compression
$rows=@($plan.package.files)
if($rows.Count -lt 15 -or $rows.Count -gt 40){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
$expected=@{};$previous='';$total=[long]0
foreach($row in $rows){
 $name=[string]$row.path
 if($name -cnotmatch '^payload/(?:src/platform|bin/windows|scripts)/[A-Za-z0-9._-]+$' -or
  [StringComparer]::Ordinal.Compare($previous,$name) -ge 0 -or $row.sha256 -cnotmatch '^[a-f0-9]{64}$' -or
  ($row.bytes -isnot [long] -and $row.bytes -isnot [int]) -or $row.bytes -lt 1 -or $row.bytes -gt 8388608 -or
  $expected.ContainsKey($name.ToLowerInvariant())){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
 $total+=[long]$row.bytes;if($total -gt 33554432){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
 $expected[$name.ToLowerInvariant()]=$row;$previous=$name
}
$zipStream=[IO.File]::Open($zipPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
try {
 $archive=[IO.Compression.ZipArchive]::new($zipStream,[IO.Compression.ZipArchiveMode]::Read,$false)
 try {
  if($archive.Entries.Count -ne $rows.Count){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
  foreach($entry in $archive.Entries){
   $name=[string]$entry.FullName;$key=$name.ToLowerInvariant()
   if(-not $expected.ContainsKey($key) -or $name -cne [string]$expected[$key].path -or
    $entry.Length -ne [long]$expected[$key].bytes){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
   $relative=$name.Replace('/',[IO.Path]::DirectorySeparatorChar)
   $destination=Join-Path $transaction $relative
   $directory=[IO.Path]::GetDirectoryName($destination)
   $missing=New-Object 'Collections.Generic.List[string]'
   while(-not (Test-Path -LiteralPath $directory)){$missing.Add($directory);$directory=[IO.Path]::GetDirectoryName($directory)}
   for($i=$missing.Count-1;$i -ge 0;$i--){New-MaintenanceProtectedDirectory -Path $missing[$i] -ReaderSid $ownerSid}
   Assert-MaintenanceCanonicalPath $directory
   $stream=$entry.Open();$memory=New-Object IO.MemoryStream
   try {
    $buffer=New-Object byte[] 65536
    while(($count=$stream.Read($buffer,0,$buffer.Length)) -gt 0){
     if($memory.Length+$count -gt [long]$expected[$key].bytes -or $memory.Length+$count -gt 8388608){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
     $memory.Write($buffer,0,$count)
    }
    if($memory.Length -ne [long]$expected[$key].bytes){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
    $bytes=$memory.ToArray()
   }
   finally{$memory.Dispose();$stream.Dispose()}
   if((Get-MaintenanceBytesHash $bytes) -cne $expected[$key].sha256){Fail 'MAINTENANCE_COLD_PACKAGE_CHANGED'}
   Write-MaintenanceProtectedBytes -Path $destination -Bytes $bytes -ReaderSid $ownerSid
   if((Sha $destination) -cne $expected[$key].sha256){Fail 'MAINTENANCE_COLD_PACKAGE_CHANGED'}
   [void]$expected.Remove($key)
  }
  if($expected.Count -ne 0){Fail 'MAINTENANCE_COLD_PACKAGE_INVALID'}
 }finally{$archive.Dispose()}
}finally{$zipStream.Dispose()}

$platform=Join-Path $transaction 'payload\src\platform'
$reader=Join-Path $platform 'windows-maintenance-lifetime.ps1'
$writer=Join-Path $platform 'windows-maintenance-cold-writer.ps1'
$scanner=Join-Path $platform 'windows-maintenance-cold-kernel.ps1'
$taskModule=Join-Path $platform 'windows-maintenance-cold-task.ps1'
$armSource=Join-Path $transaction 'payload\scripts\arm-native-upgrade.ps1'
$continuationSource=Join-Path $transaction 'payload\scripts\continue-native-upgrade.ps1'
foreach($pair in @(@($reader,$plan.coldLifetime.readerSha256),@($writer,$plan.coldLifetime.writerSha256),
 @($scanner,$plan.coldLifetime.scannerSha256),@($taskModule,$plan.operatorScripts.task.sha256),
 @($armSource,$plan.operatorScripts.arm.sha256),
 @($continuationSource,$plan.operatorScripts.continuation.sha256))){
 if((Sha ([string]$pair[0])) -cne [string]$pair[1]){Fail 'MAINTENANCE_COLD_PACKAGE_CHANGED'}
}
. $reader;. $writer;. $taskModule
Assert-MaintenanceColdInitiatorGrammar $verified.args $plan $PlanSha256 $GoSha256
$null=Assert-MaintenanceColdWriterNative $root $plan.coldLifetime.oldNative $plan.deviceId $ownerSid
if((Get-MaintenanceColdValueHash $preservation.oldNative) -cne (Get-MaintenanceColdValueHash $plan.coldLifetime.oldNative) -or
 $preservation.originalHistorySha256 -cne (Get-MaintenanceColdValueHash $plan.coldLifetime.originalHistory)){
 Fail 'MAINTENANCE_COLD_PRESERVATION_CHANGED'
}
$history=Get-MaintenanceColdOriginalProjection (Get-MaintenanceColdHistoryInventory $plan.stateDirectory $root $ownerSid) @() $plan.initiator.localId
if((Get-MaintenanceColdValueHash $history) -cne $preservation.originalHistorySha256){Fail 'MAINTENANCE_COLD_HISTORY_CHANGED'}
Assert-AdminControlActive $plan.stateDirectory
$laterPrivateSha=if(Test-Path -LiteralPath $privatePath){Sha $privatePath}else{$null}
if((Sha (Join-Path $plan.stateDirectory 'full-control.json')) -cne $controlSha -or
 $laterPrivateSha -cne $privateSha){Fail 'MAINTENANCE_COLD_CONTROL_CHANGED'}
$continuation=Join-Path $transaction 'continue-native-upgrade.ps1'
Write-MaintenanceProtectedBytes -Path $continuation -Bytes (Read-MaintenanceBytes $continuationSource 262144) -ReaderSid $ownerSid
if((Sha $continuation) -cne $plan.operatorScripts.continuation.sha256){Fail 'MAINTENANCE_COLD_PACKAGE_CHANGED'}
Write-MaintenanceProtectedJson -Path (Join-Path $transaction 'arm-prepared.json') -Value $context -ReaderSid $ownerSid
$taskName='PersonalCommands-ColdUpgrade-'+$nonce
$task=Register-MaintenanceColdTask -TaskName $taskName -OwnerSid $ownerSid -SystemPowerShell $system -ContinuationPath $continuation `
 -ContinuationSha256 $plan.operatorScripts.continuation.sha256 -PlanSha256 $PlanSha256 -GoSha256 $GoSha256 -TransactionRoot $transaction
$null=$task.Run($null)
[ordered]@{armed=$true;taskName=$taskName;nonce=$nonce;planSha256=$PlanSha256;goSha256=$GoSha256}|ConvertTo-Json -Compress
