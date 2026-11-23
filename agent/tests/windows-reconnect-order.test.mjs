import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const win=process.platform==='win32',helper=fileURLToPath(new URL('../native/windows/device-lifecycle.ps1',import.meta.url));
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
test('all first-party Windows replacement and uninstall paths share verified task retirement',async()=>{
 for(const file of ['install-windows-device.ps1','install-windows-runtime-overlay.ps1','uninstall-windows-device.ps1']){
  const source=await fs.readFile(new URL('../scripts/'+file,import.meta.url),'utf8');
  assert(!/\bStop-ScheduledTask\b/.test(source),file+' must not issue an unchecked asynchronous stop');
  assert(source.includes('Stop-PcDeviceTaskAndWait'),file);
 }
});
async function fixture(t){const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-reconnect-order-owned-'));t.after(()=>fs.rm(state,{recursive:true,force:true}));return state;}
function run(code){const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';. "+quote(helper)+';'+code],{encoding:'utf8',timeout:20000,windowsHide:true});assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout.trim());}

test('Reconnect waits for the native supervisor to drain before disabling or starting the task', {skip:!win},async t=>{
 const state=await fixture(t);
 const r=run(`
$script:remaining=3;$script:checks=0;$script:starts=0
function Disable-ScheduledTask {if($script:remaining -gt 0){throw 'TASK_STILL_LIVE'}}
function Enable-ScheduledTask {}
function Export-ScheduledTask {return '<Task><Settings><Enabled>true</Enabled></Settings></Task>'}
function Stop-ScheduledTask {throw 'MUST_NOT_FORCE_STOP'}
function Get-ScheduledTask {return @{State='Ready';Settings=@{Enabled=$true}}}
function Test-PcDeviceSupervisorRunning {
 if(!(Get-PcConnectionDrainRequest ${quote(state)})){throw 'NEW_WORK_NOT_FENCED'}
 $script:checks++
 if($script:remaining -gt 0){$script:remaining--;return $true}
 return $false
}
function Start-ScheduledTask {
 if(Get-PcConnectionDrainRequest ${quote(state)}){throw 'STILL_DRAINING'}
 $script:starts++
}
Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName 'PC Owned Order'
@{checks=$script:checks;starts=$script:starts}|ConvertTo-Json -Compress`);
 assert.equal(r.starts,1);assert.equal(r.checks,4);
});

test('a drain failure preserves the existing receipt and never creates a permanent pause', {skip:!win},async t=>{
 const state=await fixture(t),status=path.join(state,'connection-status.json');await fs.writeFile(status,'owned existing evidence');
 const r=run(`$script:starts=0;function Get-ScheduledTask{return @{State='Ready';Settings=@{Enabled=$true}}};function Export-ScheduledTask{return '<Task><Settings><Enabled>true</Enabled></Settings></Task>'};function Disable-ScheduledTask{throw 'MUST_NOT_DISABLE'};function Stop-ScheduledTask{throw 'MUST_NOT_FORCE_STOP'};function Wait-PcDeviceTaskDrain{throw 'owned drain timeout'};function Start-ScheduledTask{$script:starts++};try{Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName 'PC Owned Order'}catch{$failure=$_.Exception.Message};@{starts=$script:starts;failure=$failure}|ConvertTo-Json -Compress`);
 assert.equal(r.starts,0);assert.equal(r.failure,'owned drain timeout');assert.equal(await fs.readFile(status,'utf8'),'owned existing evidence');
 await assert.rejects(fs.stat(path.join(state,'CONNECTION_PAUSED')),{code:'ENOENT'});
 await assert.rejects(fs.stat(path.join(state,'CONNECTION_DRAIN')),{code:'ENOENT'});
});

test('a stop deadline reports failure without issuing a replacement or clearing status', {skip:!win},async t=>{
 const state=await fixture(t),status=path.join(state,'connection-status.json');await fs.writeFile(status,'owned previous receipt');
 for(const taskState of ['Running','Queued','Unknown']){
  const r=run(`$script:starts=0;function Stop-ScheduledTask{};function Get-ScheduledTask{return @{State='${taskState}'}};function Start-ScheduledTask{$script:starts++};try{Stop-PcDeviceTaskAndWait -TaskName 'PC Owned Order' -TimeoutMs 1}catch{$failure=$_.Exception.Message};@{starts=$script:starts;failure=$failure}|ConvertTo-Json -Compress`);
  assert.equal(r.starts,0);assert.match(r.failure,/not stopped/);assert.equal(await fs.readFile(status,'utf8'),'owned previous receipt');
 }
});
