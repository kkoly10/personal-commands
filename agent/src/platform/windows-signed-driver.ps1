# Sourced only by the administrator-owned fixed maintenance worker. This file
# stages one immutable ZIP and selects one exact INF; it never runs a vendor EXE.
function Assert-SignedDriverRequest($Request) {
 if($Request.plan -cne 'signed_driver_install' -or $Request.driverZipPath -notmatch '^[A-Za-z]:\\' -or $Request.driverZipPath -notmatch '\.zip$' -or $Request.driverZipPath.Length -gt 1024 -or $Request.driverZipPath -match '["\x00-\x1f]' -or $Request.driverZipPath -cne [IO.Path]::GetFullPath($Request.driverZipPath) -or $Request.driverZipSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 if($Request.driverInfPath -notmatch '\.inf$' -or $Request.driverInfPath.Length -gt 512 -or $Request.driverInfPath -match '[:\\\x00-\x1f]' -or $Request.driverInfPath.StartsWith('/')){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 foreach($part in $Request.driverInfPath.Split('/')){if($part -in @('','.', '..') -or $part -match '[. ]$' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}}
 if($Request.deviceHardwareId -cnotmatch '^[A-Z0-9_-]+\\[A-Z0-9_&.-]{3,192}$' -or $Request.expectedHostname -notmatch '^[^\x00-\x1f]{1,128}$'){throw 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
 # Approved archive and Windows 10 x64 bindings are part of this protected
 # library's manifest hash. User-writable queue bytes cannot extend them.
 $approvedArchive='fcedb37da836083325fbc614a137d265d9c209fbbdd354f610e130f8a30e67d2'
 $approved=@{
  'PCI\VEN_8086&DEV_A3A1'='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystem.inf'
  'PCI\VEN_8086&DEV_A3A3'='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystem.inf'
  'PCI\VEN_8086&DEV_A3B1'='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf'
 }
 if($Request.driverZipSha256 -cne $approvedArchive -or $approved[$Request.deviceHardwareId] -cne $Request.driverInfPath){throw 'MAINTENANCE_DRIVER_NOT_APPROVED'}
 $parts=@($Request.plan,$Request.driverZipPath,$Request.driverZipSha256,$Request.driverInfPath,$Request.deviceHardwareId,$Request.expectedHostname)
 $actual=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(($parts -join [char]0)))
 if($actual -cne $Request.fingerprint){throw 'MAINTENANCE_DRIVER_REQUEST_CHANGED'}
 $hostname=(Get-CimInstance -ClassName Win32_ComputerSystem).Name
 if($hostname -ine $Request.expectedHostname){throw 'MAINTENANCE_TARGET_CHANGED'}
}
function Test-DriverHardwareBinding([object]$Device,[string]$HardwareId) {
 foreach($candidate in @($Device.HardwareID)) {
  $value=[string]$candidate
  if($value -ieq $HardwareId -or $value.StartsWith(($HardwareId+'&'),[StringComparison]::OrdinalIgnoreCase)){return $true}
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
function Get-ApprovedInfHardwareIds([string]$InfPath) {
 if($InfPath -ceq 'INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystem.inf'){return @('PCI\VEN_8086&DEV_A3A1','PCI\VEN_8086&DEV_A3A3','PCI\VEN_8086&DEV_A3EA','PCI\VEN_8086&DEV_A392','PCI\VEN_8086&DEV_A398','PCI\VEN_8086&DEV_A3C8')}
 if($InfPath -ceq 'INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf'){return @('PCI\VEN_8086&DEV_A3B1')}
 throw 'MAINTENANCE_DRIVER_NOT_APPROVED'
}
function Get-InfDeviceScope([string]$InfText,[string]$InfPath,[string]$RequestedId) {
 # This is deliberately limited to the pinned OEM archive. A future package
 # needs its own model-binding review before it can enter the protected list.
 $expectedReferences=if($InfPath -ceq 'INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystem.inf'){
  @('include=machine.inf','needs=pci_drv','include=machine.inf','needs=pci_drv.services','include=machine.inf','needs=pci_drv.hw','include=machine.inf','needs=no_drv','include=machine.inf','needs=no_drv.services','include=machine.inf','needs=msisadrv','include=machine.inf','needs=msisadrv.services')
 }elseif($InfPath -ceq 'INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf'){
  @('include=machine.inf','needs=no_drv','include=machine.inf','needs=no_drv.services')
 }else{throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 $actualReferences=@([regex]::Matches($InfText,'(?im)^\s*(Include|Needs)\s*=\s*([^;\r\n]+)') | ForEach-Object {($_.Groups[1].Value.Trim()+'='+$_.Groups[2].Value.Trim()).ToLowerInvariant()} | Sort-Object)
 $expectedSorted=@($expectedReferences | Sort-Object)
 if($actualReferences.Count -ne $expectedSorted.Count){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 for($referenceIndex=0;$referenceIndex -lt $expectedSorted.Count;$referenceIndex++){if($actualReferences[$referenceIndex] -cne $expectedSorted[$referenceIndex]){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}}
 $modelIds=@([regex]::Matches($InfText,'(?i)PCI\\VEN_[0-9A-F]{4}&DEV_[0-9A-F]{4}(?:&[A-Z0-9_]+)*') | ForEach-Object {$_.Value} | Select-Object -Unique)
 if($modelIds.Count -eq 0){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 $allowed=@(Get-ApprovedInfHardwareIds $InfPath)
 $scope=@()
 foreach($device in @(Get-CimInstance -ClassName Win32_PnPEntity)) {
  $matchesInf=$false
  foreach($candidate in @($device.HardwareID)+@($device.CompatibleID)) {
   $value=[string]$candidate
   foreach($modelId in $modelIds){if($value -ieq $modelId -or $value.StartsWith(($modelId+'&'),[StringComparison]::OrdinalIgnoreCase)){$matchesInf=$true;break}}
   if($matchesInf){break}
  }
  if(-not $matchesInf){continue}
  $binding=@($allowed | Where-Object {Test-DriverHardwareBinding -Device $device -HardwareId $_})
  $expectedProblemCode=if($binding[0] -in @('PCI\VEN_8086&DEV_A3A1','PCI\VEN_8086&DEV_A3A3','PCI\VEN_8086&DEV_A3B1')){28}else{0}
  if($binding.Count -ne 1 -or [int]$device.ConfigManagerErrorCode -ne $expectedProblemCode -or [string]::IsNullOrEmpty($device.PNPDeviceID)){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
  $scope+=,[ordered]@{hardwareId=$binding[0];instanceId=[string]$device.PNPDeviceID;beforeProblemCode=$expectedProblemCode}
 }
 if($scope.Count -ne $allowed.Count -or @($scope | Where-Object {$_.hardwareId -ieq $RequestedId}).Count -ne 1){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 foreach($id in $allowed){if(@($scope | Where-Object {$_.hardwareId -ieq $id}).Count -ne 1){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}}
 $instances=@($scope | ForEach-Object {$_.instanceId} | Select-Object -Unique)
 if($instances.Count -ne $scope.Count){throw 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
 return ,$scope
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
 if([string]::IsNullOrEmpty($Name) -or $Name.StartsWith('/') -or $Name -match '[:\\\x00-\x1f]'){throw 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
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
function Prepare-SignedDriver([object]$Request,[string]$TaskRoot,[string]$ReaderSid,[scriptblock]$AssertActive) {
 Assert-SignedDriverRequest $Request
 $before=Get-TargetDriverDevice -HardwareId $Request.deviceHardwareId
 if([int]$before.ConfigManagerErrorCode -ne 28){throw 'MAINTENANCE_DRIVER_TARGET_NOT_MISSING'}
 $bytes=Read-MaintenanceBytes -Path $Request.driverZipPath -Maximum 67108864
 if((Get-MaintenanceBytesHash $bytes) -cne $Request.driverZipSha256){throw 'MAINTENANCE_DRIVER_ARCHIVE_CHANGED'}
 $root=Expand-ProtectedDriverZip -Bytes $bytes -TaskRoot $TaskRoot -ReaderSid $ReaderSid -AssertActive $AssertActive
 $inf=Join-Path $root ($Request.driverInfPath.Replace('/','\'))
 if(-not (Test-AdministratorOwnedPath $inf) -or ([IO.Path]::GetExtension($inf)) -ine '.inf'){throw 'MAINTENANCE_DRIVER_INF_MISSING'}
 $text=Get-Content -LiteralPath $inf -Raw
 if($text.IndexOf($Request.deviceHardwareId,[StringComparison]::OrdinalIgnoreCase) -lt 0){throw 'MAINTENANCE_DRIVER_INF_MISMATCH'}
 $version=[regex]::Match($text,'(?im)^\s*\[Version\]\s*$')
 if(-not $version.Success){throw 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
 $next=[regex]::Match($text.Substring($version.Index+$version.Length),'(?m)^\s*\[')
 $section=if($next.Success){$text.Substring($version.Index+$version.Length,$next.Index)}else{$text.Substring($version.Index+$version.Length)}
 $catalog=[regex]::Match($section,'(?im)^\s*CatalogFile(?:\.NTamd64)?\s*=\s*"?([A-Za-z0-9_. -]+\.cat)"?\s*(?:;.*)?$')
 if(-not $catalog.Success){throw 'MAINTENANCE_DRIVER_CATALOG_MISSING'}
 $cat=Join-Path (Split-Path $inf -Parent) $catalog.Groups[1].Value
 if(-not (Test-AdministratorOwnedPath $cat)){throw 'MAINTENANCE_DRIVER_CATALOG_UNTRUSTED'}
 $signature=Get-AuthenticodeSignature -LiteralPath $cat
 $catalogHash=(Get-FileHash -LiteralPath $cat -Algorithm SHA256).Hash.ToLowerInvariant()
 if($catalog.Groups[1].Value -cne 'CometLakePCH-V.cat' -or $catalogHash -cne '482c8582633858adf1d96856b850a946918dd131af5eed8f306929dfa9038dea' -or $signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(?i)(^|,)\s*CN=Microsoft Windows Hardware Compatibility Publisher(?:,|$)'){throw 'MAINTENANCE_DRIVER_CATALOG_UNTRUSTED'}
 $scope=Get-InfDeviceScope -InfText $text -InfPath $Request.driverInfPath -RequestedId $Request.deviceHardwareId
 $associations=@(Get-CimInstance -ClassName Win32_PnPSignedDriver)
 foreach($entry in $scope){
  $association=Get-DriverAssociation -InstanceId $entry.instanceId -Inventory $associations
  $entry.beforeDriverInfName=if($null -eq $association){''}else{$association.infName}
  $entry.beforeDriverVersion=if($null -eq $association){''}else{$association.version}
  $entry.beforeDriverProvider=if($null -eq $association){''}else{$association.provider}
  if($entry.beforeProblemCode -eq 0 -and ($entry.beforeDriverInfName -notmatch '(?i)\.inf$' -or [string]::IsNullOrEmpty($entry.beforeDriverVersion))){throw 'MAINTENANCE_DRIVER_ASSOCIATION_UNVERIFIED'}
 }
 return [ordered]@{inf=$inf;scope=$scope;sourceInfSha256=(Get-FileHash -LiteralPath $inf -Algorithm SHA256).Hash.ToLowerInvariant();sourceArchiveVerified=$true;sourceArchiveSha256=(Get-MaintenanceBytesHash $bytes);catalogVerified=$true}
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
  $unchanged=$entry.beforeProblemCode -eq 0 -and $afterInf -ieq $entry.beforeDriverInfName -and $afterVersion -ceq $entry.beforeDriverVersion -and $afterProvider -ceq $entry.beforeDriverProvider
  $boundToSource=(Get-InstalledInfHash $afterInf) -ceq $SourceInfSha256
  $result+=,[ordered]@{hardwareId=$entry.hardwareId;instanceId=$entry.instanceId;beforeProblemCode=$entry.beforeProblemCode;afterProblemCode=[int]$after.ConfigManagerErrorCode;beforeDriverInfName=$entry.beforeDriverInfName;beforeDriverVersion=$entry.beforeDriverVersion;beforeDriverProvider=$entry.beforeDriverProvider;afterDriverInfName=$afterInf;afterDriverVersion=$afterVersion;afterDriverProvider=$afterProvider;sourceInfBound=$boundToSource;healthyAssociationPreserved=$unchanged;associationVerified=($boundToSource -or $unchanged)}
 }
 return [ordered]@{scope=$result;deviceVerified=(@($result | Where-Object {$_.afterProblemCode -ne 0 -or $_.afterDriverInfName -notmatch '(?i)\.inf$' -or [string]::IsNullOrEmpty($_.afterDriverVersion) -or -not $_.associationVerified -or ($_.beforeProblemCode -eq 28 -and -not $_.sourceInfBound)}).Count -eq 0)}
}
