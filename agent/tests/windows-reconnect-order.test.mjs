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

test('Reconnect waits for asynchronous task stop before issuing its start', {skip:!win},async t=>{
 const state=await fixture(t);
 const r=run(`$script:remaining=0;$script:checks=0;$script:startedTooSoon=$false;function Disable-ScheduledTask{};function Enable-ScheduledTask{};function Export-ScheduledTask{return '<Task><Settings><Enabled>true</Enabled></Settings></Task>'};function Stop-ScheduledTask{$script:remaining=3};function Get-ScheduledTask{$script:checks++;if($script:remaining -gt 0){$script:remaining--;return @{State='Running';Settings=@{Enabled=$true}}};return @{State='Ready';Settings=@{Enabled=$true}}};function Start-ScheduledTask{$script:startedTooSoon=$script:remaining -gt 0};Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName 'PC Owned Order';@{checks=$script:checks;startedTooSoon=$script:startedTooSoon}|ConvertTo-Json -Compress`);
 assert.equal(r.startedTooSoon,false,'IgnoreNew would discard this start while stopping');assert(r.checks>=4);
});

test('a stop failure preserves connection evidence and never issues a replacement start', {skip:!win},async t=>{
 const state=await fixture(t),status=path.join(state,'connection-status.json');await fs.writeFile(status,'owned existing evidence');
 const r=run(`$script:starts=0;function Get-ScheduledTask{return @{State='Ready';Settings=@{Enabled=$true}}};function Export-ScheduledTask{return '<Task><Settings><Enabled>true</Enabled></Settings></Task>'};function Disable-ScheduledTask{};function Stop-ScheduledTask{throw 'owned refused stop'};function Start-ScheduledTask{$script:starts++};try{Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName 'PC Owned Order'}catch{$failure=$_.Exception.Message};@{starts=$script:starts;failure=$failure}|ConvertTo-Json -Compress`);
 assert.equal(r.starts,0);assert.equal(r.failure,'owned refused stop');assert.equal(await fs.readFile(status,'utf8'),'owned existing evidence');
});

test('a stop deadline reports failure without issuing a replacement or clearing status', {skip:!win},async t=>{
 const state=await fixture(t),status=path.join(state,'connection-status.json');await fs.writeFile(status,'owned previous receipt');
 for(const taskState of ['Running','Queued','Unknown']){
  const r=run(`$script:starts=0;function Stop-ScheduledTask{};function Get-ScheduledTask{return @{State='${taskState}'}};function Start-ScheduledTask{$script:starts++};try{Stop-PcDeviceTaskAndWait -TaskName 'PC Owned Order' -TimeoutMs 1}catch{$failure=$_.Exception.Message};@{starts=$script:starts;failure=$failure}|ConvertTo-Json -Compress`);
  assert.equal(r.starts,0);assert.match(r.failure,/not stopped/);assert.equal(await fs.readFile(status,'utf8'),'owned previous receipt');
 }
});
