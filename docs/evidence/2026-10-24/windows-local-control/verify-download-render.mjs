import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {BrowserSessions} from '../../../../agent/src/browser/sessions.mjs';
const origin=process.argv[2];assert.equal(new URL(origin).origin,origin);assert(origin.startsWith('https://personal-commands-connection-'));
const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-download-render-')),manager=new BrowserSessions({stateDir:state,headless:true}),owner={ownerClientId:'owned-download-render-check',actorKind:'ai'};
const report={origin,at:new Date().toISOString(),checks:[],cleanup:{}};let binding,session;
try{
 const opened=await manager.open({profileId:'owned-download',operationId:randomUUID(),url:origin+'/download/windows/',width:1280,height:1000},owner);binding={sessionId:opened.sessionId};session=manager.session(binding,owner);
 for(let i=0;i<150;i++){if(await manager.evaluate(session,'document.body.innerText.includes("Enable Full Control")'))break;await delay(100);}
 for(const [width,height] of [[1280,1000],[390,844]]){
  if(width!==1280){const observed=await manager.observe(binding,owner);await manager.act({...binding,observationId:observed.observationId,operationId:randomUUID(),action:{kind:'resize',width,height}},owner);}
  const observed=await manager.evaluate(session,'({text:document.body.innerText,overflow:document.documentElement.scrollWidth>innerWidth,download:document.querySelector("a[download]").getAttribute("href")})');
  assert.equal(observed.overflow,false);assert.match(observed.text,/Enable Full Control/);assert.match(observed.text,/leave the connection-file field blank/);assert.equal(observed.download,'/setup/PersonalCommands-Setup-0622e00860d5-x64.exe');
  const frame=await manager.capture(binding,owner),file='staged-download-'+width+'.jpg';await fs.writeFile(new URL(file,import.meta.url),frame.bytes);report.checks.push({width,height,download:observed.download,noOverflow:true,screenshot:file,sha256:createHash('sha256').update(frame.bytes).digest('hex')});
 }
}catch(error){report.failure={code:error.code??null,message:error.message};process.exitCode=1;}
finally{await manager.shutdown();report.cleanup.browserClosed=true;assert(path.basename(state).startsWith('pc-download-render-'));await fs.rm(state,{recursive:true,force:true});report.cleanup.ownedProfileRemoved=!(await fs.stat(state).then(()=>true,()=>false));await fs.writeFile(new URL('staged-download-render.json',import.meta.url),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
