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
