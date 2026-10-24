import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {AgentRuntime} from '../../../agent/src/runtime.mjs';
import {ClientRegistry} from '../../../agent/src/client-registry.mjs';
import {attachBrowserMedia,relayHumanConnector} from '../../../agent/src/browser/media-client.mjs';
import {tempConfig} from '../../../agent/tests/helpers.mjs';
import {createBrowserRelay} from '../src/browser-relay.mjs';
import {createBrowserService} from '../src/browser-service.mjs';
import {createSignInFixture,fixtureCredentials} from './fixtures/browser-signin.mjs';
const waitUntil=async check=>{for(let i=0;i<80;i++){const v=await check();if(v)return v;await delay(100);}throw Error('Expected browser state was not observed');};
function viewer(url,token){
 const ws=new WebSocket(url),pending=new Map();let id=0,frame,status;const frames=[];ws.on('error',()=>{});
 ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.type==='frame'){frame=m.frame;frames.push(m.jpeg.length);}if(m.type==='status')status=m.value;if(m.type==='response'){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Object.assign(Error(m.error.code),m.error)):p.resolve(m.value);}}});
 return {ws,frames,frame:()=>frame,status:()=>status,open:async()=>{await once(ws,'open');ws.send(JSON.stringify({type:'authenticate',ticket:token}));await waitUntil(()=>frame);},request:(action,args)=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({type:'request',id:key,action,args}));})};
}
test('actual Chromium and authenticated runtime share the relay view, Unicode input, one owned write, handback, disconnect and Stop',{timeout:60000},async t=>{
 const secret=randomBytes(32).toString('base64url'),relay=createBrowserRelay({secret}),relayUrl=await relay.listen();
 const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true,localMcpToken:randomBytes(32).toString('base64url')});
 const registry=new ClientRegistry(config).init(),proofs=new WeakMap(),runtime=await new AgentRuntime(config,{authenticateClient:proof=>{if(!proofs.has(proof))throw Object.assign(Error('Unverified identity'),{code:'CLIENT_REVOKED'});return registry.restoreSavedOwner(proofs.get(proof));}}).init();
 attachBrowserMedia(runtime,{url:relayUrl,allowLoopback:true,connectHuman:relayHumanConnector(runtime,registry,proofs)});
 let writes=0,saved='';const fixture=http.createServer(async(req,res)=>{if(req.method==='POST'){let body='';for await(const part of req)body+=part;writes++;saved=new URLSearchParams(body).get('note');res.end('<title>Saved</title>Saved '+saved);return;}res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><title>Owned relay fixture</title><form method="POST"><input name="note" aria-label="Note" style="position:absolute;left:20px;top:20px;width:250px;height:40px"><button>Save</button></form>');});await new Promise(r=>fixture.listen(0,'127.0.0.1',r));
 const peers=[];t.after(async()=>{for(const p of peers)p.ws.terminate();await runtime.close();await relay.close();fixture.closeAllConnections();await new Promise(r=>fixture.close(r));await fs.rm(config.__root,{recursive:true,force:true});});
 const deviceId=randomUUID(),caps=runtime.listTools().map(x=>x.name),store={list:async()=>[{id:deviceId,platform:process.platform,label:'Owned fixture',status:'online',capabilities:caps}],call:a=>runtime.call(a.tool,a.args)};
 const service=createBrowserService(store,{ownerToken:'synthetic-media-owner',relayUrl,relaySecret:secret,allowLoopback:true});
 const opened=await service.workspace({execution:'local',deviceId,profileId:'relay-test',operationId:'relay-test-open',url:'http://127.0.0.1:'+fixture.address().port,width:700,height:500});
 const meta=opened._meta['pc/browser'],v=viewer(meta.url,meta.viewerToken);peers.push(v);await v.open();assert(v.frames[0]>1000);assert.equal(v.frame().sessionId,meta.sessionId);
 assert.throws(()=>registry.authenticate('personal-commands:browser-relay-human:v1'),{code:'CLIENT_REVOKED'});
 const state=await v.request('status',{}),take=await v.request('control',{controller:'human',leaseEpoch:state.leaseEpoch});assert.equal(take.controller,'human');
 let sequence=0;const input=event=>v.request('input',{protocolVersion:2,...Object.fromEntries(['pageId','documentGeneration','viewportGeneration'].map(k=>[k,v.frame()[k]])),leaseEpoch:take.leaseEpoch,sequence:++sequence,deadline:Date.now()+4000,event});
 await input({kind:'click',x:50,y:40});await input({kind:'text',text:'Relay café 日本語'});const f=v.frame();
 await assert.rejects(v.request('input',{protocolVersion:2,pageId:f.pageId,documentGeneration:f.documentGeneration,viewportGeneration:f.viewportGeneration,leaseEpoch:take.leaseEpoch,sequence,deadline:Date.now()+4000,event:{kind:'text',text:'duplicate'}}),{code:'BROWSER_INPUT_STALE'});
 await input({kind:'key',key:'Enter'});await waitUntil(()=>writes===1);assert.equal(saved,'Relay café 日本語');
 const returned=await v.request('control',{controller:'agent',leaseEpoch:take.leaseEpoch});assert.equal(returned.controller,'agent');
 // POST receipt and control handback can precede the document finishing its
 // navigation. Poll only the read; never replay the form input/submission.
 const ai=await waitUntil(async()=>{try{const value=await runtime.call('browser.session.observe',{sessionId:meta.sessionId});return value.nodes.some(n=>n.name?.includes('Saved'))?value:null;}catch(error){if(error.code==='BROWSER_OBSERVATION_STALE')return null;throw error;}});assert(ai.nodes.some(n=>n.name?.includes('Saved')));assert.equal(writes,1);
 const again=await v.request('control',{controller:'human',leaseEpoch:returned.leaseEpoch});v.ws.close();
 const internal=runtime.registry.browserSessions.sessions.get(meta.sessionId);await waitUntil(()=>internal.epoch>again.leaseEpoch);assert.equal(internal.controller,'human');assert.equal(internal.held.size,0);
 const renewed=await service.viewer({execution:'local',deviceId,sessionId:meta.sessionId}),v2=viewer(renewed._meta['pc/browser'].url,renewed._meta['pc/browser'].viewerToken);peers.push(v2);await v2.open();assert.equal((await v2.request('status',{})).controller,'human');
 await fs.writeFile(config.killSwitchFile,'owned fixture stop');await assert.rejects(v2.request('status',{}),{code:'KILL_SWITCH_ACTIVE'});assert.equal(writes,1);
 const log=await fs.readFile(config.auditLogFile,'utf8');assert(!log.includes(meta.viewerToken));assert(!log.includes('Relay café 日本語'));assert(!log.includes('agentToken\":\"ey'));
 await assert.rejects(runtime.connectClient({kind:'human',verified:true}),{code:'CLIENT_REVOKED'});
});

test('human sign-in stays in the exact browser profile; agent handback and viewer reconnect retain its HttpOnly session',{timeout:60000},async t=>{
 const fixture=await createSignInFixture(),secret=randomBytes(32).toString('base64url'),relay=createBrowserRelay({secret}),relayUrl=await relay.listen();
 const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true,localMcpToken:randomBytes(32).toString('base64url')});
 const registry=new ClientRegistry(config).init(),proofs=new WeakMap(),runtime=await new AgentRuntime(config,{authenticateClient:proof=>{if(!proofs.has(proof))throw Object.assign(Error('Unverified identity'),{code:'CLIENT_REVOKED'});return registry.restoreSavedOwner(proofs.get(proof));}}).init();
 attachBrowserMedia(runtime,{url:relayUrl,allowLoopback:true,connectHuman:relayHumanConnector(runtime,registry,proofs)});
 const peers=[];t.after(async()=>{for(const p of peers)p.ws.terminate();await runtime.close();await relay.close();await fixture.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const deviceId=randomUUID(),store={list:async()=>[{id:deviceId,status:'online',platform:process.platform,capabilities:runtime.listTools().map(t=>t.name)}],call:a=>runtime.call(a.tool,a.args)},service=createBrowserService(store,{ownerToken:'synthetic-signin-owner',relayUrl,relaySecret:secret,allowLoopback:true});
 const opened=await service.workspace({execution:'local',deviceId,profileId:'signin-fixture',operationId:'signin-fixture-open',url:fixture.origin,width:700,height:500}),meta=opened._meta['pc/browser'],sessionId=meta.sessionId,pid=opened.structuredContent.pid,v=viewer(meta.url,meta.viewerToken);peers.push(v);await v.open();
 const take=await v.request('control',{controller:'human',leaseEpoch:(await v.request('status',{})).leaseEpoch});
 let sequence=0;const input=event=>v.request('input',{protocolVersion:2,...Object.fromEntries(['pageId','documentGeneration','viewportGeneration'].map(k=>[k,v.frame()[k]])),leaseEpoch:take.leaseEpoch,sequence:++sequence,deadline:Date.now()+4000,event});
 await input({kind:'click',x:50,y:40});await input({kind:'text',text:fixtureCredentials.email});await input({kind:'key',key:'Tab'});await input({kind:'text',text:fixtureCredentials.password});await input({kind:'key',key:'Enter'});
 await waitUntil(()=>fixture.proof.submissions===1&&fixture.proof.authenticatedRequests>0);assert.equal(fixture.proof.failedAttempts,0);
 const returned=await v.request('control',{controller:'agent',leaseEpoch:take.leaseEpoch});assert.equal(returned.controller,'agent');assert.equal(returned.sessionId,sessionId);assert.equal(returned.pid,pid);
 const observed=await waitUntil(async()=>{try{const o=await runtime.call('browser.session.observe',{sessionId});return o.nodes.some(n=>n.name?.includes('Signed in to owned fixture'))?o:null;}catch(error){if(error.code==='BROWSER_OBSERVATION_STALE')return null;throw error;}});
 await runtime.call('browser.session.act',{sessionId,observationId:observed.observationId,operationId:'continue-authenticated-fixture',action:{kind:'navigate',url:fixture.origin+'/report'},expect:{text:'Private fixture report ready'}});assert.equal(fixture.proof.agentContinuations,1);
 v.ws.close();const renewed=await service.viewer({execution:'local',deviceId,sessionId}),v2=viewer(renewed._meta['pc/browser'].url,renewed._meta['pc/browser'].viewerToken);peers.push(v2);await v2.open();const state=await v2.request('status',{});assert.equal(state.sessionId,sessionId);assert.equal(state.pid,pid);assert.equal(state.controller,'agent');assert.equal(state.profileId,'signin-fixture');assert.equal(state.url,fixture.origin+'/report');assert.equal(fixture.proof.submissions,1);
 const log=await fs.readFile(config.auditLogFile,'utf8');for(const value of [fixtureCredentials.email,fixtureCredentials.password,meta.viewerToken])assert(!log.includes(value));
});
