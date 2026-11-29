import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fork,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {connectionStatus} from '../src/companion/connection.mjs';

const mac={skip:process.platform!=='darwin',timeout:12000};
async function owned(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-mac-http-recovery-')));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 return root;
}
function observe(t,child){
 let stderr='';child.stderr?.on('data',data=>stderr+=data);
 const outcome=new Promise((resolve,reject)=>{
  child.once('error',reject);child.once('exit',(code,signal)=>resolve({code,signal}));
 });
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await outcome;}});
 return {outcome,stderr:()=>stderr};
}
async function waitStatus(file,child,stderr){
 for(let i=0;i<200;i++){
  try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  assert.equal(child.exitCode,null,'monitor exited before reporting recovery: '+stderr());await delay(25);
 }
 assert.fail('recovery status was not published');
}
test('Mac HTTP startup classifies only the recovery-required error without disclosing its details',mac,async t=>{
 const root=await owned(t),companion=path.join(root,'src/companion'),http=path.join(root,'apps/mcp-http/src');
 await fs.mkdir(companion,{recursive:true});await fs.mkdir(http,{recursive:true});
 const entry=path.join(companion,'supervisor-entry.mjs'),app=path.join(http,'index.mjs');
 await fs.copyFile(new URL('../src/companion/supervisor-entry.mjs',import.meta.url),entry);
 await fs.writeFile(path.join(companion,'supervisor-handoff.mjs'),'export function initializeSupervisorChild(){};export function watchSupervisorParent(){return ()=>{}};');
 const args=['http','a'.repeat(64),'b'.repeat(40),'c'.repeat(64),randomUUID(),'d'.repeat(64)];
 await fs.writeFile(app,"throw Object.assign(Error('private synthetic startup detail'),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});");
 let child=fork(entry,args,{stdio:['ignore','ignore','pipe','ipc']}),observed=observe(t,child);
 assert.deepEqual(await observed.outcome,{code:79,signal:null});assert.equal(observed.stderr(),'');
 await fs.writeFile(app,"throw Object.assign(Error('owned generic error'),{code:'UNRELATED_STARTUP_FAILURE'});");
 child=fork(entry,args,{stdio:['ignore','ignore','pipe','ipc']});observed=observe(t,child);
 assert.deepEqual(await observed.outcome,{code:1,signal:null});assert.match(observed.stderr(),/UNRELATED_STARTUP_FAILURE/);
});
test('actual Mac recovery hold keeps the monitor alive, never relaunches the child, and preserves unresolved history',mac,async t=>{
 const root=await owned(t),childEntry=path.join(root,'child.mjs'),monitorEntry=path.join(root,'monitor.mjs'),log=path.join(root,'launch.log'),statusFile=path.join(root,'connection-status.json');
 const channel=path.join(root,'release-channel.json'),journal=path.join(root,'runtime-dispatch.jsonl');
 const preserved=new Map([[channel,'owned retained selection\n'],[journal,'owned unknown operation\n']]);
 for(const [name,bytes] of preserved)await fs.writeFile(name,bytes,{mode:0o600});
 await fs.writeFile(childEntry,"import fs from 'node:fs';fs.appendFileSync("+JSON.stringify(log)+",'one launch\\n');process.exitCode=79;");
 const selection={entryPath:childEntry,nodePath:process.execPath,sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId:randomUUID(),root};
 const moduleUrl=new URL('../src/companion/supervisor-bootstrap.mjs',import.meta.url).href;
 await fs.writeFile(monitorEntry,`import {runSupervisorBootstrap} from ${JSON.stringify(moduleUrl)};
 const result=await runSupervisorBootstrap({config:{platform:'darwin'},bootstrap:{stateDir:${JSON.stringify(root)}},kind:'http',select:async()=>(${JSON.stringify(selection)}),verifyHandoff:()=>{throw Error('must never hand off')}});
 if(result.reason!=='UPDATE_CHANNEL_RECOVERY_REQUIRED'||result.handoffs!==0)throw Error('unexpected monitor result');process.exitCode=result.exitCode;`);
 const parent=spawn(process.execPath,[monitorEntry],{stdio:['ignore','ignore','pipe']}),observed=observe(t,parent);
 const status=await waitStatus(statusFile,parent,observed.stderr);
 assert.equal(status.status,'recovery_required');assert.equal(status.reasonCode,'UPDATE_CHANNEL_RECOVERY_REQUIRED');assert.equal(status.deviceId,selection.deviceId);assert.equal(status.processId,parent.pid);
 assert.equal((await fs.stat(statusFile)).mode&0o777,0o600);
 await delay(150);assert.equal(parent.exitCode,null);assert.equal(await fs.readFile(log,'utf8'),'one launch\n');
 const cached=await connectionStatus(root);assert.equal(cached.cachedObservation,'recovery_required');assert.equal(cached.cachedReasonCode,'UPDATE_CHANNEL_RECOVERY_REQUIRED');assert.equal(cached.workerProcessAlive,false);assert.equal(cached.recoveryMonitorProcessAlive,true);assert.equal(cached.reachability,'not_probed');assert.equal(cached.processIdentityVerified,false);
 for(const [name,bytes] of preserved)assert.equal(await fs.readFile(name,'utf8'),bytes);
 parent.kill('SIGTERM');assert.deepEqual(await observed.outcome,{code:0,signal:null});assert.equal(await fs.readFile(log,'utf8'),'one launch\n');
 for(const [name,bytes] of preserved)assert.equal(await fs.readFile(name,'utf8'),bytes);
});
test('ordinary Mac HTTP child failure retains the existing failed-process result',mac,async t=>{
 const root=await owned(t),entry=path.join(root,'child.mjs');await fs.writeFile(entry,'process.exitCode=1;');
 const selection={entryPath:entry,nodePath:process.execPath,sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId:randomUUID(),root};
 const {runSupervisorBootstrap}=await import('../src/companion/supervisor-bootstrap.mjs');
 const result=await runSupervisorBootstrap({config:{platform:'darwin'},bootstrap:{stateDir:root},kind:'http',select:async()=>selection});
 assert.equal(result.exitCode,1);assert.equal(result.reason,'SUPERVISOR_PROCESS_FAILED');assert.equal(result.handoffs,0);
 await assert.rejects(fs.stat(path.join(root,'connection-status.json')),{code:'ENOENT'});
});
