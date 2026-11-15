import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {ProcessManager} from '../src/process-manager.mjs';
import {createTerminalTools} from '../src/tools/terminal.mjs';
import {tempConfig} from './helpers.mjs';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(manager,id,needle){
 for(let i=0;i<150;i++){
  const result=manager.read(id);
  if(result.rendered.includes(needle))return result;
  if(result.status!=='running')throw Error('Terminal exited before '+needle+': '+result.rendered);
  await wait(20);
 }
 throw Error('Terminal never produced '+needle);
}
async function fixture(t,overrides={}){
 const config=await tempConfig(overrides),manager=new ProcessManager(config);
 t.after(async()=>{
  manager.stopAll('SIGKILL');
  await Promise.all([...manager.sessions.values()].map(s=>s.done));
  await fs.rm(config.__root,{recursive:true,force:true});
 });
 return {config,manager,terminal:createTerminalTools(config,manager)};
}

test('Mac PTY supplies a real raw-mode TTY and accepts an owned answer',{skip:process.platform!=='darwin',timeout:15000},async t=>{
 const {config,manager,terminal}=await fixture(t);
 const script=path.join(config.__root,'prompt.mjs');
 await fs.writeFile(script,[
  "if(!process.stdin.isTTY||!process.stdout.isTTY)process.exit(10);",
  "process.stdin.setRawMode(true);process.stdin.resume();console.log('PTY_READY');",
  "process.stdin.once('data',bytes=>{console.log('ANSWER='+bytes.toString());process.exit(0)});"
 ].join('\n'));
 const session=await terminal.start({cwd:config.__root,inputTransport:'pty'});
 assert.equal(session.inputTransport,'pty');
 assert.equal(session.stdin.transport,'pty');
 assert.equal(session.activity.transport,'pty');
 terminal.input({sessionId:session.sessionId,text:"'"+process.execPath+"' '"+script+"'"});
 await until(manager,session.sessionId,'PTY_READY');
 terminal.input({sessionId:session.sessionId,text:'y',appendNewline:false});
 await until(manager,session.sessionId,'ANSWER=y');
 terminal.input({sessionId:session.sessionId,text:'exit'});
 await manager.waitForExit(session.sessionId);
 const result=manager.read(session.sessionId);
 assert.equal(result.exitCode,0);
 assert.equal(result.outputComplete,true);
 assert.match(result.rendered,/ANSWER=y/);
});

test('Mac PTY termination stops its child process group',{skip:process.platform!=='darwin',timeout:15000},async t=>{
 const {config,manager,terminal}=await fixture(t);
 const pidFile=path.join(config.__root,'child.pid'),script=path.join(config.__root,'loop.mjs');
 await fs.writeFile(script,"import fs from 'node:fs';fs.writeFileSync("+JSON.stringify(pidFile)+",String(process.pid));console.log('CHILD_STARTED');setInterval(()=>{},1000);");
 const session=await terminal.start({cwd:config.__root,inputTransport:'pty'});
 terminal.input({sessionId:session.sessionId,text:"'"+process.execPath+"' '"+script+"'"});
 await until(manager,session.sessionId,'CHILD_STARTED');
 const childPid=Number(await fs.readFile(pidFile,'utf8'));
 assert.ok(Number.isSafeInteger(childPid)&&childPid>0);
 manager.terminate(session.sessionId,'SIGKILL');
 await manager.waitForExit(session.sessionId);
 let gone=false;
 for(let i=0;i<50;i++){
  try{process.kill(childPid,0);}catch(error){if(error.code==='ESRCH'){gone=true;break;}throw error;}
  await wait(20);
 }
 const state=gone?'gone':execFileSync('/bin/ps',['-o','pid=,ppid=,pgid=,stat=,command=','-p',String(childPid)],{encoding:'utf8'}).trim();
 assert.equal(gone,true,'managed PTY child must not survive Stop-style SIGKILL: '+state);
});

test('Windows PTY request fails before any process launch',async t=>{
 const {config,terminal}=await fixture(t,{platform:'win32'});
 await assert.rejects(terminal.start({cwd:config.__root,inputTransport:'pty'}),{code:'TERMINAL_PTY_UNAVAILABLE'});
});
