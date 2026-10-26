import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readLocalControl} from '../src/authorization/local-consent.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {authorize} from '../src/policy.mjs';
import {tempConfig} from './helpers.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),win=process.platform==='win32';
const helper=path.join(root,'native/windows/local-control.ps1'),ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const read=async p=>(await fs.readFile(path.join(root,p),'utf8')).replaceAll('\r\n','\n');
function powershell(code){const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(r.status,0,r.stderr||r.stdout);return r.stdout.trim();}
async function owned(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-windows-control-owned-'));t.diagnostic('Owned Windows control fixture: '+dir);t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:100}));return dir;}

test('Windows panel supplies a local Full/Restricted choice, honest readback and no command-line activation',async()=>{
 const ui=await read('scripts/device-control.ps1');assert(!/[^\x00-\x7f]/.test(ui),'Windows PowerShell 5 script must be ASCII or carry a BOM');for(const token of ['Enable Full Control','Use Restricted Mode','MessageBoxDefaultButton','Get-PcControlView','Set-PcLocalControlSelection'])assert(ui.includes(token),token);
 assert(!/param\([^\n]*(?:EnableFull|ControlMode|FullControl)/i.test(ui));assert(!/Set-PcLocalControlSelection[^\n]*-Mode full/.test(ui.slice(0,ui.indexOf('$fullButton.Add_Click'))));
 const packaging=await read('src/companion/package.mjs');assert(packaging.includes("'local-control.ps1'"),'helper must actually ship');
 const nsis=await fs.readFile(new URL('../../cloud/connection/installer/windows/PersonalCommands.nsi',import.meta.url),'utf8');assert.match(nsis,/MUI_FINISHPAGE_RUN/);assert.match(nsis,/Choose Full Control/);
});

test('worker publishes only observed local control metadata without replacing connection identity',async t=>{
 const dir=await owned(t),worker=new DeviceWorker({config:{deviceId:randomUUID()},stateDir:dir,runtime:{},statusMetadata:async()=>({control:{configuredMode:'developer',effectiveMode:'developer',selectionReason:'LOCAL_CONTROL_NOT_SELECTED',sourceCommit:'a'.repeat(40)}})});
 assert.equal((await worker.status('connected')).written,true);const s=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json')));assert.equal(s.status,'connected');assert.equal(s.processId,process.pid);assert.equal(s.control.effectiveMode,'developer');assert.equal(s.control.selectionReason,'LOCAL_CONTROL_NOT_SELECTED');
});

test('local control telemetry failure remains unknown without interrupting the connected worker',async t=>{
 const dir=await owned(t),worker=new DeviceWorker({config:{deviceId:randomUUID()},stateDir:dir,runtime:{},statusMetadata:async()=>{throw Error('owned read failure');}});
 assert.equal((await worker.status('connected')).written,true);const s=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json')));assert.equal(s.status,'connected');assert.equal(s.control.effectiveMode,'unknown');assert(!JSON.stringify(s).includes('owned read failure'));
});

test('authorized Windows control-panel input uses existing policy without another local-consent gate',async t=>{
 const config=await tempConfig({mode:'full',enableUiAutomation:true});t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 const target={expectedApp:'powershell',expectedWindow:'Personal Commands - Control - This Windows PC',name:'Enable Full Control'};
 for(const name of ['Reconnect','Enable Full Control','Use Restricted Mode'])await assert.doesNotReject(authorize(config,{toolName:'ui.click_element',capability:'ui',sideEffect:true},{...target,name},{actorKind:'ai'}));
});

test('Windows native selector emits the existing runtime record, preserves Stop/privacy/disconnect and rejects unsafe destinations',{skip:!win},async t=>{
 const state=await owned(t),runtime=path.join(state,'runtime');await fs.mkdir(runtime);
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN'])await fs.writeFile(path.join(runtime,name),'owned preserve '+name);await fs.writeFile(path.join(state,'CONNECTION_PAUSED'),'owned disconnected');
 const call=mode=>powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode ${mode}|ConvertTo-Json -Compress`);
 assert.equal((await readLocalControl(runtime)).enabled,false);call('full');assert.equal((await readLocalControl(runtime)).enabled,true);call('restricted');assert.equal((await readLocalControl(runtime)).mode,'restricted');call('full');assert.equal((await readLocalControl(runtime)).enabled,true);
 const record=JSON.parse(await fs.readFile(path.join(runtime,'full-control.json'),'utf8'));
 for(const patch of [{version:true},{version:'1'},{noticeVersion:false},{confirmedOnDevice:1},{mode:['full']},{updatedAt:'not-a-date'},{extra:true}]){
  await fs.writeFile(path.join(runtime,'full-control.json'),JSON.stringify({...record,...patch}));const view=JSON.parse(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};Get-PcLocalControlSelection -StateDir ${quote(state)}|ConvertTo-Json -Compress`));assert.equal(view.valid,false,JSON.stringify(patch));assert.equal((await readLocalControl(runtime)).enabled,false);
 }
 call('full');
 for(const name of ['KILL_SWITCH','PRIVATE_HUMAN'])assert.equal(await fs.readFile(path.join(runtime,name),'utf8'),'owned preserve '+name);assert.equal(await fs.readFile(path.join(state,'CONNECTION_PAUSED'),'utf8'),'owned disconnected');
 await fs.rm(path.join(runtime,'full-control.json'));await fs.mkdir(path.join(runtime,'full-control.json'));
 assert.match(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};try{Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode full;throw 'SHOULD_REFUSE'}catch{if($_.Exception.Message -notlike '*regular local file*'){throw};'UNSAFE_REFUSED'}`),/UNSAFE_REFUSED/);
});

test('native view refuses stale/absent/contradictory mode receipts and does not reconnect a deliberately disconnected computer',{skip:!win},async t=>{
 const state=await owned(t);await fs.mkdir(path.join(state,'runtime'));
 const result=JSON.parse(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode full|Out-Null;$view=@{status='connected';control=@{effectiveMode='developer';configuredMode='developer'}};Get-PcControlView -StateDir ${quote(state)} -Connection $view|ConvertTo-Json -Compress`));
 assert.equal(result.verified,false);assert.equal(result.selectedMode,'full');assert.match(result.message,/pending|restart/i);
 for(const connection of [{status:'offline',control:{effectiveMode:'full'}},{status:'connected'},{status:'connected',control:{effectiveMode:'unknown'}}]){
  const view=JSON.parse(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};$v=${quote(JSON.stringify(connection))}|ConvertFrom-Json;Get-PcControlView -StateDir ${quote(state)} -Connection $v|ConvertTo-Json -Compress`));assert.equal(view.verified,false);
 }
 await fs.writeFile(path.join(state,'CONNECTION_PAUSED'),'owned disconnected');
 assert.equal(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};function Set-PcConnectionAction {throw 'MUST_NOT_RECONNECT'};Restart-PcForControlSelection -StateDir ${quote(state)} -TaskName 'owned absent fixture'`),'DISCONNECTED_PRESERVED');
});

test('legacy Full view reports the verified existing mode without inventing a local selection',{skip:!win},async t=>{
 const state=await owned(t);await fs.mkdir(path.join(state,'runtime'));
 const view=connection=>JSON.parse(powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};$v=${quote(JSON.stringify(connection))}|ConvertFrom-Json;Get-PcControlView -StateDir ${quote(state)} -Connection $v|ConvertTo-Json -Compress`));
 const connection={status:'connected',control:{effectiveMode:'full',configuredMode:'full',selectionReason:'LOCAL_CONTROL_NOT_SELECTED'}};
 const good=view(connection);assert.equal(good.verified,true);assert.equal(good.selectedMode,null);assert.match(good.message,/Full Control is enabled.*existing installation/);
 assert.deepEqual(await fs.readdir(path.join(state,'runtime')),[],'view must never create a consent record');
 for(const patch of [{status:'offline'},{control:{...connection.control,configuredMode:'developer'}},{control:{...connection.control,selectionReason:'LOCAL_CONTROL_UNAVAILABLE'}},{control:{...connection.control,effectiveMode:'unknown'}}])assert.equal(view({...connection,...patch}).verified,false);
 powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode restricted|Out-Null`);
 assert.equal(view(connection).verified,false,'an explicit Restricted selection must not be described as completed Full');
 assert.equal((await readLocalControl(path.join(state,'runtime'))).mode,'restricted');
});

test('packaged actual config and runtime honor a native record after restart, and preserve Restricted across updates',async t=>{
 const state=await owned(t),copy=path.join(state,'agent');await fs.mkdir(copy);await fs.cp(path.join(root,'src'),path.join(copy,'src'),{recursive:true});await fs.symlink(path.join(root,'node_modules'),path.join(copy,'node_modules'),win?'junction':'dir');await fs.copyFile(path.join(root,'package.json'),path.join(copy,'package.json'));await fs.cp(path.join(root,'protocol'),path.join(copy,'protocol'),{recursive:true});if(win){await fs.cp(path.join(root,'native/windows'),path.join(copy,'native/windows'),{recursive:true});await fs.cp(path.join(root,'bin/windows'),path.join(copy,'bin/windows'),{recursive:true});}
 await fs.writeFile(path.join(copy,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit:'a'.repeat(40),treeDigest:'b'.repeat(64),createdAt:new Date().toISOString()}));
 const probe=path.join(state,'probe.mjs'),runtime=path.join(state,'runtime');await fs.mkdir(runtime);await fs.writeFile(probe,`import {loadConfig} from ${JSON.stringify(pathToFileURL(path.join(copy,'src/config.mjs')).href)};import {AgentRuntime} from ${JSON.stringify(pathToFileURL(path.join(copy,'src/runtime.mjs')).href)};const c=await loadConfig();delete c.deviceAuthorityKey;const r=await new AgentRuntime(c).init();try{const h=await r.call('system.health',{});const p=await r.call('policy.status',{});let executed=false;if(h.mode==='full'){const effect=await r.call('shell.exec',{command:process.platform==='win32'?'[Console]::Write("PC_FULL_CONTROL_OK")':'printf PC_FULL_CONTROL_OK',cwd:process.env.USERPROFILE||process.env.HOME,timeoutMs:10000});executed=effect.exitCode===0&&effect.lines.some(l=>l.text.includes('PC_FULL_CONTROL_OK'));if(!executed)throw Error('Actual Full shell result missing');}console.log(JSON.stringify({executed,mode:h.mode,basis:h.authorizationBasis,selectionReason:h.localConsentStatus,shell:p.toolReadiness['shell.exec'].state}));}finally{await r.close();}`);
 const env={...process.env,AGENT_STATE_DIR:runtime,AGENT_MODE:'full',ACCESS_SCOPE:'home',LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',KILL_SWITCH_FILE:path.join(runtime,'KILL_SWITCH'),AUDIT_LOG_FILE:path.join(runtime,'audit.jsonl'),IDEMPOTENCY_FILE:path.join(runtime,'idempotency.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(runtime,'guard.json')};
 const run=()=>{const r=spawnSync(process.execPath,[probe],{env,encoding:'utf8',timeout:20000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout.trim());};
 assert.equal(run().mode,'developer');
 const choose=async mode=>{if(win)powershell(`$ErrorActionPreference='Stop';. ${quote(helper)};Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode ${mode}|Out-Null`);else await fs.writeFile(path.join(runtime,'full-control.json'),JSON.stringify({version:1,mode,noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});};
 await choose('full');const full=run();assert.equal(full.mode,'full');assert.equal(full.basis,'local_user_consent');assert.equal(full.selectionReason,'LOCAL_USER_FULL_CONTROL');assert.equal(full.shell,'enabled');assert.equal(full.executed,true,'actual command must execute through the runtime');
 assert.equal(run().mode,'full','new process must retain selection');await choose('restricted');assert.equal(run().mode,'developer');assert.equal(run().shell,'disabled');
});
