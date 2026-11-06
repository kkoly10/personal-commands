param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$sid=$identity.User.Value
function Assert-ReadbackTaskSecurity($Task,[string]$OwnerSid) {
 $descriptor=New-Object Security.AccessControl.RawSecurityDescriptor($Task.GetSecurityDescriptor(7))
 if($descriptor.Owner.Value -cne 'S-1-5-32-544' -or $descriptor.Group.Value -cne 'S-1-5-32-544' -or
  -not $descriptor.ControlFlags.HasFlag([Security.AccessControl.ControlFlags]::DiscretionaryAclPresent) -or
  $descriptor.DiscretionaryAcl.Count -lt 3 -or $descriptor.DiscretionaryAcl.Count -gt 4){throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
 $required=@{'S-1-5-18'=2032127;'S-1-5-32-544'=2032127}
 $ownerMasks=New-Object 'Collections.Generic.List[int]'
 foreach($ace in $descriptor.DiscretionaryAcl){
  if($ace.AceType -ne [Security.AccessControl.AceType]::AccessAllowed -or
   $ace.AceFlags -ne [Security.AccessControl.AceFlags]::None){throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
  if($ace.SecurityIdentifier.Value -ceq $OwnerSid){
   if($ace.AccessMask -notin @(1179817,1179785)){throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
   $ownerMasks.Add([int]$ace.AccessMask)
  }elseif($required.ContainsKey($ace.SecurityIdentifier.Value)){
   if($required[$ace.SecurityIdentifier.Value] -ne $ace.AccessMask){throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
   [void]$required.Remove($ace.SecurityIdentifier.Value)
  }else{throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
 }
 if($required.Count -ne 0 -or $ownerMasks.Count -lt 1 -or $ownerMasks.Count -gt 2 -or
  -not $ownerMasks.Contains(1179817)){throw 'MAINTENANCE_READBACK_TASK_ACL_CHANGED'}
}
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$readiness=Join-Path $root 'src\platform\windows-maintenance-readiness.ps1'
$manifestPath=Join-Path $root 'broker-manifest.json'
foreach($file in @($root,(Join-Path $root 'src'),(Join-Path $root 'src\platform'),$readiness,$manifestPath)){if(-not (Test-Path -LiteralPath $file)){throw 'MAINTENANCE_READBACK_UNAVAILABLE'}}
# The installed helper is immutable to the standard owner account; the
# manifest must hash-bind it before any of its functions are invoked.
foreach($file in @($root,(Join-Path $root 'src'),(Join-Path $root 'src\platform'),$readiness,$manifestPath)){
 $cursor=[IO.Path]::GetFullPath($file)
 while($cursor){$item=Get-Item -LiteralPath $cursor -Force;if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_READBACK_UNPROTECTED'};$parent=[IO.Directory]::GetParent($cursor);if($null -eq $parent){break};$cursor=$parent.FullName}
 $acl=Get-Acl -LiteralPath $file
 if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -cnotin @('S-1-5-18','S-1-5-32-544')){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
 $writeMask=[Security.AccessControl.FileSystemRights]::Write -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership -bor [Security.AccessControl.FileSystemRights]::Delete
 foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){if($rule.AccessControlType -eq 'Allow' -and ($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($rule.FileSystemRights -band $writeMask) -ne 0 -and $rule.IdentityReference.Value -notin @('S-1-5-18','S-1-5-32-544')){throw 'MAINTENANCE_READBACK_UNPROTECTED'}}
}
if((Get-Item -LiteralPath $manifestPath -Force).Length -gt 16384 -or (Get-Item -LiteralPath $readiness -Force).Length -gt 131072){throw 'MAINTENANCE_READBACK_INPUT_TOO_LARGE'}
$manifest=ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($manifestPath,[Text.Encoding]::UTF8))
if($manifest.version -ne 2 -or $manifest.ownerSid -cne $sid -or $manifest.adminTicketVersion -ne 1 -or $manifest.processHostContractVersion -ne 2 -or [IO.Path]::GetFullPath($manifest.stateDirectory) -ine $state -or [string]$manifest.hashes.'windows-maintenance-readiness.ps1' -cnotmatch '^[a-f0-9]{64}$' -or (Get-FileHash -LiteralPath $readiness -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.'windows-maintenance-readiness.ps1'){throw 'MAINTENANCE_READBACK_MANIFEST_INVALID'}
. $readiness
Assert-MaintenanceCanonicalPath $root
Assert-MaintenanceCanonicalPath $PSCommandPath
if(-not (Test-AdministratorOwnedPath $PSCommandPath)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
foreach($file in @($readiness,$manifestPath)){Assert-MaintenanceCanonicalPath $file;if(-not (Test-AdministratorOwnedPath $file)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}}
$adminTicket=Join-Path $root 'src\platform\windows-admin-ticket.ps1'
Assert-MaintenanceCanonicalPath $adminTicket
if(-not (Test-AdministratorOwnedPath $adminTicket) -or (Get-FileHash -LiteralPath $adminTicket -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.hashes.'windows-admin-ticket.ps1'){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
. $adminTicket
Assert-AdminControlActive $state
$taskName='PersonalCommands-Maintenance-'+$sid
$service=New-Object -ComObject 'Schedule.Service';$service.Connect();$task=$service.GetFolder('\').GetTask($taskName)
Assert-MaintenanceTaskDefinition -Definition $task.Definition -ExpectedSid $sid -InstallRoot $root
Assert-ReadbackTaskSecurity $task $sid
$names=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
if(@($manifest.hashes.PSObject.Properties.Name).Count -ne $names.Count -or @($names|Where-Object {$null -eq $manifest.hashes.$_}).Count -ne 0){throw 'MAINTENANCE_READBACK_MANIFEST_INVALID'}
$rows=New-Object Collections.ArrayList
$hostPath=Join-Path $root 'bin\windows\ProcessHost.exe'
$paths=@([pscustomobject]@{path='bin/windows/ProcessHost.exe';full=$hostPath;expected=$manifest.processHostSha256})
foreach($name in $names){$paths+=@([pscustomobject]@{path=('src/platform/'+$name);full=(Join-Path $root ('src\platform\'+$name));expected=$manifest.hashes.$name})}
foreach($entry in $paths){
 Assert-MaintenanceCanonicalPath $entry.full
 if(-not (Test-AdministratorOwnedPath $entry.full)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
 $item=Get-Item -LiteralPath $entry.full -Force
 if($item.PSIsContainer -or $item.Length -lt 1){throw 'MAINTENANCE_READBACK_SOURCE_INVALID'}
 $digest=(Get-FileHash -LiteralPath $entry.full -Algorithm SHA256).Hash.ToLowerInvariant()
 if($digest -cne $entry.expected){throw 'MAINTENANCE_READBACK_SOURCE_CHANGED'}
 [void]$rows.Add([ordered]@{path=$entry.path;sha256=$digest;size=[long]$item.Length;administratorOwned=$true;canonicalPath=$true})
}
$manifestSha=(Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant()
$updates=Join-Path $root 'updates'
Assert-MaintenanceCanonicalPath $updates
if(-not (Test-AdministratorOwnedPath $updates)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
$candidates=New-Object Collections.ArrayList
foreach($directory in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
 Assert-MaintenanceCanonicalPath $directory.FullName
 if(-not (Test-AdministratorOwnedPath $directory.FullName)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
 $journalPath=Join-Path $directory.FullName 'journal.json'
 if(-not (Test-Path -LiteralPath $journalPath)){continue}
 Assert-MaintenanceCanonicalPath $journalPath
 if(-not (Test-AdministratorOwnedPath $journalPath)){throw 'MAINTENANCE_READBACK_UNPROTECTED'}
 $journal=Read-MaintenanceJson $journalPath 16384
 if($journal.state -ceq 'committed' -and $journal.newManifestSha256 -ceq $manifestSha){[void]$candidates.Add([pscustomobject]@{directory=$directory.FullName;journal=$journal})}
}
if($candidates.Count -ne 1){throw 'MAINTENANCE_READBACK_JOURNAL_AMBIGUOUS'}
$candidate=$candidates[0];$journal=$candidate.journal
if($journal.version -ne 1 -or $journal.ownerSid -cne $sid -or $journal.taskName -cne $taskName -or $journal.installRoot -ine $root -or $journal.oldManifestSha256 -cne $manifest.previousManifestSha256 -or $journal.oldManifestSha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'MAINTENANCE_READBACK_JOURNAL_INVALID'}
$backup=Join-Path $candidate.directory 'backup'
Assert-MaintenanceCanonicalPath $backup
if(-not (Test-AdministratorOwnedPath $backup)){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}
$oldManifestFile=Join-Path $backup 'broker-manifest.json'
Assert-MaintenanceCanonicalPath $oldManifestFile
if(-not (Test-AdministratorOwnedPath $oldManifestFile) -or (Get-FileHash -LiteralPath $oldManifestFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $journal.oldManifestSha256){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}
$oldManifest=Read-MaintenanceJson $oldManifestFile 16384
if($oldManifest.version -ne 2 -or $oldManifest.ownerSid -cne $sid -or [IO.Path]::GetFullPath($oldManifest.stateDirectory) -ine $state -or @($journal.oldNames).Count -ne @($oldManifest.hashes.PSObject.Properties.Name).Count -or @($journal.oldNames|Sort-Object -Unique).Count -ne @($journal.oldNames).Count){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}
foreach($name in @($oldManifest.hashes.PSObject.Properties.Name)){if($name -cnotin @($journal.oldNames)){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}}
foreach($name in @($journal.oldNames)){
 if($name -cnotin $names){throw 'MAINTENANCE_READBACK_JOURNAL_INVALID'}
 $file=Join-Path $backup $name
 Assert-MaintenanceCanonicalPath $file
 if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.hashes.$name){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}
}
$oldHost=Join-Path $backup 'ProcessHost.exe'
Assert-MaintenanceCanonicalPath $oldHost
if(-not (Test-AdministratorOwnedPath $oldHost) -or (Get-FileHash -LiteralPath $oldHost -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.processHostSha256){throw 'MAINTENANCE_READBACK_ROLLBACK_UNAVAILABLE'}
Assert-AdminControlActive $state
$broker=Get-MaintenanceBrokerReadiness $state
if($broker.ready -ne $true -or $broker.storageVerified -ne $true -or
 $broker.installRoot -ine $root -or $broker.pid -lt 2 -or
 $broker.sourceSha256 -cne $manifest.hashes.'windows-maintenance.ps1' -or
 $broker.processHostSha256 -cne $manifest.processHostSha256 -or
 $broker.adminTicketEnabled -ne $true -or $broker.adminDeviceId -cne $manifest.adminDeviceId -or
 $task.State -ne 4){throw 'MAINTENANCE_READBACK_BROKER_NOT_READY'}
[ordered]@{schemaVersion=1;kind='windows-protected-installed-readback-v1';deviceId=$manifest.adminDeviceId;manifest=[ordered]@{sha256=$manifestSha;previousManifestSha256=$manifest.previousManifestSha256;ownerSid=$sid;adminDeviceId=$manifest.adminDeviceId;adminTicketVersion=$manifest.adminTicketVersion;processHostContractVersion=$manifest.processHostContractVersion};journal=[ordered]@{state=$journal.state;oldManifestSha256=$journal.oldManifestSha256;newManifestSha256=$journal.newManifestSha256;rollbackAvailable=$true};files=@($rows.ToArray())} | ConvertTo-Json -Depth 8 -Compress
