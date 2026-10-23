import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

test('Windows launcher stop closes only its owned worker and descendant', {skip:process.platform!=='win32',timeout:45000},async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-job-test-')),fixture=path.join(dir,'fixture.mjs'),receipt=path.join(dir,'pids.json');
 await fs.writeFile(fixture,`import fs from 'node:fs';import {spawn} from 'node:child_process';const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify([process.pid,child.pid]));setInterval(()=>{},1000);`);
 const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',path.join(dir,'state')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 let stderr='',pids=[];launcher.stderr.on('data',d=>{stderr+=d;});
 const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
 try{
  for(let i=0;i<250;i++){try{pids=JSON.parse(await fs.readFile(receipt,'utf8'));break;}catch{await delay(100);}}
  assert.equal(pids.length,2,'fixture did not start: '+stderr);assert(pids.every(alive));
  launcher.kill('SIGTERM');
  for(let i=0;i<30&&pids.some(alive);i++)await delay(100);
  assert(pids.every(pid=>!alive(pid)),'owned processes survived launcher stop');
 }finally{launcher.kill();for(const pid of pids)if(alive(pid))try{process.kill(pid);}catch{}await fs.rm(dir,{recursive:true,force:true});}
});

test('Windows supervisor stops retrying terminal worker exits even if telemetry is unavailable',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const code of [77,78]){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-job-')),state=path.join(dir,'state'),fixture=path.join(dir,'fixture.mjs');
  await fs.mkdir(path.join(state,'connection-status.json'),{recursive:true});
  await fs.writeFile(fixture,`process.exit(${code});`);
  const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',state],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='';launcher.stderr.on('data',d=>stderr+=d);const done=new Promise(resolve=>launcher.once('close',resolve));
  try{
   const exit=await Promise.race([done,delay(15000,undefined,{ref:false}).then(()=>{throw Error('terminal supervisor did not exit: '+stderr);})]);assert.equal(exit,0,stderr);
   const rows=(await fs.readFile(path.join(state,'supervisor-events.jsonl'),'utf8')).trim().split(/\r?\n/).map(JSON.parse);
   assert.equal(rows.filter(r=>r.event==='worker_started').length,1);assert(rows.some(r=>r.event==='worker_exited'&&r.exitCode===code));assert(rows.some(r=>r.event==='connection_requires_attention'));assert(!rows.some(r=>r.event==='retry_scheduled'));
  }finally{launcher.kill();if(launcher.exitCode===null)await done;await fs.rm(dir,{recursive:true,force:true});}
 }
});

test('Windows supervisor recovers ordinary clean and failed worker exits with fresh owned PIDs',{skip:process.platform!=='win32',timeout:45000},async()=>{
 for(const code of [0,1]){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-restart-job-')),state=path.join(dir,'state'),fixture=path.join(dir,'fixture.mjs'),receipt=path.join(dir,'runs.json');
  await fs.mkdir(state);await fs.writeFile(fixture,`import fs from 'node:fs';const file=${JSON.stringify(receipt)};let pids=[];try{pids=JSON.parse(fs.readFileSync(file));}catch{}pids.push(process.pid);fs.writeFileSync(file,JSON.stringify(pids));if(pids.length===1)process.exit(${code});setInterval(()=>{},1000);`);
  const launcher=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url)),'-NodePath',process.execPath,'-WorkerPath',fixture,'-StateDir',state],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stderr='',pids=[];launcher.stderr.on('data',d=>stderr+=d);const done=new Promise(resolve=>launcher.once('close',resolve));
  try{
   for(let i=0;i<150;i++){try{pids=JSON.parse(await fs.readFile(receipt,'utf8'));}catch{}if(pids.length===2)break;await delay(100);}
   assert.equal(pids.length,2,'no owned recovery: '+stderr);assert.notEqual(pids[0],pids[1]);
   const rows=(await fs.readFile(path.join(state,'supervisor-events.jsonl'),'utf8')).trim().split(/\r?\n/).map(JSON.parse);assert(rows.some(r=>r.event==='worker_exited'&&r.exitCode===code));assert(rows.some(r=>r.event==='retry_scheduled'));
  }finally{launcher.kill();await done;for(const pid of pids){for(let i=0;i<30;i++){try{process.kill(pid,0);await delay(100);}catch(e){if(e.code==='ESRCH')break;throw e;}}try{process.kill(pid,0);assert.fail('owned worker survived supervisor cleanup');}catch(e){if(e.code!=='ESRCH')throw e;}}await fs.rm(dir,{recursive:true,force:true});}
 }
});
