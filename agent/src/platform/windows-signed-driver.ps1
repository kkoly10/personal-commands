# Sourced only by the administrator-owned fixed maintenance worker. This file
# stages one immutable ZIP and selects one exact INF; it never runs a vendor EXE.
function Assert-SignedDriverRequest($Request) {
 if($Request.plan -cne 'signed_driver_install' -or $Request.driverZipPath -notmatch '^[A-Za-z]:\\' -or $Request.driverZipPath -notmatch '\.zip$' -or $Request.driverZipPath.Length -gt 1024 -or $Request.driverZipPath -match '["*?<>|\x00-\x1f]' -or $Request.driverZipPath -cne [IO.Path]::GetFullPath($Request.driverZipPath) -or $Request.driverZipSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 if($Request.driverInfPath -notmatch '\.inf$' -or $Request.driverInfPath.Length -gt 512 -or $Request.driverInfPath -match '[:\\"*?<>|\x00-\x1f]' -or $Request.driverInfPath.StartsWith('/')){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 foreach($part in $Request.driverInfPath.Split('/')){if($part -in @('','.', '..') -or $part -match '[. ]$' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}}
 if($Request.deviceHardwareId -cnotmatch '^[A-Z0-9_-]+\\[A-Z0-9_&.-]{3,192}$' -or $Request.expectedHostname -notmatch '^[^\x00-\x1f]{1,128}$'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 # The source ZIP, INF, target and hostname are frozen by the authenticated
 # request. Package integrity and OS driver-signing trust are checked below.
 $parts=@($Request.plan,$Request.driverZipPath,$Request.driverZipSha256,$Request.driverInfPath,$Request.deviceHardwareId,$Request.expectedHostname)
 $actual=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(($parts -join [char]0)))
 if($actual -cne $Request.fingerprint){throw 'MAINTENANCE_DRIVER_REQUEST_CHANGED'}
 $hostname=(Get-CimInstance -ClassName Win32_ComputerSystem).Name
 if($hostname -ine $Request.expectedHostname){throw 'MAINTENANCE_TARGET_CHANGED'}
}
function Test-DriverHardwareBinding([object]$Device,[string]$HardwareId) {
 foreach($candidate in @($Device.HardwareID)) {
  $value=[string]$candidate
  if($value -ieq $HardwareId){return $true}
 }
 return $false
}
function Get-TargetDriverDevice([string]$HardwareId,[string]$InstanceId='',[object[]]$Inventory=$null) {
 if($null -eq $Inventory){$Inventory=@(Get-CimInstance -ClassName Win32_PnPEntity)}
 $matches=@($Inventory | Where-Object {
  (Test-DriverHardwareBinding -Device $_ -HardwareId $HardwareId) -and ([string]::IsNullOrEmpty($InstanceId) -or $_.PNPDeviceID -ieq $InstanceId)
 })
 if($matches.Count -ne 1){throw 'MAINTENANCE_DRIVER_TARGET_AMBIGUOUS'}
 return $matches[0]
}
function Get-InfDeviceScope([string]$InfText,[string]$InfPath,[string]$RequestedId) {
 # The fixed Windows API below accepts this one hardware ID. It cannot apply
 # the INF to other IDs advertised by the package, unlike pnputil /install.
 # Require a declared model row, an exact currently present ID, and one PnP
 # instance. Windows itself validates the full INF grammar and catalog hashes.
 $escaped=[regex]::Escape($RequestedId)
 if(-not [regex]::IsMatch($InfText,'(?im)^\s*[^;=\r\n]+\s*=\s*[^,;\r\n]+\s*,\s*'+$escaped+'\s*(?:[,;]|$)')){throw 'MAINTENANCE_DRIVER_INF_MISMATCH'}
 $device=Get-TargetDriverDevice -HardwareId $RequestedId
 if([int]$device.ConfigManagerErrorCode -notin @(0,28) -or [string]::IsNullOrEmpty($device.PNPDeviceID) -or $device.PNPDeviceID -match '["\x00-\x1f]' -or $device.PNPDeviceID.Length -gt 512){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 return ,@([ordered]@{hardwareId=$RequestedId;instanceId=[string]$device.PNPDeviceID;beforeProblemCode=[int]$device.ConfigManagerErrorCode})
}
function Get-DriverAssociation([string]$InstanceId,[object[]]$Inventory=$null) {
 if($null -eq $Inventory){$Inventory=@(Get-CimInstance -ClassName Win32_PnPSignedDriver)}
 $found=@($Inventory | Where-Object {$_.DeviceID -ieq $InstanceId})
 if($found.Count -gt 1){throw 'MAINTENANCE_DRIVER_ASSOCIATION_AMBIGUOUS'}
 if($found.Count -eq 0){return $null}
 return [ordered]@{infName=[string]$found[0].InfName;version=[string]$found[0].DriverVersion;provider=[string]$found[0].DriverProviderName}
}
function Get-InstalledInfHash([string]$InfName) {
 if($InfName -notmatch '^(?i:oem[0-9]+\.inf)$'){return ''}
 $installed=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)) ('INF\'+$InfName)
 if(-not (Test-Path -LiteralPath $installed)){return ''}
 return (Get-FileHash -LiteralPath $installed -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Assert-DriverZipEntry([string]$Name,[int]$Attributes) {
 if([string]::IsNullOrEmpty($Name) -or $Name.StartsWith('/') -or $Name -match '[:\\"*?<>|\x00-\x1f]'){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
 $parts=$Name.TrimEnd('/').Split('/')
 foreach($part in $parts){if($part -in @('','.', '..') -or $part -match '[. ]$' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)'){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}}
 # Unix symlinks and other special file types must never be materialized.
 $kind=($Attributes -shr 16) -band 0xF000
 if($kind -ne 0 -and $kind -ne 0x8000 -and $kind -ne 0x4000){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
 return $parts
}
function Expand-ProtectedDriverZip([byte[]]$Bytes,[string]$TaskRoot,[string]$ReaderSid,[scriptblock]$AssertActive) {
 Add-Type -AssemblyName System.IO.Compression
 $root=Join-Path $TaskRoot 'driver-package'
 New-MaintenanceProtectedDirectory -Path $root -ReaderSid $ReaderSid
 $seen=New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
 $stream=New-Object IO.MemoryStream(,$Bytes)
 $archive=$null
 try {
  $archive=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Read,$false)
  if($archive.Entries.Count -gt 512){throw 'MAINTENANCE_DRIVER_ARCHIVE_LIMIT'}
  [long]$total=0
  foreach($entry in $archive.Entries){
   & $AssertActive
   $parts=Assert-DriverZipEntry -Name $entry.FullName -Attributes $entry.ExternalAttributes
   if(-not $seen.Add($entry.FullName.TrimEnd('/'))){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
   if($entry.Length -gt 33554432){throw 'MAINTENANCE_DRIVER_ARCHIVE_LIMIT'}
   $total+=$entry.Length;if($total -gt 268435456){throw 'MAINTENANCE_DRIVER_ARCHIVE_LIMIT'}
   $parent=$root
   for($index=0;$index -lt $parts.Count-1;$index++){
    $parent=Join-Path $parent $parts[$index]
    if(-not (Test-Path -LiteralPath $parent)){New-MaintenanceProtectedDirectory -Path $parent -ReaderSid $ReaderSid}
    elseif(-not (Test-AdministratorOwnedPath $parent)){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
   }
   $destination=Join-Path $parent $parts[-1]
   if($entry.FullName.EndsWith('/')){
    if(-not (Test-Path -LiteralPath $destination)){New-MaintenanceProtectedDirectory -Path $destination -ReaderSid $ReaderSid}
    elseif(-not (Test-AdministratorOwnedPath $destination)){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
    continue
   }
   $source=$entry.Open();$content=New-Object IO.MemoryStream
   try {
    $buffer=New-Object byte[] 65536
    while(($count=$source.Read($buffer,0,$buffer.Length)) -gt 0){
     & $AssertActive
     if($content.Length+$count -gt 33554432){throw 'MAINTENANCE_DRIVER_ARCHIVE_LIMIT'}
     $content.Write($buffer,0,$count)
    }
    Write-MaintenanceProtectedBytes -Path $destination -Bytes $content.ToArray() -ReaderSid $ReaderSid
   } finally {$source.Dispose();$content.Dispose()}
  }
 } finally {if($null -ne $archive){$archive.Dispose()}else{$stream.Dispose()}}
 return $root
}
function Get-DriverCatalogName([string]$InfText) {
 # Windows merges entries from repeated sections with the same name. Keep
 # section boundaries so a later [Version] contributes its catalog directives
 # without admitting similarly named directives from unrelated sections.
 $headers=[regex]::Matches($InfText,'(?m)^[ \t]*\[(?<name>[^\r\n\]]+)\][ \t]*(?:;[^\r\n]*)?\r?$')
 $versions=New-Object 'Collections.Generic.List[string]'
 for($index=0;$index -lt $headers.Count;$index++){
  if($headers[$index].Groups['name'].Value -ine 'Version'){continue}
  $start=$headers[$index].Index+$headers[$index].Length
  $end=if($index+1 -lt $headers.Count){$headers[$index+1].Index}else{$InfText.Length}
  $versions.Add($InfText.Substring($start,$end-$start))
 }
 if($versions.Count -eq 0){throw 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
 $section=$versions -join "`n"
 # On x64 Windows, an architecture-specific catalog takes precedence over
 # the all-NT catalog and the undecorated fallback. Ignore other architectures.
 $catalogs=[regex]::Matches($section,'(?im)^\s*CatalogFile(?<platform>\.NT(?:amd64)?)?\s*=\s*"?(?<filename>[A-Za-z0-9_. -]+\.cat)"?\s*(?:;.*)?$')
 foreach($platform in @('.NTamd64','.NT','')){
  $selected=@($catalogs | Where-Object {$_.Groups['platform'].Value -ieq $platform})
  if($selected.Count -gt 1){throw 'MAINTENANCE_DRIVER_CATALOG_AMBIGUOUS'}
  if($selected.Count -eq 1){return $selected[0].Groups['filename'].Value}
 }
 throw 'MAINTENANCE_DRIVER_CATALOG_MISSING'
}
function Prepare-SignedDriver([object]$Request,[string]$TaskRoot,[string]$ReaderSid,[scriptblock]$AssertActive) {
 Assert-SignedDriverRequest $Request
 $before=Get-TargetDriverDevice -HardwareId $Request.deviceHardwareId
 if([int]$before.ConfigManagerErrorCode -notin @(0,28)){throw 'MAINTENANCE_DRIVER_TARGET_STATE_UNVERIFIED'}
 $bytes=Read-MaintenanceBytes -Path $Request.driverZipPath -Maximum 67108864
 if((Get-MaintenanceBytesHash $bytes) -cne $Request.driverZipSha256){throw 'MAINTENANCE_DRIVER_ARCHIVE_CHANGED'}
 $root=Expand-ProtectedDriverZip -Bytes $bytes -TaskRoot $TaskRoot -ReaderSid $ReaderSid -AssertActive $AssertActive
 $inf=Join-Path $root ($Request.driverInfPath.Replace('/','\'))
 if(-not (Test-AdministratorOwnedPath $inf) -or ([IO.Path]::GetExtension($inf)) -ine '.inf'){throw 'MAINTENANCE_DRIVER_INF_MISSING'}
 $text=Get-Content -LiteralPath $inf -Raw
 if($text.IndexOf($Request.deviceHardwareId,[StringComparison]::OrdinalIgnoreCase) -lt 0){throw 'MAINTENANCE_DRIVER_INF_MISMATCH'}
 $catalog=Get-DriverCatalogName $text
 $cat=Join-Path (Split-Path $inf -Parent) $catalog
 if(-not (Test-AdministratorOwnedPath $cat)){throw 'MAINTENANCE_DRIVER_CATALOG_UNTRUSTED'}
 $signature=Get-AuthenticodeSignature -LiteralPath $cat
 $catalogHash=(Get-FileHash -LiteralPath $cat -Algorithm SHA256).Hash.ToLowerInvariant()
 if($signature.Status -ne 'Valid' -or $null -eq $signature.SignerCertificate -or $signature.SignerCertificate.Subject -notmatch '(?i)(^|,)\s*CN=Microsoft Windows Hardware Compatibility Publisher(?:,|$)'){throw 'MAINTENANCE_DRIVER_CATALOG_UNTRUSTED'}
 $scope=Get-InfDeviceScope -InfText $text -InfPath $Request.driverInfPath -RequestedId $Request.deviceHardwareId
 $associations=@(Get-CimInstance -ClassName Win32_PnPSignedDriver)
 foreach($entry in $scope){
  $association=Get-DriverAssociation -InstanceId $entry.instanceId -Inventory $associations
  $entry.beforeDriverInfName=if($null -eq $association){''}else{$association.infName}
  $entry.beforeDriverVersion=if($null -eq $association){''}else{$association.version}
  $entry.beforeDriverProvider=if($null -eq $association){''}else{$association.provider}
  if($entry.beforeProblemCode -eq 0 -and ($entry.beforeDriverInfName -notmatch '(?i)\.inf$' -or [string]::IsNullOrEmpty($entry.beforeDriverVersion))){throw 'MAINTENANCE_DRIVER_ASSOCIATION_UNVERIFIED'}
 }
 return [ordered]@{inf=$inf;scope=$scope;sourceInfSha256=(Get-FileHash -LiteralPath $inf -Algorithm SHA256).Hash.ToLowerInvariant();sourceArchiveVerified=$true;sourceArchiveSha256=(Get-MaintenanceBytesHash $bytes);catalogSha256=$catalogHash;catalogVerified=$true}
}
function Confirm-SignedDriver([object]$Request,[object[]]$Scope,[string]$SourceInfSha256) {
 $result=@()
 $associations=@(Get-CimInstance -ClassName Win32_PnPSignedDriver)
 $devices=@(Get-CimInstance -ClassName Win32_PnPEntity)
 foreach($entry in $Scope){
  $after=Get-TargetDriverDevice -HardwareId $entry.hardwareId -InstanceId $entry.instanceId -Inventory $devices
  $association=Get-DriverAssociation -InstanceId $entry.instanceId -Inventory $associations
  $afterInf=if($null -eq $association){''}else{$association.infName}
  $afterVersion=if($null -eq $association){''}else{$association.version}
  $afterProvider=if($null -eq $association){''}else{$association.provider}
  $boundToSource=(Get-InstalledInfHash $afterInf) -ceq $SourceInfSha256
  $result+=,[ordered]@{hardwareId=$entry.hardwareId;instanceId=$entry.instanceId;beforeProblemCode=$entry.beforeProblemCode;afterProblemCode=[int]$after.ConfigManagerErrorCode;beforeDriverInfName=$entry.beforeDriverInfName;beforeDriverVersion=$entry.beforeDriverVersion;beforeDriverProvider=$entry.beforeDriverProvider;afterDriverInfName=$afterInf;afterDriverVersion=$afterVersion;afterDriverProvider=$afterProvider;sourceInfBound=$boundToSource;healthyAssociationPreserved=$false;associationVerified=$boundToSource}
 }
 return [ordered]@{scope=$result;deviceVerified=(@($result | Where-Object {$_.afterProblemCode -ne 0 -or $_.afterDriverInfName -notmatch '(?i)\.inf$' -or [string]::IsNullOrEmpty($_.afterDriverVersion) -or -not $_.associationVerified -or ($_.beforeProblemCode -eq 28 -and -not $_.sourceInfBound)}).Count -eq 0)}
}
