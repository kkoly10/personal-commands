param([Parameter(Mandatory=$true)][string]$StateDirectory,[string]$AdminPublicKeyJwk='',[string]$AdminDeviceId='')
$ErrorActionPreference='Stop'
$env:PSModulePath=[IO.Path]::Combine([Environment]::GetFolderPath([Environment+SpecialFolder]::System),'WindowsPowerShell\v1.0\Modules')
# Owner/setup entry point, never an MCP tool or a task-time elevation prompt.
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
$sid=$identity.User.Value
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$agentRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
. (Join-Path $agentRoot 'src\platform\windows-maintenance-readiness.ps1')
Assert-MaintenanceCanonicalPath $state
if(-not (Get-Item -LiteralPath $state -Force).PSIsContainer){throw 'MAINTENANCE_STATE_INVALID'}
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$taskName='PersonalCommands-Maintenance-'+$sid
$service=New-Object -ComObject 'Schedule.Service'
$service.Connect()
$folder=$service.GetFolder('\')
$existingTask=$null;try{$existingTask=$folder.GetTask($taskName)}catch{}
if((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath (Join-Path $state 'maintenance-executor.json')) -or $null -ne $existingTask){throw 'MAINTENANCE_ALREADY_ENROLLED_REVIEW_REQUIRED'}
$adminEnabled= -not [string]::IsNullOrWhiteSpace($AdminPublicKeyJwk)
if($adminEnabled -ne (-not [string]::IsNullOrWhiteSpace($AdminDeviceId))){throw 'ADMIN_ENROLLMENT_INCOMPLETE'}
if($adminEnabled){
 if($AdminDeviceId -notmatch '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'){throw 'ADMIN_DEVICE_ID_INVALID'}
 $adminKey=ConvertFrom-Json -InputObject $AdminPublicKeyJwk
 if($adminKey.kty -cne 'RSA' -or $adminKey.alg -cne 'RS256' -or [string]$adminKey.n -notmatch '^[A-Za-z0-9_-]{512,}$' -or [string]$adminKey.e -notmatch '^[A-Za-z0-9_-]{4,}$'){throw 'ADMIN_PUBLIC_KEY_INVALID'}
}
$files=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1')
if($adminEnabled){$files+=@('windows-admin-ticket.ps1','windows-admin-exec.ps1')}
$source=@{}
foreach($name in $files){$source[$name]=Read-MaintenanceBytes (Join-Path $agentRoot ('src\platform\'+$name)) 131072}
$source['ProcessHost.exe']=Read-MaintenanceBytes (Join-Path $agentRoot 'bin\windows\ProcessHost.exe') 8388608
$parent=Split-Path $root -Parent
if(Test-Path -LiteralPath $parent){Assert-MaintenanceCanonicalPath $parent;if(-not (Test-AdministratorOwnedPath $parent)){throw 'MAINTENANCE_PARENT_UNPROTECTED'}}else{New-MaintenanceProtectedDirectory -Path $parent -ReaderSid 'S-1-5-32-545'}
New-MaintenanceProtectedDirectory -Path $root -ReaderSid $sid
$directories=@('src','src\platform','bin','bin\windows','runs')
if($adminEnabled){$directories+='admin-nonces'}
foreach($relative in $directories){New-MaintenanceProtectedDirectory -Path (Join-Path $root $relative) -ReaderSid $sid}
$hashes=[ordered]@{}
foreach($name in $files){$destination=Join-Path $root ('src\platform\'+$name);Write-MaintenanceProtectedBytes -Path $destination -Bytes $source[$name] -ReaderSid $sid;$hashes[$name]=Get-MaintenanceBytesHash $source[$name]}
$hostFile=Join-Path $root 'bin\windows\ProcessHost.exe'
Write-MaintenanceProtectedBytes -Path $hostFile -Bytes $source['ProcessHost.exe'] -ReaderSid $sid
$contractText=& $hostFile --capabilities
if($LASTEXITCODE -ne 0){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
$contract=ConvertFrom-Json -InputObject ($contractText -join '')
if($contract.version -ne 2 -or $contract.ownerLifetimeBinding -ne $true -or $contract.atomicJobAssignment -ne $true -or ($adminEnabled -and $contract.workingDirectory -ne $true)){throw 'WINDOWS_PROCESS_HOST_OUTDATED'}
$manifest=[ordered]@{version=2;ownerSid=$sid;stateDirectory=$state;hashes=$hashes;processHostSha256=(Get-MaintenanceBytesHash $source['ProcessHost.exe']);processHostContractVersion=2;processHostWorkingDirectory=$true;createdAt=[DateTime]::UtcNow.ToString('o')}
if($adminEnabled){$manifest.adminTicketVersion=1;$manifest.adminDeviceId=$AdminDeviceId;$manifest.adminPublicKey=[ordered]@{kty='RSA';alg='RS256';n=[string]$adminKey.n;e=[string]$adminKey.e}}
Write-MaintenanceProtectedJson -Path (Join-Path $root 'broker-manifest.json') -Value $manifest -ReaderSid $sid
$broker=Join-Path $root 'src\platform\windows-maintenance-broker.ps1'
if($root -match '["\r\n]' -or $broker -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}
$definition=$service.NewTask(0)
$definition.RegistrationInfo.Description=$(if($adminEnabled){'Owner-enrolled Personal Commands maintenance executor with cloud-signed exact administrator jobs.'}else{'Owner-enrolled fixed Personal Commands maintenance executor; no arbitrary shell input.'})
$definition.Principal.UserId=$sid
$definition.Principal.LogonType=3
$definition.Principal.RunLevel=1
$definition.Settings.Enabled=$true
$definition.Settings.ExecutionTimeLimit='PT0S'
$definition.Settings.DisallowStartIfOnBatteries=$false
$definition.Settings.StopIfGoingOnBatteries=$false
$definition.Settings.MultipleInstances=2
$definition.Settings.RestartCount=3
$definition.Settings.RestartInterval='PT1M'
$trigger=$definition.Triggers.Create(9)
$trigger.UserId=$sid;$trigger.Enabled=$true
$action=$definition.Actions.Create(0)
$system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
$action.Path=Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe'
$action.Arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$root+'"'
# Set task ownership and DACL atomically when registering; the standard user
# receives read/run, not permission to substitute a highest-privilege action.
$descriptor='O:BAG:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;'+$sid+')'
$registered=$folder.RegisterTaskDefinition($taskName,$definition,2,$sid,$null,3,$descriptor)
$enrollment=[ordered]@{version=1;ownerSid=$sid;installRoot=$root;taskName=$taskName}
$enrollmentPath=Join-Path $state 'maintenance-executor.json'
$handle=[IO.File]::Open($enrollmentPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$bytes=[Text.Encoding]::UTF8.GetBytes(($enrollment|ConvertTo-Json -Compress));$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
$null=$registered.Run($null)
$ready=$null
for($attempt=0;$attempt -lt 20;$attempt++){$ready=Get-MaintenanceBrokerReadiness -StateDirectory $state;if($ready.ready){break};Start-Sleep -Milliseconds 500}
[ordered]@{enrolled=$true;ready=($ready.ready -eq $true);reasonCode=$ready.reasonCode;taskName=$taskName;perTaskPrompt=$false;adminTicketEnabled=($ready.adminTicketEnabled -eq $true);stateDirectory=$state} | ConvertTo-Json -Compress
