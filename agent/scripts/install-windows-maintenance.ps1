param([Parameter(Mandatory=$true)][string]$StateDirectory)
$ErrorActionPreference='Stop'
# Owner/setup entry point only. It is NOT an MCP tool, does not request or
# approve UAC, and cannot bootstrap itself from an unprivileged agent token.
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'}
$sid=$identity.User.Value
$state=[IO.Path]::GetFullPath($StateDirectory)
$profile=[IO.Path]::GetFullPath([Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)).TrimEnd('\')+'\'
if(-not $state.StartsWith($profile,[StringComparison]::OrdinalIgnoreCase)){throw 'MAINTENANCE_OWNER_STATE_REQUIRED'}
$stateItem=Get-Item -LiteralPath $state -Force
if(-not $stateItem.PSIsContainer -or ($stateItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'MAINTENANCE_STATE_INVALID'}
$agentRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$root=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\'+$sid)
$taskName='PersonalCommands-Maintenance-'+$sid
if((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath (Join-Path $state 'maintenance-executor.json')) -or (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)){throw 'MAINTENANCE_ALREADY_ENROLLED_REVIEW_REQUIRED'}
$sourceFiles=@('windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1')
$hostSource=Join-Path $agentRoot 'bin\windows\ProcessHost.exe'
foreach($file in @($hostSource)+@($sourceFiles | ForEach-Object {Join-Path $agentRoot ('src\platform\'+$_)})){if(-not (Test-Path -LiteralPath $file -PathType Leaf)){throw 'MAINTENANCE_SOURCE_INCOMPLETE'}}
. (Join-Path $agentRoot 'src\platform\windows-maintenance-readiness.ps1')
$parent=Split-Path $root -Parent
if(Test-Path -LiteralPath $parent){if(-not (Test-AdministratorOwnedPath $parent)){throw 'MAINTENANCE_PARENT_UNPROTECTED'}}else{
 New-Item -ItemType Directory -Path $parent | Out-Null
 $parentAcl=New-Object Security.AccessControl.DirectorySecurity;$parentAcl.SetAccessRuleProtection($true,$false);$parentAcl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544')
 foreach($entry in @(@('S-1-5-32-544','FullControl'),@('S-1-5-18','FullControl'),@('S-1-5-32-545','ReadAndExecute'))){$rule=New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$entry[0]),$entry[1],'ContainerInherit,ObjectInherit','None','Allow');$parentAcl.AddAccessRule($rule)}
 Set-Acl -LiteralPath $parent -AclObject $parentAcl
}
New-Item -ItemType Directory -Path $root -Force | Out-Null
$acl=New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true,$false)
$acl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544')
foreach($pair in @(@('S-1-5-32-544','FullControl'),@('S-1-5-18','FullControl'),@($sid,'ReadAndExecute'))){$rule=New-Object Security.AccessControl.FileSystemAccessRule(([Security.Principal.SecurityIdentifier]$pair[0]),$pair[1],'ContainerInherit,ObjectInherit','None','Allow');$acl.AddAccessRule($rule)}
Set-Acl -LiteralPath $root -AclObject $acl
New-Item -ItemType Directory -Path (Join-Path $root 'src\platform'),(Join-Path $root 'bin\windows') | Out-Null
$hashes=[ordered]@{}
foreach($name in $sourceFiles){$destination=Join-Path $root ('src\platform\'+$name);Copy-Item -LiteralPath (Join-Path $agentRoot ('src\platform\'+$name)) -Destination $destination;$hashes[$name]=(Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()}
Copy-Item -LiteralPath $hostSource -Destination (Join-Path $root 'bin\windows\ProcessHost.exe')
$utf8=New-Object Text.UTF8Encoding($false)
$manifest=[ordered]@{version=1;ownerSid=$sid;stateDirectory=$state;hashes=$hashes;processHostSha256=(Get-FileHash -LiteralPath $hostSource -Algorithm SHA256).Hash.ToLowerInvariant();createdAt=[DateTime]::UtcNow.ToString('o')}
[IO.File]::WriteAllText((Join-Path $root 'broker-manifest.json'),($manifest|ConvertTo-Json -Depth 5 -Compress),$utf8)
foreach($item in @(Get-ChildItem -LiteralPath $root -Recurse -Force)){$itemAcl=Get-Acl -LiteralPath $item.FullName;$itemAcl.SetOwner([Security.Principal.SecurityIdentifier]'S-1-5-32-544');Set-Acl -LiteralPath $item.FullName -AclObject $itemAcl}
$broker=Join-Path $root 'src\platform\windows-maintenance-broker.ps1'
if($root -match '["\r\n]' -or $broker -match '["\r\n]'){throw 'MAINTENANCE_PATH_INVALID'}
$system=[Environment]::GetFolderPath([Environment+SpecialFolder]::System)
$action=New-ScheduledTaskAction -Execute (Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe') -Argument ('-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "'+$broker+'" -InstallRoot "'+$root+'"')
$principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Highest
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $sid
Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Settings $settings -Trigger $trigger -Description 'Owner-enrolled fixed Personal Commands maintenance executor; no arbitrary shell input.' | Out-Null
$enrollment=[ordered]@{version=1;ownerSid=$sid;installRoot=$root;taskName=$taskName}
$enrollmentFile=Join-Path $state 'maintenance-executor.json';$handle=[IO.File]::Open($enrollmentFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try{$bytes=$utf8.GetBytes(($enrollment|ConvertTo-Json -Compress));$handle.Write($bytes,0,$bytes.Length);$handle.Flush($true)}finally{$handle.Dispose()}
Start-ScheduledTask -TaskName $taskName
[ordered]@{enrolled=$true;ready='VERIFY_WITH_SYSTEM_PRIVILEGES';taskName=$taskName;perTaskPrompt=$false;arbitraryElevatedShell=$false;stateDirectory=$state} | ConvertTo-Json -Compress
