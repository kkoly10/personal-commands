# Registry mutation primitive used only with the fixed HKLM target below.
# Tests exercise the same backup/write/readback logic on a disposable HKCU key.
function Invoke-PortableOsValueReset {
  param([Microsoft.Win32.RegistryKey]$Key,[string]$BackupPath,[scriptblock]$AssertActive,[string]$ProtectedReaderSid='')
  $name='PortableOperatingSystem'
  if($null -eq $Key){throw 'PORTABLE_OS_KEY_UNAVAILABLE'}
  if($Key.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::DWord){throw 'PORTABLE_OS_VALUE_TYPE_INVALID'}
  $before=$Key.GetValue($name,$null,[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if($before -eq 0){return [ordered]@{changed=$false;before=0;after=0;registryValueVerified=$true;backupCreated=$false}}
  if($before -ne 1){throw 'PORTABLE_OS_PRECONDITION_FAILED'}
  & $AssertActive
  $backup=[ordered]@{version=1;key=$Key.Name;name=$name;kind='DWord';before=1;createdAt=[DateTime]::UtcNow.ToString('o')}
  $bytes=[Text.Encoding]::UTF8.GetBytes(($backup | ConvertTo-Json -Compress))
  if($ProtectedReaderSid){Write-MaintenanceProtectedBytes -Path $BackupPath -Bytes $bytes -ReaderSid $ProtectedReaderSid}
  else {
    $handle=[IO.File]::Open($BackupPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try{$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
  }
  $saved=[IO.File]::ReadAllBytes($BackupPath)
  if([Convert]::ToBase64String($saved) -cne [Convert]::ToBase64String($bytes)){throw 'PORTABLE_OS_BACKUP_UNVERIFIED'}
  & $AssertActive
  if($Key.GetValue($name) -ne 1 -or $Key.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::DWord){throw 'PORTABLE_OS_TARGET_CHANGED'}
  $Key.SetValue($name,0,[Microsoft.Win32.RegistryValueKind]::DWord)
  $Key.Flush()
  if($Key.GetValue($name) -ne 0 -or $Key.GetValueKind($name) -ne [Microsoft.Win32.RegistryValueKind]::DWord){throw 'PORTABLE_OS_READBACK_FAILED'}
  $sha=[Security.Cryptography.SHA256]::Create()
  try{$backupHash=([BitConverter]::ToString($sha.ComputeHash($saved))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
  return [ordered]@{changed=$true;before=1;after=0;registryValueVerified=$true;backupCreated=$true;backupSha256=$backupHash}
}
function Invoke-FixedPortableOsReset {
  param([string]$ExpectedHostname,[string]$TaskRoot,[scriptblock]$AssertActive,[string]$ProtectedReaderSid='')
  if([string]::IsNullOrWhiteSpace($ExpectedHostname) -or $ExpectedHostname -ine [Environment]::MachineName){throw 'PORTABLE_OS_TARGET_MISMATCH'}
  $systemRoot=[Environment]::GetFolderPath([Environment+SpecialFolder]::Windows)
  $letter=[IO.Path]::GetPathRoot($systemRoot).Substring(0,1)
  $volume=Get-CimInstance -ClassName Win32_LogicalDisk -Filter ("DeviceID='"+$letter+":'")
  if($null -eq $volume -or $volume.DriveType -ne 3){throw 'PORTABLE_OS_FIXED_DISK_REQUIRED'}
  $partition=Get-Partition -DriveLetter $letter -ErrorAction Stop
  $disk=Get-Disk -Number $partition.DiskNumber -ErrorAction Stop
  if($null -eq $disk -or [string]$disk.BusType -in @('USB','SD','MMC','Unknown') -or -not $disk.IsBoot){throw 'PORTABLE_OS_INTERNAL_BOOT_DISK_REQUIRED'}
  & $AssertActive
  $hive=[Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine,[Microsoft.Win32.RegistryView]::Registry64)
  $key=$null
  try{
    $key=$hive.OpenSubKey('SYSTEM\CurrentControlSet\Control',$true)
    $result=Invoke-PortableOsValueReset -Key $key -BackupPath (Join-Path $TaskRoot 'portable-os-before.json') -AssertActive $AssertActive -ProtectedReaderSid $ProtectedReaderSid
    $readback=$hive.OpenSubKey('SYSTEM\CurrentControlSet\Control',$false)
    try{if($null -eq $readback -or $readback.GetValue('PortableOperatingSystem') -ne 0){throw 'PORTABLE_OS_READBACK_FAILED'}}finally{if($readback){$readback.Dispose()}}
    return $result
  } finally {if($key){$key.Dispose()};$hive.Dispose()}
}
