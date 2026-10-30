import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {createPublicKey} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {rig,effects,until} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/fixtures/account-update-fixture.mjs';
import {PrototypeUpdateSupervisor,prototypeChildCount} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/updates/prototype-supervisor.mjs';
import {sha256} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/updates/prototype-manifest.mjs';
if(process.argv[2]==='child'){
 const mode=process.argv[3],setup=await rig(null),{supervisor:s,root,channel}=setup;
 await s.submit('archived-op',{marker:'once'});
 for(let i=0;i<255;i++)s.journal.receipts['padding-'+i]={fingerprint:sha256('padding-'+i),status:'not_started'};
 await s.persist();
 const end=async()=>{await new Promise(resolve=>process.send({root,origin:channel.origin,key:channel.publicKey.export({format:'der',type:'spki'}).toString('base64'),workerPid:s.current.child.pid},resolve));process.exit(78);};
 if(mode==='before-root')s.options.hooks={beforePersist:async j=>{if(j.archivedReceipts>0)await end();}};
 else if(mode==='after-root')s.receiptArchive.committed=end;
 else {const committed=s.receiptArchive.committed.bind(s.receiptArchive);s.receiptArchive.committed=async()=>{await committed();await end();};}
 await s.submit('trigger',{marker:'trigger'});throw Error('CRASH_NOT_REACHED');
}else{
 for(const mode of ['before-root','after-root','after-gc']){
  const child=fork(fileURLToPath(import.meta.url),['child',mode],{execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});child.stdout.resume();let errors='';child.stderr.on('data',b=>{errors+=b;});
  let detail;child.on('message',m=>{detail=m;});const exitCode=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
  assert.equal(exitCode,78,errors);assert(detail);
  await until(()=>{try{process.kill(detail.workerPid,0);return false;}catch{return true;}},'owned worker natural exit');
  const disk=JSON.parse(await fs.readFile(path.join(detail.root,'coordinator.json'),'utf8'));
  let s;
  try{
   s=await new PrototypeUpdateSupervisor({root:detail.root,keys:new Map([['fixture-key',createPublicKey({key:Buffer.from(detail.key,'base64'),format:'der',type:'spki'})]]),origin:detail.origin,accountId:'fixture-account',deviceId:'fixture-device',capabilities:['commands','receipts','browser-media'],autoActivate:false}).init();
   const replay=await s.submit('archived-op',{marker:'once'});assert.equal(replay.replayed,true);
   await s.submit('trigger',{marker:'trigger'});
   assert.equal((await effects(detail.root)).filter(e=>e.operationId==='archived-op').length,1);
   assert.equal((await effects(detail.root)).filter(e=>e.operationId==='trigger').length,1);
   console.log(JSON.stringify({probe:'actual_archive_process_crash',mode,archivedOnDisk:disk.archivedReceipts,replay:true,effects:2}));
  }finally{await s?.close();assert(path.basename(detail.root).startsWith('pc-update-fixture-'));await fs.rm(detail.root,{recursive:true,force:true});}
 }
 console.log(JSON.stringify({cleanupChildren:prototypeChildCount()}));
}