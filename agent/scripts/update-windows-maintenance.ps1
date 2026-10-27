param([Parameter(Mandatory=$true)][string]$StateDirectory,[string]$AdminPublicKeyJwk='',[string]$AdminDeviceId='')
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
# This is a local administrator setup operation, never an MCP task or an
# unprivileged recovery path. It does not modify the registered task action.
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
$sid=$identity.User.Value
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$agentRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $agentRoot 'src\platform\windows-maintenance-readiness.ps1')
Assert-MaintenanceCanonicalPath $state
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$taskName='PersonalCommands-Maintenance-'+$sid
$updateMutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceUpdate-'+$sid))
$updateHeld=$false
try{$updateHeld=$updateMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$updateHeld=$true}
if(-not $updateHeld){$updateMutex.Dispose();throw 'MAINTENANCE_UPDATE_IN_PROGRESS'}
try {
$enrollment=Read-MaintenanceJson (Join-Path $state 'maintenance-executor.json') 16384
if($enrollment.version -ne 1 -or $enrollment.ownerSid -cne $sid -or $enrollment.taskName -cne $taskName -or [IO.Path]::GetFullPath($enrollment.installRoot) -ine $root){throw 'MAINTENANCE_ENROLLMENT_CHANGED'}
foreach($entry in @((Split-Path $root -Parent),$root,(Join-Path $root 'src'),(Join-Path $root 'src\platform'),(Join-Path $root 'runs'),(Join-Path $root 'broker-manifest.json'))){if(-not (Test-AdministratorOwnedPath $entry)){throw 'MAINTENANCE_INSTALLATION_UNPROTECTED'}}
Assert-MaintenanceCanonicalPath $root
$allowed=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1')
function Update-Destination([string]$Name){
 if($Name -eq 'broker-manifest.json'){return (Join-Path $root $Name)}
 if($Name -eq 'ProcessHost.exe'){return (Join-Path $root 'bin\windows\ProcessHost.exe')}
 if($Name -notin $allowed){throw 'MAINTENANCE_UPDATE_MEMBER_INVALID'}
 return (Join-Path $root ('src\platform\'+$Name))
}
$payloadNames=@($allowed)+@('ProcessHost.exe')
$updates=Join-Path $root 'updates'
# A prior power loss can leave a mixed protected source tree. Recover from
# the administrator-owned journal before consulting the current manifest.
if(Test-Path -LiteralPath $updates){
 if(-not (Test-AdministratorOwnedPath $updates)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
 foreach($prior in @(Get-ChildItem -LiteralPath $updates -Directory -Force)){
  if(-not (Test-AdministratorOwnedPath $prior.FullName)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}
  $journalPath=Join-Path $prior.FullName 'journal.json'
  if(-not (Test-Path -LiteralPath $journalPath)){continue}
  if(-not (Test-AdministratorOwnedPath $journalPath)){throw 'MAINTENANCE_UPDATE_JOURNAL_UNPROTECTED'}
  $journal=Read-MaintenanceJson $journalPath 16384
  if($journal.state -ne 'pending'){continue}
  $oldFiles=@($journal.oldNames)
  if($journal.version -ne 1 -or $journal.ownerSid -cne $sid -or $journal.installRoot -ine $root -or $journal.taskName -cne $taskName -or $journal.oldManifestSha256 -notmatch '^[a-f0-9]{64}$' -or @($oldFiles | Where-Object {$_ -notin $allowed}).Count -ne 0){throw 'MAINTENANCE_UPDATE_JOURNAL_INVALID'}
  $backupRoot=Join-Path $prior.FullName 'backup'
  if(-not (Test-AdministratorOwnedPath $backupRoot)){throw 'MAINTENANCE_UPDATE_JOURNAL_INVALID'}
  $service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\');$task=$folder.GetTask($taskName)
  $brokerPath=Join-Path $root 'src\platform\windows-maintenance-broker.ps1'
  $expectedArguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$brokerPath+'" -InstallRoot "'+$root+'"'
  $taskAction=$task.Definition.Actions.Item(1)
  if($task.Definition.Principal.UserId -cne $sid -or $task.Definition.Principal.RunLevel -ne 1 -or $task.Definition.Actions.Count -ne 1 -or $taskAction.Arguments -cne $expectedArguments){throw 'MAINTENANCE_TASK_CHANGED'}
  foreach($job in @(Get-ChildItem -LiteralPath (Join-Path $root 'runs') -Directory -Force)){if(-not (Test-Path -LiteralPath (Join-Path $job.FullName 'result.json')) -or (Read-MaintenanceJson (Join-Path $job.FullName 'result.json')).state -notin @('completed','failed','cancelled')){throw 'MAINTENANCE_JOB_UNCONFIRMED'}}
  $effectLock=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance');$effectHeld=$false
  try{$effectHeld=$effectLock.WaitOne(0)}catch [Threading.AbandonedMutexException]{$effectHeld=$true}
  if(-not $effectHeld){$effectLock.Dispose();throw 'MAINTENANCE_ACTIVE_EFFECT'}
  try{
  try{$task.Stop(0)}catch{if($task.State -eq 4){throw}}
  $lock=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$sid));$locked=$false
  try{
   try{$locked=$lock.WaitOne(15000)}catch [Threading.AbandonedMutexException]{$locked=$true}
   if(-not $locked){throw 'MAINTENANCE_BROKER_DID_NOT_STOP'}
   foreach($job in @(Get-ChildItem -LiteralPath (Join-Path $root 'runs') -Directory -Force)){if(-not (Test-Path -LiteralPath (Join-Path $job.FullName 'result.json')) -or (Read-MaintenanceJson (Join-Path $job.FullName 'result.json')).state -notin @('completed','failed','cancelled')){throw 'MAINTENANCE_JOB_UNCONFIRMED'}}
   foreach($name in @($payloadNames)+@('broker-manifest.json')){
    $destination=Update-Destination $name
    $backupFile=Join-Path $backupRoot $name
    if(Test-Path -LiteralPath $backupFile){
     if(-not (Test-AdministratorOwnedPath $backupFile)){throw 'MAINTENANCE_UPDATE_JOURNAL_INVALID'}
     if(Test-Path -LiteralPath $destination){[IO.File]::Move($destination,(Join-Path $prior.FullName ('failed-'+$name+'-'+[Guid]::NewGuid().ToString('N'))))}
     [IO.File]::Move($backupFile,$destination)
    }elseif($name -notin @('broker-manifest.json','ProcessHost.exe') -and $name -notin $oldFiles -and (Test-Path -LiteralPath $destination)){
     [IO.File]::Move($destination,(Join-Path $prior.FullName ('failed-'+$name+'-'+[Guid]::NewGuid().ToString('N'))))
    }
   }
   if((Get-FileHash -LiteralPath (Join-Path $root 'broker-manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant() -cne $journal.oldManifestSha256){throw 'MAINTENANCE_UPDATE_RECOVERY_UNVERIFIED'}
   $restored=Read-MaintenanceJson (Join-Path $root 'broker-manifest.json')
   foreach($name in $oldFiles){$file=Join-Path $root ('src\platform\'+$name);if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $restored.hashes.$name){throw 'MAINTENANCE_UPDATE_RECOVERY_UNVERIFIED'}}
   if((Get-FileHash -LiteralPath (Join-Path $root 'bin\windows\ProcessHost.exe') -Algorithm SHA256).Hash.ToLowerInvariant() -cne $restored.processHostSha256){throw 'MAINTENANCE_UPDATE_RECOVERY_UNVERIFIED'}
   $journal.state='recovered';Write-MaintenanceProtectedJson -Path $journalPath -Value $journal -ReaderSid $sid -Replace
  }finally{if($locked){$lock.ReleaseMutex()};$lock.Dispose();try{$null=$task.Run($null)}catch{}}
  }finally{if($effectHeld){$effectLock.ReleaseMutex()};$effectLock.Dispose()}
 }
}
$oldManifest=Read-MaintenanceJson (Join-Path $root 'broker-manifest.json')
if($oldManifest.version -ne 2 -or $oldManifest.ownerSid -cne $sid -or [IO.Path]::GetFullPath($oldManifest.stateDirectory) -ine $state -or $oldManifest.processHostContractVersion -ne 2){throw 'MAINTENANCE_BROKER_BINDING_CHANGED'}
$oldNames=@($oldManifest.hashes.PSObject.Properties.Name)
$required=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1')
if($oldNames.Count -lt 4 -or @($oldNames | Where-Object {$_ -notin $allowed}).Count -ne 0 -or @($required | Where-Object {$_ -notin $oldNames}).Count -ne 0){throw 'MAINTENANCE_BROKER_MANIFEST_INVALID'}
foreach($name in $oldNames){
 $file=Join-Path $root ('src\platform\'+$name)
 if(-not (Test-AdministratorOwnedPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.hashes.$name){throw 'MAINTENANCE_SOURCE_CHANGED'}
}
$hostFile=Join-Path $root 'bin\windows\ProcessHost.exe'
if(-not (Test-AdministratorOwnedPath $hostFile) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.processHostSha256){throw 'MAINTENANCE_PROCESS_HOST_CHANGED'}
function Assert-NoUnfinishedJobs {
 foreach($job in @(Get-ChildItem -LiteralPath (Join-Path $root 'runs') -Directory -Force)){
  if(-not (Test-AdministratorOwnedPath $job.FullName)){throw 'MAINTENANCE_JOB_UNPROTECTED'}
  $resultPath=Join-Path $job.FullName 'result.json'
  if(-not (Test-Path -LiteralPath $resultPath)){throw 'MAINTENANCE_JOB_UNCONFIRMED'}
  if(-not (Test-AdministratorOwnedPath $resultPath) -or (Read-MaintenanceJson $resultPath).state -notin @('completed','failed','cancelled')){throw 'MAINTENANCE_JOB_UNCONFIRMED'}
 }
}
# Refuse before stopping the service. Recheck under the broker mutex to close
# the race with a newly claimed task, without interrupting active maintenance.
$effectMutex=New-Object Threading.Mutex($false,'Global\PersonalCommands.WindowsMaintenance')
$effectHeld=$false
try{$effectHeld=$effectMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$effectHeld=$true}
if(-not $effectHeld){$effectMutex.Dispose();throw 'MAINTENANCE_ACTIVE_EFFECT'}
try {
Assert-NoUnfinishedJobs
$service=New-Object -ComObject 'Schedule.Service';$service.Connect();$folder=$service.GetFolder('\')
$task=$folder.GetTask($taskName)
$definition=$task.Definition
$action=$definition.Actions.Item(1)
$expectedBroker=Join-Path $root 'src\platform\windows-maintenance-broker.ps1'
$expectedArguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$expectedBroker+'" -InstallRoot "'+$root+'"'
$systemPowerShell=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::System)) 'WindowsPowerShell\v1.0\powershell.exe'
if($definition.Principal.UserId -cne $sid -or $definition.Principal.RunLevel -ne 1 -or $definition.Principal.LogonType -ne 3 -or $definition.Actions.Count -ne 1 -or $action.Path -ine $systemPowerShell -or $action.Arguments -cne $expectedArguments){throw 'MAINTENANCE_TASK_CHANGED'}
$adminEnabled=$false;$adminKey=$null;$adminDevice=''
if($oldManifest.PSObject.Properties['adminTicketVersion'] -and $oldManifest.adminTicketVersion -eq 1){$adminEnabled=$true;$adminKey=$oldManifest.adminPublicKey;$adminDevice=$oldManifest.adminDeviceId}
if(([string]::IsNullOrWhiteSpace($AdminPublicKeyJwk)) -ne ([string]::IsNullOrWhiteSpace($AdminDeviceId))){throw 'ADMIN_ENROLLMENT_INCOMPLETE'}
if(-not [string]::IsNullOrWhiteSpace($AdminPublicKeyJwk)){
 $requested=ConvertFrom-Json -InputObject $AdminPublicKeyJwk
 if($AdminDeviceId -cnotmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' -or $requested.kty -cne 'RSA' -or $requested.alg -cne 'RS256' -or [string]$requested.n -notmatch '^[A-Za-z0-9_-]{512,}$' -or [string]$requested.e -notmatch '^[A-Za-z0-9_-]{4,}$'){throw 'ADMIN_ENROLLMENT_INVALID'}
 if($adminEnabled -and ($adminDevice -cne $AdminDeviceId -or $adminKey.n -cne $requested.n -or $adminKey.e -cne $requested.e)){throw 'ADMIN_TRUST_ROTATION_REQUIRES_REENROLLMENT'}
 $adminEnabled=$true;$adminKey=$requested;$adminDevice=$AdminDeviceId
}
$source=@{};$hashes=[ordered]@{}
foreach($name in $allowed){$bytes=Read-MaintenanceBytes (Join-Path $agentRoot ('src\platform\'+$name)) 131072;$source[$name]=$bytes;$hashes[$name]=Get-MaintenanceBytesHash $bytes}
$source['ProcessHost.exe']=Read-MaintenanceBytes (Join-Path $agentRoot 'bin\windows\ProcessHost.exe') 8388608
$newManifest=[ordered]@{version=2;ownerSid=$sid;stateDirectory=$state;hashes=$hashes;processHostSha256=(Get-MaintenanceBytesHash $source['ProcessHost.exe']);processHostWorkingDirectory=$true;processHostContractVersion=2;createdAt=$oldManifest.createdAt;updatedAt=[DateTime]::UtcNow.ToString('o');previousManifestSha256=(Get-FileHash -LiteralPath (Join-Path $root 'broker-manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant()}
if($adminEnabled){$newManifest.adminTicketVersion=1;$newManifest.adminDeviceId=$adminDevice;$newManifest.adminPublicKey=[ordered]@{kty='RSA';alg='RS256';n=[string]$adminKey.n;e=[string]$adminKey.e};$nonceRoot=Join-Path $root 'admin-nonces';if(Test-Path -LiteralPath $nonceRoot){if(-not(Test-AdministratorOwnedPath $nonceRoot)){throw 'ADMIN_NONCE_STORAGE_UNPROTECTED'}}else{New-MaintenanceProtectedDirectory -Path $nonceRoot -ReaderSid $sid}}
if(Test-Path -LiteralPath $updates){if(-not (Test-AdministratorOwnedPath $updates)){throw 'MAINTENANCE_UPDATE_PATH_UNPROTECTED'}}else{New-MaintenanceProtectedDirectory -Path $updates -ReaderSid $sid}
$transaction=Join-Path $updates ([Guid]::NewGuid().ToString('N'))
New-MaintenanceProtectedDirectory -Path $transaction -ReaderSid $sid
$staged=Join-Path $transaction 'staged';$backup=Join-Path $transaction 'backup'
New-MaintenanceProtectedDirectory -Path $staged -ReaderSid $sid
New-MaintenanceProtectedDirectory -Path $backup -ReaderSid $sid
foreach($name in $payloadNames){Write-MaintenanceProtectedBytes -Path (Join-Path $staged $name) -Bytes $source[$name] -ReaderSid $sid}
$stagedHost=Join-Path $staged 'ProcessHost.exe'
$contractText=& $stagedHost --capabilities
if($LASTEXITCODE -ne 0){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
$contract=ConvertFrom-Json -InputObject ($contractText -join '')
if($contract.version -ne 2 -or $contract.ownerLifetimeBinding -ne $true -or $contract.atomicJobAssignment -ne $true -or $contract.workingDirectory -ne $true){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
Write-MaintenanceProtectedJson -Path (Join-Path $staged 'broker-manifest.json') -Value $newManifest -ReaderSid $sid
$journalPath=Join-Path $transaction 'journal.json'
$journal=[ordered]@{version=1;state='pending';ownerSid=$sid;taskName=$taskName;installRoot=$root;oldNames=$oldNames;oldManifestSha256=$newManifest.previousManifestSha256;createdAt=[DateTime]::UtcNow.ToString('o')}
Write-MaintenanceProtectedJson -Path $journalPath -Value $journal -ReaderSid $sid
$mutex=New-Object Threading.Mutex($false,('Global\PCMaintenanceBroker-'+$sid))
$held=$false;$changed=New-Object 'Collections.Generic.List[string]';$committed=$false;$stopped=$false
try {
 try{$task.Stop(0);$stopped=$true}catch{if($task.State -eq 4){throw}}
 try{$held=$mutex.WaitOne(15000)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(-not $held){throw 'MAINTENANCE_BROKER_DID_NOT_STOP'}
 # No active or uncertain repair can cross a source update. An old run without
 # a terminal protected receipt requires separate reconciliation first.
 Assert-NoUnfinishedJobs
 foreach($name in @($payloadNames)+@('broker-manifest.json')){
  $destination=Update-Destination $name
  if(Test-Path -LiteralPath $destination){[IO.File]::Move($destination,(Join-Path $backup $name))}
  $changed.Add($name)
  [IO.File]::Move((Join-Path $staged $name),$destination)
 }
 $held=$false;$mutex.ReleaseMutex()
 $null=$task.Run($null)
 $ready=$null
 for($attempt=0;$attempt -lt 30;$attempt++){$ready=Get-MaintenanceBrokerReadiness -StateDirectory $state;if($ready.ready -and $ready.sourceSha256 -ceq $hashes['windows-maintenance.ps1']){break};Start-Sleep -Milliseconds 500}
 if(-not $ready.ready -or $ready.sourceSha256 -cne $hashes['windows-maintenance.ps1'] -or $ready.processHostSha256 -cne $newManifest.processHostSha256 -or ($adminEnabled -and $ready.adminTicketEnabled -ne $true)){throw 'MAINTENANCE_UPDATED_BROKER_NOT_READY'}
 $journal.state='committed';Write-MaintenanceProtectedJson -Path $journalPath -Value $journal -ReaderSid $sid -Replace
 $committed=$true
 [ordered]@{updated=$true;ready=$true;taskName=$taskName;sourceSha256=$ready.sourceSha256;protectedBackup=$backup;perTaskPrompt=$false;administratorSetupRequired=$true} | ConvertTo-Json -Compress
} catch {
 $errorCode=$_.Exception.Message
 if($changed.Count -gt 0){
  try{$task.Stop(0)}catch{}
  if(-not $held){try{$held=$mutex.WaitOne(15000)}catch [Threading.AbandonedMutexException]{$held=$true}}
  if(-not $held){throw 'MAINTENANCE_ROLLBACK_BROKER_BUSY'}
  for($index=$changed.Count-1;$index -ge 0;$index--){
   $name=$changed[$index]
   $destination=Update-Destination $name
   if(Test-Path -LiteralPath $destination){[IO.File]::Move($destination,(Join-Path $transaction ('failed-'+$name)))}
   $prior=Join-Path $backup $name
   if(Test-Path -LiteralPath $prior){[IO.File]::Move($prior,$destination)}
  }
  foreach($name in $oldNames){$file=Join-Path $root ('src\platform\'+$name);if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.hashes.$name){throw 'MAINTENANCE_ROLLBACK_FAILED'}}
 }
 if((Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $oldManifest.processHostSha256 -or (Get-FileHash -LiteralPath (Join-Path $root 'broker-manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant() -cne $newManifest.previousManifestSha256){throw 'MAINTENANCE_ROLLBACK_FAILED'}
 $journal.state='recovered';Write-MaintenanceProtectedJson -Path $journalPath -Value $journal -ReaderSid $sid -Replace
 throw $errorCode
} finally {
 if($held){try{$mutex.ReleaseMutex()}catch{}}
 $mutex.Dispose()
 if(-not $committed -and $stopped){try{$null=$task.Run($null)}catch{}}
}
} finally {if($effectHeld){$effectMutex.ReleaseMutex()};$effectMutex.Dispose()}
} finally {
 if($updateHeld){try{$updateMutex.ReleaseMutex()}catch{}}
 $updateMutex.Dispose()
}
