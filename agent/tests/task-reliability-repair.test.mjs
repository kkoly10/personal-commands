import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

async function fixture(t){
 const c=await tempConfig({mode:'full'}),proof=Object.freeze({}),otherProof=Object.freeze({});
 const r=await new AgentRuntime(c,{authenticateClient:async token=>token===proof?{verified:true,kind:'ai',clientId:'repair-test-owner'}:token===otherProof?{verified:true,kind:'ai',clientId:'other-owner'}:null}).init();
 const client=await r.connectClient(proof);
 t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});
 return {c,r,client,other:()=>r.connectClient(otherProof)};
}
function appendTask(file,taskId,key,content='once\n'){return {operationId:taskId,steps:[{tool:'filesystem.append',args:{path:file,content,...(key?{operationId:key}:{})}}]};}

test('explicit nested operation ID is honored across different task wrappers',async t=>{
 const {c,client}=await fixture(t),file=path.join(c.__root,'once.txt');await fs.writeFile(file,'start\n');
 await client.runTask(appendTask(file,'first-task-wrapper','same-owned-append'));
 await client.runTask(appendTask(file,'second-task-wrapper','same-owned-append'));
 assert.equal(await fs.readFile(file,'utf8'),'start\nonce\n');
});
test('direct command and wrapped command share an explicitly selected operation ID',async t=>{
 const {c,client}=await fixture(t),file=path.join(c.__root,'once.txt');await fs.writeFile(file,'');
 const request=appendTask(file,'wrapped-after-direct','direct-and-task-key');
 await client.call('filesystem.append',request.steps[0].args);await client.runTask(request);
 assert.equal(await fs.readFile(file,'utf8'),'once\n');
});
test('explicit key with changed arguments cannot repeat or replace an earlier effect',async t=>{
 const {c,client}=await fixture(t),file=path.join(c.__root,'once.txt');await fs.writeFile(file,'');
 await client.runTask(appendTask(file,'same-key-task-one','payload-bound-key'));
 await assert.rejects(client.runTask(appendTask(file,'same-key-task-two','payload-bound-key','different\n')),e=>/IDEMPOTENCY/.test(e.code));
 assert.equal(await fs.readFile(file,'utf8'),'once\n');
});
test('omitted nested keys remain task-local and repeat of the same task does not duplicate',async t=>{
 const {c,client}=await fixture(t),file=path.join(c.__root,'once.txt');await fs.writeFile(file,'');
 const first=appendTask(file,'derived-task-one');await client.runTask(first);await client.resumeTask(first);await client.runTask(appendTask(file,'derived-task-two'));
 assert.equal(await fs.readFile(file,'utf8'),'once\nonce\n');
});
test('the key-strategy checkpoint is explicit and immutable after a task begins',async t=>{
 const {r,client}=await fixture(t);await client.runTask({operationId:'key-strategy-check',steps:[{tool:'system.info',args:{}}]});
 const record=await client.taskStatus('key-strategy-check');assert.equal(record.stepKeyStrategy,'explicit-or-derived-v1');
 const queued=await r.tasks.begin({clientId:'repair-test-owner',operationId:'strategy-not-overwritten',fingerprint:'fixture',steps:1,stepKeyStrategy:'explicit-or-derived-v1'});
 await r.tasks.update(queued.id,{stepKeyStrategy:'legacy'});assert.equal((await client.taskStatus('strategy-not-overwritten')).stepKeyStrategy,'explicit-or-derived-v1');
});
test('a failed real command preserves its actual session and exit code without persisting stdout',async t=>{
 const {c,r,client,other}=await fixture(t),marker=path.join(c.__root,'effects'),later=path.join(c.__root,'later');
 const request={operationId:'failed-owned-command',steps:[{tool:'process.exec',args:{executable:process.execPath,cwd:c.__root,args:['-e',"const fs=require('node:fs');fs.appendFileSync(process.argv[1],'once\\n');console.error('fixture-private-output');process.exitCode=7;",marker],timeoutMs:5000}},{tool:'filesystem.write',args:{path:later,content:'must not execute'}}]};
 await assert.rejects(client.runTask(request),{code:'TASK_STEP_FAILED'});
 const record=await client.taskStatus(request.operationId);
 assert.equal(record.status,'uncertain');assert.equal(record.completedSteps,0);assert.equal(record.failure.reasonCode,'NONZERO_EXIT');assert.equal(record.failure.process.exitCode,7);assert.equal(record.failure.process.status,'exited');
 const id=record.failure.process.sessionId;assert.match(id,/^[a-f0-9-]{36}$/);
 assert.deepEqual(record.failure.recovery.args,{sessionId:id});assert.equal(record.failure.recovery.tool,'process.read');
 const output=await client.call('process.read',{sessionId:id});assert.match(output.rendered,/fixture-private-output/);assert.equal(output.exitCode,7);
 const journal=await fs.readFile(path.join(c.stateDir,'tasks',record.id+'.json'),'utf8');assert(!journal.includes('fixture-private-output'));assert(!journal.includes(marker));
 await assert.rejects(client.resumeTask(request),{code:'TASK_RECONCILIATION_REQUIRED'});assert.equal(await fs.readFile(marker,'utf8'),'once\n');assert.equal(await fs.stat(later).catch(()=>null),null);
 const stranger=await other();await assert.rejects(stranger.taskStatus(request.operationId),{code:'TASK_NOT_FOUND'});await assert.rejects(stranger.call('process.read',{sessionId:id}),{code:'PROCESS_OWNER_MISMATCH'});
});
test('failure evidence survives runtime restart without claiming that old process output survived',async t=>{
 const {c,r,client}=await fixture(t);const request={operationId:'failure-metadata-persistence',steps:[{tool:'process.exec',args:{executable:process.execPath,cwd:c.__root,args:['-e','process.exitCode=3'],timeoutMs:5000}}]};
 await assert.rejects(client.runTask(request),{code:'TASK_STEP_FAILED'});const before=await client.taskStatus(request.operationId);await r.close();
 const fresh=await new AgentRuntime(c).init();try{const saved=await fresh.tasks.status({clientId:'repair-test-owner',operationId:request.operationId});assert.deepEqual(saved.failure,before.failure);assert.equal(saved.failure.recovery.retention,'BOUNDED_CURRENT_RUNTIME_ONLY');assert.equal(fresh.processManager.sessions.has(saved.failure.process.sessionId),false);}finally{await fresh.close();}
});


for(const legacy of [true,false])test((legacy?'legacy':'current')+' interrupted checkpoint reconciles the original effect key without replay',async t=>{
 const {c,r,client}=await fixture(t),file=path.join(c.__root,'checkpoint.txt');await fs.writeFile(file,'');
 const request=appendTask(file,legacy?'legacy-interrupted-task':'current-interrupted-task','explicit-owned-checkpoint');
 const originalBegin=r.tasks.begin.bind(r.tasks),originalUpdate=r.tasks.update.bind(r.tasks);
 if(legacy)r.tasks.begin=args=>originalBegin({...args,stepKeyStrategy:undefined});
 let interrupted=false;r.tasks.update=async(key,changes)=>{if(!interrupted&&changes.completedSteps===1){interrupted=true;throw Object.assign(Error('Owned simulated checkpoint loss'),{code:'FIXTURE_CHECKPOINT_LOST'});}return originalUpdate(key,changes);};
 await assert.rejects(client.runTask(request),{code:'FIXTURE_CHECKPOINT_LOST'});assert.equal(await fs.readFile(file,'utf8'),'once\n');
 r.tasks.begin=originalBegin;r.tasks.update=originalUpdate;
 const before=await client.taskStatus(request.operationId);assert.equal(before.stepKeyStrategy,legacy?undefined:'explicit-or-derived-v1');
 const result=await client.resumeTask(request);assert.equal(result.status,'completed');assert.equal(await fs.readFile(file,'utf8'),'once\n');
 assert.equal((await client.taskStatus(request.operationId)).stepKeyStrategy,before.stepKeyStrategy);
});
test('operation IDs remain isolated by authenticated client',async t=>{
 const {c,client,other}=await fixture(t),file=path.join(c.__root,'shared.txt');await fs.writeFile(file,'');const second=await other();
 await client.runTask(appendTask(file,'first-owner-task','same-reference-two-owners'));
 await second.runTask(appendTask(file,'second-owner-task','same-reference-two-owners'));
 assert.equal(await fs.readFile(file,'utf8'),'once\nonce\n');
});
test('corrupt strategy metadata fails closed instead of selecting a different effect key',async t=>{
 const {c,r,client}=await fixture(t);const record=await r.tasks.begin({clientId:'repair-test-owner',operationId:'invalid-strategy-task',fingerprint:'fixture',steps:1});
 await fs.writeFile(path.join(c.stateDir,'tasks',record.id+'.json'),JSON.stringify({...record,stepKeyStrategy:'unknown-future-strategy'}));
 await assert.rejects(client.taskStatus('invalid-strategy-task'),{code:'TASK_HISTORY_CORRUPT'});
});
test('a failed process with partial side effects cannot be marked successful or silently retried',async t=>{
 const {c,client}=await fixture(t),marker=path.join(c.__root,'partial');
 const request={operationId:'partial-failure-task',steps:[{tool:'process.exec',args:{executable:process.execPath,cwd:c.__root,args:['-e',"require('node:fs').appendFileSync(process.argv[1],'effect');process.exitCode=2;",marker],operationId:'partial-command-once',timeoutMs:5000}}]};
 await assert.rejects(client.runTask(request),{code:'TASK_STEP_FAILED'});await assert.rejects(client.resumeTask(request),{code:'TASK_RECONCILIATION_REQUIRED'});assert.equal(await fs.readFile(marker,'utf8'),'effect');
 await assert.rejects(client.runTask({...request,operationId:'second-wrapper-for-failure'}),{code:'TASK_STEP_FAILED'});assert.equal(await fs.readFile(marker,'utf8'),'effect');
});


test('reading an exited failure is an observation, not another failed execution',async t=>{
 const {c,client}=await fixture(t);const result=await client.call('process.exec',{executable:process.execPath,cwd:c.__root,args:['-e','process.exitCode=5'],operationId:'read-failed-process-source',timeoutMs:5000});
 const observed=await client.runTask({operationId:'inspect-failed-process-task',steps:[{tool:'process.read',args:{sessionId:result.sessionId}}]});
 assert.equal(observed.status,'completed');assert.equal(observed.results[0].exitCode,5);assert.equal(observed.declaredOutcomeVerified,false);
});
test('requesting termination of an owned process is not a failed command solely because SIGTERM was used',async t=>{
 const {c,client}=await fixture(t);const processResult=await client.call('process.start',{executable:process.execPath,cwd:c.__root,args:['-e','setInterval(()=>{},1000)'],workspaceAccess:'owner_continuation',operationId:'owned-termination-process'});
 const result=await client.runTask({operationId:'owned-termination-task',steps:[{tool:'process.terminate',args:{sessionId:processResult.sessionId,signal:'SIGTERM'}}]});
 assert.equal(result.status,'completed');
});
test('command failure with lost task checkpoint cannot resume into the next mutation',async t=>{
 const {c,r,client}=await fixture(t),marker=path.join(c.__root,'command-count'),later=path.join(c.__root,'later');
 const request={operationId:'failed-before-task-checkpoint',steps:[{tool:'process.exec',args:{executable:process.execPath,cwd:c.__root,args:['-e',"require('node:fs').appendFileSync(process.argv[1],'once');process.exitCode=6;",marker],timeoutMs:5000}},{tool:'filesystem.write',args:{path:later,content:'must not run'}}]};
 const original=r.tasks.update.bind(r.tasks);let dropped=false;r.tasks.update=async(key,changes)=>{if(!dropped&&changes.inFlight?.uncertainOutcome){dropped=true;throw Object.assign(Error('Owned simulated checkpoint loss'),{code:'FIXTURE_CHECKPOINT_LOST'});}return original(key,changes);};
 await assert.rejects(client.runTask(request),{code:'FIXTURE_CHECKPOINT_LOST'});r.tasks.update=original;
 await assert.rejects(client.resumeTask(request),{code:'TASK_RECONCILIATION_REQUIRED'});assert.equal(await fs.readFile(marker,'utf8'),'once');assert.equal(await fs.stat(later).catch(()=>null),null);
});
