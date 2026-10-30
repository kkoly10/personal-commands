import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {ClientRegistry,tokenDigest} from '../src/client-registry.mjs';
import {createClientHttpHandler} from '../src/client-http.mjs';
import {tempConfig} from './helpers.mjs';

test('real registry credentials gate HTTP viewer frames, controls, input and revocation',{timeout:60000},async t=>{
  const aiToken=randomBytes(32).toString('base64url'),humanToken=randomBytes(32).toString('base64url');
  const config=await tempConfig({mode:'full',enableBrowserControl:true,managedBrowserHeadless:true,localMcpToken:aiToken});
  let runtime,app,api;
  t.after(async()=>{
    try{
      for(const server of [api,app])if(server){server.closeAllConnections();if(server.listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
    }finally{try{await runtime?.close();}finally{await fs.rm(config.__root,{recursive:true,force:true});}}
  });
  const registry=new ClientRegistry(config).init();registry.enroll({clientId:'owned-viewer',kind:'human',digest:tokenDigest(humanToken)});
  runtime=new AgentRuntime(config,{authenticateClient:token=>registry.authenticate(token)});await runtime.init();runtime.clientRegistry=registry;
  app=http.createServer((_req,res)=>res.end('<title>Owned authenticated viewer fixture</title><label>Note <input autofocus></label>'));await new Promise(r=>app.listen(0,'127.0.0.1',r));
  const client=await runtime.connectClient(aiToken),opened=await client.call('browser.session.open',{profileId:'http',operationId:'http-open-owned',url:'http://127.0.0.1:'+app.address().port}),binding={sessionId:opened.sessionId};
  api=http.createServer(createClientHttpHandler(runtime));await new Promise(r=>api.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+api.address().port;
  const framePath='/personal/browser/frame?sessionId='+opened.sessionId;
  assert.equal((await fetch(origin+framePath)).status,401);
  assert.equal((await fetch(origin+framePath,{headers:{authorization:'Bearer '+aiToken}})).status,403);
  const frame=await fetch(origin+framePath,{headers:{authorization:'Bearer '+humanToken}});assert.equal(frame.status,200);assert.equal(frame.headers.get('content-type'),'image/jpeg');assert((await frame.arrayBuffer()).byteLength>1000);const metadata=JSON.parse(frame.headers.get('x-pc-frame'));
  const post=async(path,body,token=humanToken)=>{const r=await fetch(origin+'/personal/browser/'+path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  const forged=await post('control',{...binding,controller:'human',actor:'human'},aiToken);assert.equal(forged.status,403);
  const control=await post('control',{...binding,controller:'human'});assert.equal(control.status,200);assert.equal(control.body.controller,'human');
  const input={protocolVersion:2,...binding,...metadata,leaseEpoch:control.body.leaseEpoch,sequence:1,deadline:Date.now()+4000,event:{kind:'text',text:'AUTHENTICATED_HTTP_NOTE'}};
  assert.equal((await post('input',{...input,actor:'human'})).body.error.code,'BROWSER_INPUT_INVALID');
  const delivered=await post('input',input);assert.equal(delivered.status,200);assert.equal(delivered.body.delivered,true);
  const observed=await client.call('browser.session.observe',binding);assert.equal(observed.nodes.find(n=>n.role==='textbox').value,'AUTHENTICATED_HTTP_NOTE');
  assert.equal((await post('input',input)).body.error.code,'BROWSER_INPUT_STALE');
  registry.revoke('owned-viewer');assert.equal((await fetch(origin+framePath,{headers:{authorization:'Bearer '+humanToken}})).status,401);
});
