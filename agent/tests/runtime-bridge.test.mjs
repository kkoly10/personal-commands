import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {existsSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fork} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {AgentRuntime} from '../src/runtime.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {RuntimeBridge,currentRuntimeChild,runtimeChildEnvironment} from '../src/devices/runtime-bridge.mjs';
import {UpdatingCloudCompanion} from '../src/companion/updating-connection.mjs';
import {watchWindowsRestartControls} from '../src/companion/windows-restart-controls.mjs';
import {tempConfig} from './helpers.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const principal='a'.repeat(64),deviceToken='isolated-device-fixture-token-12345';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const metadata=(id=randomUUID(),deadline=Date.now()+30000)=>({clientId:'hub-'+principal,deviceJob:{requestId:id,deadline,principal}});

test('production companion selects bounded readiness budget independently of ordinary control and process-exit watchdogs',()=>{
 const stateDir=path.resolve('owned-no-start-fixture'),config={stateDir,killSwitchFile:path.join(stateDir,'KILL_SWITCH')},connection={deviceId:randomUUID(),token:deviceToken};
 const companion=new UpdatingCloudCompanion({config,connection,stateDir:path.join(stateDir,'transport'),releaseTrust:{keys:new Map(),accountId:'owned-fixture',channel:'owner-development'}});
 assert.equal(companion.bridge.controlTimeoutMs,10000);assert.equal(companion.bridge.readinessTimeoutMs,30000);
 for(const readinessTimeoutMs of[0,-1,1.5,60001,Infinity,'30000'])assert.throws(()=>new RuntimeBridge({config,deviceToken,stateDir,verifyRelease:async()=>{},readinessTimeoutMs}),{code:'RUNTIME_BRIDGE_CONFIGURATION_INVALID'});
});

test('preflight environment carries only OS/runtime values and excludes provider, signer, database and Node injection variables',()=>{
  const env=runtimeChildEnvironment({Path:'fixture-path',HOME:'fixture-home',SystemRoot:'fixture-system',TEMP:'fixture-temp',OPENAI_API_KEY:'private-provider',DATABASE_URL:'private-database',RELEASE_SIGNER_KEY:'private-signer',NODE_OPTIONS:'--require private-module',NODE_PATH:'private-loader',SSH_AUTH_SOCK:'private-agent'});
  assert.deepEqual(env,{Path:'fixture-path',HOME:'fixture-home',SystemRoot:'fixture-system',TEMP:'fixture-temp'});
});

async function fixture(t,{spawnChild,config:overrides={},bridgeOptions={}}={}){
  const config=await tempConfig(overrides),children=[];
  const launch=(...args)=>{const child=(spawnChild??fork)(...args);children.push(child);return child;};
  const verifyRelease=async input=>{assert.equal(input,'isolated-reviewed-fixture');return {childPath:currentRuntimeChild,releaseDigest:digest(await fs.readFile(currentRuntimeChild))};};
  const bridge=await new RuntimeBridge({config,deviceToken,stateDir:path.join(config.__root,'dispatch-intents'),verifyRelease,spawnChild:launch,...bridgeOptions}).init();
  const stages=[];
  const stage=async()=>{const handle=await bridge.stageVerifiedRelease('isolated-reviewed-fixture');stages.push(handle);return handle;};
  t.after(async()=>{
    // All processes here are disposable fixture children. Unknown-outcome tests
    // explicitly retain the production bridge's refusal to retire them.
    bridge.controlWatcher?.close();
    for(const child of children)if(child.exitCode===null&&child.signalCode===null&&!child.killed)child.kill();
    await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise(r=>child.once('exit',r))));
    await fs.rm(config.__root,{recursive:true,force:true});
  });
  return {config,bridge,stage,children};
}

test('recovered Windows activation retires a prepared candidate when the native pause arrives at enable', {skip:process.platform!=='win32',timeout:15000},async t=>{
 let marker,announcements=0,candidateSawEnable=false;
 const spawnChild=(...args)=>{
  const child=fork(...args),send=child.send.bind(child);
  child.send=(message,...rest)=>{
   if(message.type==='enable'&&message.windowsIdleRestart===true){
    candidateSawEnable=true;writeFileSync(marker,'owned native pause');
   }
   return send(message,...rest);
  };
  return child;
 };
 const {config,bridge,stage,children}=await fixture(t,{spawnChild,bridgeOptions:{onRuntimeActivated:async()=>{announcements++;}}});
 const connectionState=path.join(config.__root,'native-connection');await fs.mkdir(connectionState);config.deviceConnectionStateDir=connectionState;
 marker=path.join(connectionState,'CONNECTION_PAUSED');
 const guard=watchWindowsRestartControls(config,connectionState);t.after(()=>guard.close());
 const result=await bridge.activateVerifiedRelease(await stage(),{recoveredEnableGuard:guard.assertClear});
 assert.deepEqual(result,{decision:'defer',reason:'RUNTIME_WINDOWS_IDLE_RESTART_HELD',preAdmissionRetired:true});
 assert.equal(candidateSawEnable,true,'fixture must exercise the signed child-side final gate');
 assert.equal(children[0].exitCode,0);assert.equal(bridge.childPid,null);assert.equal(bridge.unavailable,false);assert.equal(announcements,0);
 await assert.rejects(guard.assertClear(),{code:'RUNTIME_WINDOWS_IDLE_RESTART_HELD'});
 await fs.unlink(marker);guard.close();
 const retry=watchWindowsRestartControls(config,connectionState);t.after(()=>retry.close());
 // The fixture only writes the late marker for the first guarded attempt.
 const retryMarker=path.join(connectionState,'unrelated');marker=retryMarker;
 assert.equal((await bridge.activateVerifiedRelease(await stage(),{recoveredEnableGuard:retry.assertClear})).decision,'activated');
 assert.equal(announcements,1);assert.equal((await bridge.retire({shutdownOnly:true})).decision,'retired');
});

test('candidate preflight touches no runtime profile; real DeviceWorker keeps one session across an idle child replacement',async t=>{
  const {config,bridge,stage}=await fixture(t),initial=await stage();
  assert.deepEqual(await fs.readdir(config.stateDir),[]);
  assert.equal((await bridge.activateVerifiedRelease(initial)).decision,'activated');
  const originalPid=bridge.childPid,target=path.join(config.__root,'single-effect.txt'),requests=[],results=[],heartbeats=[];
  const jobs=[{id:'original-job-one',principal,deadline:Date.now()+30000,tool:'filesystem.write',args:{path:target,content:'first-private-payload',operationId:'first-write-operation'}},
    {id:'original-job-two',principal,deadline:Date.now()+30000,tool:'filesystem.write',args:{path:target,content:'second-private-payload',overwrite:true,operationId:'second-write-operation'}}];
  const transportConfig={deviceId:randomUUID(),token:'fixture-cloud-secret'};
  const request=async(c,url,options={})=>{assert.equal(c,transportConfig);requests.push(url);if(url.includes('/poll?'))return {job:jobs.shift()};results.push(options.body);return {ok:true};};
  const worker=new DeviceWorker({config:transportConfig,runtime:bridge,stateDir:config.__root,request,heartbeat:async session=>{heartbeats.push(session);}}),session=worker.session;
  await worker.once();assert.equal(await fs.readFile(target,'utf8'),'first-private-payload');
  const profileBefore=await fs.readdir(config.stateDir),candidate=await stage();
  assert.deepEqual(await fs.readdir(config.stateDir),profileBefore);assert.equal(bridge.childPid,originalPid);
  const activated=await bridge.activateVerifiedRelease(candidate);assert.equal(activated.decision,'activated');assert.notEqual(activated.pid,originalPid);
  assert.equal(worker.session,session);assert.equal(worker.config,transportConfig);assert.equal(worker.runtime,bridge);
  await worker.once();await worker.heartbeat(worker.session);
  assert.equal(await fs.readFile(target,'utf8'),'second-private-payload');
  assert.deepEqual(results.map(r=>[r.id,r.session]),[['original-job-one',session],['original-job-two',session]]);
  assert.ok(results.every(r=>!r.result.error));assert.deepEqual(heartbeats,[session]);
  assert.ok(requests.filter(url=>url.includes('/poll?')).every(url=>url.endsWith('session='+session)));
  const clients=JSON.parse(await fs.readFile(path.join(config.stateDir,'clients.json'),'utf8'));assert.equal(clients.clients.find(r=>r.clientId==='hub-'+principal).kind,'ai');
  const intents=await Promise.all((await fs.readdir(bridge.stateDir)).map(name=>fs.readFile(path.join(bridge.stateDir,name),'utf8')));
  assert.equal(intents.length,2);assert.ok(intents.every(text=>JSON.parse(text).state==='completed'));
  assert.ok(!intents.join('').includes('private-payload'));assert.ok(!intents.join('').includes('original-job'));assert.ok(!intents.join('').includes(target));assert.ok(!intents.join('').includes(deviceToken));
  assert.equal((await bridge.retire()).decision,'retired');
});

test('real IPC readiness can exceed the general control budget across enable, metadata, replacement and final retirement',async t=>{
 const seen=[],spawnChild=(...args)=>{const child=fork(...args),send=child.send.bind(child);child.send=(message,...rest)=>{if(['enable','metadata','quiesce','retire'].includes(message.type)){seen.push(message.type);setTimeout(()=>send(message,...rest),2400);return true;}return send(message,...rest);};return child;};
 const {bridge,stage,config}=await fixture(t,{spawnChild,bridgeOptions:{controlTimeoutMs:2000,readinessTimeoutMs:8000}});
 assert.equal(bridge.controlTimeoutMs,2000);assert.equal(bridge.readinessTimeoutMs,8000);await bridge.activateVerifiedRelease(await stage());const old=bridge.childPid,requestId=randomUUID(),target=path.join(config.__root,'readiness-budget-effect.txt');
 await bridge.call('filesystem.write',{path:target,content:'exactly-once',operationId:'readiness-budget-original-effect'},metadata(requestId));
 await bridge.refreshActiveRuntimeMetadata();assert.equal((await bridge.activateVerifiedRelease(await stage())).decision,'activated');assert.notEqual(bridge.childPid,old);
 await assert.rejects(bridge.call('filesystem.write',{path:target,content:'replay'},metadata(requestId)),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});assert.equal(await fs.readFile(target,'utf8'),'exactly-once');assert.equal((await bridge.retire()).decision,'retired');
 assert(seen.filter(x=>x==='enable').length>=2);assert(seen.includes('metadata'));assert.equal(seen.filter(x=>x==='quiesce').length,2);assert.equal(seen.filter(x=>x==='retire').length,2);
});

test('short explicit readiness timeout resumes the live IPC child without early retirement or replay',async t=>{
 let delay=false;const spawnChild=(...args)=>{const child=fork(...args),send=child.send.bind(child);child.send=(message,...rest)=>{if(delay&&message.type==='quiesce'){setTimeout(()=>send(message,...rest),1500);return true;}return send(message,...rest);};return child;};
 const {bridge,stage,config}=await fixture(t,{spawnChild,bridgeOptions:{controlTimeoutMs:2000,readinessTimeoutMs:500}});await bridge.activateVerifiedRelease(await stage());const pid=bridge.childPid,target=path.join(config.__root,'readiness-timeout-effect.txt'),requestId=randomUUID();
 await bridge.call('filesystem.write',{path:target,content:'preserved',operationId:'readiness-timeout-original-effect'},metadata(requestId));const candidate=await stage();delay=true;
 await assert.rejects(bridge.activateVerifiedRelease(candidate),{code:'RUNTIME_CHILD_OUTCOME_UNKNOWN'});assert.equal(bridge.childPid,pid);assert.equal(bridge.unavailable,false);await pause(1700);assert.equal(bridge.childPid,pid);
 await assert.rejects(bridge.call('filesystem.write',{path:target,content:'replay'},metadata(requestId)),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});assert.equal(await fs.readFile(target,'utf8'),'preserved');delay=false;assert.equal((await bridge.retire()).decision,'retired');
});

test('actual retained process defers replacement after its dispatch returned; ordinary process exits normally with the same runtime PID',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  const originalPid=bridge.childPid,target=path.join(config.__root,'process-finished.txt');
  const process=await bridge.call('process.start',{executable:'node',cwd:config.__root,args:['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished-once'),1200)",target],operationId:'retained-process-operation'},metadata());
  assert.ok(process.sessionId);const candidate=await stage();
  const deferred=await bridge.activateVerifiedRelease(candidate);assert.equal(deferred.decision,'defer');assert.equal(bridge.childPid,originalPid);assert.ok(deferred.readiness.counts.processes>0);assert.equal(deferred.readiness.counts.inflight,0);
  const deadline=Date.now()+10000;while(Date.now()<deadline){if(await fs.readFile(target,'utf8').catch(()=>null)==='finished-once')break;await pause(20);}
  assert.equal(await fs.readFile(target,'utf8'),'finished-once');
  // The OS exit/lease callback can follow the final write by a few milliseconds.
  let activated;for(let attempt=0;attempt<50;attempt++){activated=await bridge.activateVerifiedRelease(candidate);if(activated.decision==='activated')break;await pause(20);}
  assert.equal(activated.decision,'activated');assert.notEqual(bridge.childPid,originalPid);assert.equal((await bridge.retire()).decision,'retired');
});

test('DeviceWorker heartbeat and result upload stay in the original parent session during actual long-running work and busy deferral',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  const originalPid=bridge.childPid,candidate=await stage(),receipts=[],heartbeats=[];
  const job={id:randomUUID(),principal,deadline:Date.now()+20000,tool:'process.exec',args:{executable:'node',cwd:config.__root,args:['-e',"setTimeout(()=>process.stdout.write('one completed effect'),10500)"],timeoutMs:15000,operationId:'long-fixture-process'}};
  const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_config,url,options)=>{if(url.includes('/poll?'))return {job};receipts.push(options.body);return {};},heartbeat:async session=>heartbeats.push(session)});
  const running=worker.once();while(!bridge.pendingJobs.size)await pause(5);
  assert.equal((await bridge.activateVerifiedRelease(candidate)).decision,'defer');assert.equal(bridge.childPid,originalPid);
  await running;assert.ok(heartbeats.length>=1);assert.ok(heartbeats.every(session=>session===worker.session));
  assert.equal(receipts.length,1);assert.equal(receipts[0].id,job.id);assert.equal(receipts[0].session,worker.session);assert.equal(receipts[0].result.exitCode,0);
  assert.equal((await bridge.activateVerifiedRelease(candidate)).decision,'activated');assert.equal((await bridge.retire()).decision,'retired');
});

test('lost dispatch ACK and result stay unknown durably; duplicate job, restart and replacement never replay the file effect',async t=>{
  let drop=false;const captured=[];
  const spawnChild=(...args)=>{
    const child=fork(...args),on=child.on.bind(child);captured.push(child);
    child.on=(event,listener)=>on(event,event==='message'?message=>{if(drop&&['accepted','result'].includes(message.type))return;listener(message);}:listener);
    return child;
  };
  const {config,bridge,stage}=await fixture(t,{spawnChild});await bridge.activateVerifiedRelease(await stage());
  const pid=bridge.childPid,target=path.join(config.__root,'lost-ack-once.txt'),invocation=metadata('lost-ack-original-job',Date.now()+500);
  drop=true;
  await assert.rejects(bridge.call('filesystem.write',{path:target,content:'private-effect-observed-once',operationId:'lost-ack-file-operation'},invocation),{code:'RUNTIME_CHILD_OUTCOME_UNKNOWN'});
  assert.equal(await fs.readFile(target,'utf8'),'private-effect-observed-once');
  await assert.rejects(bridge.call('filesystem.write',{path:target,content:'REPLAY'},metadata('lost-ack-original-job')),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
  drop=false;const candidate=await stage();assert.equal((await bridge.activateVerifiedRelease(candidate)).reason,'RUNTIME_OUTCOME_UNKNOWN');assert.equal(bridge.childPid,pid);
  const restart=await new RuntimeBridge({config,deviceToken,stateDir:bridge.stateDir,verifyRelease:async()=>({childPath:currentRuntimeChild,releaseDigest:'b'.repeat(64)})}).init();t.after(()=>restart.controlWatcher?.close());assert.equal(restart.unknownJobs.size,1);
  const stored=await fs.readFile(path.join(bridge.stateDir,digest('lost-ack-original-job')+'.json'),'utf8');assert.equal(JSON.parse(stored).state,'unknown');assert.ok(!stored.includes('private-effect'));assert.ok(!stored.includes(target));
  assert.equal(await fs.readFile(target,'utf8'),'private-effect-observed-once');assert.equal((await bridge.retire()).decision,'defer');
});

test('expired jobs and model-selected principal/actor overrides cannot cross the bridge',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  await assert.rejects(bridge.call('system.info',{},metadata('expired-original-job',Date.now()-1)),{code:'DEVICE_COMMAND_EXPIRED'});
  await assert.rejects(bridge.call('system.info',{}, {...metadata(),clientId:'human'}),{code:'RUNTIME_JOB_METADATA_INVALID'});
  await bridge.call('system.info',{}, {...metadata(),kind:'human',actorKind:'human',verified:true});
  const clients=JSON.parse(await fs.readFile(path.join(config.stateDir,'clients.json'),'utf8'));assert.ok(clients.clients.every(client=>client.kind==='ai'));assert.equal((await fs.readdir(bridge.stateDir)).length,1);
  assert.equal((await bridge.retire()).decision,'retired');
});

test('parent cloud result delivery remains busy through ACK; a lost upload ACK retains replay protection but permits idle replacement',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  const pid=bridge.childPid,candidate=await stage(),entered=deferred(),ack=deferred(),target=path.join(config.__root,'upload-ack-once.txt');
  let uploads=0;
  const job={id:'cloud-delivery-original-job',principal,deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'single cloud fixture effect',operationId:'cloud-delivery-write'}};
  const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_config,url)=>{
    if(url.includes('/poll?'))return {job};uploads++;entered.resolve();await ack.promise;throw Object.assign(Error('synthetic upload ACK loss'),{code:'DEVICE_NETWORK_TIMEOUT'});
  }});
  const execution=worker.once();await entered.promise;assert.equal(bridge.pendingJobs.size,0);assert.equal(bridge.awaitingDelivery.size,1);
  assert.equal((await bridge.activateVerifiedRelease(candidate)).reason,'RUNTIME_BUSY');assert.equal(bridge.childPid,pid);
  ack.resolve();await assert.rejects(execution,{code:'DEVICE_NETWORK_TIMEOUT'});
  assert.equal(bridge.unknownJobs.size,0);assert.equal(bridge.deliveryUnknownJobs.size,1);
  await assert.rejects(bridge.call('filesystem.write',{path:target,content:'REPLAY'},metadata(job.id)),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
  const restart=await new RuntimeBridge({config,deviceToken,stateDir:bridge.stateDir,verifyRelease:bridge.verifyRelease,hosted:{}}).init();t.after(()=>restart.controlWatcher?.close());
  assert.equal(restart.unknownJobs.size,0);assert.equal(restart.deliveryUnknownJobs.size,1);
  assert.equal((await bridge.activateVerifiedRelease(candidate)).decision,'activated');assert.notEqual(bridge.childPid,pid);assert.equal(uploads,2);
  await assert.rejects(bridge.call('filesystem.write',{path:target,content:'REPLAY AFTER UPDATE'},metadata(job.id)),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
  assert.equal(await fs.readFile(target,'utf8'),'single cloud fixture effect');
  assert.equal(JSON.parse(await fs.readFile(path.join(bridge.stateDir,digest(job.id)+'.json'),'utf8')).state,'unknown');
  assert.equal((await bridge.retire()).decision,'retired');
});

test('stale generation and wrong-nonce IPC replies cannot complete an actual runtime job',async t=>{
  let injected=0;
  const spawnChild=(...args)=>{
    const child=fork(...args),on=child.on.bind(child);
    child.on=(event,listener)=>on(event,event==='message'?message=>{
      if(message.type==='accepted'){
        injected+=2;listener({...message,type:'result',nonce:'f'.repeat(64),result:{forged:'nonce'}});
        listener({...message,type:'result',generation:message.generation+1,result:{forged:'generation'}});
      }
      listener(message);
    }:listener);return child;
  };
  const {config,bridge,stage}=await fixture(t,{spawnChild});await bridge.activateVerifiedRelease(await stage());
  const target=path.join(config.__root,'nonce-proof.txt');await fs.writeFile(target,'real-read-result');
  const result=await bridge.call('filesystem.read',{path:target},metadata());assert.equal(result.content,'real-read-result');assert.equal(injected,2);
  assert.equal((await bridge.retire()).decision,'retired');
});

test('original cloud deadline cancels a queued real filesystem effect before its retained workspace becomes free',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  const finished=path.join(config.__root,'blocking-process-finished.txt'),late=path.join(config.__root,'must-not-dispatch-late.txt');
  const blocker=await bridge.call('process.start',{executable:'node',cwd:config.__root,args:['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished'),1200)",finished],operationId:'deadline-retained-process'},metadata());
  let cancellation;
  await assert.rejects(bridge.call('filesystem.write',{path:late,content:'must never run',operationId:'expired-queued-effect'},metadata('queued-original-job',Date.now()+250)),error=>{cancellation=error;return ['RUNTIME_CHILD_OUTCOME_UNKNOWN','ACTION_CANCELLED'].includes(error.code);});
  // The authenticated cancellation reply and the parent RPC deadline can each
  // settle this call. A confirmed pre-execution cancellation is completed;
  // losing its reply must retain the distinct durable unknown-outcome hold.
  const confirmed=cancellation.runtimeResponseConfirmed===true;
  assert.equal(cancellation.code,confirmed?'ACTION_CANCELLED':'RUNTIME_CHILD_OUTCOME_UNKNOWN');
  const receiptPath=path.join(bridge.stateDir,digest('queued-original-job')+'.json'),receipt=await fs.readFile(receiptPath,'utf8');
  assert.equal(JSON.parse(receipt).state,confirmed?'completed':'unknown');assert.equal(bridge.unknownJobs.size,confirmed?0:1);
  await assert.rejects(bridge.call('filesystem.write',{path:late,content:'REPLAY',operationId:'expired-queued-effect'},metadata('queued-original-job')),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
  assert.equal(await fs.readFile(receiptPath,'utf8'),receipt);
  let processStatus;const deadline=Date.now()+10000;
  while(Date.now()<deadline){processStatus=await bridge.call('process.read',{sessionId:blocker.sessionId},metadata());if(processStatus.rootExited&&processStatus.status==='exited')break;await pause(20);}
  assert.equal(processStatus.rootExited,true);assert.equal(processStatus.status,'exited');assert.equal(processStatus.exitCode,0);
  assert.equal(await fs.readFile(finished,'utf8'),'finished');await assert.rejects(fs.stat(late),{code:'ENOENT'});
  const retirement=await bridge.retire();assert.equal(retirement.decision,confirmed?'retired':'defer');
  t.diagnostic(JSON.stringify({deadlineCancellation:{code:cancellation.code,responseConfirmed:confirmed,receiptState:JSON.parse(receipt).state,unknownJobs:bridge.unknownJobs.size,blockerRootExited:processStatus.rootExited,lateEffectAbsent:true,duplicateRejected:true,retirement:retirement.decision}}));
});

test('failed actual candidate init cleans up and exits before old verified code returns in the same DeviceWorker session',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());
  const oldPid=bridge.childPid,verify=bridge.verifyRelease,broken=path.join(config.__root,'candidate-init-failure.mjs');
  await fs.writeFile(broken,`const originalOn=process.on.bind(process);process.on=(event,listener)=>originalOn(event,event==='message'?message=>{if(message.type==='activate')message={...message,config:{...message.config,idempotencyFile:message.config.stateDir}};listener(message);}:listener);await import(${JSON.stringify(pathToFileURL(currentRuntimeChild).href)});`);
  const brokenDigest=digest(await fs.readFile(broken));bridge.verifyRelease=async input=>input==='failing-reviewed-fixture'?{childPath:broken,releaseDigest:brokenDigest}:verify(input);
  const candidate=await bridge.stageVerifiedRelease('failing-reviewed-fixture'),sessionReceipts=[];
  const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_config,_url,options)=>{sessionReceipts.push(options.body);return {};}}),session=worker.session;
  const outcome=await bridge.activateVerifiedRelease(candidate);assert.equal(outcome.decision,'rolled_back');assert.notEqual(outcome.pid,oldPid);assert.equal(bridge.unavailable,false);assert.equal(worker.session,session);
  const target=path.join(config.__root,'after-rollback.txt');await worker.execute({id:'after-rollback-original-job',principal,deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'ordinary work after rollback',operationId:'after-rollback-effect'}});
  assert.equal(await fs.readFile(target,'utf8'),'ordinary work after rollback');assert.equal(sessionReceipts.length,1);assert.equal(sessionReceipts[0].session,session);assert.equal((await bridge.retire()).decision,'retired');
});

test('staged release verification runs again at activation; changed tree leaves original child PID and work intact',async t=>{
  const {bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const oldPid=bridge.childPid,candidate=await stage(),verify=bridge.verifyRelease;
  bridge.verifyRelease=async input=>({...await verify(input),releaseDigest:'c'.repeat(64)});
  await assert.rejects(bridge.activateVerifiedRelease(candidate),{code:'RUNTIME_RELEASE_CHANGED'});assert.equal(bridge.childPid,oldPid);assert.equal(bridge.unavailable,false);
  bridge.verifyRelease=verify;assert.equal((await bridge.retire()).decision,'retired');
});

test('confirmed child read-only error and uploaded ACK complete its dispatch receipt without permanently blocking updates',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const receipts=[];
  const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_config,_url,options)=>{receipts.push(options.body);return {};}});
  await worker.execute({id:'missing-file-original-job',principal,deadline:Date.now()+10000,tool:'filesystem.read',args:{path:path.join(config.__root,'does-not-exist.txt')}});
  assert.ok(receipts[0].result.error);assert.equal(bridge.unknownJobs.size,0);assert.equal(bridge.awaitingDelivery.size,0);
  assert.equal(JSON.parse(await fs.readFile(path.join(bridge.stateDir,digest('missing-file-original-job')+'.json'),'utf8')).state,'completed');
  assert.equal((await bridge.activateVerifiedRelease(await stage())).decision,'activated');assert.equal((await bridge.retire()).decision,'retired');
});

test('confirmed side-effect failure preserves its replay fence without becoming permanently active work',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const target=path.join(config.__root,'existing-owned-file.txt');await fs.writeFile(target,'preserved');
  const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async()=>({})});
  await worker.execute({id:'failed-effect-original-job',principal,deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'must preserve existing',operationId:'failed-owned-side-effect'}});
  assert.equal(bridge.unknownJobs.size,0);assert.equal(bridge.awaitingDelivery.size,0);
  const history=await fs.readFile(config.idempotencyFile),oldPid=bridge.childPid;
  const result=await bridge.activateVerifiedRelease(await stage());assert.equal(result.decision,'activated');assert.notEqual(bridge.childPid,oldPid);assert.equal(await fs.readFile(target,'utf8'),'preserved');
  await worker.execute({id:'failed-effect-replay-job',principal,deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'must preserve existing',operationId:'failed-owned-side-effect'}});
  assert.deepEqual(await fs.readFile(config.idempotencyFile),history);assert.equal(await fs.readFile(target,'utf8'),'preserved');assert.equal((await bridge.retire()).decision,'retired');
});

async function local(t){const config=await tempConfig(),runtime=await new AgentRuntime(config).init();t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});return {config,runtime};}

test('actual AgentRuntime admission covers pre-lease task journal work and does not fail that ordinary task',async t=>{
  const {config,runtime}=await local(t),entered=deferred(),release=deferred(),begin=runtime.tasks.begin.bind(runtime.tasks);
  runtime.tasks.begin=async request=>{entered.resolve();await release.promise;return begin(request);};
  const task=runtime.runTask({operationId:'admitted-task-operation',steps:[{tool:'filesystem.read',args:{path:path.join(config.__root,'readable.txt')}}]});
  await fs.writeFile(path.join(config.__root,'readable.txt'),'ordinary-task');await entered.promise;
  assert.equal(runtime.coordinator.active.size,0);assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');assert.equal(runtime.routines.admissionPaused,undefined);
  release.resolve();assert.equal((await task).status,'completed');
  const quiesced=await runtime.tryQuiesceForUpdate();assert.equal(quiesced.decision,'quiesced');runtime.resumeAfterUpdateDeferral();
});

test('idle permit holds call/task/workflow/routine/human-session admission; polling pauses without claiming or failing ordinary work',async t=>{
  const {config,runtime}=await local(t),quiesced=await runtime.tryQuiesceForUpdate();assert.equal(quiesced.decision,'quiesced');
  assert.equal(runtime.routines.admissionPaused,true);
  const before=JSON.stringify(runtime.routines.state);await runtime.routines.tick();assert.equal(JSON.stringify(runtime.routines.state),before);
  for(const invoke of [()=>runtime.call('system.info',{}),()=>runtime.runTask({}),()=>runtime.routine('run',{}),()=>runtime.humanBrowser('status',{},{}),()=>runtime.connectClient({})])await assert.rejects(invoke,{code:'RUNTIME_UPDATE_ADMISSION_HELD'});
  assert.throws(()=>runtime.workflow({}),{code:'RUNTIME_UPDATE_ADMISSION_HELD'});
  assert.throws(()=>runtime.remoteSessions.createPairing({}),{code:'RUNTIME_UPDATE_ADMISSION_HELD'});
  await fs.writeFile(config.killSwitchFile,'new-owner-safety-hold',{mode:0o600});
  const changed=await runtime.retireForUpdate(quiesced.permit);assert.equal(changed.decision,'defer');assert.equal(runtime.closed,false);assert.equal(runtime.routines.admissionPaused,false);assert.equal(await fs.readFile(config.killSwitchFile,'utf8'),'new-owner-safety-hold');
  await fs.rm(config.killSwitchFile);assert.ok(await runtime.call('system.info',{}));
});

test('unredeemed real human pairing token defers retirement and remains redeemable',async t=>{
  const {runtime}=await local(t),pairing=runtime.remoteSessions.createPairing({mode:'HUMAN_WITH_AI'});
  const readiness=await runtime.updateReadinessSnapshot();assert.equal(readiness.counts.humanPairings,1);
  assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');assert.equal(runtime.closed,false);
  const session=await runtime.remoteSessions.redeemPairing({pairingToken:pairing.pairingToken});assert.equal(session.mode,'HUMAN_WITH_AI');
  assert.equal((await runtime.tryQuiesceForUpdate()).decision,'defer');
  runtime.remoteSessions.revoke(session);
  const idle=await runtime.tryQuiesceForUpdate();assert.equal(idle.decision,'quiesced');runtime.resumeAfterUpdateDeferral();
});

test('transient privacy and Stop changes during sampling or after permit issuance invalidate teardown even after clearing',async t=>{
  const {config,runtime}=await local(t);
  const task=await runtime.tasks.begin({clientId:'fixture',operationId:'completed-history-operation',fingerprint:'f',steps:1});await runtime.tasks.update(task.id,{status:'completed',completedSteps:1});
  const original=runtime.tasks._read.bind(runtime.tasks),entered=deferred(),release=deferred();let block=true;
  runtime.tasks._read=async key=>{if(block){block=false;entered.resolve();await release.promise;}return original(key);};
  const sampling=runtime.tryQuiesceForUpdate();await entered.promise;runtime.privacy.setRemote(true);runtime.privacy.setRemote(false);release.resolve();
  const changed=await sampling;assert.equal(changed.decision,'defer');assert.ok(changed.readiness.reasons.includes('OBSERVATION_CHANGED'));assert.equal(runtime.closed,false);
  const q=await runtime.tryQuiesceForUpdate();assert.equal(q.decision,'quiesced');runtime.privacy.setRemote(true);runtime.privacy.setRemote(false);
  assert.equal((await runtime.retireForUpdate(q.permit)).decision,'defer');assert.equal(runtime.closed,false);
  const stopPermit=await runtime.tryQuiesceForUpdate();assert.equal(stopPermit.decision,'quiesced');
  const observeControlChange=async previous=>{const deadline=Date.now()+2000;while(runtime.updateControlEpoch===previous&&Date.now()<deadline)await pause(5);assert.notEqual(runtime.updateControlEpoch,previous,'the fixture must observe the control change before clearing it');};
  const beforeStop=runtime.updateControlEpoch;
  await fs.writeFile(config.killSwitchFile,'synthetic-transient-stop',{mode:0o600});await observeControlChange(beforeStop);
  const duringStop=runtime.updateControlEpoch;
  await fs.rm(config.killSwitchFile);await observeControlChange(duringStop);
  assert.equal((await runtime.retireForUpdate(stopPermit.permit)).decision,'defer');assert.equal(runtime.closed,false);assert.ok(await runtime.call('system.info',{}));
});

test('host authority lost during verifier await prevents candidate fork and preserves active child',async t=>{
  const {config,bridge,stage,children}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const originalPid=bridge.childPid;
  const parentState=path.join(config.__root,'parent-authority');await fs.mkdir(parentState);const authority=await new DeviceAuthority({stateDir:parentState}).acquire();t.after(()=>authority.release());bridge.assertHostAuthority=()=>authority.assertHeld();
  const verify=bridge.verifyRelease;bridge.verifyRelease=async(...args)=>{await authority.release();return verify(...args);};
  await assert.rejects(stage(),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});assert.equal(children.length,1);assert.equal(bridge.childPid,originalPid);
});

test('host authority loss after durable intent prevents dispatch and retains an unknown nonreplayable receipt',async t=>{
  const {config,bridge,stage}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const originalPid=bridge.childPid;
  const parentState=path.join(config.__root,'parent-authority');await fs.mkdir(parentState);const authority=await new DeviceAuthority({stateDir:parentState}).acquire();t.after(()=>authority.release());
  const requestId='host-loss-during-intent',intent=path.join(bridge.stateDir,digest(requestId)+'.json'),target=path.join(config.__root,'must-not-dispatch-after-host-loss.txt');let released;
  bridge.assertHostAuthority=()=>{if(existsSync(intent))released??=authority.release();authority.assertHeld();};
  await assert.rejects(bridge.call('filesystem.write',{path:target,content:'must not execute',operationId:'host-loss-owned-effect'},metadata(requestId)),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});await released;
  await assert.rejects(fs.stat(target),{code:'ENOENT'});assert.equal(bridge.unknownJobs.size,1);assert.equal(JSON.parse(await fs.readFile(intent,'utf8')).state,'intent');assert.equal(bridge.childPid,originalPid);
});

test('prepared candidate waits for trusted durable selection hook before enabling runtime and admitting jobs',async t=>{
  const {config,bridge,stage}=await fixture(t),entered=deferred(),commit=deferred(),candidate=await stage();let descriptor,phase;
  bridge.beforeRuntimeEnable=async(value,context)=>{descriptor=value;phase=context.purpose;entered.resolve();await commit.promise;};
  const activation=bridge.activateVerifiedRelease(candidate);await entered.promise;
  assert.equal(phase,'activation');assert.equal(descriptor.releaseDigest,candidate.releaseDigest);assert.equal(descriptor.input,'isolated-reviewed-fixture');assert.equal(descriptor.pid,candidate.pid);assert.equal(bridge.childPid,null);
  const target=path.join(config.__root,'effect-after-selection-commit.txt'),call=bridge.call('filesystem.write',{path:target,content:'after commit',operationId:'committed-runtime-effect'},metadata());
  await pause(25);await assert.rejects(fs.stat(target),{code:'ENOENT'});commit.resolve();assert.equal((await activation).decision,'activated');await call;
  assert.equal(await fs.readFile(target,'utf8'),'after commit');assert.equal((await bridge.retire()).decision,'retired');
});

test('failed pre-enable selection hook closes dormant candidate before exact old-source rollback hook',async t=>{
  const {bridge,stage,children}=await fixture(t);await bridge.activateVerifiedRelease(await stage());const oldPid=bridge.childPid,candidate=await stage(),phases=[];
  bridge.beforeRuntimeEnable=async(descriptor,{purpose})=>{
    phases.push(purpose);if(purpose==='activation')throw Object.assign(Error('disposable selector commit failure'),{code:'FIXTURE_SELECTION_COMMIT_FAILED'});
    assert.equal(purpose,'rollback');assert.equal(descriptor.input,'isolated-reviewed-fixture');assert.notEqual(children[1].exitCode,null,'failed candidate must exit before fallback is enabled');
  };
  const result=await bridge.activateVerifiedRelease(candidate);assert.equal(result.decision,'rolled_back');assert.equal(result.failureCode,'FIXTURE_SELECTION_COMMIT_FAILED');assert.deepEqual(phases,['activation','rollback']);assert.notEqual(bridge.childPid,oldPid);assert.equal(bridge.unknownJobs.size,0);assert.equal((await bridge.retire()).decision,'retired');
});

test('unconfirmed dormant preflight cleanup retains the actual child and blocks replacement until confirmed exit',async t=>{
  let launches=0,stubborn,terminate;
  const spawnChild=(...args)=>{
    const child=fork(...args);if(++launches===2){
      stubborn=child;terminate=child.kill.bind(child);let failKill=true;const on=child.on.bind(child);
      // Fault-inject one failed host termination and a lost preflight response.
      // The real child stays alive, dormant and owned throughout the timeout.
      child.kill=(...values)=>{if(failKill){failKill=false;return false;}return terminate(...values);};
      child.on=(event,listener)=>on(event,event==='message'?message=>{if(message.sequence!==1)listener(message);}:listener);
    }return child;
  };
  const {bridge,stage,children}=await fixture(t,{spawnChild});await bridge.activateVerifiedRelease(await stage());const originalPid=bridge.childPid;bridge.controlTimeoutMs=1000;
  await assert.rejects(stage(),{code:'RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED'});assert.doesNotThrow(()=>process.kill(stubborn.pid,0));
  assert.equal(bridge.cleanupPending,true);assert.equal(bridge.unavailable,true);assert.ok(bridge.ownedRuntimeProcesses().some(peer=>peer.pid===stubborn.pid&&peer.state==='cleanup_pending'));
  await assert.rejects(stage(),{code:'RUNTIME_BRIDGE_UNAVAILABLE'});assert.equal(children.length,2);assert.equal((await bridge.retire()).decision,'defer');assert.equal(bridge.childPid,originalPid);
  const exited=new Promise(resolve=>stubborn.once('close',resolve));terminate();await exited;
  assert.equal((await bridge.cleanupDormantCandidates()).decision,'cleaned');assert.equal(bridge.cleanupPending,false);assert.equal(bridge.unavailable,false);assert.equal((await bridge.retire()).decision,'retired');
});

test('failed rollback preflight keeps exact prior descriptor and child ownership instead of claiming retired',async t=>{
  let launches=0,stubborn,terminate;
  const spawnChild=(...args)=>{
    const child=fork(...args);if(++launches===3){
      stubborn=child;terminate=child.kill.bind(child);let failKill=true;const on=child.on.bind(child);
      child.kill=(...values)=>{if(failKill){failKill=false;return false;}return terminate(...values);};
      child.on=(event,listener)=>on(event,event==='message'?message=>{if(message.sequence!==1)listener(message);}:listener);
    }return child;
  };
  const {config,bridge,stage,children}=await fixture(t,{spawnChild});const initial=await stage();await bridge.activateVerifiedRelease(initial);
  const verify=bridge.verifyRelease,broken=path.join(config.__root,'failed-init-before-stubborn-rollback.mjs');
  await fs.writeFile(broken,`const originalOn=process.on.bind(process);process.on=(event,listener)=>originalOn(event,event==='message'?message=>{if(message.type==='activate')message={...message,config:{...message.config,idempotencyFile:message.config.stateDir}};listener(message);}:listener);await import(${JSON.stringify(pathToFileURL(currentRuntimeChild).href)});`);
  bridge.verifyRelease=async input=>input==='failed-reviewed-candidate'?{childPath:broken,releaseDigest:digest(await fs.readFile(broken))}:verify(input);
  const candidate=await bridge.stageVerifiedRelease('failed-reviewed-candidate');bridge.controlTimeoutMs=1500;
  await assert.rejects(bridge.activateVerifiedRelease(candidate),{code:'RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED'});assert.equal(bridge.childPid,null);assert.equal(bridge.cleanupPending,true);assert.equal(bridge.unavailable,true);
  const retained=bridge.ownedRuntimeProcesses().find(peer=>peer.pid===stubborn.pid);assert.equal(retained.releaseDigest,initial.releaseDigest);assert.equal(retained.initializationStarted,false);assert.doesNotThrow(()=>process.kill(stubborn.pid,0));
  assert.equal((await bridge.retire()).decision,'defer');await assert.rejects(stage(),{code:'RUNTIME_BRIDGE_UNAVAILABLE'});assert.equal(children.length,3);
  const exited=new Promise(resolve=>stubborn.once('close',resolve));terminate();await exited;
});

test('three verified source activations keep every retained runtime root protected',async t=>{
  const {config,bridge}=await fixture(t),roots=[1,2,3].map(version=>path.join(config.__root,'retained-runtime-'+version));
  for(const root of roots)await fs.mkdir(root);
  bridge.verifyRelease=async input=>({childPath:currentRuntimeChild,releaseDigest:digest('verified-descriptor-'+input),sourceCommit:String(input).repeat(40),treeDigest:digest('verified-tree-'+input),runtimeRoot:roots[Number(input)-1]});
  for(const version of [1,2,3])assert.equal((await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease(String(version)))).decision,'activated');
  assert.deepEqual([...bridge.verifiedRuntimeRoots],roots);
  for(const root of roots){const target=path.join(root,'must-preserve-verified-source.txt');await assert.rejects(bridge.call('filesystem.write',{path:target,content:'must not change retained runtime',operationId:'retained-protected-'+path.basename(root)},metadata()),{code:'PATH_PROTECTED'});await assert.rejects(fs.stat(target),{code:'ENOENT'});}
  // The protected-path failures are confirmed responses, not uncertain effects.
  // Their runtime receipts conservatively require reconciliation, so retire
  // may defer; this test never kills owner work or claims a clean replacement.
  assert.equal(bridge.unknownJobs.size,0);
});
