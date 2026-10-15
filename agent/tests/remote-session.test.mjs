import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteSessionManager } from '../src/remote/session-manager.mjs';

test('pairing token is single-use and credentials are required',async()=>{
 const sessions=new RemoteSessionManager();
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 assert.equal(created.mode,'HUMAN_WITH_AI');
 assert.ok(created.sessionCredential.length>=32);
 await assert.rejects(sessions.redeemPairing({pairingToken:pairing.pairingToken}),e=>e.code==='REMOTE_PAIRING_INVALID');
 assert.throws(()=>sessions.getSession({sessionId:created.sessionId,sessionCredential:'wrong'}),e=>e.code==='REMOTE_SESSION_UNAUTHORIZED');
});

test('human takeover invalidates stale AI input leases',async()=>{
 const sessions=new RemoteSessionManager();
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['input']});
 const ai=sessions.acquireControl({sessionId:created.sessionId,sessionCredential:created.sessionCredential,actor:'ai'});
 assert.deepEqual(sessions.validateInput({sessionId:created.sessionId,sessionCredential:created.sessionCredential,actor:'ai',leaseEpoch:ai.leaseEpoch}),{allowed:true,sessionId:created.sessionId,leaseEpoch:ai.leaseEpoch});
 const human=sessions.acquireControl({sessionId:created.sessionId,sessionCredential:created.sessionCredential,actor:'human'});
 assert.equal(human.previousOwner,'ai');
 assert.equal(human.inputReleaseRequired,true);
 assert.throws(()=>sessions.validateInput({sessionId:created.sessionId,sessionCredential:created.sessionCredential,actor:'ai',leaseEpoch:ai.leaseEpoch}),e=>['REMOTE_CONTROL_LEASE_DENIED','REMOTE_CONTROL_LEASE_STALE'].includes(e.code));
});

test('Private Human is an AI access barrier and invokes cleanup',async()=>{
 const barriers=[];
 const sessions=new RemoteSessionManager({onPrivateBarrier:async(event)=>barriers.push(event)});
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['input']});
 sessions.acquireControl({sessionId:created.sessionId,sessionCredential:created.sessionCredential,actor:'ai'});
 const privateState=await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'PRIVATE_HUMAN'});
 assert.equal(privateState.controlOwner,'human');
 assert.deepEqual(privateState.aiScopes,[]);
 assert.equal(barriers.length,1);
 assert.throws(()=>sessions.assertAiToolAllowed('filesystem.read'),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
 assert.throws(()=>sessions.assertAiToolAllowed('system.volumes'),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
 assert.doesNotThrow(()=>sessions.assertAiToolAllowed('system.health'));
});

test('expired pairing tokens fail closed',async()=>{
 let now=1_000_000;
 const sessions=new RemoteSessionManager({clock:()=>now});
 const pairing=sessions.createPairing({ttlMs:15_000});
 now+=16_000;
 await assert.rejects(sessions.redeemPairing({pairingToken:pairing.pairingToken}),e=>e.code==='REMOTE_PAIRING_INVALID');
});


test('AI results that cross into Private Human mode are suppressed',async()=>{
 const barriers=[];
 const sessions=new RemoteSessionManager({onPrivateBarrier:async(event)=>barriers.push(event)});
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['files']});
 const operation=sessions.beginAiOperation('filesystem.read',{capability:'filesystem',sideEffect:false});
 await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'PRIVATE_HUMAN'});
 assert.equal(barriers.length,1);
 assert.throws(()=>sessions.assertAiCompletionAllowed(operation),e=>e.code==='PRIVATE_HUMAN_TRANSITION');
});

test('non-sensitive system status may finish across a privacy transition',async()=>{
 const sessions=new RemoteSessionManager();
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 const operation=sessions.beginAiOperation('system.health',{capability:'system',sideEffect:false});
 await sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'PRIVATE_HUMAN'});
 assert.doesNotThrow(()=>sessions.assertAiCompletionAllowed(operation));
});


test('unknown AI scopes are rejected before they can become future permissions',async()=>{
 const sessions=new RemoteSessionManager();
 const pairing=sessions.createPairing({mode:'HUMAN_WITH_AI'});
 const created=await sessions.redeemPairing({pairingToken:pairing.pairingToken});
 await assert.rejects(sessions.setMode({sessionId:created.sessionId,sessionCredential:created.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['input','future-superuser']}),e=>e.code==='REMOTE_SCOPE_INVALID');
});
