param([Parameter(Mandatory=$true)][string]$InstallRoot)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
if(-not (Get-ProcessElevation $PID)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
Assert-MaintenanceCanonicalPath $InstallRoot
if(-not (Test-AdministratorOwnedPath $InstallRoot)){throw 'MAINTENANCE_INSTALLATION_UNPROTECTED'}
$manifest=Read-MaintenanceJson (Join-Path $InstallRoot 'broker-manifest.json')
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if($manifest.version -ne 2 -or $manifest.processHostContractVersion -ne 2 -or $manifest.ownerSid -cne $owner){throw 'MAINTENANCE_OWNER_MISMATCH'}
$state=[IO.Path]::GetFullPath($manifest.stateDirectory)
Assert-MaintenanceCanonicalPath $state
$queue=Join-Path $state 'maintenance'
$jobs=Join-Path $InstallRoot 'runs'
if(-not (Test-AdministratorOwnedPath $jobs)){throw 'MAINTENANCE_SPOOL_UNPROTECTED'}
$helper=Join-Path $PSScriptRoot 'windows-maintenance.ps1'
$adminHelper=Join-Path $PSScriptRoot 'windows-admin-exec.ps1'
$hostFile=Join-Path $InstallRoot 'bin\windows\ProcessHost.exe'
foreach($name in @('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1')){
 $file=Join-Path $PSScriptRoot $name
 if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'MAINTENANCE_SOURCE_CHANGED'}
}
if(-not (Test-AdministratorOwnedPath $hostFile) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
$adminVersion=$manifest.PSObject.Properties['adminTicketVersion'];$adminReady=($null -ne $adminVersion -and $adminVersion.Value -eq 1)
if($adminReady){
 foreach($name in @('windows-admin-ticket.ps1','windows-admin-exec.ps1')){
  $file=Join-Path $PSScriptRoot $name
  if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.$name){throw 'ADMIN_SOURCE_CHANGED'}
 }
 $nonceRoot=Join-Path $InstallRoot 'admin-nonces'
 if(-not (Test-AdministratorOwnedPath $nonceRoot)){throw 'ADMIN_NONCE_LEDGER_UNPROTECTED'}
 . (Join-Path $PSScriptRoot 'windows-admin-ticket.ps1')
}
. (Join-Path $PSScriptRoot 'windows-admin-operations.ps1')
$mutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$owner))
$held=$false;$child=$null;$activeJob=$null;$activeRequest=$null;$cursor=$null;$orphansReconciled=$false
function Publish-Heartbeat {
 $self=[Diagnostics.Process]::GetCurrentProcess()
 $status=[ordered]@{version=1;ownerSid=$owner;pid=$PID;startTicks=$self.StartTime.ToUniversalTime().Ticks.ToString();observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
 Write-MaintenanceProtectedJson -Path (Join-Path $InstallRoot 'status.json') -Value $status -ReaderSid $owner -Replace
}
function Publish-MissingReceipt {
 if($null -eq $activeJob){return}
 Publish-OrphanReceipt -Job $activeJob -Request $activeRequest
}
function Publish-OrphanReceipt([string]$Job,[object]$Request) {
 $resultPath=Join-Path $Job 'result.json'
 $prior=$null
 if(Test-Path -LiteralPath $resultPath){
  if(-not (Test-AdministratorOwnedPath $resultPath)){throw 'MAINTENANCE_RECEIPT_UNPROTECTED'}
  $prior=Read-MaintenanceJson $resultPath
  if($prior.state -in @('completed','failed','cancelled','unknown')){return}
  $original=Join-Path $Job 'orphan-before.json'
  if(-not (Test-Path -LiteralPath $original)){Write-MaintenanceProtectedBytes -Path $original -Bytes (Read-MaintenanceBytes $resultPath) -ReaderSid $owner}
 }
 if($Request.version -eq 2){
  $value=[ordered]@{version=2;id=$Request.id;cloudRequestId=$Request.cloudRequestId;fingerprint=$Request.cloudFingerprint;state='unknown';reasonCode='ADMIN_WORKER_EXIT_UNCONFIRMED';exitCode=$null;elevatedObserved=$true;stdoutSha256=$null;stderrSha256=$null;updatedAt=[DateTime]::UtcNow.ToString('o');completionScope='ADMIN_PROCESS_EXIT';requestedOutcomeVerified=$false;effectOutcome='unconfirmed'}
  Write-MaintenanceProtectedJson -Path $resultPath -Value $value -ReaderSid $owner -Replace
  return
 }
 $readback=@()
 if($Request.plan -eq 'signed_driver_install'){
  try{
   . (Join-Path $PSScriptRoot 'windows-signed-driver.ps1')
   foreach($hardwareId in @($Request.deviceHardwareId)){
    try{
     $device=Get-TargetDriverDevice -HardwareId $hardwareId
     $association=Get-DriverAssociation $device.PNPDeviceID
     $infName=if($null -eq $association){''}else{$association.infName}
     $readback+=,[ordered]@{hardwareId=$hardwareId;instanceId=$device.PNPDeviceID;problemCode=[int]$device.ConfigManagerErrorCode;infName=$infName;infSha256=(Get-InstalledInfHash $infName)}
    }catch{$readback+=,[ordered]@{hardwareId=$hardwareId;state='readback_unavailable'}}
   }
  }catch{$readback+=,[ordered]@{state='readback_unavailable'}}
 }
 $orphanSteps=@()
 if($null -ne $prior){$orphanSteps=@($prior.steps)}
 $value=[ordered]@{version=1;id=$Request.id;fingerprint=$Request.fingerprint;plan=$Request.plan;state='failed';reasonCode='MAINTENANCE_WORKER_EXIT_UNCONFIRMED';elevatedObserved=$true;steps=$orphanSteps;updatedAt=[DateTime]::UtcNow.ToString('o');effectOutcome='unconfirmed';orphanReadback=$readback;requestedOutcomeVerified=$false}
 Write-MaintenanceProtectedJson -Path $resultPath -Value $value -ReaderSid $owner -Replace
}
# BEGIN MAINTENANCE COLD GRAPH VALIDATOR
# Kept byte-identical in the protected broker and the public read-only observer.
# The broker never loads owner-writable public source.
function ConvertTo-MaintenanceColdCanonicalValue($Value) {
 if($null -eq $Value){return $null}
 if($Value -is [string] -or $Value -is [bool] -or $Value -is [int] -or $Value -is [long]){return $Value}
 if($Value -is [Collections.IDictionary]){
  $out=[ordered]@{};$keys=[string[]]@($Value.Keys);[Array]::Sort($keys,[StringComparer]::Ordinal)
  foreach($key in $keys){$out[$key]=ConvertTo-MaintenanceColdCanonicalValue $Value[$key]};return $out
 }
 if($Value -is [array] -or $Value -is [Collections.IList]){
  $out=New-Object Collections.ArrayList;foreach($entry in $Value){[void]$out.Add((ConvertTo-MaintenanceColdCanonicalValue $entry))};return ,$out.ToArray()
 }
 if($Value -is [pscustomobject]){
  $out=[ordered]@{};$keys=[string[]]@($Value.PSObject.Properties.Name);[Array]::Sort($keys,[StringComparer]::Ordinal)
  foreach($key in $keys){$out[$key]=ConvertTo-MaintenanceColdCanonicalValue $Value.$key};return $out
 }
 throw 'MAINTENANCE_COLD_VALUE_INVALID'
}
function ConvertTo-MaintenanceColdJsonBytes($Value) {
 $normalized=ConvertTo-MaintenanceColdCanonicalValue $Value
 return ,[Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $normalized -Depth 64 -Compress))
}
function Get-MaintenanceColdValueHash($Value){return Get-MaintenanceBytesHash (ConvertTo-MaintenanceColdJsonBytes $Value)}
function Test-MaintenanceColdExact($Value,[string[]]$Keys){
 if($null -eq $Value -or $Value -isnot [pscustomobject]){return $false}
 $names=@($Value.PSObject.Properties.Name);return $names.Count -eq $Keys.Count -and @($names|Where-Object {$_ -cnotin $Keys}).Count -eq 0
}
function Get-MaintenanceColdSources {
 # Replaced only after the independently reviewed fixed writer/scanner freeze.
 return @{writer='664af0c652620b00355a1c0dc48c91257dae14b116078d09558a46fe885019e8';scanner='9eae023e56b9ebcebb72875f3a95ed1772435b400f51509b13f7fcb80b537d4a'}
}
function Test-MaintenanceColdSupportedSources([string]$Writer,[string]$Scanner) {
 $current=Get-MaintenanceColdSources
 return ($Writer -ceq $current.writer -and $Scanner -ceq $current.scanner -and $Writer -cne ('0'*64) -and $Scanner -cne ('0'*64)) -or
  ($Writer -ceq 'ea2ee30bebb25cc9d1d8ae0c91c1f71f57b2ee607aa1fa3bbf3dda7f4da21c76' -and $Scanner -ceq '9eae023e56b9ebcebb72875f3a95ed1772435b400f51509b13f7fcb80b537d4a') -or
  ($Writer -ceq '91fa86252570dd4523456b07eeff0a3ce4618db761aadada1831d012e42ce8a3' -and $Scanner -ceq '38194682322f0a5424ff8c8ae3204728b8521078849924a57088b6051159695e')
}
function Get-MaintenanceColdNativeIdentity {
 $ownerSid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 return @{ownerSid=$ownerSid;protectedRoot=(Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$ownerSid))}
}
function Read-MaintenanceColdProtected([string]$Path,[int]$Maximum=1048576,[switch]$Raw){
 Assert-MaintenanceCanonicalPath $Path
 if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
 $native=Get-MaintenanceColdNativeIdentity;$protectedBase=[IO.Path]::GetFullPath($native.protectedRoot).TrimEnd('\')
 if(-not [IO.Path]::GetFullPath($Path).StartsWith($protectedBase+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_COLD_PATH_INVALID'}
 $parent=[IO.Directory]::GetParent([IO.Path]::GetFullPath($Path))
 while($null -ne $parent -and $parent.FullName.Length -ge $protectedBase.Length){if(-not (Test-AdministratorOwnedPath $parent.FullName)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'};$parent=$parent.Parent}
 $before=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($before.PSIsContainer -or $before.Length -gt $Maximum){throw 'MAINTENANCE_COLD_FILE_INVALID'}
 $bytes=Read-MaintenanceBytes $Path $Maximum;$hash=Get-MaintenanceBytesHash $bytes
 $after=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($before.Length -ne $after.Length -or $before.CreationTimeUtc.Ticks -ne $after.CreationTimeUtc.Ticks -or $before.LastWriteTimeUtc.Ticks -ne $after.LastWriteTimeUtc.Ticks -or (Get-MaintenanceBytesHash (Read-MaintenanceBytes $Path $Maximum)) -cne $hash){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}
 $value=$null;if(-not $Raw){$value=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))}
 return @{value=$value;sha256=$hash}
}
function Test-MaintenanceColdRelative([string]$Path){
 return $Path.Length -gt 0 -and $Path.Length -le 1024 -and $Path -cmatch '^[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)*$' -and @($Path.Split('/')|Where-Object {$_ -in @('.','..')}).Count -eq 0
}
function Assert-MaintenanceColdFileRows($Rows){
 if($Rows -isnot [array] -or $Rows.Count -gt 10000){throw 'MAINTENANCE_COLD_FILE_ROWS_INVALID'}
 $prior='';foreach($row in $Rows){
  if(-not (Test-MaintenanceColdExact $row @('path','sha256','bytes','creationTicks','lastWriteTicks')) -or -not (Test-MaintenanceColdRelative ([string]$row.path)) -or [string]$row.sha256 -cnotmatch '^[a-f0-9]{64}$' -or ($row.bytes -isnot [int] -and $row.bytes -isnot [long]) -or $row.bytes -lt 0 -or [string]$row.creationTicks -cnotmatch '^[1-9][0-9]{16,18}$' -or [string]$row.lastWriteTicks -cnotmatch '^[1-9][0-9]{16,18}$' -or [StringComparer]::Ordinal.Compare($prior,[string]$row.path) -ge 0){throw 'MAINTENANCE_COLD_FILE_ROWS_INVALID'}
  $prior=[string]$row.path
 }
}
function Assert-MaintenanceColdCurrentFile([string]$Root,$Row,[bool]$Protected){
 $file=Join-Path $Root ([string]$Row.path).Replace('/',[IO.Path]::DirectorySeparatorChar)
 Assert-MaintenanceCanonicalPath $file
 if($Protected -and -not (Test-AdministratorOwnedPath $file)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
 $before=Get-Item -LiteralPath $file -Force -ErrorAction Stop
 if($before.PSIsContainer -or $before.Length -ne $Row.bytes -or (Get-MaintenanceBytesHash (Read-MaintenanceBytes $file 33554432)) -cne $Row.sha256){throw 'MAINTENANCE_COLD_IDENTITY_CHANGED'}
 $after=Get-Item -LiteralPath $file -Force -ErrorAction Stop
 if($before.Length -ne $after.Length -or $before.CreationTimeUtc.Ticks -ne $after.CreationTimeUtc.Ticks -or $before.LastWriteTimeUtc.Ticks -ne $after.LastWriteTimeUtc.Ticks){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}
}
function Assert-MaintenanceColdNative($Native){
 $names=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
 if(-not (Test-MaintenanceColdExact $Native @('brokerSha256','processHostSha256','payloadHashes')) -or [string]$Native.brokerSha256 -cnotmatch '^[a-f0-9]{64}$' -or [string]$Native.processHostSha256 -cnotmatch '^[a-f0-9]{64}$' -or -not (Test-MaintenanceColdExact $Native.payloadHashes $names)){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
 foreach($name in $names){if([string]$Native.payloadHashes.$name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}}
 if($Native.payloadHashes.'windows-maintenance-broker.ps1' -cne $Native.brokerSha256){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
}
function Assert-MaintenanceColdContext([string]$State,[string]$Storage,[string]$Owner,$Body){
 $nativeIdentity=Get-MaintenanceColdNativeIdentity;$nativeOwner=$nativeIdentity.ownerSid;$expected=$nativeIdentity.protectedRoot
 if($Owner -cne $nativeOwner -or $State -ine [IO.Path]::GetFullPath($State) -or $Storage -ine [IO.Path]::GetFullPath($Storage) -or $Storage -ine $expected -or $Body.ownerSid -cne $Owner -or $Body.stateDirectory -ine [IO.Path]::GetFullPath($State) -or $Body.protectedRoot -ine [IO.Path]::GetFullPath($Storage)){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
 foreach($p in @($State,(Split-Path $Storage -Parent),$Storage,(Join-Path $Storage 'runs'),(Join-Path $Storage 'lifetimes'))){Assert-MaintenanceCanonicalPath $p;if($p -ine $State -and -not (Test-AdministratorOwnedPath $p)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}}
 $manifest=(Read-MaintenanceColdProtected (Join-Path $Storage 'broker-manifest.json') 32768).value
 $required=@('version','ownerSid','stateDirectory','hashes','processHostSha256','processHostContractVersion','processHostWorkingDirectory','createdAt','adminTicketVersion','adminDeviceId','adminPublicKey')
 $optional=@('updatedAt','previousManifestSha256')
 if($manifest -isnot [pscustomobject]){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
 $present=@($manifest.PSObject.Properties.Name)
 if(@($required|Where-Object {$_ -cnotin $present}).Count -ne 0 -or @($present|Where-Object {$_ -cnotin ($required+$optional)}).Count -ne 0){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
 if($manifest.version -ne 2 -or $manifest.ownerSid -cne $Owner -or $manifest.stateDirectory -ine [IO.Path]::GetFullPath($State) -or $manifest.processHostContractVersion -ne 2 -or $manifest.processHostWorkingDirectory -isnot [bool] -or $manifest.processHostWorkingDirectory -ne $true -or $manifest.adminTicketVersion -ne 1 -or $manifest.adminDeviceId -cne $Body.deviceId -or (Get-MaintenanceColdValueHash $manifest.adminPublicKey) -cne $Body.adminPublicKeySha256){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
 if(-not (Test-MaintenanceColdExact $manifest.adminPublicKey @('kty','alg','n','e')) -or $manifest.adminPublicKey.kty -cne 'RSA' -or $manifest.adminPublicKey.alg -cne 'RS256' -or [string]$manifest.adminPublicKey.n -cnotmatch '^[A-Za-z0-9_-]{512,4096}$' -or [string]$manifest.adminPublicKey.e -cnotmatch '^[A-Za-z0-9_-]{4,16}$'){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
 $dates=@($manifest.createdAt)
 if(('updatedAt' -cin $present) -ne ('previousManifestSha256' -cin $present)){throw 'MAINTENANCE_COLD_NATIVE_INVALID'}
 if('updatedAt' -cin $present){if([string]$manifest.previousManifestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_NATIVE_INVALID'};$dates+=,$manifest.updatedAt}
 foreach($date in $dates){if($date -isnot [string] -or $date.Length -gt 40){throw 'MAINTENANCE_COLD_NATIVE_INVALID'};try{$null=[DateTimeOffset]::Parse($date,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_COLD_NATIVE_INVALID'}}
 # oldNative/targetNative remain immutable audit evidence of publication.
 # A later administrator-owned patch does not revive an ended actor lifetime.
 # Validate the CURRENT same-owner/device/key contract and every current file
 # independently; unknown protocols or malformed/current tampered data defer.
 foreach($candidate in @($Body.oldNative,$Body.targetNative)){Assert-MaintenanceColdNative $candidate}
 $contract=[pscustomobject]@{brokerSha256=$manifest.hashes.'windows-maintenance-broker.ps1';processHostSha256=$manifest.processHostSha256;payloadHashes=$manifest.hashes}
 Assert-MaintenanceColdNative $contract
 foreach($name in @($contract.payloadHashes.PSObject.Properties.Name)){
  $file=Join-Path $Storage ('src\platform\'+$name)
  if((Read-MaintenanceColdProtected $file 262144 -Raw).sha256 -cne $contract.payloadHashes.$name){throw 'MAINTENANCE_COLD_NATIVE_CHANGED'}
 }
 $processHostFile=Join-Path $Storage 'bin\windows\ProcessHost.exe'
 if((Read-MaintenanceColdProtected $processHostFile 8388608 -Raw).sha256 -cne $contract.processHostSha256){throw 'MAINTENANCE_COLD_NATIVE_CHANGED'}
}
function Assert-MaintenanceColdLocalRequest($Request,[string]$Id,[string]$DeviceId){
 $common=@('version','id','ownerHash','createdAt','deadline','parentPid','parentStartTicks','executorBasis','leaseRequired','helperSha256','stopPaths')
 $allowed=if($Request.version -eq 2){$common+@('tool','cloudRequestId','cloudFingerprint','deviceId','principal','adminTicket','adminArgsCanonical','dispatchDeadline')}elseif($Request.version -eq 1){$common+@('plan','networkAllowed','adminOperationsSha256','fingerprint','expectedHostname','portableLibrarySha256','driverLibrarySha256','driverUpdateSha256','upgradeLibrarySha256','processHostSha256','driverZipPath','driverZipSha256','driverInfPath','deviceHardwareId','adminOperationJson')}else{throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
 if($Request -isnot [pscustomobject] -or @($Request.PSObject.Properties|Where-Object {$_.Name -cnotin $allowed}).Count -ne 0 -or $Request.id -cne $Id -or [string]$Request.ownerHash -cnotmatch '^[a-f0-9]{64}$' -or [string]$Request.helperSha256 -cnotmatch '^[a-f0-9]{64}$' -or $Request.executorBasis -cne 'existing_enrolled_executor' -or $Request.leaseRequired -isnot [bool] -or $Request.leaseRequired -ne $true -or ($Request.deadline -isnot [int] -and $Request.deadline -isnot [long]) -or $Request.deadline -le 0 -or ($Request.parentPid -isnot [int] -and $Request.parentPid -isnot [long]) -or $Request.parentPid -lt 2 -or [string]$Request.parentStartTicks -cnotmatch '^[1-9][0-9]{16,18}$' -or $Request.stopPaths -isnot [array] -or $Request.stopPaths.Count -gt 16 -or $Request.createdAt -isnot [string] -or $Request.createdAt.Length -gt 40){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
 try{$null=[DateTimeOffset]::Parse($Request.createdAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
 foreach($path in $Request.stopPaths){if($path -isnot [string] -or $path.Length -gt 1024 -or -not [IO.Path]::IsPathRooted($path)){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}}
 if($Request.version -eq 2){
  if($Request.tool -cne 'system.admin.exec' -or [string]$Request.cloudRequestId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $Request.deviceId -cne $DeviceId -or [string]$Request.cloudFingerprint -cnotmatch '^[a-f0-9]{64}$' -or [string]$Request.principal -cnotmatch '^[a-f0-9]{64}$' -or [string]$Request.adminTicket -cnotmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or $Request.adminArgsCanonical -isnot [string] -or $Request.adminArgsCanonical.Length -gt 65536 -or ($Request.dispatchDeadline -isnot [int] -and $Request.dispatchDeadline -isnot [long]) -or $Request.dispatchDeadline -le 0 -or $Request.dispatchDeadline -gt $Request.deadline){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
 }elseif($Request.plan -cnotin @('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset','signed_driver_install','upgrade_diagnostics','admin_operation') -or [string]$Request.fingerprint -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_REQUEST_UNSUPPORTED'}
}
function Assert-MaintenanceColdMemberIdentity([string]$State,[string]$Storage,$Member,[string]$DeviceId){
 $id=[string]$Member.id;$job=Join-Path $Storage ('runs\'+$id);$localRoot=Join-Path $State ('maintenance\'+$id)
 $localRow=@($Member.queueFiles|Where-Object {$_.path -ceq 'request.json'})[0]
 Assert-MaintenanceColdCurrentFile $localRoot $localRow $false
 $localRequest=Read-MaintenanceJson (Join-Path $localRoot 'request.json') 131072
 Assert-MaintenanceColdLocalRequest $localRequest $id $DeviceId
 if($Member.mode -ceq 'fenced_unclaimed'){
  $frozenOrphan=@($Member.protectedFiles|Where-Object {$_.path -ceq 'orphan-claim.json'})
  if($Member.protectedFiles.Count -gt 1 -or ($Member.protectedFiles.Count -eq 1 -and $frozenOrphan.Count -ne 1)){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
  if($frozenOrphan.Count -eq 1){Assert-MaintenanceColdCurrentFile $job $frozenOrphan[0] $true}
  if(Test-Path -LiteralPath (Join-Path $job 'request.json')){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
  if(Test-Path -LiteralPath (Join-Path $job 'result.json')){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
  foreach($item in @(Get-ChildItem -LiteralPath $job -Force -ErrorAction Stop)){
   if($item.PSIsContainer -or $item.Name -cnotin @('lifetime.json','orphan-claim.json')){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
   if($item.Name -ceq 'orphan-claim.json'){
    $orphan=(Read-MaintenanceColdProtected $item.FullName 8192).value
    if(-not (Test-MaintenanceColdExact $orphan @('version','id','state','reasonCode','effectOutcome','observedAt')) -or $orphan.version -ne 1 -or $orphan.id -cne $id -or $orphan.state -cne 'reconciliation_required' -or $orphan.reasonCode -cne 'MAINTENANCE_BROKER_CLAIM_INCOMPLETE' -or $orphan.effectOutcome -cne 'unconfirmed' -or $orphan.observedAt -isnot [string] -or $orphan.observedAt.Length -gt 40){throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
    try{$null=[DateTimeOffset]::Parse($orphan.observedAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_COLD_UNCLAIMED_CHANGED'}
   }
  }
 }else{
  foreach($name in @('request.json','result.json')){Assert-MaintenanceColdCurrentFile $job (@($Member.protectedFiles|Where-Object {$_.path -ceq $name})[0]) $true}
  $result=(Read-MaintenanceColdProtected (Join-Path $job 'result.json') 32768).value
  if($result.id -cne $id -or $result.state -cne $Member.originalState){throw 'MAINTENANCE_COLD_IDENTITY_CHANGED'}
 }
}
function Reset-MaintenanceColdReadCache {$script:maintenanceColdReadCache=@{}}
function Assert-MaintenanceColdReadCacheUnchanged {
 $v=Get-Variable -Name maintenanceColdReadCache -Scope Script -ErrorAction SilentlyContinue
 if($null -eq $v){return};$prior=@($v.Value.Values);Reset-MaintenanceColdReadCache
 foreach($entry in $prior){$now=Read-MaintenanceColdGraph $entry.state $entry.storage $entry.owner $entry.id;if($now.bodySha256 -cne $entry.graph.bodySha256 -or $now.sealSha256 -cne $entry.graph.sealSha256){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}}
 Reset-MaintenanceColdReadCache
}
function Read-MaintenanceColdGraph([string]$State,[string]$Storage,[string]$Owner,[string]$Id){
 if($Id -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_REF_INVALID'}
 $job=Join-Path $Storage ('runs\'+$Id);$reference=Read-MaintenanceColdProtected (Join-Path $job 'lifetime.json') 8192;$ref=$reference.value
 if((Get-MaintenanceColdValueHash $ref) -cne $reference.sha256){throw 'MAINTENANCE_COLD_REF_INVALID'}
 if(-not (Test-MaintenanceColdExact $ref @('version','kind','batchId','batchBodySha256','id','mode','memberSha256')) -or $ref.version -ne 1 -or $ref.kind -cne 'maintenance-cold-lifetime-ref-v1' -or $ref.id -cne $Id -or $ref.mode -cnotin @('claimed_terminal','fenced_unclaimed') -or [string]$ref.batchId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or [string]$ref.batchBodySha256 -cnotmatch '^[a-f0-9]{64}$' -or [string]$ref.memberSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_REF_INVALID'}
 $batchRoot=Join-Path $Storage ('lifetimes\'+$ref.batchId);$bodyFile=Read-MaintenanceColdProtected (Join-Path $batchRoot 'body.json');$body=$bodyFile.value
 if((Get-MaintenanceColdValueHash $body) -cne $bodyFile.sha256){throw 'MAINTENANCE_COLD_BODY_INVALID'}
 $cacheVariable=Get-Variable -Name maintenanceColdReadCache -Scope Script -ErrorAction SilentlyContinue
 if($null -eq $cacheVariable){Reset-MaintenanceColdReadCache}
 $cacheKey=$Storage.ToUpperInvariant()+[char]0+$Owner+[char]0+$ref.batchId
 if($script:maintenanceColdReadCache.ContainsKey($cacheKey)){
  $cached=$script:maintenanceColdReadCache[$cacheKey].graph
  if($cached.bodySha256 -cne $bodyFile.sha256){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}
  $cachedMember=@($cached.body.members|Where-Object {$_.id -ceq $Id})
  $cachedReference=@($cached.seal.memberReferences|Where-Object {$_.id -ceq $Id})
  if($cachedMember.Count -ne 1 -or $cachedReference.Count -ne 1 -or $reference.sha256 -cne $cachedReference[0].sha256){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}
  Assert-MaintenanceColdMemberIdentity $State $Storage $cachedMember[0] $cached.body.deviceId
  return @{body=$cached.body;member=$cachedMember[0];bodySha256=$cached.bodySha256;sealSha256=$cached.sealSha256;referenceSha256=$reference.sha256}
 }
 if($bodyFile.sha256 -cne $ref.batchBodySha256 -or -not (Test-MaintenanceColdExact $body @('version','kind','batchId','ownerSid','deviceId','adminPublicKeySha256','stateDirectory','protectedRoot','writerSha256','scannerSha256','oldNative','targetNative','initiator','preKernelSha256','historySha256','members')) -or $body.version -ne 1 -or $body.kind -cne 'maintenance-cold-lifetime-body-v1' -or $body.batchId -cne $ref.batchId -or $body.members -isnot [array] -or $body.members.Count -gt 256 -or [string]$body.deviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){throw 'MAINTENANCE_COLD_BODY_INVALID'}
 $sources=Get-MaintenanceColdSources
 if($sources.writer -ceq ('0'*64) -or $sources.scanner -ceq ('0'*64)){throw 'MAINTENANCE_COLD_PROTOCOL_UNSUPPORTED'}
 foreach($name in @('adminPublicKeySha256','writerSha256','scannerSha256','preKernelSha256','historySha256')){if([string]$body.$name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_BODY_INVALID'}}
 if(-not (Test-MaintenanceColdSupportedSources $body.writerSha256 $body.scannerSha256) -or $body.oldNative.brokerSha256 -cne 'f7ee48ec52b9a59b8efddbb82efdd77a2b9219ad3416a9ea4c5721d110b786e8'){throw 'MAINTENANCE_COLD_PROTOCOL_UNSUPPORTED'}
 if(-not (Test-MaintenanceColdExact $body.initiator @('id','requestSha256','resultSha256','contextSha256'))){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}
 foreach($name in @('id','requestSha256','resultSha256','contextSha256')){if([string]$body.initiator.$name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_INITIATOR_INVALID'}}
 Assert-MaintenanceColdContext $State $Storage $Owner $body
 $initiatorRoot=Join-Path $Storage ('runs\'+$body.initiator.id)
 $initiatorQueue=Join-Path $State ('maintenance\'+$body.initiator.id)
 if((Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $initiatorQueue 'request.json') 131072)) -cne $body.initiator.requestSha256){throw 'MAINTENANCE_COLD_INITIATOR_CHANGED'}
 $initiatorRequest=(Read-MaintenanceColdProtected (Join-Path $initiatorRoot 'request.json') 131072).value
 $initiatorResult=Read-MaintenanceColdProtected (Join-Path $initiatorRoot 'result.json') 32768
 if($initiatorResult.sha256 -cne $body.initiator.resultSha256 -or $initiatorRequest.version -ne 2 -or $initiatorRequest.id -cne $body.initiator.id -or $initiatorRequest.tool -cne 'system.admin.exec' -or $initiatorRequest.resultOwnerSid -cne $Owner -or $initiatorRequest.authorityRoot -ine $initiatorQueue -or $initiatorResult.value.version -ne 2 -or $initiatorResult.value.id -cne $body.initiator.id -or $initiatorResult.value.state -cne 'completed' -or $initiatorResult.value.fingerprint -cne $initiatorRequest.cloudFingerprint -or $initiatorResult.value.cloudRequestId -cne $initiatorRequest.cloudRequestId -or $initiatorResult.value.elevatedObserved -ne $true -or $initiatorResult.value.payloadBytesVerified -ne $true -or $initiatorResult.value.exitCode -notin @(0,3010)){throw 'MAINTENANCE_COLD_INITIATOR_CHANGED'}
 $sealFile=Read-MaintenanceColdProtected (Join-Path $batchRoot 'committed.json');$seal=$sealFile.value
 if((Get-MaintenanceColdValueHash $seal) -cne $sealFile.sha256){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
 if(-not (Test-MaintenanceColdExact $seal @('version','kind','batchId','state','bodySha256','memberReferences','postKernelSha256','postHistorySha256','writerSha256')) -or $seal.version -ne 1 -or $seal.kind -cne 'maintenance-cold-lifetime-seal-v1' -or $seal.batchId -cne $body.batchId -or $seal.state -cne 'COMMITTED' -or $seal.bodySha256 -cne $bodyFile.sha256 -or $seal.writerSha256 -cne $body.writerSha256 -or $seal.postHistorySha256 -cne $body.historySha256 -or [string]$seal.postKernelSha256 -cnotmatch '^[a-f0-9]{64}$' -or $seal.memberReferences -isnot [array] -or $seal.memberReferences.Count -ne $body.members.Count){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
 $member=$null;$prior='';$index=0
 foreach($entry in $body.members){
  if(-not (Test-MaintenanceColdExact $entry @('id','mode','originalState','queueFiles','protectedFiles')) -or [string]$entry.id -cnotmatch '^[a-f0-9]{64}$' -or [StringComparer]::Ordinal.Compare($prior,[string]$entry.id) -ge 0 -or $entry.mode -cnotin @('claimed_terminal','fenced_unclaimed') -or ($entry.mode -ceq 'claimed_terminal' -and $entry.originalState -cnotin @('failed','cancelled','unknown')) -or ($entry.mode -ceq 'fenced_unclaimed' -and $entry.originalState -cne 'absent')){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  Assert-MaintenanceColdFileRows $entry.queueFiles;Assert-MaintenanceColdFileRows $entry.protectedFiles
  foreach($name in @('request.json','dispatch.json','lease.json')){if(@($entry.queueFiles|Where-Object {$_.path -ceq $name}).Count -ne 1){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}}
  if($entry.mode -ceq 'claimed_terminal'){foreach($name in @('request.json','result.json')){if(@($entry.protectedFiles|Where-Object {$_.path -ceq $name}).Count -ne 1){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}}}elseif($entry.protectedFiles.Count -gt 1 -or ($entry.protectedFiles.Count -eq 1 -and $entry.protectedFiles[0].path -cne 'orphan-claim.json')){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
  $sealed=$seal.memberReferences[$index]
  if(-not (Test-MaintenanceColdExact $sealed @('id','sha256')) -or $sealed.id -cne $entry.id -or [string]$sealed.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
  $otherFile=Read-MaintenanceColdProtected (Join-Path $Storage ('runs\'+$entry.id+'\lifetime.json')) 8192;$other=$otherFile.value
  if((Get-MaintenanceColdValueHash $other) -cne $otherFile.sha256){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
  if($otherFile.sha256 -cne $sealed.sha256 -or -not (Test-MaintenanceColdExact $other @('version','kind','batchId','batchBodySha256','id','mode','memberSha256')) -or $other.version -ne 1 -or $other.kind -cne $ref.kind -or $other.batchId -cne $body.batchId -or $other.batchBodySha256 -cne $bodyFile.sha256 -or $other.id -cne $entry.id -or $other.mode -cne $entry.mode -or $other.memberSha256 -cne (Get-MaintenanceColdValueHash $entry)){throw 'MAINTENANCE_COLD_BATCH_INCOMPLETE'}
  if($entry.id -ceq $Id){$member=$entry}
  Assert-MaintenanceColdMemberIdentity $State $Storage $entry $body.deviceId
  $prior=[string]$entry.id;$index++
 }
 if($null -eq $member -or $ref.memberSha256 -cne (Get-MaintenanceColdValueHash $member)){throw 'MAINTENANCE_COLD_MEMBER_INVALID'}
 $graph=@{body=$body;seal=$seal;member=$member;bodySha256=$bodyFile.sha256;sealSha256=$sealFile.sha256;referenceSha256=$reference.sha256}
 $script:maintenanceColdReadCache[$cacheKey]=@{state=$State;storage=$Storage;owner=$Owner;id=$Id;graph=$graph}
 return $graph
}
function Test-VerifiedUnclaimedLifetimeFence([string]$State,[string]$Storage,[string]$Owner,[string]$Id){
 Reset-MaintenanceColdReadCache
 try{$graph=Read-MaintenanceColdGraph $State $Storage $Owner $Id;Assert-MaintenanceColdReadCacheUnchanged;return $graph.member.mode -ceq 'fenced_unclaimed'}catch{return $false}finally{Reset-MaintenanceColdReadCache}
}
# END MAINTENANCE COLD GRAPH VALIDATOR
function Reconcile-OrphanJobs {
 foreach($job in @(Get-ChildItem -LiteralPath $jobs -Directory -Force)){
  if($job.Name -notmatch '^[a-f0-9]{64}$' -or -not (Test-AdministratorOwnedPath $job.FullName)){continue}
  $requestPath=Join-Path $job.FullName 'request.json'
  if(-not (Test-Path -LiteralPath $requestPath)){
   if(Test-VerifiedUnclaimedLifetimeFence $state $InstallRoot $owner $job.Name){continue}
   $claim=Join-Path $job.FullName 'orphan-claim.json'
   if(-not (Test-Path -LiteralPath $claim)){Write-MaintenanceProtectedJson -Path $claim -Value ([ordered]@{version=1;id=$job.Name;state='reconciliation_required';reasonCode='MAINTENANCE_BROKER_CLAIM_INCOMPLETE';effectOutcome='unconfirmed';observedAt=[DateTime]::UtcNow.ToString('o')}) -ReaderSid $owner}
   continue
  }
  if(-not (Test-AdministratorOwnedPath $requestPath)){continue}
  try{$orphan=Read-MaintenanceJson $requestPath;if($orphan.id -cne $job.Name){continue};Publish-OrphanReceipt -Job $job.FullName -Request $orphan}catch{}
 }
}
function Test-PendingProtectedUpdate {
 $updates=Join-Path $InstallRoot 'updates'
 if(-not (Test-Path -LiteralPath $updates)){return $false}
 if(-not (Test-AdministratorOwnedPath $updates)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
 foreach($transaction in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
  if(-not (Test-AdministratorOwnedPath $transaction.FullName)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
  $journal=Join-Path $transaction.FullName 'journal.json'
  if(-not (Test-Path -LiteralPath $journal)){continue}
  if(-not (Test-AdministratorOwnedPath $journal)){throw 'MAINTENANCE_UPDATE_JOURNAL_UNPROTECTED'}
  $record=Read-MaintenanceJson $journal 16384
  if($record.version -ne 1 -or $record.ownerSid -cne $owner -or $record.installRoot -ine $InstallRoot -or $record.state -notin @('pending','committed','recovered')){throw 'MAINTENANCE_UPDATE_JOURNAL_INVALID'}
  if($record.state -eq 'pending'){return $true}
 }
 return $false
}
function Test-UnresolvedDriverEffect {
 foreach($job in @(Get-ChildItem -LiteralPath $jobs -Directory -Force)){
  if($job.Name -notmatch '^[a-f0-9]{64}$' -or -not (Test-AdministratorOwnedPath $job.FullName)){return $true}
  $requestPath=Join-Path $job.FullName 'request.json'
  if(-not (Test-Path -LiteralPath $requestPath)){if(Test-VerifiedUnclaimedLifetimeFence $state $InstallRoot $owner $job.Name){continue};return $true}
  if(-not (Test-AdministratorOwnedPath $requestPath)){return $true}
  try{$historical=Read-MaintenanceJson $requestPath}catch{return $true}
  if($historical.plan -notin @('signed_driver_install','admin_operation')){continue}
  $resultPath=Join-Path $job.FullName 'result.json'
  if(-not (Test-Path -LiteralPath $resultPath) -or -not (Test-AdministratorOwnedPath $resultPath)){return $true}
  try{$result=Read-MaintenanceJson $resultPath}catch{return $true}
  if($result.state -notin @('completed','failed','cancelled') -or $result.effectOutcome -eq 'unconfirmed' -or @($result.steps).Count -gt 0 -and $result.state -ne 'completed'){return $true}
 }
 return $false
}
function Try-ReconcileOrphans {
 $effectMutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
 $effectHeld=$false
 try{
  try{$effectHeld=$effectMutex.WaitOne(1000)}catch [Threading.AbandonedMutexException]{$effectHeld=$true}
  if(-not $effectHeld){return $false}
  Reconcile-OrphanJobs
  return $true
 }finally{if($effectHeld){$effectMutex.ReleaseMutex()};$effectMutex.Dispose()}
}
try {
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(-not $held){exit 0}
 while($true) {
  Publish-Heartbeat
  if($null -ne $child){
   $child.Refresh()
   if(-not $child.HasExited){
    if($activeRequest.version -eq 2 -or $activeRequest.plan -eq 'admin_operation'){
     $why=Get-AdminSupervisionStopReason $activeRequest (Join-Path $state ('maintenance\'+$activeRequest.id)) $state
     if(-not $why -and $activeRequest.version -eq 2){try{Assert-AdminControlActive $state}catch{$why='OWNER_CONTROL_STOPPED'}}
     if($why){
      # Retain the owned process handle; never terminate by name or a reused PID.
      Write-MaintenanceProtectedJson -Path (Join-Path $activeJob 'broker-stop.json') -Value ([ordered]@{version=1;id=$activeRequest.id;reasonCode=$why;at=[DateTime]::UtcNow.ToString('o');effectOutcome='unconfirmed'}) -ReaderSid $owner
      $child.Kill();if(-not $child.WaitForExit(5000)){throw 'MAINTENANCE_ADMIN_WORKER_STOP_UNCONFIRMED'}
     }
    }
    $child.Refresh();if(-not $child.HasExited){Start-Sleep -Milliseconds 500;continue}
   }
   $child.Dispose();$child=$null;Publish-MissingReceipt;$activeJob=$null;$activeRequest=$null
  }
  # The updater keeps this administrator-owned journal pending until the new
  # broker has passed readiness. Do not dispatch a queued effect while its
  # source is still subject to rollback.
  if(Test-PendingProtectedUpdate){Start-Sleep -Milliseconds 500;continue}
  if(-not $orphansReconciled){
   # During a broker update the updater holds the effect mutex through its
   # readiness check. Publish the heartbeat first, then reconcile only after
   # its protected journal commits and the effect mutex becomes available.
   # A worker surviving a broker crash also holds this mutex; do not inspect
   # or replay its job while it can still be changing the target.
   $orphansReconciled=Try-ReconcileOrphans
   if(-not $orphansReconciled){Start-Sleep -Milliseconds 500;continue}
  }
  if(Test-Path -LiteralPath $queue){
   Assert-MaintenanceCanonicalPath $queue
   if($null -eq $cursor){$cursor=[IO.Directory]::EnumerateDirectories($queue).GetEnumerator()}
   for($index=0;$index -lt 64;$index++) {
    if(-not $cursor.MoveNext()){$cursor.Dispose();$cursor=$null;break}
    $root=$cursor.Current;$id=[IO.Path]::GetFileName($root)
    if($id -notmatch '^[a-f0-9]{64}$' -or -not (Test-Path -LiteralPath (Join-Path $root 'dispatch.json'))){continue}
    $job=Join-Path $jobs $id
    if(Test-Path -LiteralPath $job){continue}
    try {
     $request=Read-MaintenanceJson (Join-Path $root 'request.json') 131072
     $lease=Read-MaintenanceJson (Join-Path $root 'lease.json') 8192
     $now=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
     if($request.id -cne $id -or $request.ownerHash -notmatch '^[a-f0-9]{64}$' -or $lease.id -cne $id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000 -or [long]$request.deadline -le $now){continue}
     $launchHelper=$helper;$driverBlocked=$false;$adminNonceReplayed=$false
     if($request.version -eq 2){
      if(-not $adminReady -or $request.helperSha256 -cne $manifest.hashes.'windows-admin-exec.ps1' -or [long]$request.deadline -gt $now+1815000){continue}
      $verified=Assert-AdminTicket -Request $request -Manifest $manifest -Now $now
      # Derive owner controls only from the administrator-pinned state path.
      # The request's stopPaths, if present, are deliberately ignored.
      Assert-AdminControlActive $state
      $nonceName=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes([string]$verified.claims.nonce))
      $noncePath=Join-Path $nonceRoot ($nonceName+'.json')
      if(Test-Path -LiteralPath $noncePath){$adminNonceReplayed=$true}else{Write-MaintenanceProtectedBytes -Path $noncePath -Bytes ([Text.Encoding]::UTF8.GetBytes(($verified.claims | ConvertTo-Json -Compress))) -ReaderSid $owner}
      $request.adminTicket=$null
      $request | Add-Member -NotePropertyName ticketSha256 -NotePropertyValue $verified.ticketSha256 -Force
      $launchHelper=$adminHelper
     }else{
     if($request.version -ne 1 -or $request.id -cne $id -or $request.ownerHash -notmatch '^[a-f0-9]{64}$' -or $request.helperSha256 -cne $manifest.hashes.'windows-maintenance.ps1' -or $request.plan -notin @('probe','image_check','image_scan','image_repair','system_verify','system_repair','portable_os_reset','signed_driver_install','upgrade_diagnostics','admin_operation') -or $lease.id -cne $id -or [long]$lease.expiresAt -le $now -or [long]$lease.expiresAt -gt $now+6000 -or [long]$request.deadline -le $now -or [long]$request.deadline -gt $now+7260000){continue}
     if($request.plan -eq 'upgrade_diagnostics' -and $request.upgradeLibrarySha256 -cne $manifest.hashes.'windows-upgrade-evidence.ps1'){continue}
     if($request.plan -eq 'signed_driver_install'){
      $driverLibrary=Join-Path $PSScriptRoot 'windows-signed-driver.ps1'
      $driverUpdate=Join-Path $PSScriptRoot 'windows-driver-update.ps1'
      if($request.driverLibrarySha256 -cne $manifest.hashes.'windows-signed-driver.ps1' -or $request.driverUpdateSha256 -cne $manifest.hashes.'windows-driver-update.ps1' -or -not (Test-AdministratorOwnedPath $driverLibrary) -or -not (Test-AdministratorOwnedPath $driverUpdate)){continue}
      . $driverLibrary
      try{Assert-SignedDriverRequest $request}catch{continue}
     }elseif($request.plan -eq 'admin_operation'){
      $adminLibrary=Join-Path $PSScriptRoot 'windows-admin-operations.ps1'
      if($request.adminOperationsSha256 -cne $manifest.hashes.'windows-admin-operations.ps1' -or -not (Test-AdministratorOwnedPath $adminLibrary)){continue}
      . $adminLibrary
      try{$null=Assert-AdminOperation $request}catch{continue}
     }elseif($request.fingerprint -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($request.plan)))){continue}
     $driverBlocked=($request.plan -in @('signed_driver_install','admin_operation')) -and (Test-UnresolvedDriverEffect)
     }
     # Claim and all privileged outputs are in administrator-owned storage.
     # Never create/overwrite a result, claim, or log under a user-controlled queue.
     New-MaintenanceProtectedDirectory -Path $job -ReaderSid $owner
     $request | Add-Member -NotePropertyName authorityRoot -NotePropertyValue $root -Force
     $request | Add-Member -NotePropertyName resultOwnerSid -NotePropertyValue $owner -Force
     $request | Add-Member -NotePropertyName brokerPid -NotePropertyValue $PID -Force
     $request | Add-Member -NotePropertyName brokerStartTicks -NotePropertyValue ([Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().Ticks.ToString()) -Force
     $request.stopPaths=@((Join-Path $state 'KILL_SWITCH'),(Join-Path $state 'PRIVATE_HUMAN'))
     $request | Add-Member -NotePropertyName processHostSha256 -NotePropertyValue $manifest.processHostSha256 -Force
     $request | Add-Member -NotePropertyName portableLibrarySha256 -NotePropertyValue $manifest.hashes.'windows-portable-os.ps1' -Force
     if($request.plan -eq 'admin_operation'){$request.adminOperationsSha256=$manifest.hashes.'windows-admin-operations.ps1'}
     if($request.plan -eq 'upgrade_diagnostics'){$request.upgradeLibrarySha256=$manifest.hashes.'windows-upgrade-evidence.ps1'}
     if($request.plan -eq 'signed_driver_install'){$request.driverLibrarySha256=$manifest.hashes.'windows-signed-driver.ps1';$request.driverUpdateSha256=$manifest.hashes.'windows-driver-update.ps1'}
     Write-MaintenanceProtectedJson -Path (Join-Path $job 'request.json') -Value $request -ReaderSid $owner
     if($adminNonceReplayed){Publish-OrphanReceipt -Job $job -Request $request;continue}
     if($driverBlocked){
      Write-MaintenanceProtectedJson -Path (Join-Path $job 'result.json') -Value ([ordered]@{version=1;id=$id;fingerprint=$request.fingerprint;plan=$request.plan;state='failed';reasonCode='MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED';elevatedObserved=$true;steps=@();effectOutcome='not_dispatched';updatedAt=[DateTime]::UtcNow.ToString('o');requestedOutcomeVerified=$false}) -ReaderSid $owner
      continue
     }
     $hash=Get-MaintenanceBytesHash (Read-MaintenanceBytes (Join-Path $job 'request.json'))
     $system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
     if($launchHelper -match '["\r\n]' -or $job -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}
     $arguments='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$launchHelper+'" '+$(if($request.version -eq 1){'-Mode Execute '}else{''})+'-TaskRoot "'+$job+'" -RequestSha256 '+$hash
     $activeJob=$job;$activeRequest=$request
     $child=Start-Process -FilePath (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -ArgumentList $arguments -PassThru -WindowStyle Hidden
     $null=$child.Handle
     break
    } catch {
     if($activeJob -eq $job){Publish-MissingReceipt;$activeJob=$null;$activeRequest=$null}
     continue
    }
   }
  }
  Start-Sleep -Milliseconds 500
 }
} finally {
 if($null -ne $child){try{if(-not $child.HasExited){$child.Kill();$child.WaitForExit()}}catch{}}
 if($null -ne $cursor){$cursor.Dispose()}
 if($held){$mutex.ReleaseMutex()};$mutex.Dispose()
}
