param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
$env:PSModulePath=Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\v1.0\Modules'
. (Join-Path $PSScriptRoot 'windows-maintenance-readiness.ps1')
$before=Get-MaintenanceBrokerReadiness $StateDirectory
if($before.ready){[ordered]@{ready=$true;startRequested=$false;newElevationRequested=$false}|ConvertTo-Json -Compress;exit 0}
if($before.storageVerified -ne $true -or $before.reasonCode -cne 'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'){throw 'MAINTENANCE_EXISTING_ENROLLMENT_REQUIRED'}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$root=$before.installRoot
$taskName='PersonalCommands-Maintenance-'+$sid
$service=New-Object -ComObject 'Schedule.Service';$service.Connect();$task=$service.GetFolder('\').GetTask($taskName)
$definition=$task.Definition
$principal=$definition.Principal.UserId
if($principal -notmatch '^S-1-'){$principal=([Security.Principal.NTAccount]$principal).Translate([Security.Principal.SecurityIdentifier]).Value}
if($principal -cne $sid -or $definition.Principal.RunLevel -ne 1 -or $definition.Principal.LogonType -ne 3 -or $definition.Actions.Count -ne 1 -or -not $task.Enabled){throw 'MAINTENANCE_EXISTING_TASK_CHANGED'}
$action=$definition.Actions.Item(1)
$system=[Environment]::GetFolderPath('System')
$suffix='-ExecutionPolicy Bypass -File "'+(Join-Path $root 'src\platform\windows-maintenance-broker.ps1')+'" -InstallRoot "'+$root+'"'
$allowedArguments=@(('-NoLogo -NoProfile -NonInteractive '+$suffix),('-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden '+$suffix))
if($action.Type -ne 0 -or [IO.Path]::GetFullPath($action.Path) -ine (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -or $allowedArguments -cnotcontains $action.Arguments){throw 'MAINTENANCE_EXISTING_TASK_CHANGED'}
# Run only the already-enrolled immutable action. The task's owner read/run
# grant supplies this restart; there is no elevation verb or task replacement.
$started=$false
if($task.GetInstances(0).Count -eq 0){$null=$task.Run($null);$started=$true}
$ready=$before
for($attempt=0;$attempt -lt 40;$attempt++){$ready=Get-MaintenanceBrokerReadiness $StateDirectory;if($ready.ready){break};Start-Sleep -Milliseconds 250}
[ordered]@{ready=($ready.ready -eq $true);startRequested=$started;newElevationRequested=$false;reasonCode=$ready.reasonCode}|ConvertTo-Json -Compress
