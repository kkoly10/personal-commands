import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {readRuntimeProvenance,writeRuntimeProvenance} from '../src/installation/runtime-provenance.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig,directoryAlias} from './helpers.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const sourceCommit='a'.repeat(40);
async function fixture(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-provenance-')));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 for(const dir of ['src','scripts','protocol','native/windows','bin/windows'])await fs.mkdir(path.join(root,dir),{recursive:true});
 for(const [name,body]of Object.entries({'src/runtime.mjs':'export const intact=true;','scripts/start.mjs':'// owned fixture','protocol/tools.json':'[]','package.json':'{}','package-lock.json':'{}','native/windows/provider.cs':'// fixture','bin/windows/DesktopAgent.exe':'owned fixture, not executable','bin/windows/ProcessHost.exe':'owned process fixture'}))await fs.writeFile(path.join(root,name),body);
 return root;
}
test('actual provenance CLI preserves rebuilt/preserved composition and rejects split or unknown flags before writing',async t=>{
 const script=fileURLToPath(new URL('../scripts/write-runtime-provenance.mjs',import.meta.url));
 for(const rebuilt of [false,true]){const root=await fixture(t),r=spawnSync(process.execPath,[script,root,sourceCommit,'owned previous',...(rebuilt?['--rebuilt-native']:[])],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).composition,rebuilt?'source-overlay-with-rebuilt-native':'source-overlay-with-preserved-native');}
 for(const flags of [['-','-','r','e','b','u','i','l','t'],['--unknown'],['--rebuilt-native','--rebuilt-native']]){const root=await fixture(t),r=spawnSync(process.execPath,[script,root,sourceCommit,'owned previous',...flags],{encoding:'utf8'});assert.equal(r.status,1);assert.match(r.stderr,/RUNTIME_PROVENANCE_ARGUMENTS_INVALID/);await assert.rejects(fs.stat(path.join(root,'RUNTIME-OVERLAY.json')),{code:'ENOENT'});}
});
test('unrecorded and legacy composed runtimes are never falsely called verified releases',async t=>{
 const root=await fixture(t);assert.equal((await readRuntimeProvenance(root)).state,'unrecorded');
 const meta={schemaVersion:1,sourceCommit,nativeBase:'C:\\Previous\\agent',nativeSha256:{'DesktopAgent.exe':sha('owned fixture, not executable'),'ProcessHost.exe':sha('owned process fixture')},nativePreserved:true};
 await fs.writeFile(path.join(root,'RUNTIME-OVERLAY.json'),'\uFEFF'+JSON.stringify(meta));
 const r=await readRuntimeProvenance(root);assert.equal(r.state,'legacy_metadata');assert.equal(r.sourceCommit,sourceCommit);assert.equal(r.sourceVerified,false);assert.equal(r.nativeVerified,true);assert.equal(r.publisherAuthenticated,false);
});
test('recorded composition checks the actual source and native bytes, including added/deleted files',async t=>{
 const root=await fixture(t);await writeRuntimeProvenance(root,{sourceCommit,nativeBase:'previous'});
 const first=await readRuntimeProvenance(root);assert.equal(first.state,'verified');assert.equal(first.sourceVerified,true);assert.equal(first.nativeVerified,true);assert.equal(first.immutableRelease,false);
 for(const [name,body]of [['src/runtime.mjs','changed'],['src/new.mjs','unexpected'],['bin/windows/DesktopAgent.exe','changed native']]){
  const file=path.join(root,name),old=await fs.readFile(file).catch(()=>null);await fs.writeFile(file,body);
  assert.equal((await readRuntimeProvenance(root)).state,'invalid',name);
  if(old)await fs.writeFile(file,old);else await fs.unlink(file);
 }
 await fs.unlink(path.join(root,'scripts/start.mjs'));assert.equal((await readRuntimeProvenance(root)).state,'invalid');
});
test('metadata wrong types, missing bindings, duplicates, symlinks and contradictory hashes remain abnormal',async t=>{
 const root=await fixture(t);await writeRuntimeProvenance(root,{sourceCommit,nativeBase:'previous'});
 const file=path.join(root,'RUNTIME-OVERLAY.json'),raw=await fs.readFile(file),meta=JSON.parse(raw);
 const mutations=[m=>{m.schemaVersion='2';},m=>{delete m.sourceCommit;},m=>{m.sourceFiles[0].sha256='b'.repeat(64);},m=>{m.sourceFiles.push({...m.sourceFiles[0]});},m=>{m.sourceFiles[0].path='../escape';},m=>{m.sourceFiles=[];},m=>{m.nativeFiles=[];}];
 for(const mutate of mutations){const m=structuredClone(meta);mutate(m);await fs.writeFile(file,JSON.stringify(m));assert.equal((await readRuntimeProvenance(root)).state,'invalid');}
 await fs.writeFile(file,raw);
 if(process.platform==='win32'){
  const outside=path.join(root,'outside');await fs.mkdir(outside);await fs.writeFile(path.join(outside,'linked.mjs'),'fixture');
  await directoryAlias(outside,path.join(root,'src/linked'));
 }else{
  await fs.rename(path.join(root,'src/runtime.mjs'),path.join(root,'outside.mjs'));await fs.symlink('../outside.mjs',path.join(root,'src/runtime.mjs'));
 }
 assert.equal((await readRuntimeProvenance(root)).state,'invalid');
});
test('a provenance record cannot replace a concurrent record or alter any consent state',async t=>{
 const root=await fixture(t);const consent=path.join(root,'LOCAL-CONTROL.json');await fs.writeFile(consent,'owned selection');
 await writeRuntimeProvenance(root,{sourceCommit,nativeBase:'previous'});
 await assert.rejects(writeRuntimeProvenance(root,{sourceCommit:'b'.repeat(40),nativeBase:'other'}),{code:'EEXIST'});
 assert.equal(await fs.readFile(consent,'utf8'),'owned selection');
});
test('rebuilt native composition is distinguished and verifies actual source and executable bytes',async t=>{
 const root=await fixture(t);const written=await writeRuntimeProvenance(root,{sourceCommit,nativeBase:'previous',nativeRebuilt:true});
 assert.equal(written.state,'verified');assert.equal(written.composition,'source-overlay-with-rebuilt-native');assert.equal(written.publisherAuthenticated,false);
 await fs.writeFile(path.join(root,'bin/windows/DesktopAgent.exe'),'unqualified replacement');assert.equal((await readRuntimeProvenance(root)).state,'invalid');
});
test('actual runtime health rereads drift and preserves existing Full mode and emergency-stop selection',async t=>{
 const root=await fixture(t);await writeRuntimeProvenance(root,{sourceCommit,nativeBase:'previous'});
 const config=await tempConfig({mode:'full',runtimeProvenanceRoot:root,controlBasis:'owner_selected_windows_install'});
 const runtime=await new AgentRuntime(config).init();
 try{
  const good=await runtime.call('system.health',{});assert.equal(good.runtimeProvenance.state,'verified');assert.equal(good.mode,'full');assert.equal(good.killSwitchActive,false);assert.equal(good.release,null);
  await fs.writeFile(path.join(root,'src/runtime.mjs'),'drift after startup');
  const drift=await runtime.call('system.health',{});assert.equal(drift.runtimeProvenance.state,'invalid');assert.equal(drift.mode,'full');assert.equal(drift.killSwitchActive,false);
 }finally{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});}
});
