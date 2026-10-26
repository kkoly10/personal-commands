param([Parameter(Mandatory=$true)][string]$SourceRoot,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
. (Join-Path $SourceRoot 'windows-maintenance-readiness.ps1')
. (Join-Path $SourceRoot 'windows-signed-driver.ps1')
$hostname=(Get-CimInstance Win32_ComputerSystem).Name
$request=[pscustomobject]@{plan='signed_driver_install';driverZipPath='C:\Users\Komlan\Downloads\chipset.zip';driverZipSha256='fcedb37da836083325fbc614a137d265d9c209fbbdd354f610e130f8a30e67d2';driverInfPath='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf';deviceHardwareId='PCI\VEN_8086&DEV_A3B1';expectedHostname=$hostname;fingerprint=''}
function Set-Fingerprint($r){$parts=@($r.plan,$r.driverZipPath,$r.driverZipSha256,$r.driverInfPath,$r.deviceHardwareId,$r.expectedHostname);$r.fingerprint=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(($parts -join [char]0)))}
Set-Fingerprint $request
Assert-SignedDriverRequest $request
$positiveBinding=$true
$request.driverInfPath='INF/changed.inf'
$unapprovedInfRejected=$false;try{Assert-SignedDriverRequest $request}catch{$unapprovedInfRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_NOT_APPROVED'}
$request.driverInfPath='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf';Set-Fingerprint $request
$request.driverZipPath='C:\Users\Komlan\Downloads\other.zip'
$fingerprintRejected=$false;try{Assert-SignedDriverRequest $request}catch{$fingerprintRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_REQUEST_CHANGED'}
$request.driverZipPath='C:\Users\Komlan\Downloads\chipset.zip';Set-Fingerprint $request
$request.expectedHostname='OTHER-PC';Set-Fingerprint $request
$hostnameRejected=$false;try{Assert-SignedDriverRequest $request}catch{$hostnameRejected=$_.Exception.Message -eq 'MAINTENANCE_TARGET_CHANGED'}
$request.expectedHostname=$hostname;Set-Fingerprint $request
$qualifiedDevice=[pscustomobject]@{HardwareID=@('PCI\VEN_8086&DEV_A3B1&SUBSYS_A3B11849&REV_00','PCI\VEN_8086&DEV_A3B1&SUBSYS_A3B11849');PNPDeviceID='PCI\VEN_8086&DEV_A3B1\FIXTURE';ConfigManagerErrorCode=28}
$wrongDevice=[pscustomobject]@{HardwareID=@('PCI\VEN_8086&DEV_A3B10&SUBSYS_A3B11849');PNPDeviceID='PCI\VEN_8086&DEV_A3B10\FIXTURE';ConfigManagerErrorCode=28}
$script:fixtureDevices=@($qualifiedDevice,$wrongDevice)
function Get-CimInstance {param([string]$ClassName) if($ClassName -ne 'Win32_PnPEntity'){throw 'UNEXPECTED_CLASS'};return $script:fixtureDevices}
$qualifiedHardwareMatched=(Get-TargetDriverDevice -HardwareId 'PCI\VEN_8086&DEV_A3B1').PNPDeviceID -eq $qualifiedDevice.PNPDeviceID
$wrongPrefixRejected=$false;try{Get-TargetDriverDevice -HardwareId 'PCI\VEN_8086&DEV_A3B2' | Out-Null}catch{$wrongPrefixRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_TARGET_AMBIGUOUS'}
$script:fixtureDevices=@($qualifiedDevice,$qualifiedDevice)
$ambiguousRejected=$false;try{Get-TargetDriverDevice -HardwareId 'PCI\VEN_8086&DEV_A3B1' | Out-Null}catch{$ambiguousRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_TARGET_AMBIGUOUS'}
$script:fixtureDevices=@($qualifiedDevice,$wrongDevice)
$thermalInf="[Version]`nCatalogFile=CometLakePCH-V.cat`n[Models]`nthermal=driver,PCI\VEN_8086&DEV_A3B1`nInclude=machine.inf`nNeeds=NO_DRV`nInclude=machine.inf`nNeeds=NO_DRV.Services"
$thermalScope=Get-InfDeviceScope -InfText $thermalInf -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId
$exactInfScope=($thermalScope.Count -eq 1 -and $thermalScope[0].instanceId -eq $qualifiedDevice.PNPDeviceID)
$script:fixtureDevices=@($qualifiedDevice,[pscustomobject]@{HardwareID=@('PCI\VEN_8086&DEV_A3B1&SUBSYS_OTHER');PNPDeviceID='PCI\VEN_8086&DEV_A3B1\OTHER';ConfigManagerErrorCode=28})
$extraTargetRejected=$false;try{Get-InfDeviceScope -InfText $thermalInf -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId | Out-Null}catch{$extraTargetRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
$includesRejected=$false;try{Get-InfDeviceScope -InfText ($thermalInf+"`nInclude=other.inf") -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId | Out-Null}catch{$includesRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
$vInf='INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystem.inf'
$vIds=@('PCI\VEN_8086&DEV_A3A1','PCI\VEN_8086&DEV_A3A3','PCI\VEN_8086&DEV_A3EA','PCI\VEN_8086&DEV_A392','PCI\VEN_8086&DEV_A398','PCI\VEN_8086&DEV_A3C8')
$script:fixtureDevices=@(foreach($id in $vIds){[pscustomobject]@{HardwareID=@($id+'&SUBSYS_FIXTURE');CompatibleID=@($id+'&CC_0000');PNPDeviceID=$id+'\FIXTURE';ConfigManagerErrorCode=if($id -match 'DEV_A3A[13]$'){28}else{0}}})
$vText="[Version]`nCatalogFile=CometLakePCH-V.cat`n[Models]`n"+(($vIds|ForEach-Object{'model=driver,'+$_}) -join "`n")+"`nInclude=machine.inf`nNeeds=PCI_DRV`nInclude=machine.inf`nNeeds=PCI_DRV.Services`nInclude=machine.inf`nNeeds=PCI_DRV.HW`nInclude=machine.inf`nNeeds=NO_DRV`nInclude=machine.inf`nNeeds=NO_DRV.Services`nInclude=machine.inf`nNeeds=MSISADRV`nInclude=machine.inf`nNeeds=MSISADRV.Services"
$vScope=Get-InfDeviceScope -InfText $vText -InfPath $vInf -RequestedId $vIds[0]
$sixDeviceScope=($vScope.Count -eq 6 -and @($vScope|Where-Object {$_.beforeProblemCode -eq 28}).Count -eq 2)
$script:fixtureDevices+=,[pscustomobject]@{HardwareID=@('PCI\VEN_8086&DEV_A300&SUBSYS_EXTRA');CompatibleID=@();PNPDeviceID='PCI\VEN_8086&DEV_A300\EXTRA';ConfigManagerErrorCode=0}
$unapprovedMatchRejected=$false;try{Get-InfDeviceScope -InfText ($vText+"`nextra=driver,PCI\VEN_8086&DEV_A300") -InfPath $vInf -RequestedId $vIds[0] | Out-Null}catch{$unapprovedMatchRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
Add-Type -AssemblyName System.IO.Compression
function New-TestZip([string]$Name,[string]$Content) {
 $stream=New-Object IO.MemoryStream
 $archive=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
 $entry=$archive.CreateEntry($Name);$writer=New-Object IO.StreamWriter($entry.Open())
 try{$writer.Write($Content)}finally{$writer.Dispose();$archive.Dispose()}
 $bytes=$stream.ToArray();$stream.Dispose();return ,$bytes
}
# Only the ACL primitives are replaced in this user-owned fixture. The broker
# and installed administrator-owned directory are never touched.
function New-MaintenanceProtectedDirectory([string]$Path,[string]$ReaderSid){$null=New-Item -ItemType Directory -Path $Path -ErrorAction Stop}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid){[IO.File]::WriteAllBytes($Path,$Bytes)}
function Test-AdministratorOwnedPath([string]$Path){return Test-Path -LiteralPath $Path}
$good=New-TestZip 'INF/thermal.inf' 'PCI\VEN_8086&DEV_A3B1'
$goodRoot=Join-Path $OutputRoot 'good';$null=New-Item -ItemType Directory -Path $goodRoot
$expanded=Expand-ProtectedDriverZip -Bytes $good -TaskRoot $goodRoot -ReaderSid 'fixture' -AssertActive {}
$exactInf=([IO.File]::ReadAllText((Join-Path $expanded 'INF\thermal.inf')) -eq 'PCI\VEN_8086&DEV_A3B1')
$evil=New-TestZip '../outside.inf' 'bad'
$badRoot=Join-Path $OutputRoot 'bad';$null=New-Item -ItemType Directory -Path $badRoot
$traversalRejected=$false;try{Expand-ProtectedDriverZip -Bytes $evil -TaskRoot $badRoot -ReaderSid 'fixture' -AssertActive {} | Out-Null}catch{$traversalRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
$noOutside= -not (Test-Path -LiteralPath (Join-Path $OutputRoot 'outside.inf'))
$script:stopCalled=$false;$stopRoot=Join-Path $OutputRoot 'stop';$null=New-Item -ItemType Directory -Path $stopRoot
$stopped=$false;try{Expand-ProtectedDriverZip -Bytes $good -TaskRoot $stopRoot -ReaderSid 'fixture' -AssertActive { $script:stopCalled=$true;throw 'OWNER_CONTROL_STOPPED' } | Out-Null}catch{$stopped=$_.Exception.Message -eq 'OWNER_CONTROL_STOPPED'}
[ordered]@{positiveBinding=$positiveBinding;unapprovedInfRejected=$unapprovedInfRejected;fingerprintRejected=$fingerprintRejected;hostnameRejected=$hostnameRejected;qualifiedHardwareMatched=$qualifiedHardwareMatched;wrongPrefixRejected=$wrongPrefixRejected;ambiguousRejected=$ambiguousRejected;exactInfScope=$exactInfScope;extraTargetRejected=$extraTargetRejected;includesRejected=$includesRejected;sixDeviceScope=$sixDeviceScope;unapprovedMatchRejected=$unapprovedMatchRejected;exactInf=$exactInf;traversalRejected=$traversalRejected;noOutside=$noOutside;stopCalled=$script:stopCalled;stopped=$stopped;installedBrokerChanged=$false;driverInstalled=$false} | ConvertTo-Json -Compress
