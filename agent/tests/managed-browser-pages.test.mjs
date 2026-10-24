import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {registerBrowserTools} from '../src/browser/tools.mjs';

test('agent completes a popup authentication fixture, returns to its opener, and preserves exact page identity', {timeout:60000},async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-pages-'));let writes=0;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('content-type','text/html; charset=utf-8');
  if(req.url==='/state'){res.setHeader('content-type','application/json');res.end(JSON.stringify({writes}));return;}
  if(req.url==='/authorize'&&req.method==='POST'){writes++;res.end('done');return;}
  if(req.url==='/popup'){res.end('<title>Demo provider</title><label>Demo code <input></label><button onclick="finish()">Authorize demo</button><script>async function finish(){if(document.querySelector(\'input\').value!==\'584213\')return;await fetch(\'/authorize\',{method:\'POST\'});opener.postMessage(\'fixture-authorized\',location.origin);window.close()}</script>');return;}
  res.end('<title>Developer preview</title><button onclick="window.open(\'/popup\',\'demo-provider\',\'width=500,height=500\')">Sign in with demo provider</button><output>Signed out</output><script>addEventListener(\'message\',e=>{if(e.origin===location.origin&&e.data===\'fixture-authorized\')document.querySelector(\'output\').textContent=\'Signed in to preview\'})</script>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const manager=new BrowserSessions({stateDir,headless:true}),context={ownerClientId:'page-owner',actorKind:'ai'};
 t.after(async()=>{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(stateDir,{recursive:true,force:true});});
 const opened=await manager.open({profileId:'uat-pages',operationId:'open-pages',url},context),binding={sessionId:opened.sessionId},opener=opened.pageId;
 let obs=await manager.observe(binding,context);
 await manager.act({...binding,operationId:'open-provider',observationId:obs.observationId,action:{kind:'click',ref:obs.nodes.find(n=>n.role==='button').ref}},context);
 let status;for(let i=0;i<50;i++){status=await manager.status(binding,context);if(status.pages.length===2)break;await delay(50);}
 assert.equal(status.pages.length,2);assert.equal(status.pageId,opener,'a popup never silently changes the selected page');
 const popup=status.pages.find(p=>p.pageId!==opener);assert.equal(popup.openerPageId,opener);assert.equal(popup.selected,false);
 const selection={...binding,pageId:popup.pageId,operationId:'select-provider'};
 await manager.selectPage(selection,context);assert.equal((await manager.selectPage(selection,context)).replayed,true);
 await assert.rejects(manager.act({...binding,operationId:'old-page-ref',observationId:obs.observationId,action:{kind:'key',key:'Enter'}},context),{code:'BROWSER_OBSERVATION_STALE'});
 obs=await manager.observe(binding,context);assert.equal(obs.pageId,popup.pageId);assert(obs.nodes.some(n=>n.name==='Demo code'));
 await manager.act({...binding,operationId:'type-demo-code',observationId:obs.observationId,action:{kind:'type',ref:obs.nodes.find(n=>n.role==='textbox').ref,text:'584213'}},context);
 obs=await manager.observe(binding,context);
 // Closing a popup may make its action outcome uncertain. Inspect the opener
 // and the independent server state instead of repeating the authorization.
 await manager.act({...binding,operationId:'authorize-demo',observationId:obs.observationId,action:{kind:'click',ref:obs.nodes.find(n=>n.role==='button').ref}},context).catch(e=>assert.match(e.code,/BROWSER_/));
 for(let i=0;i<50;i++){status=await manager.status(binding,context);if(!status.pages.some(p=>p.pageId===popup.pageId))break;await delay(50);}
 await manager.selectPage({...binding,pageId:opener,operationId:'return-to-preview'},context);
 obs=await manager.observe(binding,context);assert(obs.nodes.some(n=>n.name==='Signed in to preview'));assert.equal((await(await fetch(url+'/state')).json()).writes,1);
 const human={ownerClientId:'human-owner',actorKind:'human'};await manager.control({...binding,controller:'human'},human);
 await assert.rejects(manager.selectPage({...binding,pageId:opener,operationId:'agent-during-human'},context),{code:'BROWSER_CONTROL_DENIED'});await manager.control({...binding,controller:'agent'},human);
 await assert.rejects(manager.selectPage({...binding,pageId:'unknown-page',operationId:'nonexistent-page'},context),{code:'BROWSER_PAGE_NOT_FOUND'});
 assert.equal((await manager.status(binding,context)).pageId,opener);assert.equal((await manager.status(binding,context)).pages.length,1);
 assert((manager.sessions.get(opened.sessionId).connection.listeners.get('Page.frameNavigated')?.size??0)<=1,'tab switching does not accumulate listeners');
 await assert.rejects(manager.selectPage({...binding,pageId:opener,operationId:'wrong-owner-page'},{ownerClientId:'other-owner',actorKind:'ai'}),{code:'BROWSER_OWNER_MISMATCH'});
 const internal=manager.sessions.get(opened.sessionId),pid=internal.browser.pid,send=internal.connection.send.bind(internal.connection);let failed=false;
 internal.connection.send=(method,...args)=>{if(method==='Target.attachToTarget'&&!failed){failed=true;throw Object.assign(Error('Injected CDP attachment failure'),{code:'BROWSER_PROTOCOL_FAILED'});}return send(method,...args);};
 await assert.rejects(manager.selectPage({...binding,pageId:opener,operationId:'injected-attach-fail'},context),{code:'BROWSER_PROTOCOL_FAILED'});
 assert.equal((await manager.status(binding,context)).state,'recovery_required');
 await manager.recover({...binding,operationId:'recover-selected-page'},context);assert.equal((await manager.status(binding,context)).pid,pid);assert.equal((await(await fetch(url+'/state')).json()).writes,1);
 assert((await manager.observe(binding,context)).nodes.some(n=>n.name==='Signed in to preview'));
 await manager.close(binding,context);assert.equal(manager.activeCount,0);
});
test('the native tool catalog exposes explicit page selection with a durable operation ID',()=>{
 const registry=new Map();registerBrowserTools(registry,{stateDir:'/unused-fixture'});
 const tool=registry.get('browser.session.select_page');assert(tool);assert.deepEqual(tool.inputSchema.required,['sessionId','pageId','operationId']);assert.equal(tool.meta.sideEffect,true);
});
