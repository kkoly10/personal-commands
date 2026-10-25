import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import * as z from 'zod/v4';
import {handleWebApp,issueWebSession} from '../src/web-app.mjs';
import {AgentRuntime} from '../../../agent/src/runtime.mjs';
import {taskSchema} from '../../../agent/src/tasks/task-schema.mjs';
import {tempConfig} from '../../../agent/tests/helpers.mjs';

// Real HTTP handler, real runtime and real owned files. The existing hub
// transport is represented by a test adapter; no production credential is used.
const ownerToken='synthetic-existing-workspace-login-fixture-only';
const deviceId='21111111-1111-4111-8111-111111111111';
const requestContext={requestId:'web-owner-message-001',channel:'web',instruction:'Fix this owned test file and verify the saved result.'};
async function fixture(t,overrides={}){
  const config=await tempConfig({mode:'full',...overrides}),proof=Object.freeze({});let authentications=0;
  const runtime=await new AgentRuntime(config,{authenticateClient:async supplied=>{
    authentications++;return supplied===proof?{verified:true,kind:'ai',clientId:'existing-web-client'}:null;
  }}).init();
  const client=await runtime.connectClient(proof),calls=[];
  const schema=z.toJSONSchema(taskSchema),catalog=['task.run','task.resume'].map(name=>({name,description:'Existing task route',inputSchema:schema}));
  const store={list:async()=>[{id:deviceId,label:'Owned test device',status:'online',platform:process.platform,capabilities:catalog.map(x=>x.name)}],describe:async()=>catalog,
    call:async a=>{calls.push(a);assert.equal(a.principal,createHash('sha256').update(ownerToken).digest('hex'));
      try{return {...await (a.tool==='task.run'?client.runTask(a.args):client.resumeTask(a.args)),requestId:a.requestId,requestState:'completed'};}
      catch(error){return {error:{code:error.code??'TEST_RUNTIME_ERROR'},requestId:a.requestId,requestState:'completed'};}
    }};
  let origin;
  const server=http.createServer((req,res)=>handleWebApp(req,res,{store,ownerToken,publicUrl:'https://fixture.invalid',origin,development:true}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  const cookie='pc_workspace='+issueWebSession(ownerToken).value;
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
  async function submit(args,{tool='task.run',authenticated=true,headers={},extra={}}={}){
    const response=await fetch(origin+'/app/api/call',{method:'POST',headers:{origin,'content-type':'application/json',...(authenticated?{cookie}:{}),...headers},body:JSON.stringify({deviceId,requestId:randomUUID(),tool,args,...extra})});
    return {status:response.status,body:await response.json()};
  }
  return {config,runtime,client,calls,submit,authentications:()=>authentications};
}
function repair(file,operationId='web-task-repair-001'){
  return {operationId,requestContext,steps:[{tool:'filesystem.write',args:{path:file,content:'Draft'}},{tool:'filesystem.replace_exact',args:{path:file,oldText:'Draft',newText:'Reviewed',expectedOccurrences:1}}],completionChecks:[{tool:'filesystem.read',args:{path:file},expect:[{path:['content'],equals:'Reviewed'}]}]};
}

test('existing web login carries one owner request through real edits, verification and resume without another approval',async t=>{
  const f=await fixture(t),file=path.join(f.config.__root,'repair.txt'),request=repair(file);
  const first=await f.submit(request);assert.equal(first.status,200);assert.equal(first.body.result.declaredOutcomeVerified,true);
  assert.equal(await fs.readFile(file,'utf8'),'Reviewed');
  assert.equal(first.body.result.taskConsent.separateApprovalAction,false);
  const before=await fs.stat(file),{requestContext:omitted,...continuation}=request;
  const second=await f.submit(continuation,{tool:'task.resume'});
  assert.equal(second.status,200);assert.equal(second.body.result.idempotentReplay,true);
  assert.deepEqual(second.body.result.requestContext,first.body.result.requestContext);
  assert.equal((await fs.stat(file)).mtimeMs,before.mtimeMs);
  const next=await f.submit({operationId:'web-followup-batch-001',requestContext,steps:[{tool:'filesystem.read',args:{path:file}}]});
  assert.equal(next.status,200);assert.deepEqual(next.body.result.requestContext,first.body.result.requestContext);
  assert.equal(f.authentications(),1);assert.equal(f.calls.length,3);
});

test('the instruction alone is not a substitute for the existing authenticated web connection',async t=>{
  const f=await fixture(t),file=path.join(f.config.__root,'must-not-exist');
  for(const options of [{authenticated:false},{headers:{cookie:'pc_workspace=invalid'}}]){
    assert.equal((await f.submit(repair(file),options)).status,401);
  }
  assert.equal(f.calls.length,0);assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('web request context cannot forge ownership or skip native mode restrictions',async t=>{
  const f=await fixture(t,{mode:'observe'}),file=path.join(f.config.__root,'must-not-exist');
  assert.equal((await f.submit(repair(file),{extra:{actor:'human'}})).status,400);
  assert.equal((await f.submit({...repair(file),requestContext:{...requestContext,approved:true}})).status,400);
  assert.equal(f.calls.length,0);
  const result=await f.submit(repair(file));assert.equal(result.body.result.error.code,'MODE_READ_ONLY');
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('an active Stop remains effective on the existing web task route without opening an approval flow',async t=>{
  const f=await fixture(t),file=path.join(f.config.__root,'stopped-no-write');
  await fs.writeFile(f.config.killSwitchFile,'owned-test-marker');
  const result=await f.submit(repair(file));assert.equal(result.body.result.error.code,'KILL_SWITCH_ACTIVE');
  assert.equal(await fs.stat(file).catch(()=>null),null);
});

test('a new instruction is not silently substituted when the web task resumes',async t=>{
  const f=await fixture(t),file=path.join(f.config.__root,'repair.txt'),request=repair(file);await f.submit(request);
  const result=await f.submit({...request,requestContext:{...requestContext,instruction:'Different scope'}},{tool:'task.resume'});
  assert.equal(result.body.result.error.code,'TASK_REQUEST_CONTEXT_CONFLICT');
  assert.equal(await fs.readFile(file,'utf8'),'Reviewed');
});
