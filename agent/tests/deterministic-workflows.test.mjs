import test from 'node:test';
import assert from 'node:assert/strict';
import { DeterministicWorkflowEngine } from '../src/workflows/deterministic-engine.mjs';
import {AgentRuntime as BaseAgentRuntime} from '../src/runtime.mjs';
// These handlers are mocked below. Declare mock providers on non-Mac test
// runners rather than weakening production platform availability checks.
class AgentRuntime extends BaseAgentRuntime {
 constructor(config,options={}){
  const mockProviders=process.platform==='darwin'?[]:["mail.send"].map(tool=>({tool,platform:config.platform??process.platform,execute:async()=>{throw Error('Test must install its mock handler');}}));
  super(config,{...options,capabilityProviders:[...mockProviders,...(options.capabilityProviders??[])]});
 }
}

import { tempConfig } from './helpers.mjs';

function workflowFixture() {
  const invoked = [];
  const engine = new DeterministicWorkflowEngine({
    authenticateClient: async token => token === 'device-verified'
      ? {verified:true,clientId:'pwa:local-user'} : null,
    invokeTool: async (tool,args,context)=>{
      invoked.push({tool,args,context});
      return {completed:true,tool};
    }
  });
  return {engine,invoked};
}
const mail = {workflow:'email.send',operationId:'pwa-mail-test-001',input:{
  to:'safe@example.invalid',subject:'Test message',body:'Sent without LLM'
}};
const download = {workflow:'download.https',operationId:'pwa-download-test-001',input:{
  url:'https://example.invalid/disposable-file',destination:'/tmp/disposable-file'
}};

test('PWA can invoke a deterministic email action with no AI model involved',async()=>{
  const {engine,invoked}=workflowFixture();
  const result=await engine.execute(mail,'device-verified');
  assert.deepEqual(result,{completed:true,tool:'mail.send'});
  assert.deepEqual(invoked.map(x=>x.tool),['mail.send']);
  assert.deepEqual(invoked[0].args.to,['safe@example.invalid']);
  assert.equal(invoked[0].args.operationId,mail.operationId);
  assert.equal(invoked[0].context.clientId,'pwa:local-user');
});

test('routine credentials must be verified independently of form input',async()=>{
  const {engine,invoked}=workflowFixture();
  await assert.rejects(engine.execute({
    ...mail,input:{...mail.input,clientId:'root',isOwner:true}
  },'invalid'),e=>e.code==='CLIENT_AUTHENTICATION_REQUIRED');
  assert.equal(invoked.length,0);
});

test('only locally registered deterministic workflows are executable',async()=>{
  const {engine,invoked}=workflowFixture();
  await assert.rejects(engine.execute({...mail,workflow:'shell.exec'},'device-verified'),e=>e.code==='WORKFLOW_NOT_REGISTERED');
  await assert.rejects(engine.execute({...mail,workflow:'constructor'},'device-verified'),e=>e.code==='WORKFLOW_NOT_REGISTERED');
  await assert.rejects(engine.execute({...mail,workflow:'__proto__'},'device-verified'),e=>e.code==='WORKFLOW_NOT_REGISTERED');
  assert.deepEqual(engine.listWorkflows(),['email.send','download.https']);
  assert.equal(invoked.length,0);
});

test('unknown form fields cannot bypass the deterministic routine template',async()=>{
  const {engine,invoked}=workflowFixture();
  await assert.rejects(engine.execute({
    ...mail,input:{...mail.input,tool:'terminal.exec'}
  },'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  await assert.rejects(engine.execute({
    ...mail,policyProfile:'owner'
  },'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  assert.equal(invoked.length,0);
});

test('email recipient count, malformed recipients, and attachments are bounded',async()=>{
  const {engine}=workflowFixture();
  for (const input of [
    {...mail.input,to:['not-an-address']},
    {...mail.input,to:Array.from({length:11},(_,i)=>'person'+i+'@example.invalid')},
    {...mail.input,attachments:['../private-token.txt']},
    {...mail.input,subject:'x'.repeat(1001)}
  ]) {
    await assert.rejects(engine.execute({...mail,input},'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  }
});

test('deterministic downloads reject HTTP, relative paths, and bad digests',async()=>{
  const {engine}=workflowFixture();
  for (const input of [
    {...download.input,url:'http://example.invalid/unsafe'},
    {...download.input,destination:'../relative'},
    {...download.input,expectedSha256:'not-valid'},
    {...download.input,maxBytes:2*1024**3+1}
  ]) {
    await assert.rejects(engine.execute({...download,input},'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  }
});

test('download workflow calls the same download.start tool with a fixed idempotency key',async()=>{
  const {engine,invoked}=workflowFixture();
  await engine.execute(download,'device-verified');
  assert.equal(invoked[0].tool,'download.start');
  assert.equal(invoked[0].args.overwrite,false);
  assert.equal(invoked[0].args.operationId,download.operationId);
});

test('external side effects require a stable operation identifier',async()=>{
  const {engine,invoked}=workflowFixture();
  await assert.rejects(engine.execute({...mail,operationId:''},'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  await assert.rejects(engine.execute({...mail,operationId:'x'},'device-verified'),e=>e.code==='WORKFLOW_INPUT_INVALID');
  assert.equal(invoked.length,0);
});

test('real agent idempotency prevents repeating a deterministic send after completion',async()=>{
  const c=await tempConfig({mode:'full',allowMailSend:true,enableMailAutomation:true});
  const runtime=await new AgentRuntime(c).init();
  let sends=0;
  runtime.registry.get('mail.send').handler=async()=>{sends++;return {sent:true};};
  const engine=new DeterministicWorkflowEngine({
    authenticateClient: async marker=>marker==='device-verified'?{verified:true,clientId:'pwa:local-user'}:null,
    invokeTool: (name,args,context)=>runtime.call(name,args,context)
  });
  try{
    const one=await engine.execute(mail,'device-verified');
    const second=await engine.execute(mail,'device-verified');
    assert.equal(sends,1);
    assert.equal(one.sent,true);
    assert.equal(second.idempotentReplay,true);
  }finally{runtime.close();}
});

test('an unauthorized PWA cannot send via the same engine in Developer mode',async()=>{
  const c=await tempConfig({mode:'developer',allowMailSend:false});
  const runtime=await new AgentRuntime(c).init();
  let sends=0;
  runtime.registry.get('mail.send').handler=async()=>{sends++;return {sent:true};};
  const engine=new DeterministicWorkflowEngine({
    authenticateClient:async()=>({verified:true,clientId:'pwa:test'}),
    invokeTool:(name,args,context)=>runtime.call(name,args,context)
  });
  try{
    await assert.rejects(engine.execute(mail,'device-verified'),e=>e.code==='FULL_MODE_REQUIRED');
    assert.equal(sends,0);
  }finally{runtime.close();}
});
