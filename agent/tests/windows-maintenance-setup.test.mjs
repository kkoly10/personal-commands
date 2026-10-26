import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const agent=fileURLToPath(new URL('../',import.meta.url));
const read=relative=>fs.readFile(path.join(agent,relative),'utf8');
const quote=value=>"'"+value.replaceAll("'","''")+"'";

test('maintenance setup ships as a separate local administrator handoff, not an AI elevation tool',async()=>{
 const [ui,helper,setup,packageSource,catalog,installer]=await Promise.all([
  read('scripts/device-control.ps1'),read('native/windows/maintenance-setup.ps1'),read('scripts/setup-windows-maintenance.ps1'),read('src/companion/package.mjs'),read('src/platform/windows-maintenance-tools.mjs'),fs.readFile(path.join(agent,'../cloud/connection/installer/windows/PersonalCommands.nsi'),'utf8')
 ]);
 assert.match(ui,/Set up administrator maintenance/);
 assert.match(ui,/Invoke-PcMaintenanceSetup -StateDir \$deviceState -AgentRoot \$agentRoot/);
 assert.match(helper,/\.Verb='runas'/);
 assert.match(helper,/MAINTENANCE_SETUP_READBACK_FAILED/);
 assert.match(helper,/action='wake'/);
 assert.match(helper,/windows-maintenance-wake\.ps1/);
 assert.match(setup,/WINDOWS_ADMINISTRATOR_SETUP_REQUIRED/);
 assert.match(setup,/MAINTENANCE_OWNER_STATE_REQUIRED/);
 for(const name of ['setup-windows-maintenance.ps1','install-windows-maintenance.ps1','update-windows-maintenance.ps1','maintenance-setup.ps1'])assert(packageSource.includes(name),name);
 assert.doesNotMatch(catalog,/maintenance\.setup|setup-windows-maintenance/);
 assert.match(installer,/RequestExecutionLevel user/);
 assert.doesNotMatch(installer,/RequestExecutionLevel admin/);
});

test('local maintenance view and setup script do not mutate disposable state under a standard Windows token',{skip:process.platform!=='win32'},async t=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-maintenance-setup-'));
 t.after(()=>fs.rm(state,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const run=source=>spawnSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ErrorActionPreference='Stop';"+source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true,timeout:20000});
 const view=run(`. ${quote(path.join(agent,'native/windows/maintenance-setup.ps1'))};Get-PcMaintenanceSetupView -StateDir ${quote(state)} -AgentRoot ${quote(agent)}|ConvertTo-Json -Compress`);
 assert.equal(view.status,0,view.stderr||view.stdout);
 const parsed=JSON.parse(view.stdout.trim());assert.equal(parsed.ready,false);assert.equal(parsed.available,true);
 assert.equal(parsed.action,'install');
 const token=run('$id=[Security.Principal.WindowsIdentity]::GetCurrent();([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)');
 assert.equal(token.status,0,token.stderr);
 if(token.stdout.trim()==='True'){t.diagnostic('An elevated test token was present; refusing real setup.');return;}
 const setup=run(`& ${quote(path.join(agent,'scripts/setup-windows-maintenance.ps1'))} -StateDirectory ${quote(state)}`);
 assert.notEqual(setup.status,0);
 assert.match(setup.stderr+setup.stdout,/WINDOWS_ADMINISTRATOR_SETUP_REQUIRED/);
 assert.deepEqual(await fs.readdir(state),[]);
 await fs.writeFile(path.join(state,'maintenance-executor.json'),'{}');
 const oldView=run(`. ${quote(path.join(agent,'native/windows/maintenance-setup.ps1'))};Get-PcMaintenanceSetupView -StateDir ${quote(state)} -AgentRoot ${quote(agent)}|ConvertTo-Json -Compress`);
 assert.equal(oldView.status,0,oldView.stderr||oldView.stdout);
 assert.equal(JSON.parse(oldView.stdout.trim()).available,false,'an unverified enrollment cannot prompt for an update');
});
