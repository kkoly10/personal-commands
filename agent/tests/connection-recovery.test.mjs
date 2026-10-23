import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {DeviceWorker,terminalWorkerExitCode} from '../src/devices/worker.mjs';
import {connectionDiagnostics} from '../src/devices/connection-diagnostics.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig,directoryAlias} from './helpers.mjs';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const principal='a'.repeat(64);
const job=()=>({id:'owned-effect',tool:'filesystem.write',args:{},principal,deadline:Date.now()+10000});

test('connection telemetry failure cannot discard a claimed command or replay its effect',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-status-recovery-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 // Real, isolated filesystem fault. Never touch an installed status file.
 await fs.mkdir(path.join(dir,'connection-status.json'));
 const effect=path.join(dir,'owned-effect.txt');let executions=0,uploads=0;
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{call:async()=>{
  executions++;await fs.writeFile(effect,'exactly once',{flag:'wx'});return {ok:true};
 }},request:async(_config,route,options)=>{
  if(route.includes('/poll'))return {job:job()};
  uploads++;assert.equal(options.body.id,'owned-effect');return {accepted:true};
 }});
 await assert.doesNotReject(worker.once());
 assert.equal(executions,1);assert.equal(uploads,1);
 assert.equal(await fs.readFile(effect,'utf8'),'exactly once');
 await fs.rm(path.join(dir,'connection-status.json'),{recursive:true});
 await worker.status('connected');
 const recovered=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json'),'utf8'));
 assert.equal(recovered.status,'connected');assert.equal(recovered.telemetry.lastWriteFailure.outcome,'telemetry_only');
 assert.equal(recovered.telemetry.failedWrites,1);
 assert.equal((await fs.readdir(dir)).filter(n=>n.endsWith('.tmp')).length,0);
});

test('startup and retry-loop status failures do not terminate a connected worker',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-loop-recovery-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await fs.mkdir(path.join(dir,'connection-status.json'));
 let polls=0,uploads=0,worker;
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{call:async()=>({ok:true})},request:async(_config,route)=>{
  if(route.includes('/poll')){polls++;if(polls===1)throw Object.assign(Error('owned transient outage'),{code:'DEVICE_NETWORK_TIMEOUT'});return {job:job()};}
  uploads++;worker.stop();return {accepted:true};
 }});
 await assert.doesNotReject(worker.run());assert.equal(polls,2);assert.equal(uploads,1);
});

test('concurrent status writers preserve a complete last snapshot and clean temporary files',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-status-concurrent-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{},request:async()=>({})});
 const outcomes=await Promise.all(Array.from({length:40},(_,i)=>worker.status('connected',{sequence:i})));
 assert(outcomes.every(x=>x.written));const value=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json')));
 assert.equal(value.sequence,39);assert.equal(value.telemetry.failedWrites,0);assert.equal((await fs.readdir(dir)).length,1);
});

test('Windows sharing lock cannot discard a claimed command', {skip:process.platform!=='win32',timeout:15000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-status-sharing-')),target=path.join(dir,'connection-status.json');
 await fs.writeFile(target,'{}');let holder;
 t.after(async()=>{holder?.kill();if(holder?.exitCode===null&&holder?.signalCode===null)await new Promise(r=>holder.once('exit',r));await fs.rm(dir,{recursive:true,force:true});});
 const command="$f=[IO.File]::Open('"+target.replaceAll("'","''")+"',[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read);[Console]::WriteLine('READY');Start-Sleep -Seconds 6;$f.Dispose()";
 holder=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{holder.once('error',reject);holder.once('exit',()=>reject(Error('owned lock did not start')));holder.stdout.once('data',d=>String(d).includes('READY')?resolve():reject(Error('owned lock not ready')));});
 let calls=0,uploads=0;
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{call:async()=>{calls++;await fs.writeFile(path.join(dir,'effect.txt'),'one',{flag:'wx'});return {ok:true};}},request:async(_c,route)=>{
  if(route.includes('/poll'))return {job:job()};uploads++;return {accepted:true};
 }});
 await assert.doesNotReject(worker.once());assert.equal(calls,1);assert.equal(uploads,1);assert.equal(worker.lastStatusWriteFailure.code,'EPERM');
 holder.kill();await new Promise(r=>holder.exitCode!==null?r():holder.once('exit',r));
 await worker.status('connected');const value=JSON.parse(await fs.readFile(target));assert.equal(value.telemetry.failedWrites,1);
 assert.equal(await fs.readFile(path.join(dir,'effect.txt'),'utf8'),'one');
});

test('connection diagnostics expose only typed first-party lifecycle fields, not private logs or messages',async t=>{
 const c=await tempConfig({mode:'full'});c.deviceConnectionStateDir=path.join(c.__root,'connection');await fs.mkdir(c.deviceConnectionStateDir);
 t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 const dir=c.deviceConnectionStateDir,at='2026-10-23T00:00:00.0000000Z';
 await fs.writeFile(path.join(dir,'connection-status.json'),JSON.stringify({status:'connected',updatedAt:at,processId:77,failures:0,activeCommands:2,password:'PRIVATE_SECRET',lastDeliveryFailure:{requestId:'PRIVATE_REQUEST',message:'PRIVATE_MESSAGE'},telemetry:{failedWrites:1,lastWriteFailure:{at,code:'EPERM',outcome:'PRIVATE_SECRET'}}}));
 await fs.writeFile(path.join(dir,'supervisor-events.jsonl.1'),JSON.stringify({at,event:'worker_started',workerPid:66,supervisorPid:10,token:'PRIVATE_SECRET'})+'\n');
 await fs.writeFile(path.join(dir,'supervisor-events.jsonl'),[JSON.stringify({at,event:'worker_exited',workerPid:66,exitCode:1,message:'PRIVATE_MESSAGE'}),'invalid',JSON.stringify({at,event:'worker_started',workerPid:77,command:'PRIVATE_COMMAND'}),JSON.stringify({at,event:'PRIVATE_EVENT'})].join('\n'));
 await fs.writeFile(path.join(dir,'startup-error.json'),JSON.stringify({at,processId:66,code:'EPERM',phase:'startup_or_worker',message:'PRIVATE_MESSAGE'}));
 const d=await connectionDiagnostics(c,{now:Date.parse('2026-10-23T00:00:10Z'),pid:77});
 assert.equal(d.status.matchesCurrentProcess,true);assert.equal(d.status.ageSeconds,10);assert.equal(d.supervisor.events.length,3);assert.equal(d.supervisor.malformedRows,2);
 assert.equal(d.lastWorkerFailure.processId,66);assert.equal(d.lastWorkerFailure.code,'EPERM');assert.equal(d.status.telemetry.lastWriteFailure.outcome,'telemetry_only');
 assert(!JSON.stringify(d).includes('PRIVATE'));assert(!JSON.stringify(d).includes(dir));
});

test('diagnostic history is bounded and malformed, oversized and nonregular state is explicit',async t=>{
 const c=await tempConfig();c.deviceConnectionStateDir=path.join(c.__root,'connection');await fs.mkdir(c.deviceConnectionStateDir);
 t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const dir=c.deviceConnectionStateDir;
 await fs.writeFile(path.join(dir,'connection-status.json'),'x'.repeat(17000));
 await fs.mkdir(path.join(dir,'startup-error.json'));
 await fs.writeFile(path.join(dir,'supervisor-events.jsonl'),Array.from({length:1000},(_,i)=>JSON.stringify({at:'2026-10-23T00:00:00Z',event:'worker_started',workerPid:i+1,secret:'PRIVATE'.repeat(20)})+'\n').join(''));
 const d=await connectionDiagnostics(c);assert.equal(d.status.reason,'SIZE_LIMIT');assert.equal(d.lastWorkerFailure.reason,'NONREGULAR_ARTIFACT');assert.equal(d.supervisor.events.length,64);assert.equal(d.supervisor.historyLimited,true);assert.equal(d.supervisor.events.at(-1).workerPid,1000);
 assert(Buffer.byteLength(JSON.stringify(d))<16000);assert(!JSON.stringify(d).includes('PRIVATE'));
 await fs.rm(path.join(dir,'connection-status.json'));await fs.writeFile(path.join(dir,'connection-status.json'),'{broken');
 assert.equal((await connectionDiagnostics(c)).status.reason,'INVALID_JSON');
});

test('diagnostics refuse aliased state and never touch credential artifacts',async t=>{
 const c=await tempConfig(),actual=path.join(c.__root,'actual'),alias=path.join(c.__root,'alias');await fs.mkdir(actual);
 t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 await fs.writeFile(path.join(actual,'cloud-connection.dpapi'),'PRIVATE_CREDENTIAL');await directoryAlias(actual,alias);
 const d=await connectionDiagnostics({...c,deviceConnectionStateDir:alias});assert.equal(d.reason,'NONREGULAR_STATE_DIRECTORY');
 assert.equal(await fs.readFile(path.join(actual,'cloud-connection.dpapi'),'utf8'),'PRIVATE_CREDENTIAL');assert(!JSON.stringify(d).includes('PRIVATE'));
});

test('health includes safe diagnostics without allowing protected filesystem access or changing stop/full control',async t=>{
 const c=await tempConfig({mode:'full'});c.deviceConnectionStateDir=c.stateDir;
 await fs.writeFile(path.join(c.stateDir,'connection-status.json'),JSON.stringify({status:'connected',processId:process.pid,updatedAt:new Date().toISOString(),token:'PRIVATE_CREDENTIAL'}));
 const runtime=await new AgentRuntime(c).init();t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const h=await runtime.call('system.health',{});assert.equal(h.mode,'full');assert.equal(h.killSwitchActive,false);assert.equal(h.connectionDiagnostics.status.matchesCurrentProcess,true);assert(!JSON.stringify(h).includes('PRIVATE'));
 await assert.rejects(runtime.call('filesystem.read',{path:path.join(c.stateDir,'connection-status.json')}),e=>e.code==='PATH_PROTECTED');
 await assert.rejects(runtime.call('system.health',{path:path.join(c.stateDir,'cloud-connection.dpapi')}));
 // Only this test's owned state, never an installed emergency-stop marker.
 assert(!path.relative(c.__root,c.killSwitchFile).startsWith('..'));
 await fs.writeFile(c.killSwitchFile,'owned-isolated-stop-artifact');
 const stopped=await runtime.call('system.health',{});assert.equal(stopped.killSwitchActive,true);assert.equal(stopped.mode,'full');
 if(process.platform==='win32')assert.equal(stopped.connectionDiagnostics.nativeCrashes.state,'not_queried_while_stopped_or_private');
 await fs.unlink(c.killSwitchFile);await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'owned fixture');
 const privateHealth=await runtime.call('system.health',{});
 if(process.platform==='win32')assert.equal(privateHealth.connectionDiagnostics.nativeCrashes.state,'not_queried_while_stopped_or_private');
});

test('terminal authentication loss during background result delivery is preserved for the supervisor',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-status-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));let dispatched=false,calls=0,uploads=0,worker;
 worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{call:async()=>{calls++;return {ok:true};}},request:async(_c,route)=>{
  if(route.includes('/poll')){if(!dispatched){dispatched=true;return {job:job()};}await delay(40);return {job:null};}
  uploads++;throw Object.assign(Error('owned revoked credential'),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
 }});
 await worker.run();const status=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json'),'utf8'));
 assert.equal(status.status,'revoked_or_invalid');assert.equal(status.reasonCode,'DEVICE_UNKNOWN_OR_REVOKED');assert.equal(calls,1);assert.equal(uploads,1);assert.equal(status.lastDeliveryFailure.outcome,'delivery_unconfirmed');
});

test('terminal states survive late heartbeats and map to explicit supervisor exit codes',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-state-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [reason,status,code]of [['DEVICE_AUTHENTICATION_REQUIRED','revoked_or_invalid',77],['DEVICE_UNKNOWN_OR_REVOKED','revoked_or_invalid',77],['DEVICE_SESSION_SUPERSEDED','replaced',78]]){
  const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{},request:async()=>({})});
  worker.stop(reason);await worker.status('working',{reasonCode:'NETWORK_UNAVAILABLE'});
  const value=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json'),'utf8'));assert.equal(value.status,status);assert.equal(value.reasonCode,reason);assert.equal(terminalWorkerExitCode(worker.terminalReason),code);
 }
 assert.equal(terminalWorkerExitCode('DEVICE_NETWORK_TIMEOUT'),0);assert.equal(terminalWorkerExitCode(undefined),0);
});

test('terminal loss closes dispatch before waiting on slow diagnostic publication',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-fence-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 let entered=false,release;const gate=new Promise(r=>release=r);
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:dir,runtime:{call:async()=>({ok:true})},request:async(_c,route)=>{
  if(route.includes('/poll'))return {job:job()};throw Object.assign(Error('owned terminal loss'),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
 }});
 const publish=worker.status.bind(worker);worker.status=async(status,extra)=>{if(status==='reconnecting'){entered=true;await gate;}return publish(status,extra);};
 try{await worker.once({background:true});for(let i=0;i<20&&!entered;i++)await delay(5);assert.equal(entered,true);assert.equal(worker.stopped,true);}
 finally{release();await Promise.all(worker.activeJobs.values());}
});
