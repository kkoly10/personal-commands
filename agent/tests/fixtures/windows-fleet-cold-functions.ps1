param(
 [Parameter(Mandatory=$true)][string]$Runner,
 [Parameter(Mandatory=$true)][string]$Watchdog,
 [Parameter(Mandatory=$true)][string]$FixtureRoot
)
# Disposable native fixture. Only extracts function definitions from the real
# candidate scripts. It never invokes either script's transaction entrypoint,
# the installed task, or the installed connection state.
$ErrorActionPreference='Stop'
function Fail([string]$Code){throw $Code}
if(-not [IO.Path]::IsPathRooted($FixtureRoot) -or $FixtureRoot -match '["\r\n]'){throw 'FIXTURE_PATH_INVALID'}
$FixtureRoot=[IO.Path]::GetFullPath($FixtureRoot)
if(-not $FixtureRoot.Contains('pc-cold-adoption-owned-')){throw 'FIXTURE_PATH_NOT_OWNED'}

function Import-ExactFunction([string]$File,[string]$Name){
 $tokens=$null;$errors=$null
 $ast=[Management.Automation.Language.Parser]::ParseFile($File,[ref]$tokens,[ref]$errors)
 if($errors.Count){throw ('PARSE_FAILED:'+ $File)}
 $matches=@($ast.FindAll({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -ceq $Name},$true))
 if($matches.Count -ne 1){throw ('FUNCTION_NOT_UNIQUE:'+ $Name)}
 return $matches[0].Extent.Text
}
foreach($entry in @(
 @($Runner,'Task-Snapshot'),@($Runner,'Assert-TaskIdentity'),
 @($Runner,'Assert-OwnerControls'),@($Runner,'Wait-Supervised'),
 @($Runner,'Wait-Legacy'),@($Watchdog,'Assert-NoSelection'),
 @($Watchdog,'Observe-Supervised')
)){
 Invoke-Expression (Import-ExactFunction $entry[0] $entry[1])
}

$script:checks=New-Object System.Collections.Generic.List[string]
function Check([bool]$Condition,[string]$Name){
 if(-not $Condition){throw ('CHECK_FAILED:'+ $Name)}
 $script:checks.Add($Name)
}
function Expect-Code([scriptblock]$Action,[string]$Code,[string]$Name){
 $seen=$null
 try{$null=& $Action}catch{$seen=$_.Exception.Message}
 if($seen -cne $Code){throw ('CHECK_FAILED:'+ $Name + ':expected=' + $Code + ':actual=' + $seen)}
 $script:checks.Add($Name)
}

# The exact task name is mocked below. No ScheduledTasks cmdlet is invoked.
$script:taskName='Personal Commands Device'
$script:InstallRoot=Join-Path $FixtureRoot 'candidate'
$script:StateDir=Join-Path $FixtureRoot 'state'
$script:sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$script:definition='owned-task-definition-1'
$script:workerPath=Join-Path $InstallRoot 'scripts\start-device.mjs'
$script:task=[pscustomobject]@{
 Actions=@([pscustomobject]@{Execute='C:\Windows\System32\cmd.exe';Arguments='fixture'})
 Principal=[pscustomobject]@{UserId=$sid}
 Settings=[pscustomobject]@{Enabled=$true}
 State='Running'
}
$script:view=[pscustomobject]@{status='connected';processId=21111;updatedAt=[DateTime]::UtcNow.ToString('o')}
$script:status=$null
function Get-ScheduledTask {param([string]$TaskName,[string]$ErrorAction) if($TaskName -cne $script:taskName){throw 'MOCK_TASK_NAME_CHANGED'};return $script:task}
function Get-PcControlWorkerPath {param([string]$StateDir,[string]$TaskName) return $script:workerPath}
function Get-PcDeviceTaskSnapshot {param([string]$TaskName) return [pscustomobject]@{definition=$script:definition;enabled=$script:task.Settings.Enabled}}
function Get-PcConnectionView {param([string]$StateDir,[string]$WorkerPath) return $script:view}
function Read-PcConnectionStatus {param([string]$StateDir) return $script:status}
function ConvertTo-PcUtcTimestamp {param($Value) return [DateTime]::Parse($Value).ToUniversalTime()}
function Get-CimInstance {param([string]$ClassName,[string]$Filter,[string]$ErrorAction) if($ClassName -cne 'Win32_Process' -or $Filter -cne 'ProcessId=22222'){throw 'MOCK_PROCESS_QUERY_CHANGED'};return $script:child}

New-Item -ItemType Directory -Path (Join-Path $StateDir 'runtime') -Force|Out-Null
try{
 Check ((Assert-TaskIdentity $definition).definition -ceq $definition) 'task_identity_accepts_exact_definition'
 Expect-Code {Assert-TaskIdentity 'other-definition'} 'FLEET_COLD_TASK_CHANGED' 'task_identity_refuses_changed_definition'
 $script:workerPath=Join-Path $FixtureRoot 'other\start-device.mjs'
 Expect-Code {Assert-TaskIdentity $definition} 'FLEET_COLD_TASK_CHANGED' 'task_identity_refuses_changed_worker'
 $script:workerPath=Join-Path $InstallRoot 'scripts\start-device.mjs'
 $script:task.Principal.UserId='S-1-5-18'
 Expect-Code {Assert-TaskIdentity $definition} 'FLEET_COLD_TASK_OWNER_MISMATCH' 'task_identity_refuses_changed_owner'
 $script:task.Principal.UserId=$sid

 $null=Assert-OwnerControls
 $script:checks.Add('owner_controls_accept_clean_owned_state')
 [IO.File]::WriteAllText((Join-Path $StateDir 'STOP'),'fixture')
 Expect-Code {Assert-OwnerControls} 'FLEET_COLD_OWNER_CONTROL_ACTIVE' 'owner_controls_preserve_stop'
 Remove-Item -LiteralPath (Join-Path $StateDir 'STOP') -Force
 [IO.File]::WriteAllText((Join-Path $StateDir 'PRIVATE_REMOTE.json'),'{bad json')
 Expect-Code {Assert-OwnerControls} 'FLEET_COLD_OWNER_CONTROL_UNKNOWN' 'owner_controls_refuse_malformed_privacy'
 [IO.File]::WriteAllText((Join-Path $StateDir 'PRIVATE_REMOTE.json'),'{"version":1,"active":true,"epoch":1}')
 Expect-Code {Assert-OwnerControls} 'FLEET_COLD_OWNER_CONTROL_ACTIVE' 'owner_controls_preserve_active_privacy'
 Remove-Item -LiteralPath (Join-Path $StateDir 'PRIVATE_REMOTE.json') -Force

 $expected=[pscustomobject]@{deviceId='11111111-1111-1111-1111-111111111111';sourceCommit=('a'*40);releaseDigest=('b'*64);treeDigest=('c'*64)}
 $script:status=[pscustomobject]@{deviceId=$expected.deviceId;processId=21111;supervisor=[pscustomobject]@{sourceCommit=$expected.sourceCommit;releaseDigest=$expected.releaseDigest;treeDigest=$expected.treeDigest;processId=22222};control=[pscustomobject]@{effectiveMode='full'}}
 Check ((Wait-Supervised $definition $expected 0).status -ceq 'connected') 'supervised_accepts_exact_signed_digest'
 $script:status.supervisor.treeDigest='d'*64
 Expect-Code {Wait-Supervised $definition $expected 0} 'FLEET_COLD_SUPERVISED_CONNECTION_UNVERIFIED' 'supervised_refuses_wrong_tree_digest'
 $script:status.supervisor.treeDigest=$expected.treeDigest
 $script:task.State='Ready'
 $script:status.supervisor=$null
 $script:view.updatedAt=[DateTime]::UtcNow.AddSeconds(3).ToString('o')
 Expect-Code {Wait-Legacy $definition 20000 ([DateTime]::UtcNow) 0} 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED' 'legacy_refuses_nonrunning_task'
 $script:task.State='Running'
 Check ((Wait-Legacy $definition 20000 ([DateTime]::UtcNow.AddSeconds(-1)) 0).processId -eq 21111) 'legacy_accepts_fresh_new_pid'
 Expect-Code {Wait-Legacy $definition 21111 ([DateTime]::UtcNow.AddSeconds(-1)) 0} 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED' 'legacy_refuses_stale_old_pid'
 Expect-Code {Wait-Legacy $definition 20000 ([DateTime]::UtcNow.AddMinutes(1)) 0} 'FLEET_COLD_LEGACY_CONNECTION_UNVERIFIED' 'legacy_refuses_stale_heartbeat'

 $null=Assert-NoSelection
 $script:checks.Add('watchdog_accepts_no_selection')
 [IO.File]::WriteAllText((Join-Path $StateDir 'release-channel.json'),'fixture')
 Expect-Code {Assert-NoSelection} 'FLEET_EXISTING_PRIOR_SELECTION_EXISTS' 'watchdog_refuses_selected_release'
 Remove-Item -LiteralPath (Join-Path $StateDir 'release-channel.json') -Force
 $dispatch=Join-Path $StateDir 'runtime-dispatch'
 New-Item -ItemType Directory -Path $dispatch|Out-Null
 [IO.File]::WriteAllText((Join-Path $dispatch 'work.json'),'fixture')
 Expect-Code {Assert-NoSelection} 'FLEET_EXISTING_PRIOR_SELECTION_EXISTS' 'watchdog_refuses_dispatch_custody'
 Remove-Item -LiteralPath $dispatch -Recurse -Force

 # Observe-Supervised requires a running, enabled task and matching status.
 # The real task identity function has already been tested above; bind its
 # result to this entirely owned object for the observation test.
 function Assert-TaskIdentity {return $script:task}
 $script:status=[pscustomobject]@{deviceId=$expected.deviceId;processId=21111;updatedAt=[DateTime]::UtcNow.ToString('o');supervisor=[pscustomobject]@{sourceCommit=$expected.sourceCommit;releaseDigest=$expected.releaseDigest;treeDigest=$expected.treeDigest;processId=22222};control=[pscustomobject]@{effectiveMode='full'}}
 $script:child=[pscustomobject]@{ParentProcessId=21111;CommandLine=('node "'+(Join-Path $InstallRoot 'src\devices\runtime-child.mjs')+'"');CreationDate=[DateTime]::UtcNow.AddSeconds(-2)}
 Check ((Observe-Supervised $expected).childPid -eq 22222) 'watchdog_accepts_exact_supervised_status'
 $script:status.supervisor.releaseDigest='e'*64
 Expect-Code {Observe-Supervised $expected} 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED' 'watchdog_refuses_wrong_release_digest'
 $script:status.supervisor.releaseDigest=$expected.releaseDigest
 $script:child=$null
 Expect-Code {Observe-Supervised $expected} 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED' 'watchdog_refuses_dead_child'
 $script:child=[pscustomobject]@{ParentProcessId=21112;CommandLine=('node "'+(Join-Path $InstallRoot 'src\devices\runtime-child.mjs')+'"');CreationDate=[DateTime]::UtcNow.AddSeconds(-2)}
 Expect-Code {Observe-Supervised $expected} 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED' 'watchdog_refuses_wrong_child_parent'
 $script:child.ParentProcessId=21111
 $script:child.CreationDate=[DateTime]::UtcNow.AddMinutes(1)
 Expect-Code {Observe-Supervised $expected} 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED' 'watchdog_refuses_stale_status_generation'
 $script:child.CreationDate=[DateTime]::UtcNow.AddSeconds(-2)
 $script:task.State='Ready'
 Expect-Code {Observe-Supervised $expected} 'FLEET_COLD_WATCH_SUPERVISED_UNVERIFIED' 'watchdog_refuses_nonrunning_task'

 [pscustomobject]@{status='PASS';checks=$script:checks.Count;names=$script:checks.ToArray();fixtureRoot=$FixtureRoot}|ConvertTo-Json -Compress -Depth 4
}finally{
 $state=Join-Path $FixtureRoot 'state'
 if(Test-Path -LiteralPath $state){Remove-Item -LiteralPath $state -Recurse -Force}
}
