// Capture the real operator acceptance page in a separate owned Chromium.
// No personal Chrome profile, generated illustration or image editing.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {BrowserSessions} from '../../agent/src/browser/sessions.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-panel-capture-')),manager=new BrowserSessions({stateDir:root,headless:true}),owner={ownerClientId:'owned-panel-capture',actorKind:'ai'},output=path.resolve(process.argv[2]??'output/browser-cloud');
try{
 const opened=await manager.open({profileId:'panel',operationId:'panel-'+randomUUID(),url:'http://127.0.0.1:4320/'},owner),s=manager.sessions.get(opened.sessionId);let layout;
 for(let i=0;i<120;i++){
  layout=await manager.evaluate(s,`(()=>{const iframe=document.getElementById('app'),doc=iframe?.contentDocument,button=doc?.getElementById('take'),screen=doc?.getElementById('screen');if(!button||!screen)return null;const r=button.getBoundingClientRect(),f=iframe.getBoundingClientRect();return {state:doc.getElementById('state').textContent,controller:doc.getElementById('owner').textContent,buttonBottom:f.y+r.bottom,viewportHeight:innerHeight,viewportWidth:innerWidth,frameWidth:screen.width,frameHeight:screen.height,host:document.getElementById('status').textContent};})()`).catch(()=>null);
  if(layout?.state==='Connected'&&layout.frameWidth>300)break;await delay(100);
 }
 assert.equal(layout?.state,'Connected');assert(layout.buttonBottom<=layout.viewportHeight,'Inline control bar must remain visible at the default desktop viewport');assert.equal(layout.controller,'Agent has control');
 const image=await manager.capture({sessionId:s.id},owner);await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'panel-final.jpg'),image.bytes);
 const ui=await fs.readFile(new URL('../connection/public/browser/app.html',import.meta.url));const result={at:new Date().toISOString(),kind:'actual-owned-Chromium-MCP-Apps-acceptance-host',realChatHost:false,physicalHuman:false,uiSha256:createHash('sha256').update(ui).digest('hex'),layout,screenshot:'panel-final.jpg',noImageEditing:true};await fs.writeFile(path.join(output,'panel-layout-acceptance.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await manager.shutdown();await fs.rm(root,{recursive:true,force:true});}
