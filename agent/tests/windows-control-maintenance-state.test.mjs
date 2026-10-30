import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';

const agent=fileURLToPath(new URL('../',import.meta.url));
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
function run(source){
 const result=spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ErrorActionPreference='Stop';[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false);"+source,'utf16le').toString('base64')],{env:windowsPowerShellChildEnv(ps),windowsHide:true,encoding:'utf8',timeout:25000});
 assert.equal(result.status,0,result.stderr||result.stdout||result.error?.message);
 return JSON.parse(result.stdout.trim().replace(/^\uFEFF/,''));
}
async function owned(run){
 const base=path.resolve(os.tmpdir()),root=await fs.mkdtemp(path.join(base,'pc-control-maintenance-owned-'));
 try{return await run(root);}finally{assert.equal(path.dirname(root),base);assert(path.basename(root).startsWith('pc-control-maintenance-owned-'));await fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}

test('native Control refresh and setup use the worker runtime state without changing device controls',{
 skip:process.platform!=='win32',timeout:30000,
},()=>owned(async root=>{
 const parent=path.join(root,'device café'),runtime=windowsOwnerEnvironment(path.join(parent,'runtime')).AGENT_STATE_DIR;
 await fs.mkdir(runtime,{recursive:true});
 const records=[['maintenance-executor.json','{"fixture":"parent enrollment"}'],['runtime/maintenance-executor.json','{"fixture":"runtime enrollment"}'],['runtime/full-control.json','owned Full preference'],['runtime/KILL_SWITCH','owned Stop'],['runtime/PRIVATE_HUMAN','owned privacy'],['CONNECTION_PAUSED','owned disconnect']];
 for(const [relative,value]of records)await fs.writeFile(path.join(parent,relative),value);
 const source=`
$tokens=$null;$errors=$null
$ast=[Management.Automation.Language.Parser]::ParseFile(${quote(path.join(agent,'scripts/device-control.ps1'))},[ref]$tokens,[ref]$errors)
if($errors.Count){throw 'CONTROL_PARSE_FAILED'}
function Assignment([string]$Name){return @($ast.FindAll({param($n)$n -is [Management.Automation.Language.AssignmentStatementAst] -and $n.Left -is [Management.Automation.Language.VariableExpressionAst] -and $n.Left.VariablePath.UserPath -ceq $Name},$true))}
$refreshAssignment=@(Assignment 'refresh');if($refreshAssignment.Count -ne 1){throw 'REFRESH_AMBIGUOUS'}
$click=@($ast.FindAll({param($n)$n -is [Management.Automation.Language.InvokeMemberExpressionAst] -and $n.Expression.Extent.Text -ceq '$maintenanceButton' -and $n.Member.Value -ceq 'Add_Click'},$true))
if($click.Count -ne 1 -or $click[0].Arguments.Count -ne 1){throw 'MAINTENANCE_CLICK_AMBIGUOUS'}
Invoke-Expression $refreshAssignment[0].Extent.Text
Invoke-Expression ('$maintenanceClick='+$click[0].Arguments[0].Extent.Text)
$parent=${quote(parent)};$expectedRuntime=${quote(runtime)};$agentRoot=${quote(agent)};$TaskName='Owned control fixture';$script:calls=@()
function Get-PcDeviceStateDir {return $parent}
function Get-PcControlWorkerPath {param($StateDir,$TaskName)if($StateDir -cne $parent){throw 'CONNECTION_STATE_CHANGED'};return 'owned-worker'}
function Get-PcConnectionView {param($StateDir,$WorkerPath)if($StateDir -cne $parent -or $WorkerPath -cne 'owned-worker'){throw 'CONNECTION_BINDING_CHANGED'};return @{status='connected';updatedAt='2026-10-30T00:00:00Z';deviceId='owned-device'}}
function Get-PcControlView {param($StateDir,$Connection)if($StateDir -cne $parent){throw 'CONTROL_STATE_CHANGED'};return @{message='owned controls'}}
function Get-PcMaintenanceSetupView {param($StateDir,$AgentRoot)
 $script:calls+=@{kind='view';state=$StateDir};$file=Join-Path $StateDir 'maintenance-executor.json'
 $message=if(Test-Path -LiteralPath $file){(Get-Content -LiteralPath $file -Raw -Encoding UTF8|ConvertFrom-Json).fixture}else{'no runtime enrollment'}
 return @{ready=$false;available=$true;action='install';message=$message}
}
function Invoke-PcMaintenanceSetup {param($StateDir,$AgentRoot)$script:calls+=@{kind='setup';state=$StateDir};return @{ready=$true}}
$script:pcControlError=$null;$script:pcReconnectRequestedAt=$null
$label=[pscustomobject]@{Text=''};$maintenanceButton=[pscustomobject]@{Enabled=$true;Text=''};$privacyButton=[pscustomobject]@{Text=''}
foreach($inputState in @($parent,$null)){
 $StateDir=$inputState
 foreach($name in @('deviceState','runtimeState','privateMarker')){foreach($assignment in @(Assignment $name)){Invoke-Expression $assignment.Extent.Text}}
 & $refresh
 if(-not $label.Text.Contains('runtime enrollment')){throw ('WRONG_ENROLLMENT_VIEW: '+$label.Text)}
 & $maintenanceClick
 if($script:pcControlError){throw $script:pcControlError}
}
foreach($call in $script:calls){if($call.state -cne $expectedRuntime){throw ('WRONG_MAINTENANCE_STATE: '+($call|ConvertTo-Json -Compress))}}
if($privateMarker -cne (Join-Path $expectedRuntime 'PRIVATE_HUMAN')){throw 'PRIVACY_MARKER_CHANGED'}
ConvertTo-Json -InputObject @($script:calls) -Compress
`;
 const calls=run(source);assert.equal(calls.filter(c=>c.kind==='setup').length,2);assert.equal(calls.filter(c=>c.kind==='view').length,4);
 for(const [relative,value]of records)assert.equal(await fs.readFile(path.join(parent,relative),'utf8'),value);
}));

test('native maintenance view refuses a second fixed setup while preserving ready wake and update paths',{
 skip:process.platform!=='win32',timeout:30000,
},()=>owned(async root=>{
 const fixtureAgent=path.join(root,'agent'),state=path.join(root,'runtime'),installed=path.join(root,'installed');
 for(const dir of [state,path.join(fixtureAgent,'src/platform'),path.join(fixtureAgent,'scripts'),path.join(installed,'src/platform')])await fs.mkdir(dir,{recursive:true});
 const helper='owned public maintenance source';
 await fs.writeFile(path.join(fixtureAgent,'src/platform/windows-maintenance.ps1'),helper);
 await fs.writeFile(path.join(installed,'src/platform/windows-maintenance.ps1'),helper);
 await fs.writeFile(path.join(fixtureAgent,'scripts/update-windows-maintenance.ps1'),'# owned path only');
 await fs.writeFile(path.join(fixtureAgent,'src/platform/windows-maintenance-readiness.ps1'),`function Get-MaintenanceBrokerReadiness([string]$StateDirectory){if($StateDirectory -cne $script:expectedState){throw 'RUNTIME_STATE_CHANGED'};return $script:readiness}`);
 const rows=run(`
. ${quote(path.join(agent,'native/windows/maintenance-setup.ps1'))}
$state=${quote(state)};$script:expectedState=$state;$agent=${quote(fixtureAgent)};$installed=${quote(installed)}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$fixedRoot=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\\'+$sid)
$expectedFixedTaskName='PersonalCommands-Maintenance-'+$sid
function Test-Path {param([string]$LiteralPath,[string]$Path,[string]$PathType)
 $target=if($PSBoundParameters.ContainsKey('LiteralPath')){$LiteralPath}else{$Path}
 if($target -ieq $fixedRoot){return $script:rootExists}
 if($PathType){return (Microsoft.PowerShell.Management\\Test-Path -LiteralPath $target -PathType $PathType)}
 return (Microsoft.PowerShell.Management\\Test-Path -LiteralPath $target)
}
function Get-ScheduledTask {
 [CmdletBinding()]param($TaskName)
 if($TaskName -cne $expectedFixedTaskName){throw 'WRONG_FIXED_TASK'}
 if($script:lookupCase -ceq 'lookup-error'){throw [UnauthorizedAccessException]'Owned task lookup denied'}
 if($script:lookupCase -ceq 'unknown-not-found'){$PSCmdlet.ThrowTerminatingError((New-Object Management.Automation.ErrorRecord ([Exception]'Owned unknown absence'),'OTHER_NOT_FOUND',([Management.Automation.ErrorCategory]::ObjectNotFound),$TaskName))}
 if($script:taskExists){return @{TaskName=$TaskName}}
 $PSCmdlet.ThrowTerminatingError((New-Object Management.Automation.ErrorRecord ([Exception]'Owned task absent'),'CmdletizationQuery_NotFound_TaskName',([Management.Automation.ErrorCategory]::ObjectNotFound),$TaskName))
}
$hash=(Get-FileHash -LiteralPath (Join-Path $agent 'src\\platform\\windows-maintenance.ps1') -Algorithm SHA256).Hash.ToLowerInvariant()
$script:rows=@()
foreach($case in @('fresh','fixed-root','fixed-task','lookup-error','unknown-not-found','ready','wake','update')){
 $script:lookupCase=$case;$script:rootExists=$case -in @('fixed-root','ready','wake','update');$script:taskExists=$case -in @('fixed-task','ready','wake','update')
 $enrollment=Join-Path $state 'maintenance-executor.json';if(Microsoft.PowerShell.Management\\Test-Path -LiteralPath $enrollment){Remove-Item -LiteralPath $enrollment}
 $script:readiness=@{ready=$false;storageVerified=$false}
 if($case -in @('ready','wake','update')){
  [IO.File]::WriteAllText($enrollment,'{"owned":true}')
  $script:readiness=@{ready=($case -ne 'wake');storageVerified=$true;sourceSha256=if($case -eq 'update'){'0'*64}else{$hash};reasonCode=if($case -eq 'wake'){'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}else{$null};installRoot=$installed}
 }
 $view=Get-PcMaintenanceSetupView -StateDir $state -AgentRoot $agent
 $script:rows+=@{case=$case;view=$view}
 if($case -in @('fixed-root','fixed-task','lookup-error','unknown-not-found')){
  if($view.ready -or $view.available -ne $false -or $view.message -cne 'Existing administrator setup needs local repair.'){throw ('SECOND_SETUP_OFFERED: '+($view|ConvertTo-Json -Compress))}
  try{Invoke-PcMaintenanceSetup -StateDir $state -AgentRoot $agent|Out-Null;throw 'SECOND_SETUP_DISPATCHED'}catch{if($_.Exception.Message -cne 'MAINTENANCE_SETUP_UNAVAILABLE_IN_RELEASE'){throw}}
 }elseif($case -ceq 'ready'){
  if(-not $view.ready -or $view.action -cne 'none'){throw 'READY_PATH_CHANGED'}
 }elseif($view.action -cne $(if($case -eq 'fresh'){'install'}else{$case}) -or -not $view.available){throw ($case+': EXISTING_PATH_CHANGED')}
}
ConvertTo-Json -InputObject @($script:rows) -Compress
`);
 assert.equal(rows.length,8);assert.equal(rows[0].view.action,'install');
}));
