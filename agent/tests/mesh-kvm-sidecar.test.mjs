import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {PrivacyState} from '../src/privacy-state.mjs';
import {createMeshRecoveryLoopback,meshRecoveryProof} from '../src/devices/mesh-recovery-loopback.mjs';
import {createMeshKvmSidecar,meshKvmCredentialSeal} from '../src/devices/mesh-kvm-sidecar.mjs';
import {startOptionalMeshListener} from '../src/devices/optional-mesh-listener.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049',principal='a'.repeat(64);
const token=()=>randomBytes(32).toString('base64url');
const signed=(credential,tool,args={},overrides={})=>{
 const value={version:1,requestId:randomUUID(),deviceId,principal,tool,args,...overrides};
 return {...value,proof:meshRecoveryProof(credential,value)};
};
function call(port,request,{abort=false}={}){
 return new Promise((resolve,reject)=>{
  let text='';const socket=net.connect(port,'127.0.0.1');
  socket.on('connect',()=>{socket.write(JSON.stringify(request)+'\n');if(abort){socket.destroy();resolve(null);}});
  socket.on('data',part=>text+=part.toString());socket.on('error',reject);
  socket.on('end',()=>{if(!abort)try{resolve(JSON.parse(text.trim()));}catch(error){reject(error);}});
 });
}

async function fixture(){
 const config=await tempConfig({mode:'full',enableScreenCapture:true,enableUiAutomation:true}),connectionDir=config.__root;
 config.meshKvmCaptureDir=path.join(config.__root,'mesh-kvm-captures');
 const full=path.join(config.stateDir,'full-control.json');
 const select=async mode=>fs.writeFile(full,JSON.stringify({version:1,mode,noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
 await select('full');
 await fs.writeFile(path.join(connectionDir,'mesh-recovery.dpapi'),'sealed-test-credential',{mode:0o600});
 const seal=await meshKvmCredentialSeal(connectionDir),credential=token(),png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(128,42)]);
 const privacy=new PrivacyState(config).init(),calls=[];
 const registry=new Map(['screen.capture','ui.frontmost','ui.snapshot','ui.focus_app','ui.click_element','ui.focus_element','ui.set_text','ui.type','ui.key','ui.click_coordinates','ui.scroll','filesystem.read','shell.exec','system.admin.exec'].map(tool=>[tool,{meta:{sideEffect:!['ui.frontmost','ui.snapshot','filesystem.read'].includes(tool)},inputSchema:{properties:{operationId:{type:'string'}}}}]));
 const runtime={agent:{registry,privacy,closed:false},call:async(tool,args)=>{
  calls.push([tool,args]);
  if(tool==='screen.capture'){
   await fs.writeFile(args.path,png);return {path:args.path,mimeType:'image/png',bytes:png.length,sha256:createHash('sha256').update(png).digest('hex'),inlineAvailable:false};
  }
  if(tool==='filesystem.read'){
   const buffer=await fs.readFile(args.path);return {path:args.path,encoding:'base64',size:buffer.length,sourceSha256:createHash('sha256').update(buffer).digest('hex'),
    byteOffset:args.byteOffset,bytesReturned:buffer.length-args.byteOffset,nextByteOffset:null,truncated:false,data:buffer.subarray(args.byteOffset).toString('base64')};
  }
  if(tool==='ui.click_element')return {acted:true};
  return {app:'fixture.exe',elements:[]};
 }};
 const sidecar=createMeshKvmSidecar({runtime,config,connectionDir,deviceId,port:0,readCredential:async()=>({credential,seal}),retryMs:60000});
 await sidecar.start();
 return {config,connectionDir,credential,seal,png,calls,sidecar,select,runtime,
  async close(){await sidecar.close();privacy.close();await fs.rm(config.__root,{recursive:true,force:true});}};
}

test('Mesh sidecar accepts exact signed screen/UI calls and only digest-bound capture pages',async()=>{
 const f=await fixture();try{
  const port=f.sidecar.status().port;
  assert.equal((await call(port,signed(f.credential,'ui.snapshot',{}))).effectOutcome,'completed');
  const capture=await call(port,signed(f.credential,'screen.capture',{returnBase64:false}));
  assert.ok(capture.result,JSON.stringify(capture));
  assert.equal(capture.result.sha256,createHash('sha256').update(f.png).digest('hex'));
  assert.equal(path.dirname(capture.result.path),f.config.meshKvmCaptureDir);
  const page={path:capture.result.path,encoding:'base64',byteOffset:0,byteLength:65536,expectedSha256:createHash('sha256').update(f.png).digest('hex')};
  assert.equal((await call(port,signed(f.credential,'filesystem.read',page))).effectOutcome,'completed');
  assert.equal((await call(port,signed(f.credential,'filesystem.read',{...page,path:path.join(f.config.__root,'other.txt')}))).error.code,'MESH_KVM_TOOL_DENIED');
  const personal=path.join(f.config.__root,'personal.txt');await fs.writeFile(personal,'keep');
  assert.equal((await call(port,signed(f.credential,'screen.capture',{path:personal,returnBase64:false}))).error.code,'MESH_KVM_CAPTURE_PATH_REQUIRED');
  assert.equal(await fs.readFile(personal,'utf8'),'keep');
  const denied=await call(port,signed(f.credential,'shell.exec',{command:'echo no'}));
  assert.equal(denied.error.code,'MESH_KVM_TOOL_DENIED');assert.equal(denied.effectOutcome,'not_started');
  assert.equal((await call(port,signed(f.credential,'system.admin.exec',{}))).error.code,'MESH_KVM_TOOL_DENIED');
  assert.equal((await call(port,signed(f.credential,'ui.snapshot',{}, {deviceId:randomUUID()}))).error.code,'MESH_RECOVERY_REQUEST_INVALID');
  assert.equal(f.calls.filter(x=>x[0]==='shell.exec'||x[0]==='system.admin.exec').length,0);
 }finally{await f.close();}
});

test('Full, Private, Stop, Disconnect and credential seal are checked on every frame/input',async()=>{
 const f=await fixture();try{
  const port=f.sidecar.status().port,probe=()=>call(port,signed(f.credential,'ui.snapshot',{}));
  await f.select('restricted');assert.equal((await probe()).error.code,'MESH_FULL_CONTROL_REQUIRED');
  await f.select('full');await fs.writeFile(path.join(f.config.stateDir,'PRIVATE_HUMAN'),'private');
  assert.equal((await probe()).error.code,'PRIVATE_HUMAN_ACTIVE');
  await fs.rm(path.join(f.config.stateDir,'PRIVATE_HUMAN'));
  await fs.writeFile(f.config.killSwitchFile,'stop');assert.equal((await probe()).error.code,'KILL_SWITCH_ACTIVE');
  await fs.rm(f.config.killSwitchFile);
  await fs.writeFile(path.join(f.connectionDir,'CONNECTION_PAUSED'),'paused');
  assert.equal((await probe()).error.code,'MESH_KVM_DISCONNECTED');
  await fs.rm(path.join(f.connectionDir,'CONNECTION_PAUSED'));
  await fs.writeFile(path.join(f.connectionDir,'mesh-recovery.dpapi'),'changed-seal');
  assert.equal((await probe()).error.code,'MESH_KVM_CREDENTIAL_CHANGED');
  assert.equal(f.calls.length,0);
 }finally{await f.close();}
});

test('durable request tombstone prevents repeating a UI input after a lost reply and restart',async()=>{
 const f=await fixture();try{
  const request=signed(f.credential,'ui.click_element',{expectedApp:'fixture.exe',name:'Okay',operationId:'sidecar-ui-0001'});
  const port=f.sidecar.status().port;await call(port,request,{abort:true});
  for(let i=0;i<100&&f.calls.length===0;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(f.calls.length,1);
  assert.match((await call(port,request)).error.code,/MESH_RECOVERY_(OUTCOME_UNKNOWN|RESULT_ALREADY_RECORDED)/);
  await f.sidecar.close();
  const replacement=createMeshKvmSidecar({runtime:f.runtime,config:f.config,connectionDir:f.connectionDir,deviceId,port,
   readCredential:async()=>({credential:f.credential,seal:f.seal}),retryMs:60000});
  await replacement.start();
  try{assert.match((await call(port,request)).error.code,/MESH_RECOVERY_(OUTCOME_UNKNOWN|RESULT_ALREADY_RECORDED)/);assert.equal(f.calls.length,1);}
  finally{await replacement.close();}
 }finally{await f.close();}
});

test('sidecar takes existing Mesh loopback port after a worker process stops',async()=>{
 const f=await fixture();let worker;
 try{
  const port=f.sidecar.status().port;await f.sidecar.close();
  worker=createMeshRecoveryLoopback({runtime:f.runtime,deviceId,credential:f.credential,stateDir:f.connectionDir,port});await worker.start();
  const replacement=createMeshKvmSidecar({runtime:f.runtime,config:f.config,connectionDir:f.connectionDir,deviceId,port,
   readCredential:async()=>({credential:f.credential,seal:f.seal}),retryMs:60000});
  try{
   await replacement.start();assert.equal(replacement.status().code,'WAITING_FOR_WORKER_PORT');
   assert.equal((await call(port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
   await worker.close();worker=null;
   await replacement.refresh();assert.equal(replacement.status().code,'LISTENING');
   assert.equal((await call(port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
   const statuses=[];
   const optional=await startOptionalMeshListener({createListener:()=>createMeshRecoveryLoopback({runtime:f.runtime,deviceId,credential:f.credential,stateDir:f.connectionDir,port}),report:code=>{statuses.push(code);}});
   assert.equal(optional,null);assert.deepEqual(statuses,['EADDRINUSE']);
   assert.equal((await call(port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
  }finally{await replacement.close();}
 }finally{await worker?.close();await f.close();}
});

test('disconnect closes the sidecar listener and reconnect resumes without changing the worker',async()=>{
 const f=await fixture();try{
  const port=f.sidecar.status().port;
  await fs.writeFile(path.join(f.connectionDir,'CONNECTION_PAUSED'),'paused');await f.sidecar.refresh();
  assert.equal(f.sidecar.status().code,'DISCONNECTED');assert.equal(f.sidecar.status().listening,false);
  await assert.rejects(call(port,signed(f.credential,'ui.snapshot')),{code:'ECONNREFUSED'});
  await fs.rm(path.join(f.connectionDir,'CONNECTION_PAUSED'));await f.sidecar.refresh();
  assert.equal(f.sidecar.status().code,'LISTENING');
  assert.equal((await call(f.sidecar.status().port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
 }finally{await f.close();}
});

test('capture continuation map stays bounded to the eight most recent frames',async()=>{
 const f=await fixture();try{
  const port=f.sidecar.status().port,sha=createHash('sha256').update(f.png).digest('hex');
  const files=[];
  for(let i=0;i<10;i++){
   const capture=await call(port,signed(f.credential,'screen.capture',{returnBase64:false}));
   assert.equal(capture.effectOutcome,'completed',JSON.stringify(capture));files.push(capture.result.path);
  }
  const page=file=>({path:file,encoding:'base64',byteOffset:0,byteLength:65536,expectedSha256:sha});
  assert.equal((await call(port,signed(f.credential,'filesystem.read',page(files[0])))).error.code,'MESH_KVM_TOOL_DENIED');
  assert.equal((await call(port,signed(f.credential,'filesystem.read',page(files[9])))).effectOutcome,'completed');
 }finally{await f.close();}
});

test('privacy transition during capture suppresses the frame',async()=>{
 const f=await fixture();try{
  let entered,release;const seen=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  f.runtime.call=async()=>{entered();await gate;return {app:'fixture.exe',elements:[]};};
  const pending=call(f.sidecar.status().port,signed(f.credential,'ui.snapshot'));
  await seen;await fs.writeFile(path.join(f.config.stateDir,'PRIVATE_HUMAN'),'private');release();
  assert.equal((await pending).error.code,'PRIVATE_HUMAN_ACTIVE');
 }finally{await f.close();}
});

test('Full selection changing during input suppresses its result and terminal connection closes listener',async()=>{
 const f=await fixture();try{
  let entered,release;const seen=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  f.runtime.call=async()=>{entered();await gate;return {acted:true};};
  const pending=call(f.sidecar.status().port,signed(f.credential,'ui.click_element',{expectedApp:'fixture.exe',name:'Okay'}));
  await seen;await f.select('restricted');release();
  assert.equal((await pending).error.code,'MESH_FULL_CONTROL_REQUIRED');
  await fs.writeFile(path.join(f.connectionDir,'connection-status.json'),JSON.stringify({status:'replaced'}));
  await f.sidecar.refresh();assert.equal(f.sidecar.status().code,'CONNECTION_TERMINAL');assert.equal(f.sidecar.status().listening,false);
 }finally{await f.close();}
});

test('Windows companion includes the independent sidecar launcher and first-install scripts',async()=>{
 const source=await fs.readFile(new URL('../src/companion/package.mjs',import.meta.url),'utf8');
 for(const name of ['launch-mesh-kvm-sidecar.ps1','start-mesh-kvm-sidecar.mjs',
  'verify-mesh-kvm-release.mjs','install-windows-mesh-kvm-sidecar.ps1',
  'uninstall-windows-mesh-kvm-sidecar.ps1'])assert.ok(source.includes(`'${name}'`),name);
 const overlay=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8');
 assert.ok(overlay.includes("'native\\windows\\launch-mesh-kvm-sidecar.ps1'"));
 assert.ok(overlay.includes('New-PcMeshKvmTaskXml'));
});

test('sidecar install and update accept only the initial owned root or versioned releases',async()=>{
 for(const name of ['install-windows-mesh-kvm-sidecar.ps1','uninstall-windows-mesh-kvm-sidecar.ps1',
  'install-windows-runtime-overlay.ps1']){
  const source=await fs.readFile(new URL(`../scripts/${name}`,import.meta.url),'utf8');
  assert.ok(source.includes('PersonalCommands\\agent'),name);
  assert.ok(source.includes('PersonalCommands\\releases'),name);
 }
});
