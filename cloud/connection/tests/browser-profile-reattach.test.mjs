import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createBrowserService} from '../src/browser-service.mjs';
import {verifyRelayTicket} from '../src/browser-tickets.mjs';
const secret='synthetic-profile-reattach-secret-0123456789';
function fixture({execution='cloud',profiles,state='ready',error={code:'BROWSER_PROFILE_BUSY'}}={}){
 const deviceId=randomUUID(),sessionId=randomUUID(),calls=[],caps=['browser.executors','browser.profiles','browser.session.open','browser.session.status','browser.session.observe','browser.session.act','browser.viewer.connect'];
 const store={list:async()=>[{id:deviceId,status:'online',capabilities:caps}],call:async a=>{calls.push(a);switch(a.tool){
  case 'browser.executors':return {executors:[{available:true,viewerRelayConfigured:true,mediaProfile:'viewport-jpeg-wss-v1'}]};
  case 'browser.session.open':return error.pending?error:{error};
  case 'browser.profiles':return {profiles:typeof profiles==='function'?profiles(sessionId):profiles??[{profileId:'owner-profile',sessionId,state:'ready'}]};
  case 'browser.session.status':return {sessionId:a.args.sessionId,profileId:'owner-profile',state,controller:'human',leaseEpoch:7,url:'https://already-open.invalid/'};
  case 'browser.viewer.connect':return {connected:true,channelId:verifyRelayTicket(secret,a.args.agentToken).channelId};
  default:throw Error('Unexpected effect: '+a.tool);
 }}};
 const service=createBrowserService(store,{ownerToken:'synthetic-owner',cloudDeviceId:execution==='cloud'?deviceId:randomUUID(),relayUrl:'wss://relay.invalid/browser/v1/media',relaySecret:secret});
 const args={execution,deviceId,profileId:'owner-profile',operationId:'known-busy-open',url:'https://new-request.invalid/'};
 return {service,args,calls,deviceId,sessionId};
}
test('opening a busy exact owned profile reattaches on the selected executor without navigating or changing control',async()=>{
 for(const execution of ['local','cloud']){
  const f=fixture({execution}),result=await f.service.workspace(f.args);
  assert.equal(result.structuredContent.reattachedExisting,true);assert.equal(result.structuredContent.url,'https://already-open.invalid/');assert.equal(result.structuredContent.controller,'human');assert.equal(result.structuredContent.leaseEpoch,7);
  assert.equal(result._meta['pc/browser'].sessionId,f.sessionId);assert.equal(result._meta['pc/browser'].deviceId,f.deviceId);assert.equal(result._meta['pc/browser'].execution,execution);
  assert.deepEqual(f.calls.map(c=>c.tool),['browser.executors','browser.session.open','browser.profiles','browser.session.status','browser.viewer.connect']);
  assert(f.calls.every(c=>c.deviceId===f.deviceId));assert.equal(new Set(f.calls.map(c=>c.principal)).size,1);assert.deepEqual(f.calls.find(c=>c.tool==='browser.profiles').args,{});
 }
});
test('busy profile lookup never picks a different, non-ready, invalid or ambiguous profile',async()=>{
 for(const profiles of [[],sid=>[{profileId:'other-profile',sessionId:sid,state:'ready'}],sid=>[{profileId:'owner-profile',sessionId:sid,state:'closed'}],()=>[{profileId:'owner-profile',sessionId:'invalid',state:'ready'}],sid=>[{profileId:'owner-profile',sessionId:sid,state:'ready'},{profileId:'owner-profile',sessionId:randomUUID(),state:'ready'}]]){
  const f=fixture({profiles});await assert.rejects(f.service.workspace(f.args),{code:'BROWSER_PROFILE_BUSY'});assert(!f.calls.some(c=>['browser.viewer.connect','browser.session.recover','browser.session.act'].includes(c.tool)));
 }
});
test('uncertain openings and other errors never trigger profile lookup, recovery or fallback',async()=>{
 for(const error of [{code:'BROWSER_SESSION_CAPACITY'},{code:'BROWSER_RESTART_RECOVERY_REQUIRED'},{pending:true,requestId:randomUUID()}]){
  const f=fixture({error});await assert.rejects(f.service.workspace(f.args),{code:error.pending?'BROWSER_OPERATION_PENDING':error.code});assert.deepEqual(f.calls.map(c=>c.tool),['browser.executors','browser.session.open']);
 }
});

test('a closed session is distinguished from an interrupted one before any relay attachment or browser effect',async()=>{
 for(const state of ['closed','disconnected','recovery_required']){
  const f=fixture({state});await assert.rejects(f.service.viewer({execution:'cloud',deviceId:f.deviceId,sessionId:f.sessionId}),{code:state==='closed'?'BROWSER_SESSION_CLOSED':'BROWSER_SESSION_NOT_READY'});
  assert.deepEqual(f.calls.map(c=>c.tool),['browser.session.status']);
 }
});

test('available profiles belong to the exact chosen executor and do not create viewers, open or navigate browsers',async()=>{
 const f=fixture(),result=await f.service.profiles({execution:'cloud',deviceId:f.deviceId});assert.equal(result.deviceId,f.deviceId);assert.equal(result.execution,'cloud');assert.deepEqual(result.profiles,[{profileId:'owner-profile',sessionId:f.sessionId,state:'ready'}]);assert.deepEqual(f.calls.map(c=>c.tool),['browser.profiles']);assert(f.calls.every(c=>c.deviceId===f.deviceId));
});
