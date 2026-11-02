import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fork,spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {RuntimeBridge,currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {readIdempotencyHistory,idempotencyBlocksUpdate,taskBlocksUpdate,runtimeUpdateReadiness,terminalAppExecutionUnconfirmed} from '../src/updates/runtime-readiness.mjs';
import {tempConfig} from './helpers.mjs';
import {jsonStable} from '../src/utils.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const clone=value=>structuredClone(value);
const command=(sessionId=randomUUID())=>({version:1,successful:false,status:'exited',exitCode:7,pending:false,timedOut:false,signal:null,sessionId});
function taskAndReceipt(){const o=command(),receipt={operationId:'retained-command-id',tool:'process.exec',fingerprint:sha('command'),ts:new Date().toISOString(),status:'completed',resultHash:sha('result'),executionOutcome:o};
 const task={status:'uncertain',reasonCode:'TASK_STEP_FAILED',completedSteps:0,inFlight:{index:0,tool:'process.exec',sideEffect:true,uncertainOutcome:true},failure:{version:1,stepIndex:0,tool:'process.exec',reasonCode:'NONZERO_EXIT',observedAt:new Date().toISOString(),process:{sessionId:o.sessionId,status:'exited',exitCode:7,timedOut:false,outputComplete:false,signal:null}}};return {task,receipt};}

test('only reserved generic invocations block; terminal-app execution uncertainty remains separate',()=>{
 for(const status of ['completed','failed_or_uncertain'])assert.equal(idempotencyBlocksUpdate({status}),false);
 assert.equal(idempotencyBlocksUpdate({status:'reserved'}),true);assert.throws(()=>idempotencyBlocksUpdate({status:'future'}));
 assert.equal(terminalAppExecutionUnconfirmed({tool:'terminal.app_run',status:'failed_or_uncertain'}),true);
 assert.equal(terminalAppExecutionUnconfirmed({tool:'terminal.app_run',status:'completed',executionOutcome:{pending:true,status:'running',exitCode:null}}),true);
});

test('uncertain tasks require exact durable terminal process outcome; completion is never invented',()=>{
 const original=taskAndReceipt(),before=JSON.stringify(original),map=new Map([['one',original.receipt]]);
 assert.equal(taskBlocksUpdate(original.task,map),false);assert.equal(JSON.stringify(original),before);
 const resumed=clone(original.task);resumed.reasonCode='TASK_RECONCILIATION_REQUIRED';assert.equal(taskBlocksUpdate(resumed,map),false);assert.equal(original.task.reasonCode,'TASK_STEP_FAILED');
 const cancelled=clone(original.task);cancelled.reasonCode='TASK_CANCELLED';assert.equal(taskBlocksUpdate(cancelled,map),false);assert.deepEqual(cancelled.inFlight,original.task.inFlight);assert.deepEqual(cancelled.failure,original.task.failure);
 for(const change of [x=>x.task.reasonCode='UNKNOWN_TASK_REASON',x=>x.task.status='paused',x=>x.task.inFlight.index=1,x=>x.task.inFlight.uncertainOutcome=false,x=>x.task.failure.tool='terminal.app_run',x=>x.task.failure.process.status='running',x=>x.task.failure.process.timedOut=true,x=>x.task.failure.process.signal='SIGTERM',x=>x.task.failure.process.exitCode=null,x=>x.receipt.status='failed_or_uncertain',x=>x.receipt.resultHash='bad',x=>x.receipt.executionOutcome.sessionId=randomUUID(),x=>x.receipt.executionOutcome.exitCode=9,x=>x.receipt.executionOutcome.pending=true,x=>x.receipt.executionOutcome.timedOut=true,x=>x.receipt.executionOutcome.signal='SIGTERM',x=>x.receipt.executionOutcome.status='unknown']){
  const x=clone(original);change(x);assert.equal(taskBlocksUpdate(x.task,new Map([['one',x.receipt]])),true,JSON.stringify(x));
 }
 assert.equal(taskBlocksUpdate(original.task,new Map()),true);
 assert.equal(taskBlocksUpdate(original.task,new Map([['one',original.receipt],['duplicate',clone(original.receipt)]])),true);
});

test('failed invocation tombstones remain byte-exact, replay-fenced and idle cold; a real reserved/live handler still defers',async t=>{
 const config=await tempConfig(),runtime=await new AgentRuntime(config).init();t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const args={path:path.join(config.__root,'never-written'),content:'private-content',operationId:'failed-invocation-history'};
 const tool=runtime.registry.get('filesystem.write'),original=tool.handler;let calls=0;
 tool.handler=async()=>{calls++;throw Object.assign(Error('unknown effect'),{code:'FIXTURE_UNKNOWN_EFFECT'});};
 await assert.rejects(runtime.call('filesystem.write',args),{code:'FIXTURE_UNKNOWN_EFFECT'});assert.equal(calls,1);
 const bytes=await fs.readFile(config.idempotencyFile);let r=await runtime.updateReadinessSnapshot();assert.equal(r.resourceState,'observed_idle');assert.equal(r.counts.idempotencyJournal,0);
 await assert.rejects(runtime.call('filesystem.write',args),{code:'IDEMPOTENCY_UNCERTAIN'});await assert.rejects(runtime.call('filesystem.write',{...args,content:'different'}),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(calls,1);assert.deepEqual(await fs.readFile(config.idempotencyFile),bytes);
 let enter,release;const entered=new Promise(resolve=>enter=resolve),gate=new Promise(resolve=>release=resolve);tool.handler=async(a,c)=>{enter();await gate;return original(a,c);};
 const live=runtime.call('filesystem.write',{...args,operationId:'actually-live-command'});try{await entered;r=await runtime.tryQuiesceForUpdate();assert.equal(r.decision,'defer');assert.equal((await runtime.updateReadinessSnapshot()).counts.idempotency,1);}finally{release();await live;tool.handler=original;}
 assert.equal((await runtime.updateReadinessSnapshot()).resourceState,'observed_idle');
 // Same-status metadata drift cannot supply a false terminal command binding.
 const stored=await readIdempotencyHistory(config.idempotencyFile);const row=stored.values().next().value;runtime.idempotency.entries.get(row.operationId).fingerprint=sha('changed');r=await runtime.updateReadinessSnapshot();assert.ok(r.unavailable.includes('idempotencyJournal'));
});

test('protected completion observer is bound and observational; local completed claims cannot replace it',async t=>{
 const config=await tempConfig(),runtime=await new AgentRuntime(config).init();t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const id='b'.repeat(64),job=path.join(config.stateDir,'maintenance',id),request={version:2,id,cloudFingerprint:'c'.repeat(64),executorBasis:'existing_enrolled_executor'};
 await fs.mkdir(job,{recursive:true});const requestBytes=Buffer.from(JSON.stringify(request));await fs.writeFile(path.join(job,'request.json'),requestBytes,{mode:0o600});await fs.writeFile(path.join(job,'result.json'),JSON.stringify({version:2,id,state:'completed'}),{mode:0o600});
 let observed=0;const observe=async input=>{observed++;assert.equal(input.stateDir,config.stateDir);assert.deepEqual(input.requests,[{id,requestSha256:sha(requestBytes)}]);return new Map([[id,{id,requestSha256:sha(requestBytes),state:'completed',completed:true,executionEnded:true}]]);};
 runtime.registry.maintenance.status=()=>assert.fail('must not call status');runtime.registry.maintenance.wake=()=>assert.fail('must not wake');
 let r=await runtimeUpdateReadiness(runtime,{observeMaintenance:observe});assert.equal(r.resourceState,'observed_idle');assert.equal(r.counts.maintenanceJournal,0);assert.equal(observed,1);assert.deepEqual(await fs.readFile(path.join(job,'request.json')),requestBytes);
 for(const state of ['absent','running','failed','cancelled','unknown','reconciliation_required']){r=await runtimeUpdateReadiness(runtime,{observeMaintenance:async()=>new Map([[id,{id,requestSha256:sha(requestBytes),state,completed:false,executionEnded:false}]])});assert.equal(r.counts.maintenanceJournal,1,state);}
 r=await runtimeUpdateReadiness(runtime,{observeMaintenance:async()=>new Map([[id,{id,requestSha256:sha(requestBytes),state:'failed',completed:false,executionEnded:true}]])});assert.equal(r.counts.maintenanceJournal,0);
 r=await runtimeUpdateReadiness(runtime,{observeMaintenance:async()=>new Map([[id,{requestSha256:'0'.repeat(64),completed:true}]])});assert.ok(r.unavailable.includes('maintenanceJournal'));
});

test('real child replacement preserves failed effect and terminal failed-task history while deferring an actual live process',{timeout:45000},async t=>{
 const config=await tempConfig({mode:'full'}),children=[],principal='a'.repeat(64),receipts=[],cleanupGates=[],cleanupChildren=[];
 if(process.platform!=='win32')await fs.chmod(config.stateDir,0o700);
 const bridge=await new RuntimeBridge({config,deviceToken:'owned-lifetime-fixture-token-123456',stateDir:path.join(config.__root,'dispatch-intents'),spawnChild:(...args)=>{const child=fork(...args);children.push(child);return child;},verifyRelease:async version=>({childPath:currentRuntimeChild,runtimeRoot:path.resolve('src'),releaseDigest:sha('lifetime-fixture-'+version),sourceCommit:String(version).repeat(40),treeDigest:sha('fixture-tree-'+version)})}).init();
 t.after(async()=>{for(const file of cleanupGates){assert(path.dirname(file)===config.__root);await fs.writeFile(file,'owned fixture cleanup').catch(()=>{});}await sleep(100);for(const owned of cleanupChildren){if(owned.child.exitCode===null&&owned.child.signalCode===null){await Promise.race([owned.exited,sleep(2000)]);if(owned.child.exitCode===null&&owned.child.signalCode===null)owned.child.kill();}await owned.exited;}bridge.controlWatcher?.close();for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise(resolve=>child.once('exit',resolve))));assert(path.basename(config.__root).startsWith('komlan-agent-test-')&&path.dirname(config.__root)===await fs.realpath(os.tmpdir()));await fs.rm(config.__root,{recursive:true,force:true});});
 assert.equal((await bridge.activateVerifiedRelease(await bridge.stageVerifiedRelease(1))).decision,'activated');const firstPid=bridge.childPid;
 const worker=new DeviceWorker({config:{deviceId:randomUUID()},runtime:bridge,stateDir:config.__root,request:async(_c,_u,o)=>{receipts.push(o.body);return {};}}),session=worker.session;
 const run=async(id,tool,args)=>{await worker.execute({id,principal,deadline:Date.now()+30000,tool,args});return receipts.at(-1).result;};
 const unknown={path:path.join(config.stateDir,'protected-unwritten'),content:'owned-test-content',operationId:'failed-invocation-stable-id'};
 const failed=await run('failed-before','filesystem.write',unknown);assert.equal(failed.error.code,'PATH_PROTECTED');
 const marker=path.join(config.__root,'command-once'),never=path.join(config.__root,'later-step-must-not-run');
 const task={operationId:'terminal-failed-task',steps:[{tool:'process.exec',args:{executable:process.execPath,args:['-e','require("fs").writeFileSync(process.argv[1],"once",{flag:"wx"});process.exit(7)',marker],cwd:config.__root}},{tool:'filesystem.write',args:{path:never,content:'must not run'}}]};
 assert.equal((await run('failed-task-before','task.run',task)).error.code,'TASK_STEP_FAILED');assert.equal(await fs.readFile(marker,'utf8'),'once');await assert.rejects(fs.stat(never),{code:'ENOENT'});
 const taskFiles=await fs.readdir(path.join(config.stateDir,'tasks')),taskFile=path.join(config.stateDir,'tasks',taskFiles[0]);const taskBeforeCancel=JSON.parse(await fs.readFile(taskFile));assert.equal(taskBeforeCancel.status,'uncertain');assert.equal(taskBeforeCancel.failure.reasonCode,'NONZERO_EXIT');assert.equal(taskBeforeCancel.failure.process.exitCode,7);
 const cancellation=await run('cancel-ended-task','task.cancel',{operationId:task.operationId});assert.equal(cancellation.status,'uncertain');assert.equal(cancellation.reasonCode,'TASK_CANCELLED');assert.deepEqual(cancellation.failure,taskBeforeCancel.failure);assert.deepEqual(cancellation.inFlight,taskBeforeCancel.inFlight);assert.equal(cancellation.completedSteps,taskBeforeCancel.completedSteps);const taskBytes=await fs.readFile(taskFile);
 const frozenMarker=path.join(config.__root,'frozen-step-must-not-execute'),frozenTask={operationId:'legacy-frozen-task',steps:[{tool:'process.exec',args:{executable:process.execPath,args:['-e','require("fs").writeFileSync(process.argv[1],"unexpected",{flag:"wx"})',frozenMarker],cwd:config.__root}}]};
 const frozenId=sha('hub-'+principal+'\0'+frozenTask.operationId),frozenFile=path.join(config.stateDir,'tasks',frozenId+'.json'),frozenBytes=Buffer.from(JSON.stringify({version:1,id:frozenId,fingerprint:sha(jsonStable(frozenTask.steps)),status:'uncertain',steps:1,completedSteps:0,createdAt:'2026-10-25T16:13:54.100Z',updatedAt:'2026-10-25T16:13:54.100Z',reasonCode:'TASK_RECONCILIATION_REQUIRED',inFlight:{index:0,tool:'process.exec',sideEffect:true,uncertainOutcome:true}}));
 await fs.writeFile(frozenFile,frozenBytes,{mode:0o600});
 // A modern timeout is also replay-fenced business uncertainty. Its retained
 // running/timeout snapshot must not become a permanent update blocker after
 // the current ProcessManager has independently observed the child exit.
 const timeoutMarker=path.join(config.__root,'timeout-command-once'),timeoutTask={operationId:'modern-timeout-task',steps:[{tool:'process.exec',args:{executable:process.execPath,args:['-e','require("fs").writeFileSync(process.argv[1],"once",{flag:"wx"});setInterval(()=>{},100)',timeoutMarker],cwd:config.__root,timeoutMs:1500}}]};
 assert.equal((await run('modern-timeout-before','task.run',timeoutTask)).error.code,'TASK_STEP_FAILED');
 assert.equal(await fs.readFile(timeoutMarker,'utf8'),'once');
 const timeoutFile=path.join(config.stateDir,'tasks',sha('hub-'+principal+'\0'+timeoutTask.operationId)+'.json'),timeoutBytes=await fs.readFile(timeoutFile),timeoutRecord=JSON.parse(timeoutBytes);
 assert.equal(timeoutRecord.failure.reasonCode,'TIMED_OUT');assert.equal(timeoutRecord.inFlight.uncertainOutcome,true);
 const timeoutExitLimit=Date.now()+10000;let timeoutProcess;
 do{timeoutProcess=await run('read-timeout-'+randomUUID(),'process.read',{sessionId:timeoutRecord.failure.process.sessionId});if(timeoutProcess.status==='exited')break;assert(Date.now()<timeoutExitLimit);await sleep(20);}while(true);
 // This owned fixture represents an older detached process outside the active
 // runtime. Software retirement must preserve it and its uncertain outcome,
 // without pretending that it exited or adopting it into the new executor.
 const detachedGate=path.join(config.__root,'release-detached'),detachedReady=path.join(config.__root,'detached-ready'),detachedBeat=path.join(config.__root,'detached-beat');
 const detached=spawn(process.execPath,['-e','const f=require("fs");f.writeFileSync(process.argv[1],"ready");let n=0;const t=setInterval(()=>{f.writeFileSync(process.argv[2],String(++n));if(f.existsSync(process.argv[3])){clearInterval(t);process.exit(0)}},10)',detachedReady,detachedBeat,detachedGate],{cwd:config.__root,stdio:'ignore'});
 const detachedExit=new Promise(resolve=>{detached.once('exit',(code,signal)=>resolve({code,signal}));detached.once('error',error=>resolve({error:error.code}));});cleanupChildren.push({child:detached,exited:detachedExit});cleanupGates.push(detachedGate);
 const detachedLimit=Date.now()+10000;while(!(await fs.stat(detachedReady).then(()=>true,()=>false))){assert(Date.now()<detachedLimit);await sleep(10);}
 const oldPending={operationId:'legacy-delivered-pending-process',tool:'process.exec',fingerprint:sha('legacy-pending-args'),status:'completed',ts:new Date().toISOString(),resultHash:sha('legacy-delivered-pending-result'),executionOutcome:{version:1,successful:false,status:'running',exitCode:null,pending:false,timedOut:true,signal:'SIGTERM',sessionId:randomUUID()}};
 await fs.appendFile(config.idempotencyFile,JSON.stringify(oldPending)+'\n');
 const entered=path.join(config.__root,'live-entered'),gate=path.join(config.__root,'release-live'),done=path.join(config.__root,'live-finished');
 cleanupGates.push(gate);
 const live=await run('live-process','process.start',{executable:process.execPath,cwd:config.__root,args:['-e','const f=require("fs");f.writeFileSync(process.argv[1],"entered");const t=setInterval(()=>{if(f.existsSync(process.argv[2])){clearInterval(t);f.writeFileSync(process.argv[3],"finished")}},10)',entered,gate,done],operationId:'real-live-process'});assert(live.sessionId);
 const limit=Date.now()+10000;while(!(await fs.stat(entered).then(()=>true,()=>false))){assert.ok(Date.now()<limit,'owned process entered');await sleep(10);}
 const stage=await bridge.stageVerifiedRelease(2),busy=await bridge.activateVerifiedRelease(stage);assert.equal(busy.decision,'defer');assert.equal(bridge.childPid,firstPid);assert.equal(busy.readiness.counts.processes,1);assert.equal(busy.readiness.counts.taskJournal,0);
 await fs.writeFile(gate,'release');let observed;const exitLimit=Date.now()+10000;do{observed=await run('read-live-'+randomUUID(),'process.read',{sessionId:live.sessionId});if(observed.status==='exited')break;assert(Date.now()<exitLimit);await sleep(20);}while(true);assert.equal(observed.exitCode,0);assert.equal(await fs.readFile(done,'utf8'),'finished');
 const historyBytes=await fs.readFile(config.idempotencyFile);
 assert.equal((await bridge.activateVerifiedRelease(stage)).decision,'activated');assert.notEqual(bridge.childPid,firstPid);assert.equal(worker.session,session);
 assert.equal(detached.exitCode,null);assert.equal(detached.signalCode,null);const beat=Number(await fs.readFile(detachedBeat,'utf8')),beatLimit=Date.now()+10000;
 do{if(Number(await fs.readFile(detachedBeat,'utf8'))>beat)break;assert.ok(Date.now()<beatLimit,'owned detached process heartbeat advanced');await sleep(20);}while(true);
 assert.deepEqual(await fs.readFile(frozenFile),frozenBytes);
 assert.deepEqual(await fs.readFile(timeoutFile),timeoutBytes);
 assert.equal((await run('modern-timeout-run-after','task.run',timeoutTask)).error.code,'TASK_RECONCILIATION_REQUIRED');
 assert.equal((await run('modern-timeout-resume-after','task.resume',timeoutTask)).error.code,'TASK_RECONCILIATION_REQUIRED');
 const timeoutAfter=JSON.parse(await fs.readFile(timeoutFile)),timeoutOriginal=JSON.parse(timeoutBytes);
 assert.equal(timeoutAfter.reasonCode,'TASK_RECONCILIATION_REQUIRED');assert.equal(timeoutOriginal.reasonCode,'TASK_STEP_FAILED');
 assert(Number.isFinite(Date.parse(timeoutAfter.updatedAt)));delete timeoutAfter.updatedAt;delete timeoutOriginal.updatedAt;delete timeoutAfter.reasonCode;delete timeoutOriginal.reasonCode;
 assert.deepEqual(timeoutAfter,timeoutOriginal);assert.equal(await fs.readFile(timeoutMarker,'utf8'),'once');
 assert.equal((await run('failed-after','filesystem.write',unknown)).error.code,'IDEMPOTENCY_UNCERTAIN');assert.equal((await run('conflict-after','filesystem.write',{...unknown,content:'different'})).error.code,'IDEMPOTENCY_CONFLICT');
 assert.equal((await run('task-after','task.run',task)).error.code,'TASK_RECONCILIATION_REQUIRED');assert.equal((await run('frozen-run-after','task.run',frozenTask)).error.code,'TASK_RECONCILIATION_REQUIRED');assert.equal((await run('frozen-resume-after','task.resume',frozenTask)).error.code,'TASK_RECONCILIATION_REQUIRED');assert.deepEqual(await fs.readFile(taskFile),taskBytes);assert.deepEqual(await fs.readFile(config.idempotencyFile),historyBytes);assert.equal(await fs.readFile(marker,'utf8'),'once');await assert.rejects(fs.stat(never),{code:'ENOENT'});assert.equal((await bridge.retire()).decision,'retired');
 const frozenAfterResume=JSON.parse(await fs.readFile(frozenFile)),frozenOriginal=JSON.parse(frozenBytes);assert(Number.isFinite(Date.parse(frozenAfterResume.updatedAt)));delete frozenAfterResume.updatedAt;delete frozenOriginal.updatedAt;assert.deepEqual(frozenAfterResume,frozenOriginal);await assert.rejects(fs.stat(frozenMarker),{code:'ENOENT'});
 const retainedPending=(await readIdempotencyHistory(config.idempotencyFile)).get(oldPending.operationId);assert.deepEqual(retainedPending,oldPending);assert.equal(detached.exitCode,null);await fs.writeFile(detachedGate,'release');assert.deepEqual(await detachedExit,{code:0,signal:null});
});
