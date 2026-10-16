import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentRuntime as BaseAgentRuntime} from '../src/runtime.mjs';
// These handlers are mocked below. Declare mock providers on non-Mac test
// runners rather than weakening production platform availability checks.
class AgentRuntime extends BaseAgentRuntime {
 constructor(config,options={}){
  const mockProviders=process.platform==='darwin'?[]:["mail.send","ui.click_element"].map(tool=>({tool,platform:config.platform??process.platform,execute:async()=>{throw Error('Test must install its mock handler');}}));
  super(config,{...options,capabilityProviders:[...mockProviders,...(options.capabilityProviders??[])]});
 }
}

import { tempConfig } from './helpers.mjs';

function deferred() {
  let resolve;
  const promise = new Promise(r=>{resolve=r});
  return {promise,resolve};
}
async function waitFor(predicate, label) {
  for (let i=0; i<150; i++) { if (predicate()) return; await new Promise(r=>setTimeout(r,5)); }
  throw Error('Timed out waiting for '+label);
}
async function fixture(options={}) {
  const config=await tempConfig({mode:'full',allowMailSend:true,enableMailAutomation:true,...options});
  const runtime=await new AgentRuntime(config).init();
  return {config,runtime};
}

test('real runtime coordinates mocked mail and download tool handlers independently',async()=>{
  const {runtime}=await fixture(),released=deferred(),began=[];
  runtime.registry.get('mail.send').handler=async()=>{
    began.push('mail');await released.promise;return {sent:true};
  };
  runtime.registry.get('download.start').handler=async()=>{
    began.push('download');await released.promise;return {downloaded:true};
  };
  try{
    const email=runtime.call('mail.send',{to:'fixture@example.invalid'}, {clientId:'chatgpt'});
    const download=runtime.call('download.start',{url:'https://example.invalid/test',destination:'/tmp/fixture-download'}, {clientId:'claude'});
    await waitFor(()=>began.length===2,'parallel tool starts');
    assert.deepEqual(began.sort(),['download','mail']);
    assert.equal(runtime.coordinator.status.active,2);
    released.resolve();
    const [a,b]=await Promise.all([email,download]);
    assert.equal(a.sent,true);assert.equal(b.downloaded,true);
  }finally{released.resolve();runtime.close();}
});

test('two concurrent browser-controller calls never run their mocked handlers together',async()=>{
  const {runtime}=await fixture({enableUiAutomation:true}),released=deferred(),began=[];
  runtime.registry.get('ui.click_element').handler=async({name})=>{began.push(name);if(name==='first')await released.promise;return {acted:true};};
  try{
    const first=runtime.call('ui.click_element',{name:'first',expectedApp:'Google Chrome'}, {clientId:'chatgpt'});
    const second=runtime.call('ui.click_element',{name:'second',expectedApp:'Google Chrome'}, {clientId:'claude'});
    await waitFor(()=>began.length===1,'first UI action');
    assert.deepEqual(began,['first']);
    assert.equal(runtime.coordinator.status.queued,1);
    released.resolve();
    await Promise.all([first,second]);assert.deepEqual(began,['first','second']);
  }finally{released.resolve();runtime.close();}
});

test('switching to PRIVATE_HUMAN cancels queued AI work and suppresses in-flight result',async()=>{
  const {runtime}=await fixture({enableUiAutomation:true}),released=deferred(),began=[];
  runtime.registry.get('ui.click_element').handler=async({name})=>{began.push(name);await released.promise;return {acted:true};};
  try{
    const pairing=runtime.remoteSessions.createPairing({mode:'HUMAN_WITH_AI'});
    const session=await runtime.remoteSessions.redeemPairing({pairingToken:pairing.pairingToken});
    await runtime.remoteSessions.setMode({sessionId:session.sessionId,sessionCredential:session.sessionCredential,mode:'HUMAN_WITH_AI',aiScopes:['accessibility','input']});
    runtime.remoteSessions.acquireControl({sessionId:session.sessionId,sessionCredential:session.sessionCredential,actor:'ai'});
    const first=runtime.call('ui.click_element',{name:'first',expectedApp:'Google Chrome'},{clientId:'chatgpt'});
    const firstDenied=assert.rejects(first,e=>e.code==='PRIVATE_HUMAN_TRANSITION');
    const second=runtime.call('ui.click_element',{name:'second',expectedApp:'Google Chrome'},{clientId:'claude'});
    const denied = assert.rejects(second, e=>e.code==='PRIVATE_HUMAN_ACTIVE');
    await waitFor(()=>began.length===1,'first UI action');
    assert.deepEqual(began,['first']);
    await runtime.remoteSessions.setMode({
      sessionId:session.sessionId,sessionCredential:session.sessionCredential,mode:'PRIVATE_HUMAN'
    });
    await denied;
    released.resolve();
    await firstDenied;
    assert.deepEqual(began,['first']);
  }finally{released.resolve();runtime.close();}
});

test('client-selected identity in tool args does not bypass common UI resource lock',async()=>{
  const {runtime}=await fixture({enableUiAutomation:true}),released=deferred(),began=[];
  runtime.registry.get('ui.click_element').handler=async({name})=>{
    began.push(name);if(name==='first')await released.promise;return {acted:true};
  };
  try{
    const a=runtime.call('ui.click_element',{name:'first',expectedApp:'Google Chrome',operationId:'fixture-owner-agent-one'});
    const b=runtime.call('ui.click_element',{name:'second',expectedApp:'Google Chrome',operationId:'fixture-owner-agent-two'});
    await waitFor(()=>began.length===1,'first UI action');
    assert.deepEqual(began,['first']);
    released.resolve();await Promise.all([a,b]);
    assert.deepEqual(began,['first','second']);
  }finally{released.resolve();runtime.close();}
});
