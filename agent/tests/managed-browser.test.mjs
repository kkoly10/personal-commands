import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {BrowserSessions} from '../src/browser/sessions.mjs';

test('real managed Chromium: exact targets, Unicode, effects, replay, takeover, resize and cleanup', {timeout:60000}, async t=>{
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-'));
  let writes=0,lastName='';
  const server=http.createServer(async(req,res)=>{
    if(req.url==='/sensitive'){res.setHeader('content-type','text/html');res.end('<title>Passwords</title><button>Reveal saved password</button>');return;}
    if(req.url==='/save'){let body='';for await(const b of req)body+=b;lastName=JSON.parse(body).name;writes++;res.end('Saved '+lastName);return;}
    if(req.url==='/state'){res.setHeader('content-type','application/json');res.end(JSON.stringify({writes,lastName}));return;}
    res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><title>Owned browser fixture</title><label>Name <input id="name"></label><button id="save">Save record</button><output id="result">Ready</output><a href="/next">Next page</a><script>save.onclick=async()=>{result.textContent=await(await fetch("/save",{method:"POST",body:JSON.stringify({name:document.querySelector("input").value})})).text()}</script>');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
  const manager=new BrowserSessions({stateDir,headless:true});const owner={ownerClientId:'owned-test',actorKind:'ai'};
  t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});});
  const opened=await manager.open({profileId:'acceptance',url,operationId:'open-one',width:900,height:600},owner);
  assert.equal(opened.execution,'local');assert.equal(opened.state,'ready');
  const binding={sessionId:opened.sessionId};
  let observation=await manager.observe(binding,owner);
  const input=observation.nodes.find(n=>n.role==='textbox');assert(input?.ref);
  await manager.act({...binding,operationId:'name-one',observationId:observation.observationId,action:{kind:'type',ref:input.ref,text:'Komlan — café 日本語'}},owner);
  observation=await manager.observe(binding,owner);const save=observation.nodes.find(n=>n.name==='Save record');assert(save?.ref);
  const operation={...binding,operationId:'save-one',observationId:observation.observationId,action:{kind:'click',ref:save.ref},expect:{text:'Saved Komlan — café 日本語'}};
  const saved=await manager.act(operation,owner);assert.equal(saved.effectOutcome,'observed');assert.equal(writes,1);
  const replay=await manager.act(operation,owner);assert.equal(replay.replayed,true);assert.equal(writes,1);
  await assert.rejects(manager.act({...operation,action:{kind:'key',key:'Enter'}},owner),{code:'BROWSER_OPERATION_CONFLICT'});
  await assert.rejects(manager.observe(binding,{ownerClientId:'other',actorKind:'ai'}),{code:'BROWSER_OWNER_MISMATCH'});
  const frame=await manager.capture(binding,owner);assert.equal(frame.mimeType,'image/jpeg');assert(frame.bytes.length>1000);assert.equal(frame.coordinateSpace,'page_viewport');
  const human={ownerClientId:'owned-human',actorKind:'human'};
  await assert.rejects(manager.control({...binding,controller:'human'},owner),{code:'HUMAN_REQUIRED'});
  const control=await manager.control({...binding,controller:'human'},human);assert.equal(control.controller,'human');
  observation=await manager.observe(binding,owner);
  await assert.rejects(manager.act({...binding,operationId:'agent-blocked',observationId:observation.observationId,action:{kind:'click',ref:observation.nodes.find(n=>n.name==='Save record').ref}},owner),{code:'BROWSER_CONTROL_DENIED'});
  await assert.rejects(manager.input({protocolVersion:2,...binding,leaseEpoch:control.leaseEpoch,viewportGeneration:frame.viewportGeneration-1,documentGeneration:frame.documentGeneration,pageId:frame.pageId,sequence:1,deadline:Date.now()+1000,event:{kind:'key',key:'Enter'}},human),{code:'BROWSER_INPUT_STALE'});
  await manager.control({...binding,controller:'agent'},human);
  const stale=await manager.observe(binding,owner);
  await manager.act({...binding,operationId:'navigate',observationId:stale.observationId,action:{kind:'navigate',url:url+'/next'}},owner);
  await assert.rejects(manager.act({...binding,operationId:'stale-click',observationId:stale.observationId,action:{kind:'click',ref:save.ref}},owner),{code:'BROWSER_OBSERVATION_STALE'});
  const current=await manager.observe(binding,owner);
  await manager.act({...binding,operationId:'resize',observationId:current.observationId,action:{kind:'resize',width:640,height:480}},owner);
  const resized=await manager.capture(binding,owner);assert.equal(resized.width,640);assert.equal(resized.height,480);assert(resized.viewportGeneration>frame.viewportGeneration);
  assert.equal((await(await fetch(url+'/state')).json()).writes,1);
  const safe=await manager.observe(binding,owner);
  await manager.act({...binding,operationId:'sensitive-route',observationId:safe.observationId,action:{kind:'navigate',url:url+'/sensitive'}},owner);
  await assert.rejects(manager.observe(binding,owner),{code:'SENSITIVE_UI_BLOCKED'});
  await manager.close(binding,owner);assert.equal((await manager.status(binding,owner)).state,'closed');
  const reopened=await manager.open({profileId:'acceptance',url,operationId:'open-one',width:900,height:600},owner);assert.equal(reopened.state,'closed');assert.equal(reopened.replayed,true);
  assert.equal(manager.activeCount,0);
});
