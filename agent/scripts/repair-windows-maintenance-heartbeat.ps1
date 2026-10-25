param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
# Owner/setup operation for the exact PR 30 heartbeat defect. Never exposed as
# a task-time elevation tool, arbitrary patch command, or generic updater.
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
$sid=$identity.User.Value
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$oldHash='b43664d0ed73beb3345ca963ea52496d8bc2a03addc4c6f333259d601665cd63'
$newHash='c7aaeb0ca21551ecf2b8196eae359e0e19ef16d893e4d4948df6ebb0ccf2955c'
$source=Join-Path $PSScriptRoot '..\src\platform\windows-maintenance-readiness.ps1'
$stream=[IO.File]::OpenRead($source)
try {
  if($stream.Length -gt 131072){throw 'MAINTENANCE_REPAIR_SOURCE_INVALID'}
  $memory=New-Object IO.MemoryStream
  try{$buffer=New-Object byte[] 4096;while(($read=$stream.Read($buffer,0,$buffer.Length)) -gt 0){if($memory.Length+$read -gt 131072){throw 'MAINTENANCE_REPAIR_SOURCE_INVALID'};$memory.Write($buffer,0,$read)};$bytes=$memory.ToArray()}finally{$memory.Dispose()}
} finally {$stream.Dispose()}
$sha=[Security.Cryptography.SHA256]::Create()
try{$capturedHash=([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
if($capturedHash -cne $newHash){throw 'MAINTENANCE_REPAIR_SOURCE_CHANGED'}
# Execute the captured, hash-bound helper bytes, never reread a writable source.
. ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString($bytes)))
Assert-MaintenanceCanonicalPath $state
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$enrollment=Read-MaintenanceJson (Join-Path $state 'maintenance-executor.json') 16384
$taskName='PersonalCommands-Maintenance-'+$sid
if($enrollment.version -ne 1 -or $enrollment.ownerSid -cne $sid -or [IO.Path]::GetFullPath($enrollment.installRoot) -ine $root -or $enrollment.taskName -cne $taskName){throw 'MAINTENANCE_REPAIR_BINDING_CHANGED'}
Assert-MaintenanceCanonicalPath $root
foreach($entry in @((Split-Path $root -Parent),$root,(Join-Path $root 'broker-manifest.json'),(Join-Path $root 'runs'))){if(-not (Test-AdministratorOwnedPath $entry)){throw 'MAINTENANCE_REPAIR_STORAGE_UNVERIFIED'}}
$manifestPath=Join-Path $root 'broker-manifest.json'
$manifestBytes=Read-MaintenanceBytes $manifestPath
$manifest=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($manifestBytes))
if($manifest.version -ne 2 -or $manifest.processHostContractVersion -ne 2 -or $manifest.ownerSid -cne $sid -or [IO.Path]::GetFullPath($manifest.stateDirectory) -ine $state){throw 'MAINTENANCE_REPAIR_BINDING_CHANGED'}
$expected=@{
 'windows-maintenance.ps1'='85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59'
 'windows-maintenance-broker.ps1'='651e56ca28b2e92da7a3050cfe8297317d51d4d991667f3697f9b3657930e437'
 'windows-portable-os.ps1'='c20eb8ecf09a7955a200c151e9095a41352382a42d49bf14d87453b936196f97'
}
foreach($name in $expected.Keys){$file=Join-Path $root ('src\platform\'+$name);if(-not (Test-AdministratorOwnedPath $file) -or $manifest.hashes.$name -cne $expected[$name] -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $expected[$name]){throw 'MAINTENANCE_REPAIR_VERSION_UNSUPPORTED'}}
$destination=Join-Path $root 'src\platform\windows-maintenance-readiness.ps1'
$installedHash=(Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
if(-not (Test-AdministratorOwnedPath $destination) -or $installedHash -notin @($oldHash,$newHash) -or $manifest.hashes.'windows-maintenance-readiness.ps1' -cne $installedHash){throw 'MAINTENANCE_REPAIR_VERSION_UNSUPPORTED'}
$hostFile=Join-Path $root 'bin\windows\ProcessHost.exe'
if(-not (Test-AdministratorOwnedPath $hostFile) -or (Get-FileHash -LiteralPath $hostFile -Algorithm SHA256).Hash.ToLowerInvariant() -cne $manifest.processHostSha256){throw 'MAINTENANCE_REPAIR_STORAGE_UNVERIFIED'}
$service=New-Object -ComObject 'Schedule.Service';$service.Connect();$task=$service.GetFolder('\').GetTask($taskName)
$definition=$task.Definition
$principal=$definition.Principal.UserId
if($principal -notmatch '^S-1-'){$principal=([Security.Principal.NTAccount]$principal).Translate([Security.Principal.SecurityIdentifier]).Value}
$action=$definition.Actions.Item(1)
$system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
$expectedArguments='-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+(Join-Path $root 'src\platform\windows-maintenance-broker.ps1')+'" -InstallRoot "'+$root+'"'
if($principal -cne $sid -or $definition.Principal.RunLevel -ne 1 -or $definition.Principal.LogonType -ne 3 -or $definition.Actions.Count -ne 1 -or $action.Type -ne 0 -or [IO.Path]::GetFullPath($action.Path) -ine (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -or $action.Arguments -cne $expectedArguments -or -not $task.Enabled){throw 'MAINTENANCE_REPAIR_TASK_CHANGED'}
if($installedHash -ceq $newHash){$ready=Get-MaintenanceBrokerReadiness $state;[ordered]@{repaired=$false;alreadyCorrected=$true;ready=$ready.ready;reasonCode=$ready.reasonCode;perTaskPrompt=$false} | ConvertTo-Json -Compress;exit 0}
# Refuse to interrupt any incomplete privileged operation. Bounded inspection
# also treats an oversized or unrecognized spool as requiring reconciliation.
$count=0
foreach($job in [IO.Directory]::EnumerateDirectories((Join-Path $root 'runs'))){$count++;if($count -gt 512){throw 'MAINTENANCE_REPAIR_RECONCILIATION_REQUIRED'};$result=Join-Path $job 'result.json';if(-not (Test-AdministratorOwnedPath $job) -or -not (Test-Path -LiteralPath $result) -or (Read-MaintenanceJson $result).state -notin @('completed','failed','cancelled')){throw 'MAINTENANCE_REPAIR_BUSY'}}
$backup=Join-Path $root 'heartbeat-repair-v1'
if(Test-Path -LiteralPath $backup){throw 'MAINTENANCE_REPAIR_RECONCILIATION_REQUIRED'}
New-MaintenanceProtectedDirectory -Path $backup -ReaderSid $sid
$originalBytes=Read-MaintenanceBytes $destination 131072
Write-MaintenanceProtectedBytes -Path (Join-Path $backup 'readiness-before.ps1') -Bytes $originalBytes -ReaderSid $sid
Write-MaintenanceProtectedBytes -Path (Join-Path $backup 'manifest-before.json') -Bytes $manifestBytes -ReaderSid $sid
function Set-RepairProtectedBytes([string]$Path,[byte[]]$Value) {
  if(-not (Test-AdministratorOwnedPath $Path)){throw 'MAINTENANCE_REPAIR_STORAGE_UNVERIFIED'}
  $temporary=Join-Path ([IO.Path]::GetDirectoryName($Path)) ('pc-repair-'+[Guid]::NewGuid().ToString('N')+'.tmp')
  Write-MaintenanceProtectedBytes -Path $temporary -Bytes $Value -ReaderSid $sid
  [IO.File]::Replace($temporary,$Path,[NullString]::Value)
}
$changed=$false;$receipt=[ordered]@{version=1;repair='heartbeat-null-backup-v1';ownerSid=$sid;startedAt=[DateTime]::UtcNow.ToString('o');oldSha256=$oldHash;newSha256=$newHash;ready=$false;rollbackAttempted=$false;globalUacChanged=$false}
try {
  $task.Enabled=$false
  if($task.State -eq 4){$task.Stop(0)}
  for($attempt=0;$attempt -lt 40 -and $task.State -eq 4;$attempt++){Start-Sleep -Milliseconds 250}
  if($task.State -eq 4){throw 'MAINTENANCE_REPAIR_TASK_DID_NOT_STOP'}
  $changed=$true
  Set-RepairProtectedBytes $destination $bytes
  $manifest.hashes.'windows-maintenance-readiness.ps1'=$newHash
  Write-MaintenanceProtectedJson -Path $manifestPath -Value $manifest -ReaderSid $sid -Replace
  $task.Enabled=$true;$null=$task.Run($null)
  $ready=$null
  for($attempt=0;$attempt -lt 40;$attempt++){$ready=Get-MaintenanceBrokerReadiness $state;if($ready.ready){break};Start-Sleep -Milliseconds 250}
  if(-not $ready.ready){throw 'MAINTENANCE_REPAIR_STARTUP_UNVERIFIED'}
  $first=Read-MaintenanceJson (Join-Path $root 'status.json') 8192
  Start-Sleep -Milliseconds 2000
  $ready=Get-MaintenanceBrokerReadiness $state;$second=Read-MaintenanceJson (Join-Path $root 'status.json') 8192
  if(-not $ready.ready -or $first.pid -ne $second.pid -or [long]$second.observedAt -le [long]$first.observedAt){throw 'MAINTENANCE_REPAIR_HEARTBEAT_NOT_ADVANCING'}
  $receipt.ready=$true;$receipt.pid=$ready.pid;$receipt.reasonCode=$ready.reasonCode;$receipt.heartbeatAdvanced=$true
} catch {
  $receipt.reasonCode=if($_.Exception.Message -match '^MAINTENANCE_[A-Z_]+$'){$_.Exception.Message}else{'MAINTENANCE_REPAIR_FAILED'}
  if($changed){$receipt.rollbackAttempted=$true;try{$task.Enabled=$false;if($task.State -eq 4){$task.Stop(0)};Set-RepairProtectedBytes $destination $originalBytes;Set-RepairProtectedBytes $manifestPath $manifestBytes;$receipt.rollbackRestored=$true}catch{$receipt.rollbackRestored=$false}}
} finally {
  $task.Enabled=$true
  $receipt.completedAt=[DateTime]::UtcNow.ToString('o')
  Write-MaintenanceProtectedJson -Path (Join-Path $backup 'repair-outcome.json') -Value $receipt -ReaderSid $sid
}
$receipt | ConvertTo-Json -Compress
if(-not $receipt.ready){exit 1}
