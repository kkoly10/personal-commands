# Read-only execution lifetime classification shared by observer and native updater.
function Read-ObservationProtectedJson([string]$Path,[int]$Maximum) {
 Assert-MaintenanceCanonicalPath $Path
 if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 return Read-MaintenanceJson $Path $Maximum
}
function Read-CompletedMaintenanceLifetime([string]$State,[string]$Storage,[string]$Owner,$Binding,[switch]$OriginalOutcomeOnly) {
 if([string]$Binding.id -cnotmatch '^[a-f0-9]{64}$' -or [string]$Binding.requestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $id=[string]$Binding.id;$localRoot=Join-Path $State ('maintenance\'+$id);$localBytes=Read-MaintenanceBytes (Join-Path $localRoot 'request.json') 131072
 if((Get-MaintenanceBytesHash $localBytes) -cne $Binding.requestSha256){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $local=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($localBytes))
 if($local.id -cne $id -or $local.version -notin @(1,2) -or $local.executorBasis -cne 'existing_enrolled_executor' -or [string]$local.ownerHash -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $job=Join-Path $Storage ('runs\'+$id);$resultPath=Join-Path $job 'result.json';$protectedRequestPath=Join-Path $job 'request.json'
 $absent=[ordered]@{id=$id;requestSha256=[string]$Binding.requestSha256;state='absent';completed=$false;executionEnded=$false}
 if(-not (Test-Path -LiteralPath $job)){return $absent}
 Assert-MaintenanceCanonicalPath $job
 if(-not (Test-AdministratorOwnedPath $job)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 if(-not (Test-Path -LiteralPath $protectedRequestPath)){
  if(Test-Path -LiteralPath (Join-Path $job 'lifetime.json')){$cold=Read-MaintenanceColdGraph $State $Storage $Owner $id;if($cold.member.mode -cne 'fenced_unclaimed'){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};$absent.executionEnded=$true;$absent.lifetimeBasis='verified_cold_boundary'}
  return $absent
 }
 $request=Read-ObservationProtectedJson $protectedRequestPath 131072
 if($request.id -cne $id -or $request.version -ne $local.version -or $request.resultOwnerSid -cne $Owner -or [IO.Path]::GetFullPath([string]$request.authorityRoot) -ine [IO.Path]::GetFullPath($localRoot)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 # The broker copies the original request, then replaces only these fields
 # with enrolled values. Compare every other original property inside this
 # helper; never return command arguments, tickets, or credentials to callers.
 foreach($property in $local.PSObject.Properties){
  if($property.Name -in @('stopPaths','processHostSha256','portableLibrarySha256')){continue}
  if($local.version -eq 2 -and $property.Name -ceq 'adminTicket'){
   if($property.Value -isnot [string] -or $property.Value.Length -gt 8192 -or $property.Value -cnotmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or $null -ne $request.adminTicket -or $request.ticketSha256 -cne (Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes($property.Value)))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
   continue
  }
  $other=$request.PSObject.Properties[$property.Name]
  if($null -eq $other -or (ConvertTo-Json -InputObject $property.Value -Depth 20 -Compress) -cne (ConvertTo-Json -InputObject $other.Value -Depth 20 -Compress)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 }
 if(-not (Test-Path -LiteralPath $resultPath)){return $absent}
 $result=Read-ObservationProtectedJson $resultPath 32768
 if($result.version -ne $request.version -or $result.id -cne $id -or $result.elevatedObserved -isnot [bool] -or $result.elevatedObserved -ne $true -or $result.state -cnotin @('submitted','running','completed','failed','cancelled','unknown','reconciliation_required')){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 if($result.updatedAt -isnot [string] -or $result.updatedAt.Length -gt 40){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 try{$null=[DateTimeOffset]::Parse($result.updatedAt,[Globalization.CultureInfo]::InvariantCulture)}catch{throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
 $executionEnded=($result.state -ceq 'completed')
 if($request.version -eq 2){
  if($request.tool -cne 'system.admin.exec' -or [string]$local.adminTicket -cnotmatch '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' -or [string]$request.cloudRequestId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or [string]$request.cloudFingerprint -cnotmatch '^[a-f0-9]{64}$' -or $result.cloudRequestId -cne $request.cloudRequestId -or $result.fingerprint -cne $request.cloudFingerprint){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  # Historical protocol pin: this exact helper emits ADMIN_COMMAND_FAILED only
  # after WaitForExit. The exact ProcessHost contract2 binary can return125 for
  # its own uncertain cleanup, so that code and NTSTATUS failures stay blocked.
  # Preserve these historical pins when newer executor implementations ship.
  $knownFailedExit=$result.state -ceq 'failed' -and $result.reasonCode -ceq 'ADMIN_COMMAND_FAILED' -and
   $request.helperSha256 -ceq '41b25b0981f1762bacdadf5d535b2ab920bea3693226bd081e410a051df0376c' -and
   $request.processHostSha256 -ceq 'ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef' -and
   ($result.exitCode -is [int] -or $result.exitCode -is [long]) -and $result.exitCode -gt 0 -and $result.exitCode -le 2147483647 -and $result.exitCode -notin @(125,3010)
  if($result.state -ceq 'completed' -and (($result.exitCode -isnot [int] -and $result.exitCode -isnot [long]) -or $result.exitCode -notin @(0,3010))){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if(($executionEnded -or $knownFailedExit) -and ($result.payloadBytesVerified -isnot [bool] -or $result.payloadBytesVerified -ne $true -or [string]$result.stdoutSha256 -cnotmatch '^[a-f0-9]{64}$' -or [string]$result.stderrSha256 -cnotmatch '^[a-f0-9]{64}$' -or $result.completionScope -cne 'ADMIN_PROCESS_EXIT')){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if($knownFailedExit){$executionEnded=$true}
 }else{
  $commands=@{probe=@();image_check=@('dism.exe');image_scan=@('dism.exe');image_repair=@('dism.exe');system_verify=@('sfc.exe');system_repair=@('dism.exe','sfc.exe');portable_os_reset=@('registry.portable_os_reset');signed_driver_install=@('windows.driver_update');upgrade_diagnostics=@('windows.upgrade_diagnostics');admin_operation=@('windows.admin_operation')}
  if(-not $commands.ContainsKey([string]$request.plan) -or [string]$request.fingerprint -cnotmatch '^[a-f0-9]{64}$' -or $result.plan -cne $request.plan -or $result.fingerprint -cne $request.fingerprint -or $result.steps -isnot [array] -or $result.steps.Count -gt $commands[$request.plan].Count){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
  if($result.state -ceq 'completed'){
   $scope=if($request.plan -ceq 'signed_driver_install'){'DEVICE_AND_DRIVER_ASSOCIATION_READBACK'}elseif($request.plan -ceq 'upgrade_diagnostics'){'WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT'}elseif($request.plan -ceq 'admin_operation'){'EXACT_ADMIN_TARGET_READBACK'}else{'OS_COMMAND_EXIT'}
   if($result.steps.Count -ne $commands[$request.plan].Count -or $result.completionScope -cne $scope){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}
   for($i=0;$i -lt $result.steps.Count;$i++){$step=$result.steps[$i];if($step.index -ne $i -or $step.command -cne $commands[$request.plan][$i] -or ($step.exitCode -isnot [int] -and $step.exitCode -isnot [long]) -or $step.exitCode -notin @(0,3010)){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'}}
  }
 }
 # A protected COMMITTED cold boundary ends only the original broker actor
 # lifetime. It never changes an uncertain effect or authorizes replay.
 $lifetime=[ordered]@{id=$id;requestSha256=[string]$Binding.requestSha256;state=[string]$result.state;completed=($result.state -ceq 'completed');executionEnded=[bool]$executionEnded}
 if(-not $OriginalOutcomeOnly -and -not $executionEnded -and $result.state -cin @('failed','cancelled','unknown') -and (Test-Path -LiteralPath (Join-Path $job 'lifetime.json'))){$cold=Read-MaintenanceColdGraph $State $Storage $Owner $id;if($cold.member.mode -cne 'claimed_terminal' -or $cold.member.originalState -cne $result.state){throw 'MAINTENANCE_LIFETIME_UNAVAILABLE'};$lifetime.executionEnded=$true;$lifetime.lifetimeBasis='verified_cold_boundary'}
 return $lifetime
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

function Get-MaintenanceColdSnapshotFiles([string]$Root,[bool]$Protected=$false){
 Assert-MaintenanceCanonicalPath $Root
 if($Protected -and -not (Test-AdministratorOwnedPath $Root)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
 $rootItem=Get-Item -LiteralPath $Root -Force -ErrorAction Stop
 if(-not $rootItem.PSIsContainer){throw 'MAINTENANCE_COLD_PATH_INVALID'}
 $base=$rootItem.FullName.TrimEnd('\','/')
 $items=@(Get-ChildItem -LiteralPath $Root -Recurse -Force -ErrorAction Stop)
 if($items.Count -gt 10000){throw 'MAINTENANCE_COLD_FILE_LIMIT'}
 $rows=New-Object Collections.ArrayList
 foreach($item in $items){
  Assert-MaintenanceCanonicalPath $item.FullName
  if($Protected -and -not (Test-AdministratorOwnedPath $item.FullName)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
  if($item.PSIsContainer){continue}
  $relative=$item.FullName.Substring($base.Length+1).Replace('\','/')
  if($Protected -and $relative -ceq 'lifetime.json'){continue}
  if(-not (Test-MaintenanceColdRelative $relative) -or $item.Length -gt 33554432){throw 'MAINTENANCE_COLD_FILE_INVALID'}
  $before=Get-Item -LiteralPath $item.FullName -Force -ErrorAction Stop
  $bytes=Read-MaintenanceBytes $item.FullName 33554432
  $after=Get-Item -LiteralPath $item.FullName -Force -ErrorAction Stop
  if($before.Length -ne $after.Length -or $before.CreationTimeUtc.Ticks -ne $after.CreationTimeUtc.Ticks -or $before.LastWriteTimeUtc.Ticks -ne $after.LastWriteTimeUtc.Ticks -or (Get-MaintenanceBytesHash $bytes) -cne (Get-MaintenanceBytesHash (Read-MaintenanceBytes $item.FullName 33554432))){throw 'MAINTENANCE_COLD_SNAPSHOT_CHANGED'}
  [void]$rows.Add([pscustomobject][ordered]@{path=$relative;sha256=(Get-MaintenanceBytesHash $bytes);bytes=[long]$bytes.Length;creationTicks=$before.CreationTimeUtc.Ticks.ToString([Globalization.CultureInfo]::InvariantCulture);lastWriteTicks=$before.LastWriteTimeUtc.Ticks.ToString([Globalization.CultureInfo]::InvariantCulture)})
 }
 $keys=[string[]]@($rows|ForEach-Object {$_.path});[Array]::Sort($keys,[StringComparer]::Ordinal)
 $ordered=@(foreach($key in $keys){$rows|Where-Object {$_.path -ceq $key}})
 return ,$ordered
}
function Get-MaintenanceColdHistoryInventory([string]$State,[string]$Storage,[string]$Owner){
 $native=Get-MaintenanceColdNativeIdentity
 if($Owner -cne $native.ownerSid -or $Storage -ine $native.protectedRoot -or $State -ine [IO.Path]::GetFullPath($State)){throw 'MAINTENANCE_COLD_CONTEXT_CHANGED'}
 $roots=@{queue=(Join-Path $State 'maintenance');runs=(Join-Path $Storage 'runs')}
 $ids=@{};$sets=@{queue=@();runs=@()}
 foreach($kind in @('queue','runs')){
  $root=$roots[$kind]
  if(-not (Test-Path -LiteralPath $root)){if($kind -ceq 'runs'){throw 'MAINTENANCE_COLD_PATH_INVALID'};continue}
  Assert-MaintenanceCanonicalPath $root
  if($kind -ceq 'runs' -and -not (Test-AdministratorOwnedPath $root)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
  $entries=@(Get-ChildItem -LiteralPath $root -Force -ErrorAction Stop)
  if($entries.Count -gt 10000){throw 'MAINTENANCE_COLD_FILE_LIMIT'}
  foreach($entry in $entries){
   if(-not $entry.PSIsContainer -or $entry.Name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_COLD_HISTORY_INVALID'}
   Assert-MaintenanceCanonicalPath $entry.FullName
   if($kind -ceq 'runs' -and -not (Test-AdministratorOwnedPath $entry.FullName)){throw 'MAINTENANCE_COLD_PATH_UNPROTECTED'}
   $sets[$kind]+=,$entry.Name;$ids[$entry.Name]=$true
  }
 }
 $all=[string[]]@($ids.Keys);[Array]::Sort($all,[StringComparer]::Ordinal)
 $members=@(foreach($id in $all){
  $queue=Join-Path $roots.queue $id;$job=Join-Path $roots.runs $id
  $queueFiles=@();$protectedFiles=@()
  if(Test-Path -LiteralPath $queue){$queueFiles=Get-MaintenanceColdSnapshotFiles $queue $false}
  if(Test-Path -LiteralPath $job){$protectedFiles=Get-MaintenanceColdSnapshotFiles $job $true}
  [ordered]@{id=$id;queueFiles=@($queueFiles);protectedFiles=@($protectedFiles)}
 })
 $queueIds=[string[]]$sets.queue;$protectedIds=[string[]]$sets.runs;[Array]::Sort($queueIds,[StringComparer]::Ordinal);[Array]::Sort($protectedIds,[StringComparer]::Ordinal)
 return [ordered]@{queueIds=@($queueIds);protectedIds=@($protectedIds);members=@($members)}
}
function Assert-MaintenanceExecutionLifetimesIdle([string]$StateDirectory,[string]$Storage,[string]$OwnerSid){
 Reset-MaintenanceColdReadCache
 $runs=Join-Path $Storage 'runs';Assert-MaintenanceCanonicalPath $runs
 if(-not (Test-AdministratorOwnedPath $runs)){throw 'MAINTENANCE_JOB_UNPROTECTED'}
 $ids=@{}
 foreach($entry in @(Get-ChildItem -LiteralPath $runs -Directory -Force -ErrorAction Stop)){
  if($entry.Name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_JOB_UNCONFIRMED'};$ids[$entry.Name]=$true
 }
 $queue=Join-Path $StateDirectory 'maintenance'
 if(Test-Path -LiteralPath $queue){
  Assert-MaintenanceCanonicalPath $queue
  foreach($entry in @(Get-ChildItem -LiteralPath $queue -Directory -Force -ErrorAction Stop)){
   if($entry.Name -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_JOB_UNCONFIRMED'};$ids[$entry.Name]=$true
  }
 }
 foreach($id in @($ids.Keys)){
  $bytes=Read-MaintenanceBytes (Join-Path $queue ($id+'\request.json')) 131072
  $binding=[pscustomobject]@{id=$id;requestSha256=(Get-MaintenanceBytesHash $bytes)}
  $row=Read-CompletedMaintenanceLifetime $StateDirectory $Storage $OwnerSid $binding
  if($row.executionEnded -ne $true){throw 'MAINTENANCE_JOB_UNCONFIRMED'}
 }
 Assert-MaintenanceColdReadCacheUnchanged
}

