import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

test('Windows launcher stop closes only its owned worker and descendant', {skip:process.platform!=='win32',timeout:45000},async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-job-test-')),fixture=path.join(dir,'fixture.mjs'),receipt=path.join(dir,'pids.json');
 await fs.writeFile(fixture,`import fs from 'node:fs';import {spawn} from 'node:child_process';const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify([process.pid,child.pid]));setInterval(()=>{},1000);`);
 const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',path.join(dir,'state')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 let stderr='',pids=[];launcher.stderr.on('data',d=>{stderr+=d;});
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 try{
  for(let i=0;i<250;i++){try{pids=JSON.parse(await fs.readFile(receipt,'utf8'));break;}catch{await delay(100);}}
  assert.equal(pids.length,2,'fixture did not start: '+stderr);assert(pids.every(alive));
  launcher.kill('SIGTERM');
  for(let i=0;i<30&&pids.some(alive);i++)await delay(100);
  assert(pids.every(pid=>!alive(pid)),'owned processes survived launcher stop');
 }finally{launcher.kill();for(const pid of pids)if(alive(pid))try{process.kill(pid);}catch{}await fs.rm(dir,{recursive:true,force:true});}
});

test('Windows supervisor stops retrying terminal worker exits even if telemetry is unavailable',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const code of [77,78]){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-job-')),state=path.join(dir,'state'),fixture=path.join(dir,'fixture.mjs');
  await fs.mkdir(path.join(state,'connection-status.json'),{recursive:true});
  await fs.writeFile(fixture,`process.exit(${code});`);
  const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',state],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='';launcher.stderr.on('data',d=>stderr+=d);const done=new Promise(resolve=>launcher.once('close',resolve));
  try{
   const exit=await Promise.race([done,delay(15000,undefined,{ref:false}).then(()=>{throw Error('terminal supervisor did not exit: '+stderr);})]);assert.equal(exit,0,stderr);
   const rows=(await fs.readFile(path.join(state,'supervisor-events.jsonl'),'utf8')).trim().split(/\r?\n/).map(JSON.parse);
   assert.equal(rows.filter(r=>r.event==='worker_started').length,1);assert(rows.some(r=>r.event==='worker_exited'&&r.exitCode===code));assert(rows.some(r=>r.event==='connection_requires_attention'));assert(!rows.some(r=>r.event==='retry_scheduled'));
  }finally{launcher.kill();if(launcher.exitCode===null)await done;await fs.rm(dir,{recursive:true,force:true});}
 }
});

test('Windows supervisor recovers ordinary clean and failed worker exits with fresh owned PIDs',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const code of [0,1]){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-restart-job-')),state=path.join(dir,'state'),fixture=path.join(dir,'fixture.mjs'),receipt=path.join(dir,'runs.json');
  await fs.mkdir(state);await fs.writeFile(fixture,`import fs from 'node:fs';const file=${JSON.stringify(receipt)};let pids=[];try{pids=JSON.parse(fs.readFileSync(file));}catch{}pids.push(process.pid);fs.writeFileSync(file,JSON.stringify(pids));if(pids.length===1)process.exit(${code});setInterval(()=>{},1000);`);
  const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',state],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='',pids=[];launcher.stderr.on('data',d=>stderr+=d);const done=new Promise(resolve=>launcher.once('close',resolve));
  try{
   for(let i=0;i<150;i++){try{pids=JSON.parse(await fs.readFile(receipt,'utf8'));}catch{}if(pids.length===2)break;await delay(100);}
   assert.equal(pids.length,2,'no owned recovery: '+stderr);assert.notEqual(pids[0],pids[1]);
   const rows=(await fs.readFile(path.join(state,'supervisor-events.jsonl'),'utf8')).trim().split(/\r?\n/).map(JSON.parse);assert(rows.some(r=>r.event==='worker_exited'&&r.exitCode===code));assert(rows.some(r=>r.event==='retry_scheduled'));
  }finally{launcher.kill();await done;for(const pid of pids){for(let i=0;i<30;i++){try{process.kill(pid,0);await delay(100);}catch(e){if(e.code==='ESRCH')break;throw e;}}try{process.kill(pid,0);assert.fail('owned worker survived supervisor cleanup');}catch(e){if(e.code!=='ESRCH')throw e;}}await fs.rm(dir,{recursive:true,force:true});}
 }
});

async function ownedLaunchFixture(t, source){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-worker-drain-test-'));
 const state=path.join(directory,'state'),worker=path.join(directory,'worker.mjs');
 await fs.mkdir(state);
 await fs.writeFile(worker,source);
 const launchers=[];
 t.after(async()=>{
  for(const {child,done} of launchers){if(child.exitCode===null)child.kill();await done;}
  await fs.rm(directory,{recursive:true,force:true,maxRetries:8,retryDelay:50});
 });
 function start(options=[]){
  const script=fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url));
  const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),[
   '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,
   '-NodePath',process.execPath,'-WorkerPath',worker,'-StateDir',state,...options,
  ],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='';
  child.stderr.on('data',data=>{stderr+=data;});
  const done=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  launchers.push({child,done});
  return {child,done,stderr:()=>stderr};
 }
 function artifact(name){return path.join(state,name);}
 async function events(){
  const log=await fs.readFile(artifact('supervisor-events.jsonl'),'utf8');
  return log.split(/\r?\n/).slice(0,-1).map(line=>JSON.parse(line));
 }
 return {artifact,start,events};
}

async function until(read, message, duration=10000){
 const until=Date.now()+duration;
 while(Date.now()<until){
  try{const found=await read();if(found)return found;}catch(error){if(error.code!=='ENOENT')throw error;}
  await delay(50);
 }
 assert.fail(message);
}

const drainAwareWorker=`
 import fs from 'node:fs';
 import path from 'node:path';
 const state=process.env.PC_DEVICE_STATE, request=process.env.PC_DEVICE_DRAIN_REQUEST;
 const artifact=name=>path.join(state,name);
 const publish=(name,body)=>{
  fs.writeFileSync(artifact(name+'.tmp'),JSON.stringify(body));
  fs.renameSync(artifact(name+'.tmp'),artifact(name));
 };
 publish('started',{pid:process.pid,request});
 const poll=setInterval(()=>{
  if(!fs.existsSync(request))return;
  if(!fs.existsSync(artifact('observed'))){
   const observed=fs.statSync(request);
   publish('observed',{file:observed.isFile(),bytes:observed.size});
  }
  if(!fs.existsSync(artifact('allow-exit')))return;
  clearInterval(poll);
  fs.writeFileSync(artifact('drained'),'done');
  process.exit(0);
 },25);
`;

test('Windows owner pause waits for an ordinary drain without closing the live job',{skip:process.platform!=='win32',timeout:25000},async t=>{
 const f=await ownedLaunchFixture(t,drainAwareWorker);
 const launcher=f.start(['-WatchdogDrainTimeoutSeconds','1']);
 const ready=await until(async()=>JSON.parse(await fs.readFile(f.artifact('started'),'utf8')),'worker did not start');
 assert.equal(path.dirname(ready.request),path.dirname(f.artifact('started')));
 assert.match(path.basename(ready.request),/^\.worker-drain-[0-9a-f]{32}$/);
 await assert.rejects(fs.stat(ready.request),{code:'ENOENT'});
 const stale=f.artifact('.worker-drain-'+ '0'.repeat(32));
 await fs.writeFile(stale,'');
 await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture pause');
 const observed=await until(async()=>JSON.parse(await fs.readFile(f.artifact('observed'),'utf8')),'worker did not observe pause');
 assert.deepEqual(observed,{file:true,bytes:0});
 await delay(1400);
 assert.equal(launcher.child.exitCode,null,'ordinary pause closed the job before retirement');
 await fs.writeFile(f.artifact('allow-exit'),'fixture permits retirement');
 assert.equal(await launcher.done,0,launcher.stderr());
 assert.equal(await fs.readFile(f.artifact('drained'),'utf8'),'done');
 await assert.rejects(fs.stat(ready.request),{code:'ENOENT'});
 assert.equal((await fs.stat(stale)).size,0,'another generation marker was modified');
 const rows=await f.events();
 assert.deepEqual(rows.filter(row=>row.event==='worker_drain_requested').map(row=>row.reason),['owner_pause']);
 assert.equal(rows.filter(row=>row.event==='worker_started').length,1);
 assert(!rows.some(row=>row.event==='retry_scheduled'||row.event==='worker_drain_timed_out'));
});

test('Windows reconnect drain stays latched if its owner removes the transient request',{skip:process.platform!=='win32',timeout:25000},async t=>{
 const f=await ownedLaunchFixture(t,drainAwareWorker);
 const launcher=f.start(['-WatchdogDrainTimeoutSeconds','1']);
 const ready=await until(async()=>JSON.parse(await fs.readFile(f.artifact('started'),'utf8')),'worker did not start');

 const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const owner=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${process.pid}).StartTime.ToUniversalTime().Ticks.ToString()`],{encoding:'utf8',windowsHide:true});
 assert.equal(owner.status,0,owner.stderr);
 const startedUtcTicks=owner.stdout.trim();
 assert.match(startedUtcTicks,/^[0-9]{18}$/);
 const transient=f.artifact('CONNECTION_DRAIN');
 const request={version:1,ownerPid:process.pid,requestId:'1'.repeat(32),startedUtcTicks};
 await fs.writeFile(transient,JSON.stringify({...request,startedUtcTicks:'0'.repeat(18)}));
 await delay(1200);
 await assert.rejects(fs.stat(ready.request),{code:'ENOENT'});

 const pending=f.artifact('owned-transient.tmp');
 await fs.writeFile(pending,JSON.stringify(request));
 await fs.rename(pending,transient);
 await until(async()=>JSON.parse(await fs.readFile(f.artifact('observed'),'utf8')),'valid reconnect did not request drain');
 await fs.unlink(transient);
 await delay(1400);
 assert.equal(launcher.child.exitCode,null);
 await fs.writeFile(f.artifact('allow-exit'),'fixture permits retirement');
 assert.equal(await launcher.done,0,launcher.stderr());
 assert.equal(await fs.readFile(f.artifact('drained'),'utf8'),'done');
 assert.equal((await f.events()).filter(row=>row.event==='worker_started').length,1);
 assert(!(await f.events()).some(row=>row.event==='retry_scheduled'));
});

test('Windows watchdog asks the exact owned worker to drain before replacing it',{skip:process.platform!=='win32',timeout:36000},async t=>{
 const f=await ownedLaunchFixture(t,drainAwareWorker);
 const launcher=f.start(['-HeartbeatTimeoutSeconds','15','-WatchdogDrainTimeoutSeconds','5']);
 const ready=await until(async()=>JSON.parse(await fs.readFile(f.artifact('started'),'utf8')),'worker did not start');
 await until(async()=>JSON.parse(await fs.readFile(f.artifact('observed'),'utf8')),'watchdog did not request drain',18000);
 await fs.writeFile(f.artifact('allow-exit'),'fixture permits retirement');
 await until(()=>fs.readFile(f.artifact('drained'),'utf8'),'worker could not drain');
 await until(async()=> (await f.events()).some(row=>row.event==='retry_scheduled'),'watchdog did not schedule a restart');
 await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture cleanup');
 assert.equal(await launcher.done,0,launcher.stderr());
 const rows=await f.events();
 assert(rows.some(row=>row.event==='worker_unresponsive'&&row.workerPid===ready.pid));
 assert(rows.some(row=>row.event==='worker_drain_requested'&&row.workerPid===ready.pid&&row.reason==='watchdog'));
 assert(rows.some(row=>row.event==='worker_exited'&&row.workerPid===ready.pid&&row.exitCode===0));
 assert(!rows.some(row=>row.event==='worker_drain_timed_out'));
});

test('Windows watchdog records timeout and retains hard containment for a stuck worker',{skip:process.platform!=='win32',timeout:36000},async t=>{
 const f=await ownedLaunchFixture(t,drainAwareWorker);
 const launcher=f.start(['-HeartbeatTimeoutSeconds','15','-WatchdogDrainTimeoutSeconds','1']);
 const ready=await until(async()=>JSON.parse(await fs.readFile(f.artifact('started'),'utf8')),'worker did not start');
 await until(async()=> (await f.events()).some(row=>row.event==='worker_drain_timed_out'&&row.workerPid===ready.pid),'watchdog never reached its last resort',20000);
 await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture cleanup');
 assert.equal(await launcher.done,0,launcher.stderr());
 await assert.rejects(fs.stat(f.artifact('drained')),{code:'ENOENT'});
 await assert.rejects(fs.stat(ready.request),{code:'ENOENT'});
 assert.throws(()=>process.kill(ready.pid,0),{code:'ESRCH'});
});

test('Windows exit 79 throttles retry for the same release and notices a release change',{skip:process.platform!=='win32',timeout:28000},async t=>{
 const f=await ownedLaunchFixture(t,`
  import fs from 'node:fs';
  import path from 'node:path';
  fs.appendFileSync(path.join(process.env.PC_DEVICE_STATE,'starts'),process.pid+'\\n');
  process.exitCode=79;
 `);
 const release=f.artifact('release-channel.json'),diagnostic=f.artifact('worker-custody-recovery.json');
 const firstBytes='{"test":"original"}';
 await fs.writeFile(release,firstBytes);
 const first=f.start();
 const original=await until(()=>fs.readFile(diagnostic,'utf8'),'custody diagnostic'),originalRecord=JSON.parse(original);
 const [originalPid]= (await fs.readFile(f.artifact('starts'),'utf8')).trim().split('\n').map(Number);
 assert.equal(originalRecord.code,'UPDATE_CHANNEL_RECOVERY_REQUIRED');
 assert.equal(originalRecord.version,1);
 assert.equal(originalRecord.releaseChannelSha256,createHash('sha256').update(firstBytes).digest('hex'));
 assert.equal(originalRecord.workerPid,originalPid);
 assert(Number.isFinite(Date.parse(originalRecord.at)));
 const repeated=f.start();
 assert.equal(await repeated.done,0,repeated.stderr());
 await until(async()=>(await f.events()).some(row=>row.event==='retry_scheduled'&&row.delaySeconds===30),'same-channel cooldown');
 assert.equal(await fs.readFile(diagnostic,'utf8'),original);
 assert.equal((await fs.readFile(f.artifact('starts'),'utf8')).trim().split('\n').length,1);

 // A changed channel is eligible for normal startup. It still goes through
 // the worker's authoritative integrity verification before any real effects.
 const nextBytes='{"test":"changed"}';
 await fs.writeFile(release,nextBytes);
 const nextHash=createHash('sha256').update(nextBytes).digest('hex');
 await until(async()=>JSON.parse(await fs.readFile(diagnostic,'utf8')).releaseChannelSha256===nextHash,'new channel observed during cooldown',10000);
 await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture cleanup');
 assert.equal(await first.done,0,first.stderr());
 assert.equal((await fs.readFile(f.artifact('starts'),'utf8')).trim().split('\n').length,2);
 assert.equal((await f.events()).filter(row=>row.event==='worker_started').length,2);
});

test('Windows exit 79 on an old channel cannot throttle a concurrently changed channel',{skip:process.platform!=='win32',timeout:14000},async t=>{
 const f=await ownedLaunchFixture(t,`
  import fs from 'node:fs';
  import path from 'node:path';
  fs.writeFileSync(path.join(process.env.PC_DEVICE_STATE,'release-channel.json'),'{"test":"newer"}');
  process.exitCode=79;
 `);
 await fs.writeFile(f.artifact('release-channel.json'),'{"test":"original"}');
 const launcher=f.start();
 await until(async()=>(await f.events()).some(row=>row.event==='retry_scheduled'&&row.delaySeconds===1),'regular retry after a channel change');
 await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture cleanup');
 assert.equal(await launcher.done,0,launcher.stderr());
 await assert.rejects(fs.stat(f.artifact('worker-custody-recovery.json')),{code:'ENOENT'});
 assert((await f.events()).some(row=>row.event==='worker_exited'&&row.exitCode===79));
});

test('Windows exit 79 binds a later channel only to the exact monitor generation',{skip:process.platform!=='win32',timeout:19000},async t=>{
 for(const valid of [true,false]){
  const newChannel='{"test":"after-handoff"}';
  const f=await ownedLaunchFixture(t,`
   import fs from 'node:fs';
   import path from 'node:path';
   import {createHash} from 'node:crypto';
   const state=process.env.PC_DEVICE_STATE, channel=${JSON.stringify(newChannel)};
   fs.writeFileSync(path.join(state,'release-channel.json'),channel);
   const drainRequestBasename=${valid} ? path.basename(process.env.PC_DEVICE_DRAIN_REQUEST) : '.worker-drain-'+ '0'.repeat(32);
   fs.writeFileSync(path.join(state,'startup-error.json'),JSON.stringify({
    at:new Date().toISOString(),processId:process.pid,phase:'startup_or_worker',
    code:'UPDATE_CHANNEL_RECOVERY_REQUIRED',drainRequestBasename,
    releaseChannelSha256:createHash('sha256').update(channel).digest('hex'),
   }));
   process.exitCode=79;
  `);
  await fs.writeFile(f.artifact('release-channel.json'),'{"test":"before-handoff"}');
  const launcher=f.start();
  await until(async()=>(await f.events()).some(row=>row.event==='retry_scheduled'),'recovery handling');
  await fs.writeFile(f.artifact('CONNECTION_PAUSED'),'fixture cleanup');
  assert.equal(await launcher.done,0,launcher.stderr());
  const diagnostic=f.artifact('worker-custody-recovery.json');
  if(valid){
   const record=JSON.parse(await fs.readFile(diagnostic,'utf8'));
   assert.equal(record.releaseChannelSha256,createHash('sha256').update(newChannel).digest('hex'));
  }else{
   await assert.rejects(fs.stat(diagnostic),{code:'ENOENT'});
  }
 }
});
