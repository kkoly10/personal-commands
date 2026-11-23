import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import crypto from 'node:crypto';
const windows=process.platform==='win32';
const helper=fileURLToPath(new URL('../native/windows/device-lifecycle.ps1',import.meta.url));
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');

async function fixture(t){
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-reconnect-rollback-owned-'));
 await fs.mkdir(path.join(state,'runtime'));
 const files={'connection-status.json':'{"status":"connected","processId":42,"ownedEvidence":"before"}','runtime/KILL_SWITCH':'owned stop fixture','runtime/PRIVATE_HUMAN':'owned privacy fixture'};
 for(const [name,data]of Object.entries(files))await fs.writeFile(path.join(state,name),data);
 t.after(()=>fs.rm(state,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 return {state,files};
}
function run(state,{enabled=true,stage='drain',concurrentStatus=false,changedTask=false,changedTaskCaseOnly=false,restoreDenied=false,recoveryAfterDrain=false,action='Reconnect'}={}){
 // All scheduler cmdlets are replaced in this process. No real task is read,
 // created, stopped or edited; the actual first-party helper and filesystem run.
 const code=`$ErrorActionPreference='Stop';. ${quote(helper)}
$script:enabled=$${enabled};$script:starts=0;$script:stops=0;$script:revision='original';$script:restoreCalls=0
function Get-ScheduledTask {return @{State='Ready';Settings=@{Enabled=$script:enabled}}}
function Export-ScheduledTask {return ('<Task><RegistrationInfo><Description>'+$script:revision+'</Description></RegistrationInfo><Settings><Enabled>'+([string]$script:enabled).ToLowerInvariant()+'</Enabled></Settings></Task>')}
function Disable-ScheduledTask {if('${stage}' -eq 'disable'){throw 'owned disable failure'};$script:enabled=$false}
function Enable-ScheduledTask {
 $script:restoreCalls++
 if('${stage}' -eq 'enable' -and $script:restoreCalls -eq 1){throw 'owned enable failure'}
 if($${restoreDenied}){throw 'owned restore failure'}
 $script:enabled=$true
}
function Stop-ScheduledTask {$script:stops++;throw 'MUST_NOT_FORCE_STOP'}
function Wait-PcDeviceTaskDrain {
 if($${changedTask}){$script:revision='concurrent'}
 if($${changedTaskCaseOnly}){$script:revision='ORIGINAL'}
 if($${recoveryAfterDrain}){
  $dir=${quote(state)}
  [IO.File]::WriteAllText((Join-Path $dir 'release-channel.json'),'{"fixture":"current selection"}')
  @{version=1;at=[DateTime]::UtcNow.ToString('o');code='UPDATE_CHANNEL_RECOVERY_REQUIRED';releaseChannelSha256=(Get-PcReleaseChannelSha256 $dir);workerPid=123} |
    ConvertTo-Json -Compress | Set-Content -LiteralPath (Join-Path $dir 'worker-custody-recovery.json')
 }
 if('${stage}' -eq 'drain'){throw 'owned drain failure'}
}
function Start-ScheduledTask {$script:starts++;if($${concurrentStatus}){[IO.File]::WriteAllText((Join-Path ${quote(state)} 'connection-status.json'),'{"ownedEvidence":"newer"}')};if('${stage}' -eq 'start'){throw 'owned start acknowledgement failure'}}
try {Set-PcConnectionAction -Action ${action} -StateDir ${quote(state)} -TaskName 'PC Owned Rollback Fixture'}catch{$failure=$_.Exception.Message}
@{enabled=$script:enabled;starts=$script:starts;stops=$script:stops;failure=$failure;revision=$script:revision}|ConvertTo-Json -Compress`;
 const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',timeout:15000,windowsHide:true});
 assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout.trim());
}
async function preservedControls(f){for(const name of ['runtime/KILL_SWITCH','runtime/PRIVATE_HUMAN'])assert.equal(await fs.readFile(path.join(f.state,name),'utf8'),f.files[name]);}

test('failed Reconnect preserves the enabled schedule and never force-stops the worker',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state);
 assert.equal(r.enabled,true,'failed Reconnect stranded the previously enabled scheduled worker');
 assert.equal(r.starts,0);assert.equal(r.stops,0);assert.match(r.failure,/owned drain failure/);
 await assert.rejects(fs.stat(path.join(f.state,'CONNECTION_PAUSED')),{code:'ENOENT'});
 await assert.rejects(fs.stat(path.join(f.state,'CONNECTION_DRAIN')),{code:'ENOENT'});
 assert.equal(await fs.readFile(path.join(f.state,'connection-status.json'),'utf8'),f.files['connection-status.json']);await preservedControls(f);
});
test('failed Reconnect preserves an originally disabled schedule and explicit controls',{skip:!windows},async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.state,'CONNECTION_PAUSED'),'owned disconnect');
 const r=run(f.state,{enabled:false});assert.equal(r.enabled,false);assert.equal(r.starts,0);
 assert.equal(await fs.readFile(path.join(f.state,'CONNECTION_PAUSED'),'utf8'),'owned disconnect');await preservedControls(f);
});
test('failed scheduler disable leaves status and enabled state untouched',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'disable'});assert.equal(r.enabled,true);assert.equal(r.stops,0);assert.equal(r.starts,0);assert.match(r.failure,/owned disable failure/);
 assert.equal(await fs.readFile(path.join(f.state,'connection-status.json'),'utf8'),f.files['connection-status.json']);await preservedControls(f);
});
test('uncertain start preserves prior status evidence and never retries the start',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'start'});assert.equal(r.enabled,true);assert.equal(r.starts,1);assert.match(r.failure,/owned start acknowledgement failure/);
 const names=await fs.readdir(f.state),archived=names.filter(n=>/^connection-status\.before-reconnect-[a-f0-9]{32}\.json$/.test(n));
 assert.equal(archived.length,1,'old telemetry must be retained, not deleted');
 assert.equal(await fs.readFile(path.join(f.state,archived[0]),'utf8'),f.files['connection-status.json']);await preservedControls(f);
});
test('uncertain start keeps newly written status instead of restoring stale evidence over it',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'start',concurrentStatus:true});assert.equal(r.starts,1);
 assert.equal(await fs.readFile(path.join(f.state,'connection-status.json'),'utf8'),'{"ownedEvidence":"newer"}');await preservedControls(f);
});
test('Reconnect rollback refuses to modify a concurrently replaced task definition',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'none',changedTask:true});assert.equal(r.revision,'concurrent');assert.equal(r.enabled,true);assert.equal(r.starts,0);assert.match(r.failure,/changed/i);await preservedControls(f);
});
test('Reconnect compares concurrent definition changes case sensitively',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'none',changedTaskCaseOnly:true});assert.equal(r.revision,'ORIGINAL');assert.equal(r.enabled,true);assert.equal(r.starts,0);assert.match(r.failure,/changed/i);await preservedControls(f);
});
test('Reconnect stops before starting when the draining worker discovers recovery is required',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'none',recoveryAfterDrain:true});
 assert.equal(r.enabled,true);assert.equal(r.starts,0);assert.match(r.failure,/signed recovery/);
 assert.equal(await fs.readFile(path.join(f.state,'connection-status.json'),'utf8'),f.files['connection-status.json']);
 await preservedControls(f);
});
test('Reconnect preserves an abnormal status directory and restores the prior enabled state',{skip:!windows},async t=>{
 const f=await fixture(t),status=path.join(f.state,'connection-status.json');await fs.unlink(status);await fs.mkdir(status);await fs.writeFile(path.join(status,'owned.txt'),'preserve');
 const r=run(f.state,{stage:'none'});assert.equal(r.enabled,true);assert.equal(r.starts,0);assert.match(r.failure,/not a regular file/);assert.equal(await fs.readFile(path.join(status,'owned.txt'),'utf8'),'preserve');await preservedControls(f);
});
test('Reconnect reports original and restoration failure without claiming recovery',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{stage:'enable',restoreDenied:true});assert.equal(r.enabled,false);assert.equal(r.starts,0);assert.match(r.failure,/owned enable failure/);assert.match(r.failure,/owned restore failure/);await preservedControls(f);
});
test('failed explicit Disconnect keeps its pause and does not force-stop or start a worker',{skip:!windows},async t=>{
 const f=await fixture(t),r=run(f.state,{action:'Disconnect'});assert.equal(r.enabled,true);assert.equal(r.starts,0);assert.equal(r.stops,0);
 assert.equal(await fs.readFile(path.join(f.state,'CONNECTION_PAUSED'),'utf8'),'Selected locally by owner');await preservedControls(f);
});
test('successful explicit Reconnect enables once and preserves Stop/privacy while retaining old evidence',{skip:!windows},async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.state,'CONNECTION_PAUSED'),'owned disconnect');
 const r=run(f.state,{stage:'none',enabled:false});assert.equal(r.enabled,true);assert.equal(r.starts,1);assert.equal(r.failure,null);
 await assert.rejects(fs.stat(path.join(f.state,'CONNECTION_PAUSED')),{code:'ENOENT'});await preservedControls(f);
 const names=await fs.readdir(f.state);assert.equal(names.filter(n=>n.startsWith('connection-status.before-reconnect-')).length,1);
});

function nativeTaskFixture(state,{enabled=true,ackLoss=false}={}){
 const task='PC Reconnect Rollback Owned '+crypto.randomUUID(),effect=path.join(state,'effect.txt'),effectScript=path.join(state,'effect.mjs');
 writeFileSync(effectScript,"import fs from 'node:fs';fs.appendFileSync("+JSON.stringify(effect)+",'once'+String.fromCharCode(10));",{flag:'wx'});
 // A real Windows path cannot contain double quotes. Pass the script path
 // directly rather than treating JSON string escaping as argv escaping.
 const actionArgs='"'+effectScript+'"';
 const script=`$ErrorActionPreference='Stop';. ${quote(helper)};$task=${quote(task)};$observed=@{}
try {
 $action=New-ScheduledTaskAction -Execute ${quote(process.execPath)} -Argument ${quote(actionArgs)}
 $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
 Register-ScheduledTask -TaskName $task -Action $action -Principal $principal -Settings $settings|Out-Null
 if(-not $${enabled}){Disable-ScheduledTask -TaskName $task|Out-Null}
 # Independent observation: do not grade rollback with the product snapshot.
 $before=ScheduledTasks\\Get-ScheduledTask -TaskName $task -ErrorAction Stop
 $beforeXml=ScheduledTasks\\Export-ScheduledTask -TaskName $task -ErrorAction Stop
 $script:ownedTask=$task;$script:startCalls=0
 if($${ackLoss}){
  function Start-ScheduledTask {param([string]$TaskName)
   if($TaskName -ne $script:ownedTask){throw 'WRONG_TASK'}
   $script:startCalls++;ScheduledTasks\\Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
   throw 'owned actual start acknowledgement failure'
  }
 }else{
  function Wait-PcDeviceTaskDrain {param([string]$TaskName)
   if($TaskName -ne $script:ownedTask){throw 'WRONG_TASK'}
   throw 'owned actual drain refusal'
  }
 }
 try{Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName $task}catch{$failure=$_.Exception.Message}
 if($${ackLoss}){for($i=0;$i -lt 100 -and -not (Test-Path -LiteralPath ${quote(effect)});$i++){Start-Sleep -Milliseconds 100}}
 $after=ScheduledTasks\\Get-ScheduledTask -TaskName $task -ErrorAction Stop
 $afterXml=ScheduledTasks\\Export-ScheduledTask -TaskName $task -ErrorAction Stop
 $observed=@{beforeEnabled=$before.Settings.Enabled;afterEnabled=$after.Settings.Enabled;beforeDefinition=$beforeXml;afterDefinition=$afterXml;failure=$failure;startCalls=$script:startCalls;effectExists=(Test-Path -LiteralPath ${quote(effect)})}
}finally{
 Remove-Item Function:Wait-PcDeviceTaskDrain -ErrorAction SilentlyContinue
 Remove-Item Function:Start-ScheduledTask -ErrorAction SilentlyContinue
 if(Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue){ScheduledTasks\\Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue;Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction Stop}
 $observed.taskAbsent= -not [bool](Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue)
}
$observed|ConvertTo-Json -Compress`;
 const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',timeout:25000,windowsHide:true});
 assert.equal(r.status,0,r.stderr||r.stdout);
 const observed=JSON.parse(r.stdout.trim());
 // Compare native exports independently. Scheduler can omit default Enabled
 // or move that one child; all other task definition content must survive.
 const normalize=xml=>{
  assert.equal((xml.match(/<Settings>/g)??[]).length,1,'one native Settings section');
  return xml.replace(/<Settings>([\s\S]*?)<\/Settings>/,(_,settings)=>'<Settings>'+settings.replace(/<Enabled>(?:true|false)<\/Enabled>/g,'')+'</Settings>').replace(/>\s+</g,'><').trim();
 };
 observed.definitionPreserved=normalize(observed.beforeDefinition)===normalize(observed.afterDefinition);
 return observed;
}
for(const enabled of [true,false])test('actual disposable Task Scheduler preserves prior enabled='+enabled+' after an injected drain refusal',{skip:!windows,timeout:30000},async t=>{
 const f=await fixture(t),r=nativeTaskFixture(f.state,{enabled});
 t.diagnostic(JSON.stringify(r));
 assert.equal(r.beforeEnabled,enabled);assert.equal(r.afterEnabled,enabled);assert.equal(r.definitionPreserved,true);assert.equal(r.taskAbsent,true);assert.match(r.failure,/owned actual drain refusal/);await preservedControls(f);
});
test('actual scheduled start with lost ACK runs exactly once and keeps the requested enabled state',{skip:!windows,timeout:30000},async t=>{
 const f=await fixture(t),r=nativeTaskFixture(f.state,{enabled:false,ackLoss:true});
 t.diagnostic(JSON.stringify(r));
 assert.equal(r.startCalls,1);assert.equal(r.afterEnabled,true);assert.equal(r.definitionPreserved,true);assert.equal(r.taskAbsent,true);assert.match(r.failure,/owned actual start acknowledgement failure/);
 assert.equal(r.effectExists,true);assert.equal(await fs.readFile(path.join(f.state,'effect.txt'),'utf8'),'once'+String.fromCharCode(10));await preservedControls(f);
});


