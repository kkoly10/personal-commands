import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../src/browser/sessions.mjs';
import {createBrowserDevelopmentServer} from '../src/browser/dev-server.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-viewer-qualification-')),manager=new BrowserSessions({stateDir:root,headless:true});
let saved='',writes=0;
const fixture=http.createServer(async(req,res)=>{if(req.url==='/save'){let text='';for await(const b of req)text+=b;saved=JSON.parse(text).value;writes++;res.end('Saved');return;}
  res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><style>body{font:18px system-ui;background:#eef3f7;color:#172c3e;margin:0;display:grid;place-items:center;height:100vh}form{background:white;border-radius:20px;padding:40px;box-shadow:0 10px 40px #1232;width:480px}h1{font-size:25px}input{width:100%;padding:12px;font:inherit;border:1px solid #b2c2cd;border-radius:8px}button{margin-top:20px;background:#174d42;color:white;border:0;padding:12px 24px;border-radius:8px;font:inherit}</style><form><h1>Your browser workspace</h1><p>Local session · exact page control</p><label>Workspace note<input autofocus aria-label="Workspace note"></label><button>Save note</button><p id="status">Ready for your note</p></form><script>document.querySelector("form").onsubmit=async e=>{e.preventDefault();await fetch("/save",{method:"POST",body:JSON.stringify({value:document.querySelector("input").value})});document.getElementById("status").textContent="Saved"}</script>');});
await new Promise(r=>fixture.listen(0,'127.0.0.1',r));
const agent={ownerClientId:'development-agent',actorKind:'ai'},frontOwner={ownerClientId:'viewer-driver',actorKind:'ai'};let viewer;
try{
  const back=await manager.open({profileId:'back',url:'http://127.0.0.1:'+fixture.address().port,operationId:'viewer-back-open',width:1000,height:650},agent);
  viewer=await createBrowserDevelopmentServer(manager,{sessionId:back.sessionId},{agent});
  const front=await manager.open({profileId:'front',url:viewer.url,operationId:'viewer-front-open',width:1180,height:900},frontOwner),binding={sessionId:front.sessionId};
  let observed;for(let i=0;i<30;i++){observed=await manager.observe(binding,frontOwner);if(observed.nodes.some(n=>n.name==='Connected'))break;await delay(100);}
  const click=async(name,id)=>{const o=await manager.observe(binding,frontOwner),node=o.nodes.find(n=>n.role==='button'&&n.name===name);assert(node,name);return manager.act({...binding,operationId:id,observationId:o.observationId,action:{kind:'click',ref:node.ref}},frontOwner);};
  await click('Take control','viewer-take-control');
  for(let i=0;i<20&&(await manager.status({sessionId:back.sessionId},agent)).controller!=='human';i++)await delay(50);
  assert.equal((await manager.status({sessionId:back.sessionId},agent)).controller,'human');
  const o=await manager.observe(binding,frontOwner),field=o.nodes.find(n=>n.role==='textbox'&&n.name==='Type in browser');assert(field);
  await manager.act({...binding,operationId:'viewer-unicode',observationId:o.observationId,action:{kind:'type',ref:field.ref,text:'Interactive café 日本語'}},frontOwner);
  await delay(300);
  const keyObservation=await manager.observe(binding,frontOwner);
  await manager.act({...binding,operationId:'viewer-submit',observationId:keyObservation.observationId,action:{kind:'key',key:'Enter'}},frontOwner);
  for(let i=0;i<30&&writes===0;i++)await delay(50);
  if(saved!=='Interactive café 日本語'){const diagnostic={at:new Date().toISOString(),writes,saved,front:await manager.observe(binding,frontOwner),back:await manager.observe({sessionId:back.sessionId},agent)};await fs.writeFile('docs/evidence/2026-10-22/browser-viewer-red.json',JSON.stringify(diagnostic,null,2)+'\n');console.log(JSON.stringify({writes,saved,message:diagnostic.front.nodes.filter(n=>n.role==='StaticText').map(n=>n.name),backFields:diagnostic.back.nodes.filter(n=>n.role==='textbox')}));}
  assert.equal(saved,'Interactive café 日本語');assert.equal(writes,1);
  await click('Return to agent','viewer-return-control');
  for(let i=0;i<20&&(await manager.status({sessionId:back.sessionId},agent)).controller!=='agent';i++)await delay(50);
  assert.equal((await manager.status({sessionId:back.sessionId},agent)).controller,'agent');
  await delay(600);const capture=await manager.capture(binding,frontOwner);const output=path.resolve('output/playwright/browser-viewer.jpg');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,capture.bytes);
  const evidence={at:new Date().toISOString(),kind:'real-Chromium-local-viewer-fixture',realChatHost:false,mobileQualified:false,realHumanAuthenticationQualified:false,unicode:saved,writes,controllerReturned:true,frame:{width:capture.width,height:capture.height},screenshot:'output/playwright/browser-viewer.jpg',noProductionData:true};
  await fs.writeFile((process.env.PC_BROWSER_VIEWER_EVIDENCE??'docs/evidence/2026-10-22/browser-viewer-local.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}finally{await viewer?.close();await manager.shutdown();fixture.closeAllConnections();await new Promise(r=>fixture.close(r));await fs.rm(root,{recursive:true,force:true});}
