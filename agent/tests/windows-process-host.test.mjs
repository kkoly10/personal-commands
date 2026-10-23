import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';import fs from 'node:fs/promises';import {tempConfig} from './helpers.mjs';import {ProcessManager} from '../src/process-manager.mjs';
import {createTerminalTools} from '../src/tools/terminal.mjs';
test('Windows command ownership retains descendants and cancellation spares unrelated work',{skip:process.platform!=='win32'},async()=>{
 const config=await tempConfig(),manager=new ProcessManager(config),unrelated=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});let descendant;
 try{
  const code="const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',detached:true,windowsHide:true});console.log('child='+c.pid);c.unref();";
  const session=manager.start({executable:process.execPath,args:['-e',code],cwd:config.__root});
  for(let i=0;i<80;i++){const r=manager.read(session.sessionId);const match=r.rendered.match(/child=(\d+)/);if(match){descendant=Number(match[1]);break;}await delay(50);}assert(descendant,'child launched');await delay(150);
  assert.equal(manager.read(session.sessionId).status,'running','a detached descendant still owns the session');assert.doesNotThrow(()=>process.kill(descendant,0));
  assert.equal(manager.terminate(session.sessionId,'SIGKILL').accepted,true);await manager.waitForExit(session.sessionId);
  for(let i=0;i<40;i++){try{process.kill(descendant,0);await delay(50);}catch{break;}}assert.throws(()=>process.kill(descendant,0));assert.doesNotThrow(()=>process.kill(unrelated.pid,0));
  const values=['space value','quote"value','ending\\','café 🧪'];const result=await manager.exec({executable:process.execPath,args:['-e','console.log(JSON.stringify(process.argv.slice(1)))',...values],cwd:config.__root,timeoutMs:5000});assert.equal(result.exitCode,0);assert.deepEqual(JSON.parse(result.lines.find(l=>l.kind==='stdout').text),values);
 }finally{manager.stopAll('SIGKILL');unrelated.kill();await Promise.all([...manager.sessions.values()].map(s=>s.done));await fs.rm(config.__root,{recursive:true,force:true});}
});
test('Windows terminal executes long Unicode scripts and accepts interactive input',{skip:process.platform!=='win32'},async()=>{
 const config=await tempConfig(),manager=new ProcessManager(config),terminal=createTerminalTools(config,manager);
 try{const command='# '+'.'.repeat(40000)+"\nWrite-Output 'café 🧪'";const r=await terminal.exec({command,cwd:config.__root,timeoutMs:5000});assert.equal(r.exitCode,0);assert(r.rendered.includes('café 🧪'));
 const session=await terminal.start({cwd:config.__root});await terminal.input({sessionId:session.sessionId,text:"Write-Output 'interactive-test café 🧪'"});let output='';for(let i=0;i<60;i++){output=manager.read(session.sessionId).rendered;if(output.includes('interactive-test café 🧪'))break;await delay(50);}assert(output.includes('interactive-test café 🧪'),output);await terminal.terminate({sessionId:session.sessionId,signal:'SIGKILL'});await manager.waitForExit(session.sessionId);
 }finally{manager.stopAll('SIGKILL');await Promise.all([...manager.sessions.values()].map(s=>s.done));await fs.rm(config.__root,{recursive:true,force:true});}
});
