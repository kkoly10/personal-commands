import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {taskRequestReceipt,taskRequestContextSchema,validTaskRequestReceipt,taskConsentContract} from '../src/tasks/task-request-context.mjs';

const ownerRequest={requestId:'owner-message-001',channel:'chat',instruction:'Fix the owned synthetic file, then verify Cotonou à Québec.'};
async function fixture(t,overrides={}){
  const c=await tempConfig({mode:'full',...overrides});
  const proof=Object.freeze({}),otherProof=Object.freeze({});let authenticationCalls=0;
  const r=await new AgentRuntime(c,{authenticateClient:async input=>{
    authenticationCalls++;
    if(input!==proof&&input!==otherProof)return null;
    return {verified:true,kind:'ai',clientId:input===proof?'owner-chat':'different-client'};
  }}).init();
  t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});
  const client=await r.connectClient(proof);
  return {c,r,client,other:()=>r.connectClient(otherProof),authenticationCalls:()=>authenticationCalls};
}
function readRequest(operationId,requestContext=ownerRequest){return {operationId,...(requestContext?{requestContext}:{}),steps:[{tool:'system.info',args:{}}]};}

test('original chat instruction completes several real fixture steps under one authenticated client',async t=>{
  const f=await fixture(t),file=path.join(f.c.__root,'result.txt');
  const request={operationId:'one-request-many-steps',requestContext:ownerRequest,steps:[
    {tool:'filesystem.write',args:{path:file,content:'Draft'}},
    {tool:'filesystem.read',args:{path:file}},
    {tool:'filesystem.replace_exact',args:{path:file,oldText:'Draft',newText:'Reviewed',expectedOccurrences:1}},
    {tool:'filesystem.read',args:{path:file}}
  ],completionChecks:[{tool:'filesystem.read',args:{path:file},expect:[{path:['content'],equals:'Reviewed'}]}]};
  const result=await f.client.runTask(request);
  assert.equal(result.declaredOutcomeVerified,true);
  assert.equal(await fs.readFile(file,'utf8'),'Reviewed');
  assert.deepEqual(result.taskConsent,taskConsentContract);
  assert.equal(result.taskConsent.separateApprovalAction,false);
  assert.equal(result.taskConsent.perStepConfirmation,false);
  assert.equal(result.taskConsent.changesExecutionPermissions,false);
  assert.equal(f.authenticationCalls(),1);
  assert.equal(f.client.identity.kind,'ai');
});

test('request receipts retain only a digest, not the conversation text or a new credential',()=>{
  const receipt=taskRequestReceipt(ownerRequest);
  assert.equal(receipt.instructionSha256,createHash('sha256').update(ownerRequest.instruction).digest('hex'));
  assert.deepEqual(Object.keys(receipt).sort(),['channel','instructionSha256','requestId','version']);
  assert(!JSON.stringify(receipt).includes(ownerRequest.instruction));
  assert(validTaskRequestReceipt(receipt));
  assert.equal(taskRequestReceipt(undefined),undefined);
});

test('a continuation can omit the original instruction without another authentication or write',async t=>{
  const f=await fixture(t),file=path.join(f.c.__root,'result.txt');
  const request={operationId:'continuation-reuse-01',requestContext:ownerRequest,steps:[{tool:'filesystem.write',args:{path:file,content:'once'}}]};
  const first=await f.client.runTask(request),before=await fs.stat(file);
  const {requestContext,...continuation}=request;
  const second=await f.client.resumeTask(continuation);
  assert.equal(second.idempotentReplay,true);
  assert.deepEqual(second.requestContext,first.requestContext);
  assert.equal((await fs.stat(file)).mtimeMs,before.mtimeMs);
  assert.equal(f.authenticationCalls(),1);
});

test('ordinary correction batches can retain the same original request reference',async t=>{
  const f=await fixture(t);
  const first=await f.client.runTask(readRequest('repair-batch-one'));
  const second=await f.client.runTask(readRequest('repair-batch-two'));
  assert.deepEqual(first.requestContext,second.requestContext);
  assert.notEqual(first.taskId,second.taskId);
  assert.equal(f.authenticationCalls(),1);
});

test('request context survives an independent journal read without retaining its plaintext',async t=>{
  const f=await fixture(t);await f.client.runTask(readRequest('persistent-context-01'));
  const record=await f.client.taskStatus('persistent-context-01');
  const saved=JSON.parse(await fs.readFile(path.join(f.c.stateDir,'tasks',record.id+'.json'),'utf8'));
  assert.deepEqual(saved.requestContext,taskRequestReceipt(ownerRequest));
  assert(!JSON.stringify(saved).includes(ownerRequest.instruction));
});

test('an existing task cannot silently substitute a different owner instruction',async t=>{
  const f=await fixture(t),request=readRequest('context-conflict-001');await f.client.runTask(request);
  for(const changed of [{...ownerRequest,instruction:'A different task'},{...ownerRequest,requestId:'other-message-001'},{...ownerRequest,channel:'web'}]){
    await assert.rejects(f.client.resumeTask({...request,requestContext:changed}),{code:'TASK_REQUEST_CONTEXT_CONFLICT'});
  }
});

test('an earlier legacy task cannot be retroactively attributed to a new request',async t=>{
  const f=await fixture(t),request=readRequest('legacy-context-0001',null);await f.client.runTask(request);
  await assert.rejects(f.client.resumeTask({...request,requestContext:ownerRequest}),{code:'TASK_REQUEST_CONTEXT_CONFLICT'});
  const result=await f.client.resumeTask(request);assert.equal(result.requestContext,undefined);
});

test('request metadata never accepts owner identities, privilege flags or approval assertions',()=>{
  for(const extra of [{ownerId:'forged'},{actor:'human'},{approved:true},{administrator:true},{allowCatastrophic:true}]){
    assert.equal(taskRequestContextSchema.safeParse({...ownerRequest,...extra}).success,false);
  }
  for(const invalid of [{...ownerRequest,instruction:'   '},{...ownerRequest,instruction:'x'.repeat(4001)},{...ownerRequest,channel:'file'},{...ownerRequest,requestId:'short'}])assert.equal(taskRequestContextSchema.safeParse(invalid).success,false);
});

test('invalid context is rejected before any task effect',async t=>{
  const f=await fixture(t),file=path.join(f.c.__root,'not-created.txt');
  await assert.rejects(f.client.runTask({operationId:'invalid-context-001',requestContext:{...ownerRequest,approved:true},steps:[{tool:'filesystem.write',args:{path:file,content:'no'}}]}),{code:'INVALID_ARGUMENT'});
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('another authenticated client cannot read the original client task',async t=>{
  const f=await fixture(t);await f.client.runTask(readRequest('client-binding-001'));const other=await f.other();
  await assert.rejects(other.taskStatus('client-binding-001'),{code:'TASK_NOT_FOUND'});
});

test('a revoked client cannot reuse its original instruction',async t=>{
  const f=await fixture(t);const request=readRequest('revoked-context-01');await f.client.runTask(request);f.client.revoke();
  await assert.rejects(f.client.resumeTask(request),{code:'CLIENT_REVOKED'});
});

test('context does not change Restricted read-only mode into Full mode',async t=>{
  const f=await fixture(t,{mode:'observe'}),file=path.join(f.c.__root,'must-not-exist');
  await assert.rejects(f.client.runTask({operationId:'restricted-context-01',requestContext:ownerRequest,steps:[{tool:'filesystem.write',args:{path:file,content:'no'}}]}),{code:'MODE_READ_ONLY'});
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('existing capability restrictions are not approval prompts and remain effective',async t=>{
  const f=await fixture(t,{enableHostShell:false});
  await assert.rejects(f.client.runTask({operationId:'capability-context-01',requestContext:ownerRequest,steps:[{tool:'shell.exec',args:{command:'echo fixture'}}]}),e=>['CAPABILITY_DISABLED','PLATFORM_CAPABILITY_UNSUPPORTED'].includes(e.code));
});

test('Private Human still prevents effects after the task request',async t=>{
  const f=await fixture(t),file=path.join(f.c.__root,'private-no-write');
  await fs.writeFile(path.join(f.c.stateDir,'PRIVATE_HUMAN'),'synthetic-test-only');
  await assert.rejects(f.client.runTask({operationId:'private-context-01',requestContext:ownerRequest,steps:[{tool:'filesystem.write',args:{path:file,content:'no'}}]}),{code:'PRIVATE_HUMAN_ACTIVE'});
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('stop state still prevents effects regardless of the earlier request',async t=>{
  const f=await fixture(t),file=path.join(f.c.__root,'stop-no-write');
  await fs.writeFile(f.c.killSwitchFile,'synthetic-test-only');
  await assert.rejects(f.client.runTask({operationId:'stop-context-0001',requestContext:ownerRequest,steps:[{tool:'filesystem.write',args:{path:file,content:'no'}}]}),{code:'KILL_SWITCH_ACTIVE'});
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('journal progress updates cannot replace the original request metadata',async t=>{
  const f=await fixture(t),receipt=taskRequestReceipt(ownerRequest);
  const record=await f.r.tasks.begin({clientId:'owner-chat',operationId:'immutable-context-01',fingerprint:'test-fingerprint',steps:1,requestContext:receipt});
  await f.r.tasks.update(record.id,{status:'running',requestContext:taskRequestReceipt({...ownerRequest,instruction:'changed'})});
  assert.deepEqual((await f.r.tasks.status({clientId:'owner-chat',operationId:'immutable-context-01'})).requestContext,receipt);
});

test('corrupt on-disk request metadata fails closed rather than inventing owner consent',async t=>{
  const f=await fixture(t),record=await f.r.tasks.begin({clientId:'owner-chat',operationId:'corrupt-context-001',fingerprint:'test-fingerprint',steps:1,requestContext:taskRequestReceipt(ownerRequest)});
  await fs.writeFile(path.join(f.c.stateDir,'tasks',record.id+'.json'),JSON.stringify({...record,requestContext:{approved:true}}));
  await assert.rejects(f.client.taskStatus('corrupt-context-001'),{code:'TASK_HISTORY_CORRUPT'});
});


test('the original task context never authorizes changed steps on a replay',async t=>{
  const f=await fixture(t),request=readRequest('steps-conflict-001');await f.client.runTask(request);
  await assert.rejects(f.client.resumeTask({...request,steps:[{tool:'system.health',args:{}}]}),{code:'TASK_CONFLICT'});
});

test('request references are bounded identifiers rather than arbitrary conversation text',()=>{
  for(const requestId of ['owner message 001','owner\nmessage001','<script>alert</script>'])assert.equal(taskRequestContextSchema.safeParse({...ownerRequest,requestId}).success,false);
  assert.equal(taskRequestContextSchema.safeParse({...ownerRequest,requestId:'chat:message_001.v2'}).success,true);
});
