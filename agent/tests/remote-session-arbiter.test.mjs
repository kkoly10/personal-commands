import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteSessionManager } from '../src/remote/session-manager.mjs';

async function humanSession(manager=new RemoteSessionManager()) {
  const pairing=manager.createPairing({mode:'HUMAN_WITH_AI'});
  const session=await manager.redeemPairing({pairingToken:pairing.pairingToken});
  return {manager,session};
}
function update(manager, session, args={}) {
  return manager.setMode({sessionId:session.sessionId,sessionCredential:session.sessionCredential,
    mode:'HUMAN_WITH_AI',...args});
}
function take(manager,session,actor) {
  return manager.acquireControl({sessionId:session.sessionId,sessionCredential:session.sessionCredential,actor});
}

test('human remote session without AI scope does not silently grant filesystem access',async()=>{
  const {manager,session}=await humanSession();
  assert.throws(()=>manager.beginAiOperation('filesystem.read',{sideEffect:false,capability:'filesystem'}),
    e=>e.code==='REMOTE_SCOPE_DENIED');
  await update(manager,session,{aiScopes:['files']});
  assert.doesNotThrow(()=>manager.beginAiOperation('filesystem.read',{sideEffect:false,capability:'filesystem'}));
});

test('human has foreground control by default; AI needs both scope and explicit input lease',async()=>{
  const {manager,session}=await humanSession();
  await update(manager,session,{aiScopes:['accessibility','input']});
  assert.throws(()=>manager.beginAiOperation('ui.click_element',{sideEffect:true,capability:'ui'}),
    e=>e.code==='REMOTE_CONTROL_LEASE_DENIED');
  take(manager,session,'ai');
  assert.doesNotThrow(()=>manager.beginAiOperation('ui.click_element',{sideEffect:true,capability:'ui'}));
});

test('human takeover invalidates a previously authorized AI foreground result',async()=>{
  const {manager,session}=await humanSession();
  await update(manager,session,{aiScopes:['accessibility','input']});
  take(manager,session,'ai');
  const operation=manager.beginAiOperation('ui.click_element',{sideEffect:true,capability:'ui'});
  take(manager,session,'human');
  assert.throws(()=>manager.assertAiCompletionAllowed(operation),
    e=>e.code==='REMOTE_CONTROL_LEASE_STALE');
  assert.throws(()=>manager.beginAiOperation('ui.click_element',{sideEffect:true,capability:'ui'}),
    e=>e.code==='REMOTE_CONTROL_LEASE_DENIED');
});

test('invalid scope update does not mutate session state or input-lease epoch',async()=>{
  const {manager,session}=await humanSession();
  await update(manager,session,{aiScopes:['files']});
  const before=manager.getSession({sessionId:session.sessionId,sessionCredential:session.sessionCredential});
  const epoch=manager.controlEpoch;
  await assert.rejects(update(manager,session,{mode:'AI_AGENT',aiScopes:['files','superadmin']}),
    e=>e.code==='REMOTE_SCOPE_INVALID');
  const after=manager.getSession({sessionId:session.sessionId,sessionCredential:session.sessionCredential});
  assert.deepEqual(after,before);
  assert.equal(manager.controlEpoch,epoch);
});

test('human retains foreground while an authorized background download can proceed',async()=>{
  const {manager,session}=await humanSession();
  await update(manager,session,{aiScopes:['files']});
  assert.doesNotThrow(()=>manager.beginAiOperation('download.start',{sideEffect:true,capability:'download'}));
  assert.throws(()=>manager.beginAiOperation('browser.navigate',{sideEffect:true,capability:'browser'}),
    e=>e.code==='REMOTE_SCOPE_DENIED');
});

test('pairing a new human viewer invalidates an already running AI foreground lease',async()=>{
  const manager=new RemoteSessionManager();
  const operation=manager.beginAiOperation('ui.click_element',{sideEffect:true,capability:'ui'});
  const pairing=manager.createPairing({mode:'HUMAN_WITH_AI'});
  await manager.redeemPairing({pairingToken:pairing.pairingToken});
  assert.throws(()=>manager.assertAiCompletionAllowed(operation),
    e=>e.code==='REMOTE_CONTROL_LEASE_STALE');
});

test('human remote session cannot change client privilege through a malicious future scope',async()=>{
  const {manager,session}=await humanSession();
  await assert.rejects(update(manager,session,{aiScopes:['files','everything']}),
    e=>e.code==='REMOTE_SCOPE_INVALID');
  assert.throws(()=>manager.beginAiOperation('filesystem.read',{sideEffect:false,capability:'filesystem'}),
    e=>e.code==='REMOTE_SCOPE_DENIED');
});

test('human takeover hook runs on pairing and on explicit AI-to-human handback',async()=>{
  const events=[];
  const manager=new RemoteSessionManager({onHumanTakeover:event=>events.push(event.reason)});
  const pairing=manager.createPairing({mode:'HUMAN_WITH_AI'});
  const session=await manager.redeemPairing({pairingToken:pairing.pairingToken});
  assert.deepEqual(events,['human-pairing']);
  await update(manager,session,{aiScopes:['input','accessibility']});
  take(manager,session,'ai');
  take(manager,session,'human');
  assert.deepEqual(events,['human-pairing','human-control']);
});
