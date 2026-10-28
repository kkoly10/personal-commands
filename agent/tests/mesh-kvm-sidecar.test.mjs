import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {PrivacyState} from '../src/privacy-state.mjs';
import {createMeshRecoveryLoopback,meshRecoveryProof} from '../src/devices/mesh-recovery-loopback.mjs';
import {createMeshKvmSidecar,meshKvmCredentialSeal,MESH_KVM_PORT} from '../src/devices/mesh-kvm-sidecar.mjs';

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

async function fixture(options={}){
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
 const sidecar=createMeshKvmSidecar({runtime,config,connectionDir,deviceId,port:0,readCredential:async()=>({credential,seal}),retryMs:60000,...options});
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

test('dedicated KVM listener coexists with the ordinary worker listener',async()=>{
 const f=await fixture();let worker;
 try{
  assert.equal(MESH_KVM_PORT,48791);
  const kvmPort=f.sidecar.status().port;
  worker=createMeshRecoveryLoopback({runtime:f.runtime,deviceId,credential:f.credential,stateDir:f.connectionDir,port:0});await worker.start();
  const workerPort=worker.address().port;
  const replacement=createMeshKvmSidecar({runtime:f.runtime,config:f.config,connectionDir:f.connectionDir,deviceId,port:0,
   readCredential:async()=>({credential:f.credential,seal:f.seal}),retryMs:60000});
  try{
   await replacement.start();assert.equal(replacement.status().code,'LISTENING');
   assert.notEqual(replacement.status().port,workerPort);
   assert.equal((await call(workerPort,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
   assert.equal((await call(replacement.status().port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
   assert.equal((await call(replacement.status().port,signed(f.credential,'shell.exec',{command:'echo no'}))).error.code,'MESH_KVM_TOOL_DENIED');
   await worker.close();worker=null;
   assert.equal((await call(replacement.status().port,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
   assert.equal((await call(kvmPort,signed(f.credential,'ui.snapshot'))).effectOutcome,'completed');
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

test('expired capture files are pruned while idle and orphans are removed on restart',async()=>{
 let clock=Date.now();const f=await fixture({now:()=>clock});
 try{
  const capture=await call(f.sidecar.status().port,signed(f.credential,'screen.capture',{returnBase64:false}));
  const file=capture.result.path;assert.ok((await fs.stat(file)).isFile());
  clock+=5*60*1000+1;await f.sidecar.refresh();
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  await f.sidecar.close();
  const orphan=path.join(f.config.meshKvmCaptureDir,`mesh-kvm-${randomUUID()}.png`);
  const unrelated=path.join(f.config.meshKvmCaptureDir,'keep.txt');
  await fs.writeFile(orphan,f.png);await fs.writeFile(unrelated,'keep');
  const next=createMeshKvmSidecar({runtime:f.runtime,config:f.config,connectionDir:f.connectionDir,deviceId,port:0,
   readCredential:async()=>({credential:f.credential,seal:f.seal}),now:()=>clock,retryMs:60000});
  try{await next.start();await assert.rejects(fs.stat(orphan),{code:'ENOENT'});assert.equal(await fs.readFile(unrelated,'utf8'),'keep');}
  finally{await next.close();}
 }finally{await f.close();}
});

test('failed capture deletion blocks more frames and retries without restarting',async()=>{
 let clock=Date.now(),blocked=true;
 const f=await fixture({now:()=>clock,removeCapture:async file=>{
  if(blocked)throw Object.assign(Error('locked'),{code:'EPERM'});
  await fs.rm(file,{force:true});
 }});
 try{
  const port=f.sidecar.status().port;
  const first=await call(port,signed(f.credential,'screen.capture',{returnBase64:false}));
  assert.equal(first.effectOutcome,'completed');
  const file=first.result.path;
  clock+=5*60*1000+1;await f.sidecar.refresh();
  assert.equal(f.sidecar.status().code,'CAPTURE_CLEANUP_PENDING');
  assert.ok((await fs.stat(file)).isFile());
  const page={path:file,encoding:'base64',byteOffset:0,byteLength:65536,expectedSha256:first.result.sha256};
  assert.equal((await call(port,signed(f.credential,'filesystem.read',page))).error.code,'MESH_KVM_TOOL_DENIED');
  assert.equal((await call(port,signed(f.credential,'screen.capture',{returnBase64:false}))).error.code,'MESH_KVM_CAPTURE_CLEANUP_PENDING');
  assert.equal((await fs.readdir(f.config.meshKvmCaptureDir)).length,1);
  blocked=false;await f.sidecar.refresh();
  assert.equal(f.sidecar.status().code,'LISTENING');
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  assert.equal((await call(port,signed(f.credential,'screen.capture',{returnBase64:false}))).effectOutcome,'completed');
 }finally{blocked=false;await f.close();}
});

test('a failed capture never becomes readable and its file is retried for deletion',async()=>{
 let blocked=true,target;
 const f=await fixture({removeCapture:async file=>{
  if(blocked)throw Object.assign(Error('locked'),{code:'EPERM'});
  await fs.rm(file,{force:true});
 }});
 try{
  f.runtime.call=async(tool,args)=>{
   if(tool==='screen.capture'){target=args.path;await fs.writeFile(target,f.png);throw Error('fixture capture failure');}
   return {app:'fixture.exe',elements:[]};
  };
  const port=f.sidecar.status().port;
  assert.equal((await call(port,signed(f.credential,'screen.capture',{returnBase64:false}))).error.code,'MESH_RECOVERY_EXECUTION_FAILED');
  assert.ok((await fs.stat(target)).isFile());
  assert.equal((await call(port,signed(f.credential,'screen.capture',{returnBase64:false}))).error.code,'MESH_KVM_CAPTURE_CLEANUP_PENDING');
  blocked=false;await f.sidecar.refresh();await assert.rejects(fs.stat(target),{code:'ENOENT'});
 }finally{blocked=false;await f.close();}
});

test('periodic orphan scan does not delete an in-flight screenshot',async()=>{
 const f=await fixture();try{
  let entered,release,target;
  const seen=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  f.runtime.call=async(tool,args)=>{
   if(tool==='screen.capture'){
    target=args.path;await fs.writeFile(target,f.png);entered();await gate;
    return {path:target,mimeType:'image/png',bytes:f.png.length,sha256:createHash('sha256').update(f.png).digest('hex')};
   }
   return {app:'fixture.exe',elements:[]};
  };
  const pending=call(f.sidecar.status().port,signed(f.credential,'screen.capture',{returnBase64:false}));
  await seen;await f.sidecar.refresh();assert.ok((await fs.stat(target)).isFile());
  release();assert.equal((await pending).effectOutcome,'completed');
 }finally{await f.close();}
});

test('invalid capture directory closes the listener on periodic cleanup',async()=>{
 const f=await fixture();try{
  const port=f.sidecar.status().port;
  await fs.writeFile(f.config.meshKvmCaptureDir,'invalid directory');
  await f.sidecar.refresh();
  assert.equal(f.sidecar.status().code,'LOCAL_STATE_UNAVAILABLE');
  assert.equal(f.sidecar.status().listening,false);
  await assert.rejects(call(port,signed(f.credential,'ui.snapshot')),{code:'ECONNREFUSED'});
 }finally{await f.close();}
});

test('Stop and Private transitions delete recent screenshot files',async()=>{
 const f=await fixture();try{
  const capture=async()=>{
   const response=await call(f.sidecar.status().port,signed(f.credential,'screen.capture',{returnBase64:false}));
   assert.equal(response.effectOutcome,'completed');return response.result.path;
  };
  const first=await capture();await fs.writeFile(path.join(f.config.stateDir,'PRIVATE_HUMAN'),'private');
  await f.sidecar.refresh();await assert.rejects(fs.stat(first),{code:'ENOENT'});
  await fs.rm(path.join(f.config.stateDir,'PRIVATE_HUMAN'));
  const second=await capture();await fs.writeFile(f.config.killSwitchFile,'stop');
  await f.sidecar.refresh();await assert.rejects(fs.stat(second),{code:'ENOENT'});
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

test('Windows lifecycle keeps Mesh task disabled with primary and removes it on ordinary uninstall',async()=>{
 const lifecycle=await fs.readFile(new URL('../native/windows/device-lifecycle.ps1',import.meta.url),'utf8');
 const install=await fs.readFile(new URL('../scripts/install-windows-mesh-kvm-sidecar.ps1',import.meta.url),'utf8');
 const overlay=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8');
 const uninstall=await fs.readFile(new URL('../scripts/uninstall-windows-device.ps1',import.meta.url),'utf8');
 assert.match(lifecycle,/Resume-PcMeshKvmAfterReconnect/);
 assert.match(lifecycle,/Test-PcTaskOwnedByCurrentUser/);
 assert.match(lifecycle,/Get-PcMeshKvmTaskActionInfo/);
 assert.match(lifecycle,/Get-PcMeshKvmRollbackPlan/);
 assert.match(lifecycle,/\$meshInfo\.kind -ne 'windowless_host'/);
 assert.match(lifecycle,/bin\\windows\\MeshKvmHost\.exe/);
 assert.match(lifecycle,/--mesh-kvm-task/);
 assert.doesNotMatch(lifecycle.slice(lifecycle.indexOf('function New-PcMeshKvmTaskXml'),lifecycle.indexOf('function Get-PcMeshKvmTaskActionInfo')),/\$action\.InnerText='-NoProfile/);
 assert.match(install,/\$paused=.*-not \$primary\.Settings\.Enabled/);
 assert.match(install,/Set-PcMeshKvmSuspended/);
 assert.match(overlay,/\$pcKeepDisconnected=.*-not \$pcTask\.Settings\.Enabled/);
 assert.match(overlay,/Set-PcMeshKvmSuspended/);
 assert.match(uninstall,/Stop-PcDeviceTaskAndWait -TaskName \$meshName/);
 assert.ok(uninstall.indexOf('Stop-PcDeviceTaskAndWait -TaskName $meshName')<uninstall.indexOf('Stop-PcDeviceTaskAndWait -TaskName $TaskName'));
 assert.match(install,/\$status\.code -eq 'LISTENING'/);
 assert.match(overlay,/\$pcMeshStatus\.code -eq 'LISTENING'/);
 for(const source of [install,overlay]){
  assert.match(source,/Get-PcMeshKvmRollbackPlan/);
  assert.match(source,/Disable-ScheduledTask -TaskName \$(?:taskName|pcMeshTask\.TaskName)\|Out-Null;Stop-PcDeviceTaskAndWait/);
 }
 assert.match(overlay,/legacy hidden PowerShell Mesh task remains disabled/);
 assert.match(install,/MESH_KVM_LEGACY_TASK_LEFT_DISABLED/);
 assert.doesNotMatch(install+overlay,/WAITING_FOR_WORKER_PORT/);
});

test('Mesh stop failure before primary mutation preserves the online primary task',async()=>{
 const source=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8');
 const begin=source.indexOf('$pcMeshTouched=$false'),end=source.indexOf('# Keep the Desktop control panel',begin);
 assert(begin>=0&&end>begin);
 const transaction=source.slice(begin,end);
 assert.match(transaction,/\$pcMeshTouched=\$false\s+\$pcPrimaryTouched=\$false/);
 assert(transaction.indexOf('Stop-PcDeviceTaskAndWait -TaskName $pcMeshTask.TaskName')<
  transaction.indexOf('$pcPrimaryTouched=$true'));
 const rollback=transaction.slice(transaction.indexOf('\n}catch{\n $pcFailure='));
 assert.match(rollback,/if\(\$pcPrimaryTouched\)\{\s+try\{Stop-PcDeviceTaskAndWait -TaskName \$pcTask.TaskName\}/);
 assert.match(rollback,/if\(\$pcPrimaryTouched\)\{\s+Register-ScheduledTask -TaskName \$pcTask.TaskName/);
 assert.match(rollback,/if\(\$pcPrimaryTouched -and -not \$pcKeepDisconnected\)\{/);
 if(process.platform!=='win32')return;
 // Run the exact transaction with mock task operations. The first Mesh stop
 // fails, then rollback restores Mesh; primary must never receive a command.
 const setup=[
  "$ErrorActionPreference='Stop'",
  "$script:calls=New-Object 'System.Collections.Generic.List[string]'",
  '$script:meshStops=0',
  "$pcMeshTask=@{TaskName='mesh'};$pcTask=@{TaskName='primary'}",
  "$pcMeshInfo=@{kind='windowless_host'}",
  '$pcKeepDisconnected=$false;$pcMeshShouldRun=$true;$pcMeshSuspendedBefore=$false;$pcMeshPreviouslyEnabled=$true',
  "$pcMeshPreviousXml='<Task />';$pcPreviousXml='<Task />'",
  "function Get-PcDeviceStateDir {'C:\\fixture'}",
  'function Set-PcMeshKvmSuspended {}',
  'function Clear-PcMeshKvmSuspended {}',
  'function Get-PcMeshKvmRollbackPlan {return @{xml="<Task />";restart=$true;legacyDisabled=$false}}',
  'function Disable-ScheduledTask {param($TaskName);[void]$script:calls.Add("disable:$TaskName")}',
  'function Stop-PcDeviceTaskAndWait {param($TaskName);[void]$script:calls.Add("stop:$TaskName");if($TaskName -eq "mesh"){$script:meshStops++;if($script:meshStops -eq 1){throw "fixture Mesh stop failure"}}}',
  'function Register-ScheduledTask {param($TaskName,$Xml,[switch]$Force);[void]$script:calls.Add("register:$TaskName")}',
  'function Start-ScheduledTask {param($TaskName);[void]$script:calls.Add("start:$TaskName")}'
 ].join('\n');
 const command=setup+'\ntry{\n'+transaction+'\n}catch{$script:failure=$_.Exception.Message}\n'+
  '@{calls=@($script:calls.ToArray());failure=$script:failure}|ConvertTo-Json -Compress';
 const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const result=spawnSync(exe,['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:10000});
 assert.equal(result.status,0,result.stderr||result.stdout);
 const observed=JSON.parse(result.stdout.trim());
 assert.deepEqual(observed.calls,['disable:mesh','stop:mesh','disable:mesh','stop:mesh','register:mesh','start:mesh']);
 assert.match(observed.failure,/previous installation has been restored/);
});

test('Windows short account name resolves to current SID for task owner verification', {skip:process.platform!=='win32'}, async()=>{
 const file=fileURLToPath(new URL('../native/windows/device-lifecycle.ps1',import.meta.url));
 const command=`. '${file.replaceAll("'","''")}'; if(-not (Test-PcTaskOwnedByCurrentUser $env:USERNAME)){exit 42}; if(-not (Test-PcTaskOwnedByCurrentUser ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value))){exit 43}`;
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',timeout:10000});
 assert.equal(result.status,0,result.stderr||result.stdout);
});
