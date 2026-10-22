import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {BrowserConnection} from '../src/platform/windows-browser.mjs';
import {resourcesForAction} from '../src/coordination/resource-arbiter.mjs';

test('CDP notifications are delivered and disconnect fences pending work',async()=>{
  class Socket extends EventTarget{readyState=WebSocket.OPEN;send(){}close(){this.readyState=WebSocket.CLOSED;this.dispatchEvent(new Event('close'));}}
  const socket=new Socket(),connection=new BrowserConnection(socket);let observed;
  connection.on('Page.frameNavigated',(value,session)=>{observed={value,session};});
  socket.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({method:'Page.frameNavigated',sessionId:'selected-page',params:{frame:{id:'new-frame'}}})}));
  assert.equal(observed.session,'selected-page');assert.equal(observed.value.frame.id,'new-frame');
  const pending=connection.send('Page.getFrameTree');socket.close();await assert.rejects(pending,{code:'BROWSER_CONNECTION_LOST'});assert.equal(connection.pending.size,0);
});

test('headed browser effects retain foreground protection; isolated headless actions use exact session locks',()=>{
  assert(resourcesForAction('browser.session.act',{sideEffect:true},{sessionId:'one'}).some(r=>r.key==='device:foreground'));
  const isolated=resourcesForAction('browser.session.act',{sideEffect:true,browserIsolatedInput:true},{sessionId:'one'});assert.deepEqual(isolated.map(r=>r.key),['browser:session:one']);
  assert(resourcesForAction('browser.navigate',{sideEffect:true},{}).some(r=>r.key==='device:foreground'));
});

test('two exact windows, takeover during press, durable receipts and second-writer exclusion', {timeout:60000},async t=>{
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-adversarial-'));let clicks=0;
  const server=http.createServer((req,res)=>{if(req.url==='/write'){clicks++;res.end('ok');return;}res.setHeader('content-type','text/html');res.end('<title>Exact owned window</title><button onclick="fetch(\'/write\',{method:\'POST\'})">Commit once</button><label>Value <input></label>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
  const manager=new BrowserSessions({stateDir,headless:true}),owner={ownerClientId:'agent',actorKind:'ai'},human={ownerClientId:'viewer',actorKind:'human'};
  let restarted;
  t.after(async()=>{await manager.shutdown();await restarted?.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});});
  const openArgs={profileId:'small',url,operationId:'open-small',width:640,height:480};
  const small=await manager.open(openArgs,owner),large=await manager.open({profileId:'large',url,operationId:'open-large',width:1280,height:900},owner);
  const sb={sessionId:small.sessionId},lb={sessionId:large.sessionId};
  assert.notEqual(small.pageId,large.pageId);assert.equal((await manager.capture(sb,owner)).width,640);assert.equal((await manager.capture(lb,owner)).width,1280);
  const o=await manager.observe(sb,owner),ref=o.nodes.find(n=>n.name==='Commit once').ref;
  const s=manager.sessions.get(small.sessionId),send=s.send;let takeover;
  s.send=async(method,params)=>{const result=await send(method,params);if(method==='Input.dispatchMouseEvent'&&params.type==='mousePressed'){takeover=manager.control({...sb,controller:'human'},human);for(let i=0;i<20&&s.controller!=='transitioning';i++)await delay(1);}return result;};
  const operation={...sb,operationId:'press-interrupted',observationId:o.observationId,action:{kind:'click',ref}};
  await assert.rejects(manager.act(operation,owner),{code:'BROWSER_CONTROL_DENIED'});await takeover;
  assert.equal(s.held.size,0);await delay(80);assert.equal(clicks,0);s.send=send;
  const current=await manager.capture(sb,human),lease=await manager.status(sb,human);
  await assert.rejects(manager.input({protocolVersion:2,...sb,pageId:current.pageId,documentGeneration:current.documentGeneration,viewportGeneration:current.viewportGeneration,leaseEpoch:lease.leaseEpoch,sequence:1,event:{kind:'key',key:'Enter'}},human),{code:'BROWSER_INPUT_INVALID'});
  await manager.control({...sb,controller:'agent'},human);
  const second=new BrowserSessions({stateDir,headless:true});await assert.rejects(second.open({profileId:'other',url,operationId:'other-open'},owner),{code:'DEVICE_AUTHORITY_BUSY'});await second.shutdown();
  await manager.close(sb,owner);await manager.close(lb,owner);await manager.shutdown();
  restarted=new BrowserSessions({stateDir,headless:true});const replayOpen=await restarted.open(openArgs,owner);assert.equal(replayOpen.state,'closed');assert.equal(replayOpen.replayed,true);
  const replay=await restarted.act(operation,owner);assert.equal(replay.replayed,true);assert.equal(replay.effectOutcome,'unknown');assert.equal(clicks,0);
  const journal=await fs.readFile(path.join(stateDir,'managed-browser','receipts',small.sessionId+'.json'),'utf8');assert(!journal.includes('onclick'));assert(!journal.includes(url));
});
