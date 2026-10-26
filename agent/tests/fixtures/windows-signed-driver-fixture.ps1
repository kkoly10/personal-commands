param([Parameter(Mandatory=$true)][string]$SourceRoot,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
. (Join-Path $SourceRoot 'windows-maintenance-readiness.ps1')
. (Join-Path $SourceRoot 'windows-signed-driver.ps1')
$hostname=(Get-CimInstance Win32_ComputerSystem).Name
$request=[pscustomobject]@{plan='signed_driver_install';driverZipPath='C:\Users\Komlan\Downloads\chipset.zip';driverZipSha256=('a'*64);driverInfPath='Vendor/Device.inf';deviceHardwareId='PCI\VEN_8086&DEV_A3B1';expectedHostname=$hostname;fingerprint=''}
function Set-Fingerprint($r){$parts=@($r.plan,$r.driverZipPath,$r.driverZipSha256,$r.driverInfPath,$r.deviceHardwareId,$r.expectedHostname);$r.fingerprint=Get-MaintenanceBytesHash ([Text.Encoding]::UTF8.GetBytes(($parts -join [char]0)))}
Set-Fingerprint $request
Assert-SignedDriverRequest $request
$genericRequestAccepted=$true
$request.driverZipSha256='b'*64;$request.driverInfPath='Other/Device.inf';$request.deviceHardwareId='USB\VID_1234&PID_5678';Set-Fingerprint $request
Assert-SignedDriverRequest $request
$secondPackageAccepted=$true
$request.driverZipPath='C:\Users\Komlan\Downloads\other.zip'
$fingerprintRejected=$false;try{Assert-SignedDriverRequest $request}catch{$fingerprintRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_REQUEST_CHANGED'}
$request.driverZipPath='C:\Users\Komlan\Downloads\chipset.zip';Set-Fingerprint $request
$request.expectedHostname='OTHER-PC';Set-Fingerprint $request
$hostnameRejected=$false;try{Assert-SignedDriverRequest $request}catch{$hostnameRejected=$_.Exception.Message -eq 'MAINTENANCE_TARGET_CHANGED'}
$request.expectedHostname=$hostname;Set-Fingerprint $request
$request.driverInfPath='../escape.inf';Set-Fingerprint $request
$traversalInfRejected=$false;try{Assert-SignedDriverRequest $request}catch{$traversalInfRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_REQUEST_INVALID'}
$request.driverInfPath='Other/Device.inf';Set-Fingerprint $request
$qualifiedDevice=[pscustomobject]@{HardwareID=@('USB\VID_1234&PID_5678');PNPDeviceID='USB\VID_1234&PID_5678\FIXTURE';ConfigManagerErrorCode=28}
$wrongDevice=[pscustomobject]@{HardwareID=@('USB\VID_1234&PID_56780');PNPDeviceID='USB\VID_1234&PID_56780\FIXTURE';ConfigManagerErrorCode=28}
$script:fixtureDevices=@($qualifiedDevice,$wrongDevice)
function Get-CimInstance {param([string]$ClassName) if($ClassName -ne 'Win32_PnPEntity'){throw 'UNEXPECTED_CLASS'};return $script:fixtureDevices}
$exactHardwareMatched=(Get-TargetDriverDevice -HardwareId $request.deviceHardwareId).PNPDeviceID -eq $qualifiedDevice.PNPDeviceID
$wrongPrefixRejected=$false;try{Get-TargetDriverDevice -HardwareId 'USB\VID_1234&PID_567' | Out-Null}catch{$wrongPrefixRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_TARGET_AMBIGUOUS'}
$inf="[Version]`nCatalogFile=Device.cat`n[Models]`nDevice=Install,USB\VID_1234&PID_5678`nOther=Install,USB\VID_9999&PID_9999"
$scope=Get-InfDeviceScope -InfText $inf -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId
$oneRequestedTarget=$scope.Count -eq 1 -and $scope[0].instanceId -eq $qualifiedDevice.PNPDeviceID
$script:fixtureDevices=@($qualifiedDevice,$qualifiedDevice)
$ambiguousRejected=$false;try{Get-InfDeviceScope -InfText $inf -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId | Out-Null}catch{$ambiguousRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_TARGET_AMBIGUOUS'}
$script:fixtureDevices=@($qualifiedDevice,$wrongDevice)
$commentOnlyRejected=$false;try{Get-InfDeviceScope -InfText "[Models]`n;Device=Install,USB\VID_1234&PID_5678" -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId | Out-Null}catch{$commentOnlyRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_INF_MISMATCH'}
$disabled=[pscustomobject]@{HardwareID=@('USB\VID_1234&PID_5678');PNPDeviceID='USB\VID_1234&PID_5678\DISABLED';ConfigManagerErrorCode=22}
$script:fixtureDevices=@($disabled)
$disabledRejected=$false;try{Get-InfDeviceScope -InfText $inf -InfPath $request.driverInfPath -RequestedId $request.deviceHardwareId | Out-Null}catch{$disabledRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_MODEL_SCOPE_UNVERIFIED'}
Add-Type -AssemblyName System.IO.Compression
function New-TestZip([string]$Name,[string]$Content) {$stream=New-Object IO.MemoryStream;$archive=New-Object IO.Compression.ZipArchive($stream,[IO.Compression.ZipArchiveMode]::Create,$true);$entry=$archive.CreateEntry($Name);$writer=New-Object IO.StreamWriter($entry.Open());try{$writer.Write($Content)}finally{$writer.Dispose();$archive.Dispose()};$bytes=$stream.ToArray();$stream.Dispose();return ,$bytes}
function New-MaintenanceProtectedDirectory([string]$Path,[string]$ReaderSid){$null=New-Item -ItemType Directory -Path $Path -ErrorAction Stop}
function Write-MaintenanceProtectedBytes([string]$Path,[byte[]]$Bytes,[string]$ReaderSid){[IO.File]::WriteAllBytes($Path,$Bytes)}
function Test-AdministratorOwnedPath([string]$Path){return Test-Path -LiteralPath $Path}
$good=New-TestZip 'INF/device.inf' 'USB\VID_1234&PID_5678'
$goodRoot=Join-Path $OutputRoot 'good';$null=New-Item -ItemType Directory -Path $goodRoot
$expanded=Expand-ProtectedDriverZip -Bytes $good -TaskRoot $goodRoot -ReaderSid 'fixture' -AssertActive {}
$exactInf=([IO.File]::ReadAllText((Join-Path $expanded 'INF\device.inf')) -eq 'USB\VID_1234&PID_5678')
$evil=New-TestZip '../outside.inf' 'bad';$badRoot=Join-Path $OutputRoot 'bad';$null=New-Item -ItemType Directory -Path $badRoot
$traversalRejected=$false;try{Expand-ProtectedDriverZip -Bytes $evil -TaskRoot $badRoot -ReaderSid 'fixture' -AssertActive {} | Out-Null}catch{$traversalRejected=$_.Exception.Message -eq 'MAINTENANCE_DRIVER_ARCHIVE_INVALID'}
$noOutside= -not (Test-Path -LiteralPath (Join-Path $OutputRoot 'outside.inf'))
$stopRoot=Join-Path $OutputRoot 'stop';$null=New-Item -ItemType Directory -Path $stopRoot
$stopped=$false;try{Expand-ProtectedDriverZip -Bytes $good -TaskRoot $stopRoot -ReaderSid 'fixture' -AssertActive {throw 'OWNER_CONTROL_STOPPED'} | Out-Null}catch{$stopped=$_.Exception.Message -eq 'OWNER_CONTROL_STOPPED'}
[ordered]@{genericRequestAccepted=$genericRequestAccepted;secondPackageAccepted=$secondPackageAccepted;fingerprintRejected=$fingerprintRejected;hostnameRejected=$hostnameRejected;traversalInfRejected=$traversalInfRejected;exactHardwareMatched=$exactHardwareMatched;wrongPrefixRejected=$wrongPrefixRejected;oneRequestedTarget=$oneRequestedTarget;ambiguousRejected=$ambiguousRejected;commentOnlyRejected=$commentOnlyRejected;disabledRejected=$disabledRejected;exactInf=$exactInf;traversalRejected=$traversalRejected;noOutside=$noOutside;stopped=$stopped;driverInstalled=$false;installedBrokerChanged=$false} | ConvertTo-Json -Compress
