import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {spawn} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

test('native installer reader survives concurrent receipt replacement without a false handoff failure',{skip:process.platform!=='win32',timeout:45000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-installer-status-'));
 const script=fileURLToPath(new URL('./fixtures/windows-installer-status.ps1',import.meta.url));
 const source=process.env.PC_INSTALLER_STATUS_FIXTURE_SOURCE??fileURLToPath(new URL('../native/windows/installer-handoff.ps1',import.meta.url));
 const children=[];
 const start=mode=>{const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Source',source,'-OutputRoot',root,'-Mode',mode],{windowsHide:true,stdio:['ignore','pipe','pipe']});const result={child,output:'',stderr:'',done:false};child.stdout.on('data',b=>result.output+=b);child.stderr.on('data',b=>result.stderr+=b);result.exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>{result.done=true;resolve(code);});});children.push(result);return result;};
 t.after(async()=>{for(const result of children)if(!result.done)result.child.kill();await Promise.allSettled(children.map(r=>r.exit));await fs.rm(root,{recursive:true,force:true});});
 const writer=start('Write');
 for(let i=0;i<400&&!await fs.stat(path.join(root,'ready')).catch(()=>null)&&!writer.done;i++)await delay(10);
 const reader=start('Read');
 assert.equal(await reader.exit,0,reader.stderr);assert.equal(await writer.exit,0,writer.stderr);
 const observed=JSON.parse(reader.output.trim());t.diagnostic(JSON.stringify(observed));
 assert(observed.reads>20,'reader did not overlap writer');assert.equal(observed.runningObserved,true);assert.equal(observed.finalPhase,'exited');
 assert.deepEqual(JSON.parse(writer.output.trim()),{updates:1000,done:true});
});
