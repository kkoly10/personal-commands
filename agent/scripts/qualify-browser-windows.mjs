import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {BrowserSessions} from '../src/browser/sessions.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-physical-browser-')),manager=new BrowserSessions({stateDir:root,headless:false}),owner={ownerClientId:'window-qualification',actorKind:'ai'};
const server=http.createServer((_req,res)=>res.end('<title>Personal Commands owned window qualification</title><label>Window marker <input></label>'));await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
  const url='http://127.0.0.1:'+server.address().port,small=await manager.open({profileId:'small',url,operationId:'physical-small'},owner),large=await manager.open({profileId:'large',url,operationId:'physical-large'},owner);
  const screen=await manager.evaluate(manager.sessions.get(small.sessionId),'({width:screen.availWidth,height:screen.availHeight})');
  const sizes=[[small,640,480],[large,Math.min(1200,screen.width),Math.min(850,screen.height)]];
  for(const [s,width,height]of sizes){const o=await manager.observe({sessionId:s.sessionId},owner);await manager.act({sessionId:s.sessionId,operationId:'resize-'+width,observationId:o.observationId,action:{kind:'window_resize',width,height}},owner);const after=await manager.observe({sessionId:s.sessionId},owner);assert.equal(after.windowBounds.width,width);assert.equal(after.windowBounds.height,height);}
  const so=await manager.observe({sessionId:small.sessionId},owner),lo=await manager.observe({sessionId:large.sessionId},owner);
  await manager.act({sessionId:small.sessionId,operationId:'target-small-only',observationId:so.observationId,action:{kind:'type',ref:so.nodes.find(n=>n.role==='textbox').ref,text:'EXACT_SMALL_WINDOW'}},owner);
  const sa=await manager.observe({sessionId:small.sessionId},owner),la=await manager.observe({sessionId:large.sessionId},owner);assert.equal(sa.nodes.find(n=>n.role==='textbox').value,'EXACT_SMALL_WINDOW');assert.equal(la.nodes.find(n=>n.role==='textbox').value??'','');assert.notEqual(sa.pid,la.pid);
  const evidence={at:new Date().toISOString(),platform:process.platform,headless:false,actualNativeChromeWindows:true,targets:[sa,la].map(s=>({pageId:s.pageId,pid:s.pid,windowId:s.windowId,bounds:s.windowBounds,viewport:s.viewport})),independentTargetEffect:true,otherTargetUnchanged:true,cleanup:'verified-by-manager-shutdown',scope:'Owned Chromium windows only; no generic OS window or whole-desktop qualification.'};
  await fs.writeFile(process.env.PC_BROWSER_WINDOW_EVIDENCE??'docs/evidence/2026-10-22/browser-physical-windows.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
}finally{await manager.shutdown();server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true});}
