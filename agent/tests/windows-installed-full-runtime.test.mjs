import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const payload=process.env.PC_INSTALLED_RUNTIME_PAYLOAD;
const windows=process.platform==='win32';
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const sha=s=>createHash('sha256').update(s).digest('hex');
async function run(exe,args,{env=process.env,timeout=45000}={}){
 const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
 child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
 const timer=setTimeout(()=>child.kill(),timeout);
 try{return await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal,stdout,stderr}));});}finally{clearTimeout(timer);}
}
async function powershell(code,options){const result=await run(ps,['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+code],options);assert.equal(result.code,0,result.stderr||result.stdout);return result.stdout.trim();}
async function until(fn,label,timeout=18000){const end=Date.now()+timeout;while(Date.now()<end){const result=await fn();if(result)return result;await delay(100);}throw Error('Deadline: '+label);}

test('exact packaged Windows worker survives local Full selection and repeated actual scheduled reconnects',{
 skip:!windows||!payload,timeout:150000
},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-installed-full-owned-'));
 const state=path.join(root,'state'),home=path.join(root,'home'),evidence=process.env.PC_INSTALLED_RUNTIME_EVIDENCE;
 await fs.mkdir(state);await fs.mkdir(home);
 const receipt={schemaVersion:1,root,payload,stages:[],transport:'real loopback HTTPS; existing DeviceHub; synthetic DPAPI connection',isolation:'owned state and process-local USERPROFILE; actual Windows account unchanged',taskName:'PC Owned Full Runtime '+randomUUID()};
 const task=receipt.taskName,children=[];
 const env={...process.env,USERPROFILE:home,HOME:home,PC_DEVICE_STATE:state,LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',LOCAL_MCP_TOKEN_KEYCHAIN_ACCOUNT:'',NODE_OPTIONS:''};
 const importAt=async name=>import(pathToFileURL(path.join(payload,name)).href);
 const {verifyCompanion}=await importAt('src/companion/package.mjs');
 const {DeviceHub}=await importAt('src/devices/hub.mjs');
 const {createDeviceHubServer}=await importAt('src/devices/hub-server.mjs');
 const {readDeviceJson}=await importAt('src/devices/transport.mjs');
 const {windowsHelper}=await importAt('src/platform/windows.mjs');
 const verified=await verifyCompanion(payload);receipt.package=verified;
 const hub=await new DeviceHub({stateDir:path.join(root,'hub'),callMs:20000}).init();
 const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8');
 const key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url));
 const server=createDeviceHubServer(hub,{key,cert,adminToken:'public-synthetic-owned-admin'});
 // The retained local DeviceHub predates cloud announce/heartbeat. Add only
 // those protocol endpoints, using its real token verifier and session state.
 const original=server.listeners('request')[0];server.removeListener('request',original);
 server.on('request',async(req,res)=>{
  const match=new URL(req.url,'https://fixture.invalid').pathname.match(/^\/devices\/([a-f0-9-]+)\/(announce|heartbeat)$/);
  if(!match)return original(req,res);
  try{
   const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1],d=hub.authenticate(match[1],token),body=await readDeviceJson(req,600000);
   assert.equal(typeof body.session,'string');
   if(match[2]==='announce'){
    // A new cloud session invalidates the previous long poll. Without this,
    // the old in-memory test hub can dispatch health to a dead connection.
    if(d.session!==body.session)hub.polls.get(match[1])?.finish(null);
    d.session=body.session;d.capabilities=body.capabilities;
   }
   else assert.equal(body.session,d.session);
   d.lastSeen=Date.now();res.writeHead(200,{'content-type':'application/json'});res.end('{"accepted":true}');
  }catch(error){(receipt.protocolRefusals??=[]).push({code:error.code??'OWNED_PROTOCOL_REFUSED',name:error.name});res.writeHead(400,{'content-type':'application/json'});res.end('{"error":{"code":"OWNED_PROTOCOL_REFUSED"}}');}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const invite=hub.invite({label:'Owned runtime acceptance',platform:'win32'});
 const paired=await hub.enroll({...invite,hostname:'owned-fixture',platform:'win32',capabilities:['system.health']});
 const connection={url:'https://127.0.0.1:'+server.address().port,ca:cert,...paired};
 await fs.writeFile(path.join(state,'cloud-connection.dpapi'),await windowsHelper('secret',JSON.stringify(connection),['-Action','protect']));
 const connectionHash=sha(await fs.readFile(path.join(state,'cloud-connection.dpapi')));
 const node=path.join(payload,'runtime/node.exe'),worker=path.join(payload,'scripts/start-device.mjs');
 const principal=sha('owned-full-install-principal');
 const health=()=>hub.call({deviceId:paired.deviceId,tool:'system.health',args:{},principal});
 async function current(label,mode,priorPid,expectedPid){
  const status=await until(async()=>{try{const s=JSON.parse(await fs.readFile(path.join(state,'connection-status.json'),'utf8'));return s.status==='connected'&&s.processId!==priorPid&&(expectedPid===undefined||s.processId===expectedPid)&&hub.polls.get(paired.deviceId)?.session===hub.devices.get(paired.deviceId).session&&hub.polls.has(paired.deviceId)&&Date.now()-Date.parse(s.updatedAt)<5000?s:false;}catch{return false;}},label);
  const h=await health();assert(!h.error,JSON.stringify(h));assert.equal(h.mode,mode);assert.equal(h.processId,status.processId);assert.equal(h.release.sourceCommit,verified.sourceCommit);assert.equal(h.killSwitchActive,false);
  receipt.stages.push({label,mode,pid:h.processId,source:h.release.sourceCommit,ownerTrustActive:h.ownerTrustActive});
  console.log(JSON.stringify({ownedStage:receipt.stages.at(-1)}));
  if(evidence){await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'progress.json'),JSON.stringify(receipt,null,2)+'\n');}
  return h;
 }
 async function directStart(label,mode){
  const child=spawn(node,[worker],{env,cwd:payload,windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(child);let stderr='',stdout='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);child.evidence=()=>({pid:child.pid,exitCode:child.exitCode,stdout,stderr});
  const h=await current(label,mode,undefined,child.pid);return {child,h};
 }
 async function stop(child){
  // A signalled child keeps exitCode=null. Its signalCode/exit event proves
  // termination; waiting again for an already-delivered close event hangs.
  if(child.exitCode!==null||child.signalCode!==null)return;
  const exited=new Promise(resolve=>child.once('exit',resolve));child.kill();
  await Promise.race([exited,delay(5000).then(()=>{throw Error('Owned worker did not exit');})]);
  child.stdout.destroy();child.stderr.destroy();
  await until(()=>{try{process.kill(child.pid,0);return false;}catch{return true;}},'owned child closed');
 }
 const controls=path.join(payload,'native/windows/local-control.ps1'),lifecycle=process.env.PC_INSTALLED_RUNTIME_LIFECYCLE??path.join(payload,'native/windows/device-lifecycle.ps1');
 receipt.lifecycle={path:lifecycle,sha256:sha(await fs.readFile(lifecycle)),sourceOverride:Boolean(process.env.PC_INSTALLED_RUNTIME_LIFECYCLE)};
 try{
  let active=await directStart('fresh packaged Restricted', 'developer');await stop(active.child);
  await powershell(`. ${quote(controls)};Set-PcLocalControlSelection -StateDir ${quote(state)} -Mode full|Out-Null`);
  active=await directStart('same state after owned Full selection','full');
  const shell=await hub.call({deviceId:paired.deviceId,tool:'shell.exec',args:{command:'[Console]::Write("PC_OWNED_PACKAGED_FULL_OK")',cwd:home,timeoutMs:10000,operationId:'owned-packaged-full-shell-'+randomUUID()},principal});
  assert.equal(shell.exitCode,0,JSON.stringify(shell));assert(shell.lines.some(l=>l.text==='PC_OWNED_PACKAGED_FULL_OK'));
  const target=path.join(home,'exact-owned-effect.txt'),content='full runtime owned café';
  const effect=await hub.call({deviceId:paired.deviceId,tool:'filesystem.write',args:{path:target,content,operationId:'owned-packaged-full-file-'+randomUUID()},principal});
  assert(!effect.error,JSON.stringify(effect));assert.equal(await fs.readFile(target,'utf8'),content);receipt.effectSha256=sha(await fs.readFile(target));
  await stop(active.child);

  // Scheduled actions do not inherit the caller's process environment. This
  // wrapper changes only this fixture's HOME/USERPROFILE, then invokes the
  // unchanged shipped supervisor with its unchanged arguments and owned state.
  // It avoids colliding with the real owner's legacy per-user authority port.
  const wrapper=path.join(root,'owned-profile-launch.ps1');
  await fs.writeFile(wrapper,`param([string]$NodePath,[string]$WorkerPath,[string]$StateDir)\r\n$env:USERPROFILE=${quote(home)};$env:HOME=$env:USERPROFILE;$env:LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE='';$env:NODE_OPTIONS='';\r\n& ${quote(path.join(payload,'native/windows/launch-device.ps1'))} -NodePath $NodePath -WorkerPath $WorkerPath -StateDir $StateDir\r\n`);
  const xml=await powershell(`. ${quote(lifecycle)};$xml=New-PcDeviceTaskXml -InstallRoot ${quote(payload)} -NodePath ${quote(node)} -StateDir ${quote(state)} -TaskName ${quote(task)} -StartBoundary ([DateTime]::Now.AddHours(1).ToString('s'));$xml.Replace(${quote(path.join(payload,'native/windows/launch-device.ps1'))},${quote(wrapper)})`);
  await powershell(`Register-ScheduledTask -TaskName ${quote(task)} -Xml ${quote(xml)} -Force|Out-Null;Start-ScheduledTask -TaskName ${quote(task)}`);
  let scheduled=await current('actual scheduled Full supervisor','full',active.h.processId);
  for(let i=0;i<3;i++){
   const before=scheduled.processId;
   await powershell(`. ${quote(lifecycle)};Set-PcConnectionAction -Action Reconnect -StateDir ${quote(state)} -TaskName ${quote(task)}`);
   scheduled=await current('actual scheduled Reconnect '+(i+1),'full',before);
  }
  assert.equal(sha(await fs.readFile(path.join(state,'cloud-connection.dpapi'))),connectionHash);
  assert.equal(await fs.readFile(target,'utf8'),content);
  const checked=await verifyCompanion(payload);assert.equal(checked.treeDigest,verified.treeDigest);
  receipt.outcome='COMPLETE_VERIFIED';
 }catch(error){
  receipt.outcome='FAILED';receipt.failure={name:error.name,code:error.code,message:error.message};receipt.directChildren=children.map(c=>c.evidence());
  throw error;
 }finally{
  receipt.startupError=await fs.readFile(path.join(state,'startup-error.json'),'utf8').then(JSON.parse).catch(()=>null);
  receipt.supervisorEvents=await fs.readFile(path.join(state,'supervisor-events.jsonl'),'utf8').then(s=>s.trim().split(/\r?\n/).map(JSON.parse)).catch(()=>[]);
  try{await powershell(`$t=Get-ScheduledTask|Where-Object TaskName -eq ${quote(task)};if($t){Disable-ScheduledTask -TaskName ${quote(task)}|Out-Null;Stop-ScheduledTask -TaskName ${quote(task)};Unregister-ScheduledTask -TaskName ${quote(task)} -Confirm:$false}`);}finally{
   for(const child of children)await stop(child);
   hub.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
   receipt.taskAbsent=(await powershell(`if(Get-ScheduledTask|Where-Object TaskName -eq ${quote(task)}){'present'}else{'absent'}`))==='absent';
   if(evidence){await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'installed-full-runtime.json'),JSON.stringify(receipt,null,2)+'\n');}
   await fs.rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:100});
   receipt.rootAbsent=await fs.access(root).then(()=>false,()=>true);
   if(evidence)await fs.writeFile(path.join(evidence,'installed-full-runtime.json'),JSON.stringify(receipt,null,2)+'\n');
   assert.equal(receipt.rootAbsent,true);
   assert.equal(receipt.taskAbsent,true);
  }
 }
});
