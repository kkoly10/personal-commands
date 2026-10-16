import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {AgentRuntime} from '../src/runtime.mjs';
import {RemoteSessionManager} from '../src/remote/session-manager.mjs';
import {IdempotencyStore} from '../src/idempotency.mjs';
import {ResourceArbiter} from '../src/coordination/resource-arbiter.mjs';
import {tempConfig} from './helpers.mjs';
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {resolve,promise};};
async function fixture(fn,overrides={}){const c=await tempConfig(overrides);const r=await new AgentRuntime(c).init();try{return await fn(r,c);}finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}}

test('F08: Private Human remains active after the viewer session expires',async()=>{
 let now=1000000;const m=new RemoteSessionManager({clock:()=>now});
 const p=m.createPairing({mode:'PRIVATE_HUMAN',sessionTtlMs:60000});await m.redeemPairing({pairingToken:p.pairingToken});
 now+=60001;
 assert.throws(()=>m.beginAiOperation('filesystem.read',{sideEffect:false}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
});

test('F09: result delivery rechecks local privacy even when work started earlier',async()=>fixture(async(r,c)=>{
 const entered=defer(),release=defer();r.registry.get('filesystem.read').handler=async()=>{entered.resolve();await release.promise;return {fixtureOnly:true};};
 const pending=r.call('filesystem.read',{path:path.join(c.__root,'fixture')});
 const denied=assert.rejects(pending,e=>['PRIVATE_HUMAN_ACTIVE','PRIVATE_HUMAN_TRANSITION'].includes(e.code));
 await entered.promise;await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');release.resolve();await denied;
}));

test('F12: uncertain effect is not forgotten when ordinary replay cache expires',async()=>{
 const c=await tempConfig();try{const s=new IdempotencyStore(c);await s.init();const a={operationId:'repair-uncertain-expiry'};
 await s.reserve('mail.send',a);await s.fail('mail.send',a,{code:'LOST_ACK'});s.ttlMs=-1;await s.compact();
 await assert.rejects(s.reserve('mail.send',a),e=>e.code==='IDEMPOTENCY_UNCERTAIN');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('F13: corrupt journal fails closed rather than treating a send as new',async()=>{
 const c=await tempConfig();try{const s=new IdempotencyStore(c);await s.init();const a={operationId:'repair-corrupt-journal'};
 await s.reserve('mail.send',a);await s.complete('mail.send',a,{sent:true});await fs.writeFile(c.idempotencyFile,'{truncated');
 await assert.rejects(s.reserve('mail.send',a),e=>e.code==='IDEMPOTENCY_HISTORY_CORRUPT');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('AF02: direct runtime enforces the same schema as its MCP adapter',async()=>fixture(async(r)=>{
 let calls=0;r.registry.get('system.set_volume').handler=async()=>{calls++;return {fixtureOnly:true};};
 await assert.rejects(r.call('system.set_volume',{percent:'not-a-number'}),e=>e.code==='INVALID_ARGUMENT');assert.equal(calls,0);
}));

test('AF01: a second runtime cannot become authority for the same state directory',async()=>fixture(async(r,c)=>{
 const other=new AgentRuntime(c);
 try{await assert.rejects(other.init(),e=>e.code==='DEVICE_AUTHORITY_BUSY');}finally{await other.close();}
}));

test('F06: application focus cannot overlap foreground text entry',async()=>{
 const c=new ResourceArbiter(),gate=defer(),started=[];
 const a=c.run({tool:'ui.type',meta:{sideEffect:true}},async()=>{started.push('type');await gate.promise;});
 const b=c.run({tool:'app.open',meta:{sideEffect:true},args:{app:'fixture'}},async()=>{started.push('open');});
 try{await Promise.resolve();assert.deepEqual(started,['type']);}finally{gate.resolve();await Promise.all([a,b]);}
});
