param([Parameter(Mandatory=$true)][string]$Library,[Parameter(Mandatory=$true)][string]$OutputRoot)
$ErrorActionPreference='Stop'
. $Library
$id=[Guid]::NewGuid().ToString('N')
$subkey='Software\PersonalCommandsOwnedTests\'+$id
$key=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($subkey)
function Check([bool]$value,[string]$message){if(-not $value){throw $message}}
try {
 $backup=Join-Path $OutputRoot 'fixture-backup.json'
 $key.SetValue('PortableOperatingSystem',1,[Microsoft.Win32.RegistryValueKind]::DWord)
 $result=Invoke-PortableOsValueReset -Key $key -BackupPath $backup -AssertActive {}
 Check ($result.changed -and $result.registryValueVerified -and $key.GetValue('PortableOperatingSystem') -eq 0) 'First registry readback failed'
 $bytes=[IO.File]::ReadAllBytes($backup);$saved=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($bytes))
 Check ($saved.before -eq 1 -and $saved.key -eq $key.Name -and $saved.name -eq 'PortableOperatingSystem') 'Original backup was not retained'
 $again=Invoke-PortableOsValueReset -Key $key -BackupPath $backup -AssertActive {}
 Check (-not $again.changed -and $again.after -eq 0) 'Already-correct state was rewritten'
 Check ([Convert]::ToBase64String([IO.File]::ReadAllBytes($backup)) -ceq [Convert]::ToBase64String($bytes)) 'Original backup changed'
 $key.SetValue('PortableOperatingSystem',1,[Microsoft.Win32.RegistryValueKind]::DWord)
 $blocked=$false;try{Invoke-PortableOsValueReset -Key $key -BackupPath $backup -AssertActive {}|Out-Null}catch{$blocked=$true}
 Check ($blocked -and $key.GetValue('PortableOperatingSystem') -eq 1) 'Existing backup was overwritten'
 $key.SetValue('PortableOperatingSystem','1',[Microsoft.Win32.RegistryValueKind]::String)
 $blocked=$false;try{Invoke-PortableOsValueReset -Key $key -BackupPath (Join-Path $OutputRoot 'type.json') -AssertActive {}|Out-Null}catch{$blocked=$_.Exception.Message -eq 'PORTABLE_OS_VALUE_TYPE_INVALID'}
 Check $blocked 'Non-DWORD value was accepted'
 $key.SetValue('PortableOperatingSystem',1,[Microsoft.Win32.RegistryValueKind]::DWord)
 $script:calls=0;$cancel={ $script:calls++;if($script:calls -eq 2){throw 'FIXTURE_CANCELLED'} }
 $blocked=$false;try{Invoke-PortableOsValueReset -Key $key -BackupPath (Join-Path $OutputRoot 'cancel.json') -AssertActive $cancel|Out-Null}catch{$blocked=$_.Exception.Message -eq 'FIXTURE_CANCELLED'}
 Check ($blocked -and $key.GetValue('PortableOperatingSystem') -eq 1 -and (Test-Path -LiteralPath (Join-Path $OutputRoot 'cancel.json'))) 'Cancellation did not preserve original state'
 $script:calls=0;$change={ $script:calls++;if($script:calls -eq 2){$key.SetValue('PortableOperatingSystem',2,[Microsoft.Win32.RegistryValueKind]::DWord)} }
 $blocked=$false;try{Invoke-PortableOsValueReset -Key $key -BackupPath (Join-Path $OutputRoot 'changed.json') -AssertActive $change|Out-Null}catch{$blocked=$_.Exception.Message -eq 'PORTABLE_OS_TARGET_CHANGED'}
 Check ($blocked -and $key.GetValue('PortableOperatingSystem') -eq 2) 'Changed target was overwritten'
 $blocked=$false;try{Invoke-FixedPortableOsReset -ExpectedHostname 'PC-INTENTIONALLY-WRONG-HOST' -TaskRoot $OutputRoot -AssertActive {}|Out-Null}catch{$blocked=$_.Exception.Message -eq 'PORTABLE_OS_TARGET_MISMATCH'}
 Check $blocked 'Wrong machine was accepted'
 [ordered]@{ownedRegistryFixture=$true;backupVerified=$true;changedExactlyOneDword=$true;readbackVerified=$true;repeatDidNotWrite=$true;existingBackupPreserved=$true;invalidTypeRejected=$true;cancellationPreservedOriginal=$true;changedTargetRejected=$true;wrongMachineRejected=$true;systemRegistryTouched=$false} | ConvertTo-Json -Compress
} finally {$key.Dispose();[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($subkey,$false)}
