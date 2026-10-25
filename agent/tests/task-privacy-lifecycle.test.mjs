import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {AgentRuntime as BaseAgentRuntime} from '../src/runtime.mjs';
// These handlers are mocked below. Declare mock providers on non-Mac test
// runners rather than weakening production platform availability checks.
class AgentRuntime extends BaseAgentRuntime {
 constructor(config,options={}){
  const mockProviders=process.platform==='darwin'?[]:["mail.send","ui.set_text","ui.click_element","system.set_volume","system.notify"].map(tool=>({tool,platform:config.platform??process.platform,execute:async()=>{throw Error('Test must install its mock handler');}}));
  super(config,{...options,capabilityProviders:[...mockProviders,...(options.capabilityProviders??[])]});
 }
}

import {tempConfig} from './helpers.mjs';
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {resolve,promise};};
async function fixture(fn,options={}){const c=await tempConfig({mode:'full',allowMailSend:true,enableUiAutomation:true});const r=await new AgentRuntime(c,options).init();try{return await fn(r,c);}finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}}
const auth=async proof=>proof==='human-proof'?{verified:true,kind:'human',clientId:'owner-human'}:proof==='ai-proof'?{verified:true,kind:'ai',clientId:'separate-ai'}:null;

test('verified human can use a direct non-AI action in Private Human while AI is denied',async()=>fixture(async(r,c)=>{
 let sends=0;r.registry.get('mail.send').handler=async()=>{sends++;return {fixtureOnly:true};};
 const human=await r.connectClient('human-proof'),ai=await r.connectClient('ai-proof');
 const p=r.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});await r.remoteSessions.redeemPairing({pairingToken:p.pairingToken});
 await human.call('mail.send',{to:'fixture@example.invalid',body:'no inference involved'});
 await assert.rejects(ai.call('mail.send',{to:'fixture@example.invalid'}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
 await assert.rejects(r.call('mail.send',{to:'fixture@example.invalid'},{clientId:'owner-human',kind:'human',verified:true}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
 assert.equal(sends,1);human.revoke();await assert.rejects(human.call('system.health',{}),e=>e.code==='CLIENT_REVOKED');
},{authenticateClient:auth}));

test('private state remains latched across a runtime restart and a fresh nonprivate pairing',async()=>{
 const c=await tempConfig();let r=await new AgentRuntime(c).init();
 try{
  let p=r.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});await r.remoteSessions.redeemPairing({pairingToken:p.pairingToken});
  await r.close();r=await new AgentRuntime(c).init();
  await assert.rejects(r.call('filesystem.list',{path:c.__root}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
  p=r.remoteSessions.createPairing({mode:'HUMAN_WITH_AI'});const human=await r.remoteSessions.redeemPairing({pairingToken:p.pairingToken});
  await assert.rejects(r.call('filesystem.list',{path:c.__root}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
  await r.remoteSessions.setMode({sessionId:human.sessionId,sessionCredential:human.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['files']});
  await r.call('filesystem.list',{path:c.__root});
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('removing a persisted privacy file is not treated as a handback',async()=>fixture(async(r,c)=>{
 const p=r.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});await r.remoteSessions.redeemPairing({pairingToken:p.pairingToken});
 await fs.unlink(path.join(c.stateDir,'PRIVATE_REMOTE.json'));
 await assert.rejects(r.call('filesystem.list',{path:c.__root}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
}));

test('a whole task keeps foreground ownership between fill and submit',async()=>fixture(async(r,c)=>{
 const entered=defer(),release=defer();const trace=[];
 r.registry.get('ui.set_text').handler=async()=>{trace.push('fill');entered.resolve();await release.promise;return {set:true};};
 r.registry.get('ui.click_element').handler=async args=>{trace.push(args.name);return {acted:true};};
 const transaction=r.runTask({operationId:'transaction-fixture-one',steps:[{tool:'ui.set_text',args:{expectedApp:'Fixture',text:'value',name:'field'}},{tool:'ui.click_element',args:{expectedApp:'Fixture',name:'submit'}}]},{clientId:'first'});
 await entered.promise;
 const other=r.call('ui.click_element',{expectedApp:'Fixture',name:'other-target'},{clientId:'second'});
 release.resolve();await Promise.all([transaction,other]);assert.deepEqual(trace,['fill','submit','other-target']);
}));

test('task completion metadata prevents duplicate execution after a runtime restart',async()=>{
 const c=await tempConfig({mode:'full'});let r=await new AgentRuntime(c).init();let invoked=0;
 const request={operationId:'durable-task-fixture',steps:[{tool:'system.set_volume',args:{percent:20}}]};
 try{
  r.registry.get('system.set_volume').handler=async()=>{invoked++;return {fixtureOnly:true};};
  await r.runTask(request);await r.close();r=await new AgentRuntime(c).init();
  r.registry.get('system.set_volume').handler=async()=>{invoked++;return {fixtureOnly:true};};
  const again=await r.runTask(request);assert.equal(again.idempotentReplay,true);assert.equal(invoked,1);
  await assert.rejects(r.runTask({...request,steps:[{tool:'system.set_volume',args:{percent:30}}]}),e=>e.code==='TASK_CONFLICT');
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('uncertain task does not blindly repeat completed earlier steps',async()=>fixture(async(r,c)=>{
 let invoked=0;r.registry.get('system.set_volume').handler=async()=>{invoked++;return {fixtureOnly:true};};
 r.registry.get('system.notify').handler=async()=>{throw Error('synthetic lost acknowledgment');};
 const request={operationId:'uncertain-task-fixture',steps:[{tool:'system.set_volume',args:{percent:20}},{tool:'system.notify',args:{message:'fixture'}}]};
 await assert.rejects(r.runTask(request));await assert.rejects(r.runTask(request),e=>e.code==='TASK_RECONCILIATION_REQUIRED');assert.equal(invoked,1);
}));

test('long-running process retains workspace while unrelated work and stop can proceed',async()=>fixture(async(r,c)=>{
 const p=await r.call('process.start',{executable:process.execPath,args:['-e',"console.log('PC_WORKSPACE_READY');setInterval(()=>{},1000)"],cwd:c.__root});
 for(let i=0;i<100;i++){const observed=r.processManager.read(p.sessionId);if(observed.rendered.includes('PC_WORKSPACE_READY'))break;if(observed.status!=='running')assert.fail('Owned process exited before readiness: '+observed.rendered);await new Promise(resolve=>setTimeout(resolve,25));}
 assert.match(r.processManager.read(p.sessionId).rendered,/PC_WORKSPACE_READY/);assert.equal(r.processManager.read(p.sessionId).status,'running');
 let edited=false;const edit=r.call('filesystem.write',{path:path.join(c.__root,'waits.txt'),content:'fixture'}).then(()=>{edited=true;});
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(edited,false);
 await r.call('process.terminate',{sessionId:p.sessionId,signal:'SIGTERM'});await edit;assert.equal(edited,true);
}));

test('another authenticated client cannot terminate an owned process',async()=>fixture(async(r,c)=>{
 const one=await r.connectClient('ai-proof');const p=await one.call('process.start',{executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],cwd:c.__root});
 await assert.rejects(r.call('process.terminate',{sessionId:p.sessionId},{clientId:'different-ai'}),e=>e.code==='PROCESS_OWNER_MISMATCH');
 await one.call('process.terminate',{sessionId:p.sessionId,signal:'SIGTERM'});
},{authenticateClient:auth}));

test('private in-flight result is not later disclosed through the replay cache',async()=>fixture(async(r,c)=>{
 const entered=defer(),release=defer();const tool=r.registry.get('process.exec');tool.meta.idempotencyStoreResult=true;
 tool.handler=async()=>{entered.resolve();await release.promise;return {content:'synthetic-private-result'};};
 const args={executable:process.execPath,cwd:c.__root,operationId:'private-cache-fixture'};
 const work=r.call('process.exec',args);const denied=assert.rejects(work,e=>e.code==='PRIVATE_HUMAN_TRANSITION');
 await entered.promise;await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');release.resolve();await denied;
 await fs.unlink(path.join(c.stateDir,'PRIVATE_HUMAN'));await new Promise(resolve=>setTimeout(resolve,20));
 const replay=await r.call('process.exec',args);assert.equal(replay.priorResultUnavailable,true);assert.equal(JSON.stringify(replay).includes('synthetic-private-result'),false);
}));

test('shutdown does not release device authority while a tracked action remains in flight',async()=>{
 const c=await tempConfig();const r=await new AgentRuntime(c).init();const entered=defer(),release=defer();
 r.registry.get('filesystem.read').handler=async()=>{entered.resolve();await release.promise;return {fixtureOnly:true};};
 let other;
 try{const work=r.call('filesystem.read',{path:path.join(c.__root,'fixture')});const stopped=assert.rejects(work,e=>e.code==='AGENT_CLOSED');await entered.promise;
 const closing=r.close();other=new AgentRuntime(c);await assert.rejects(other.init(),e=>e.code==='DEVICE_AUTHORITY_BUSY');await other.close();
 release.resolve();await stopped;await closing;other=await new AgentRuntime(c).init();
 }finally{release.resolve();await r.close();await other?.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
