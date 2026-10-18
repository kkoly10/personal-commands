import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

test('shared core really writes, reads, edits, and runs Node on the executing OS',async()=>{
 const c=await tempConfig({platform:process.platform});const r=await new AgentRuntime(c).init();
 try{const p=path.join(c.__root,'portable.txt');await r.call('filesystem.write',{path:p,content:'old',operationId:'portable-smoke-write'});await r.call('filesystem.replace_exact',{path:p,oldText:'old',newText:'new',expectedOccurrences:1,operationId:'portable-smoke-edit'});
 assert.equal((await r.call('filesystem.read',{path:p})).content.trim(),'new');
 const command=await r.call('process.exec',{executable:process.execPath,args:['-e','console.log("portable-node-ok")'],cwd:c.__root});assert.equal(command.exitCode,0);assert.match(command.rendered,/portable-node-ok/);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('an independent Node process cannot take the same device authority',async()=>{
 const c=await tempConfig({platform:process.platform});const r=await new AgentRuntime(c).init();
 try{const url=new URL('../src/device-authority.mjs',import.meta.url).href;const code='import {DeviceAuthority} from '+JSON.stringify(url)+';const a=new DeviceAuthority('+JSON.stringify({stateDir:c.stateDir})+');try{await a.acquire();console.log("unexpected");await a.release();process.exitCode=1;}catch(e){console.log(e.code);process.exitCode=e.code==="DEVICE_AUTHORITY_BUSY"?0:2;}';
 const result=await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});let out='';child.stdout.on('data',x=>out+=x);child.once('error',reject);child.once('close',exit=>resolve({exit,out}));});
 assert.equal(result.exit,0);assert.match(result.out,/DEVICE_AUTHORITY_BUSY/);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('native shell provider smoke uses the executing OS rather than a hardcoded Mac shell',async()=>{
 const c=await tempConfig({platform:process.platform,mode:'full',enableHostShell:true});const r=await new AgentRuntime(c).init();
 try{const command=process.platform==='win32'?'Write-Output "platform-shell-ok"':'printf platform-shell-ok';
 const result=await r.call('shell.exec',{command,cwd:c.__root});assert.equal(result.exitCode,0);assert.match(result.rendered,/platform-shell-ok/);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
