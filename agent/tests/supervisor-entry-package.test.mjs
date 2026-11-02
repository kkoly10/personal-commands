import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';

test('the packaged supervisor uses its platform entry and strips private binding arguments from the application command line',{skip:!['darwin','win32'].includes(process.platform),timeout:10000},async t=>{
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-supervisor-entry-package-'));
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-supervisor-entry-package-'));await fs.rm(root,{recursive:true,force:true});});
 const directory=path.join(root,'src/companion');await fs.mkdir(directory,{recursive:true});
 await fs.copyFile(new URL('../src/companion/supervisor-entry.mjs',import.meta.url),path.join(directory,'supervisor-entry.mjs'));
 const nonce='a'.repeat(64),source='b'.repeat(40),digest='c'.repeat(64),deviceId=randomUUID(),tree='d'.repeat(64);
 // This route-only fixture substitutes only the surrounding application. The
 // separate actual Mac companion test exercises the real CLI/runtime and TLS.
 await fs.writeFile(path.join(directory,'supervisor-handoff.mjs'),"export function initializeSupervisorChild(c){if(c.nonce!=='"+nonce+"'||c.sourceCommit!=='"+source+"'||c.deviceId!=='"+deviceId+"')throw Error('binding lost');}export function watchSupervisorParent(){}\n");
 const mac=process.platform==='darwin',entry=path.join(root,mac?'cli/personal-commands.mjs':'scripts/cloud-device.mjs');await fs.mkdir(path.dirname(entry),{recursive:true});
 await fs.writeFile(entry,"if(process.argv[2]!=="+JSON.stringify(mac?'remote':'run')+"||process.argv.length!==3)throw Error('private supervisor arguments reached application');process.send({route:"+JSON.stringify(mac?'packaged-cli':'windows-service')+",args:process.argv.slice(2)});process.disconnect();\n");
 const child=fork(path.join(directory,'supervisor-entry.mjs'),['cloud',nonce,source,digest,deviceId,tree],{stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});
 let stderr='';child.stderr.on('data',data=>stderr+=data);t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
 const message=new Promise((resolve,reject)=>{child.once('message',resolve);child.once('exit',()=>reject(Error('Packaged entry exited before its application route: '+stderr)));}),outcome=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 assert.deepEqual(await message,{route:mac?'packaged-cli':'windows-service',args:[mac?'remote':'run']});assert.deepEqual(await outcome,{code:0,signal:null},stderr);
 if(mac)await assert.rejects(fs.stat(path.join(root,'scripts')),{code:'ENOENT'});
});
