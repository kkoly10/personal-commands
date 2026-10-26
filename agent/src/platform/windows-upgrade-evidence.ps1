# Read-only, fixed Windows upgrade evidence for the enrolled maintenance broker.
# This library is hash-pinned by the administrator-owned broker manifest. Its
# production entry point accepts no paths or commands from a remote caller.
function Get-UpgradeShortText($Value,[int]$Maximum=120) {
 $text=[string]$Value
 $text=$text -replace '[\x00-\x1f\x7f]',' '
 if($text.Length -gt $Maximum){$text=$text.Substring(0,$Maximum)}
 return $text
}
function Get-UpgradeHardwareModel($Value) {
 $text=Get-UpgradeShortText $Value 240
 $parts=$text.Split('\')
 if($parts.Count -lt 2){return ''}
 $model=($parts[0]+'\'+$parts[1]).ToUpperInvariant()
 if($model -notmatch '^[A-Z0-9_&.+-]+\\[A-Z0-9_&.+-]{3,200}$'){return ''}
 return $model
}
function Get-UpgradeConversionState([int]$Code) {
 # Win32_EncryptableVolume.GetConversionStatus: 1 is fully encrypted and
 # 2 is encryption in progress, unlike a tempting zero-based progress order.
 switch($Code){0{'decrypted'} 1{'encrypted'} 2{'encrypting'} 3{'decrypting'} 4{'paused_encrypting'} 5{'paused_decrypting'} default{'unknown'}}
}
function Get-UpgradeLogLine([string]$Line) {
 if($Line -match '(?i)(password|passphrase|secret|token|authorization|credential|recovery[\s_-]*(key|password)|private[\s_-]*key|api[_-]?key|bearer|key[\s_-]*protector)'){return '[REDACTED_SENSITIVE_LINE]'}
 $safe=$Line -replace '(?i)https?://\S+','[URL]'
 $safe=$safe -replace '(?i)[A-Z]:\\Users\\[^\\\r\n]+','[USER_HOME]'
 $safe=$safe -replace '[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}','[EMAIL]'
 $safe=$safe -replace '(?<![A-Za-z0-9])[A-Za-z0-9_+\/=-]{24,}(?![A-Za-z0-9])','[OPAQUE]'
 return Get-UpgradeShortText $safe 180
}
function Get-UpgradeLogSample([string]$Name,[string]$Path,[int]$MaximumBytes=4194304) {
 $result=[ordered]@{name=$Name;state='unavailable';tailBytes=0;truncated=$false;lines=@()}
 try {
  if(-not (Test-Path -LiteralPath $Path -PathType Leaf)){return $result}
  Assert-MaintenanceCanonicalPath $Path
  $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
  if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){$result.state='reparse_denied';return $result}
  $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
  try {
   $start=[Math]::Max(0,$stream.Length-$MaximumBytes)
   $result.truncated=$start -gt 0
   $result.tailBytes=[int]($stream.Length-$start)
   $null=$stream.Seek($start,[IO.SeekOrigin]::Begin)
   $reader=New-Object IO.StreamReader($stream,[Text.Encoding]::UTF8,$true,4096,$true)
   try {
    if($start -gt 0){$null=$reader.ReadLine()}
    $previous='';$after=$false;$priorityAfter=$false
    $samples=New-Object Collections.Generic.List[string]
    $priority=New-Object Collections.Generic.List[string]
    while($null -ne ($line=$reader.ReadLine())){
     $isAnchor=$line -match '(?i)(0xC1900101|0x20017|0x80070652|!!!|#E\d+|\berror\b|\bfailed\b|rollback)'
     $isPriority=$line -match '(?i)(0xC1900101|0x20017)'
     if($isAnchor){
      if($previous){$samples.Add((Get-UpgradeLogLine $previous))}
      $samples.Add((Get-UpgradeLogLine $line));$after=$true
      if($isPriority){if($previous){$priority.Add((Get-UpgradeLogLine $previous))};$priority.Add((Get-UpgradeLogLine $line));$priorityAfter=$true}
     }elseif($after){$samples.Add((Get-UpgradeLogLine $line));$after=$false;if($priorityAfter){$priority.Add((Get-UpgradeLogLine $line));$priorityAfter=$false}}
     $previous=$line
     if($samples.Count -gt 36){$samples.RemoveRange(0,$samples.Count-36)}
     if($priority.Count -gt 12){$priority.RemoveRange(0,$priority.Count-12)}
    }
    $first=@($priority | Select-Object -Last 6)
    $latest=@($samples | Select-Object -Last 12)
    $result.lines=@($first)+@($latest)
    $result.state='sampled'
   }finally{$reader.Dispose()}
  }finally{$stream.Dispose()}
 }catch{$result.state='read_error';$result.lines=@()}
 return $result
}
function Get-UpgradeFirmwareType {
 try {
  if(-not ('PCMaintenance.FirmwareQuery' -as [type])){
   Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace PCMaintenance {
 public static class FirmwareQuery {
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFirmwareType(out int value);
  public static int Read() {int value=0; if(!GetFirmwareType(out value))throw new InvalidOperationException("FIRMWARE_QUERY_FAILED"); return value;}
 }
}
'@
  }
  $kind=[PCMaintenance.FirmwareQuery]::Read()
  if($kind -eq 1){return 'bios'}
  if($kind -eq 2){return 'uefi'}
 }catch{}
 return 'unknown'
}
function Get-WindowsUpgradeEvidence([scriptblock]$AssertActive={}) {
 & $AssertActive
 $firmware=Get-UpgradeFirmwareType
 $secure=[ordered]@{capability='unknown';state='unknown';reasonCode='NOT_QUERIED'}
 try {
  $enabled=Confirm-SecureBootUEFI -ErrorAction Stop
  $secure.capability='supported';$secure.state=if($enabled){'enabled'}else{'disabled'};$secure.reasonCode='OS_READBACK'
 }catch {
  $secure.capability=if($firmware -eq 'bios'){'unsupported'}else{'unknown'}
  $secure.reasonCode=if($firmware -eq 'bios'){'LEGACY_FIRMWARE'}else{'QUERY_UNAVAILABLE'}
 }
 $tpm=[ordered]@{state='unknown';present=$null;ready=$null;version='unknown';reasonCode='QUERY_UNAVAILABLE'}
 try {
  $value=Get-Tpm -ErrorAction Stop
  $tpm.present=[bool]$value.TpmPresent;$tpm.ready=[bool]$value.TpmReady
  $tpm.state=if($tpm.present){'present'}else{'absent'}
  $tpm.reasonCode='OS_READBACK'
  if($tpm.present){
   $spec=(Get-CimInstance -Namespace 'root\CIMV2\Security\MicrosoftTpm' -ClassName Win32_Tpm -OperationTimeoutSec 10 -ErrorAction Stop | Select-Object -First 1).SpecVersion
   if($spec -match '(^|[,\s])2\.0([,\s]|$)'){$tpm.version='2.0'}
   elseif($spec -match '(^|[,\s])1\.2([,\s]|$)'){$tpm.version='1.2'}
  }
 }catch{if($tpm.reasonCode -eq 'OS_READBACK'){$tpm.reasonCode='VERSION_QUERY_UNAVAILABLE'}}
 $bitlocker=New-Object Collections.Generic.List[object]
 & $AssertActive
 try {
  foreach($volume in @(Get-CimInstance -Namespace 'root\CIMV2\Security\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -OperationTimeoutSec 10 -ErrorAction Stop)){
   if($bitlocker.Count -ge 16){break}
   $drive=if($volume.DriveLetter -match '^[A-Z]:$'){$volume.DriveLetter.ToUpperInvariant()}else{'unnamed'}
   $protection='unknown';$conversion='unknown';$percentage=$null
   try{$status=Invoke-CimMethod -InputObject $volume -MethodName GetProtectionStatus -OperationTimeoutSec 10 -ErrorAction Stop;if($null -eq $status.ReturnValue -or [int]$status.ReturnValue -ne 0){throw 'BITLOCKER_PROTECTION_QUERY_FAILED'};$protection=switch([int]$status.ProtectionStatus){0{'off'} 1{'on'} 2{'unknown'} default{'unknown'}}}catch{}
   try{$status=Invoke-CimMethod -InputObject $volume -MethodName GetConversionStatus -OperationTimeoutSec 10 -ErrorAction Stop;if($null -eq $status.ReturnValue -or [int]$status.ReturnValue -ne 0){throw 'BITLOCKER_CONVERSION_QUERY_FAILED'};$conversion=Get-UpgradeConversionState ([int]$status.ConversionStatus);if($null -ne $status.EncryptionPercentage){$percentage=[int]$status.EncryptionPercentage}} catch{}
   $bitlocker.Add([ordered]@{drive=$drive;protection=$protection;conversion=$conversion;encryptionPercentage=$percentage})
  }
  $bitlockerState='read'
 }catch{$bitlockerState='unavailable';$bitlocker.Clear()}
 $drivers=New-Object Collections.Generic.List[object]
 $driversTruncated=$false;$driverState='unavailable'
 & $AssertActive
 try {
  $critical=@('HDC','SCSIAdapter','System','DiskDrive','Display','Net','USB','Computer','SecurityDevices')
  $entries=@(Get-CimInstance Win32_PnPSignedDriver -OperationTimeoutSec 10 -ErrorAction Stop | Where-Object { $critical -contains $_.DeviceClass -or $_.IsSigned -eq $false } | Sort-Object @{Expression={if($_.IsSigned -eq $false){0}else{1}}},DeviceClass,DeviceID)
  $driversTruncated=$entries.Count -gt 48
  foreach($entry in @($entries | Select-Object -First 48)){
   $model=Get-UpgradeHardwareModel $entry.DeviceID
   $drivers.Add([ordered]@{hardwareModel=$model;class=(Get-UpgradeShortText $entry.DeviceClass 48);inf=(Get-UpgradeShortText $entry.InfName 64);provider=(Get-UpgradeShortText $entry.DriverProviderName 72);version=(Get-UpgradeShortText $entry.DriverVersion 40);signed=if($null -eq $entry.IsSigned){$null}else{[bool]$entry.IsSigned};signer=(Get-UpgradeShortText $entry.Signer 72)})
  }
  $driverState='read'
 }catch{$drivers.Clear()}
 $problems=New-Object Collections.Generic.List[object]
 & $AssertActive
 try {
  foreach($entry in @(Get-CimInstance Win32_PnPEntity -Filter 'ConfigManagerErrorCode <> 0' -OperationTimeoutSec 10 -ErrorAction Stop | Select-Object -First 24)){
   $problems.Add([ordered]@{hardwareModel=(Get-UpgradeHardwareModel $entry.DeviceID);problemCode=[int]$entry.ConfigManagerErrorCode;class=(Get-UpgradeShortText $entry.PNPClass 48)})
  }
  $problemState='read'
 }catch{$problems.Clear();$problemState='unavailable'}
 $root=[IO.Path]::GetPathRoot([Environment]::GetFolderPath([Environment+SpecialFolder]::Windows))
 if($root -notmatch '^[A-Z]:\\$'){throw 'UPGRADE_EVIDENCE_SYSTEM_ROOT_INVALID'}
 & $AssertActive
 $panther=Get-UpgradeLogSample 'panther_setuperr' (Join-Path $root '$WINDOWS.~BT\Sources\Panther\setuperr.log')
 & $AssertActive
 $pantherActions=Get-UpgradeLogSample 'panther_setupact' (Join-Path $root '$WINDOWS.~BT\Sources\Panther\setupact.log')
 & $AssertActive
 $rollback=Get-UpgradeLogSample 'rollback_setupact' (Join-Path $root '$WINDOWS.~BT\Sources\Rollback\setupact.log')
 & $AssertActive
 $rollbackDevices=Get-UpgradeLogSample 'rollback_setupapi_dev' (Join-Path $root '$WINDOWS.~BT\Sources\Rollback\setupapi\setupapi.dev.log')
 & $AssertActive
 $setupapi=Get-UpgradeLogSample 'setupapi_dev' (Join-Path $root 'Windows\INF\setupapi.dev.log')
 $logs=@($panther,$pantherActions,$rollback,$rollbackDevices,$setupapi)
 $evidence=[ordered]@{version=1;captureTime=[DateTime]::UtcNow.ToString('o');firmware=$firmware;secureBoot=$secure;tpm=$tpm;bitlocker=[ordered]@{state=$bitlockerState;volumes=$bitlocker.ToArray()};drivers=[ordered]@{state=$driverState;truncated=$driversTruncated;items=$drivers.ToArray()};problemDevices=[ordered]@{state=$problemState;items=$problems.ToArray()};logs=$logs;receiptTruncated=$false}
 # The protected receipt reader has a 32 KiB ceiling. Keep the whole result
 # well below it even when Windows returns unusually long driver metadata.
 while(([Text.Encoding]::UTF8.GetByteCount(($evidence | ConvertTo-Json -Depth 10 -Compress))) -gt 20000){
  $evidence.receiptTruncated=$true
  if($evidence.drivers.items.Count -gt 0){$count=$evidence.drivers.items.Count;$evidence.drivers.items=if($count -eq 1){@()}else{@($evidence.drivers.items[0..($count-2)])};$evidence.drivers.truncated=$true;continue}
  $target=@($evidence.logs | Where-Object {$_.lines.Count -gt 0} | Select-Object -First 1)
  if($target.Count -gt 0){$count=$target[0].lines.Count;$target[0].lines=if($count -eq 1){@()}else{@($target[0].lines[0..($count-2)])};continue}
  break
 }
 return $evidence
}
