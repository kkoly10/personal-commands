import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {readLocalControl,controlFile} from '../authorization/local-consent.mjs';
import {killSwitchActive} from '../policy.mjs';
import {createMeshRecoveryLoopback} from './mesh-recovery-loopback.mjs';
import {readMeshRecoveryKey} from './mesh-recovery-key.mjs';

// Dedicated loopback keeps this screen/UI-only channel independent from the
// normal worker's broader Mesh listener on 48790. It cannot run a shell, administrator
// command, general filesystem operation, or another device's tool.
export const MESH_KVM_PORT=48791;
export const MESH_KVM_TOOLS=Object.freeze([
 'screen.capture','ui.frontmost','ui.snapshot','ui.focus_app',
 'ui.click_element','ui.focus_element','ui.set_text','ui.type','ui.key',
 'ui.click_coordinates','ui.scroll'
]);
const allowedTools=new Set(MESH_KVM_TOOLS);
const CAPTURE_TTL_MS=5*60*1000,MAX_CAPTURE_PAGES=64*1024,MAX_CAPTURE_RECORDS=8,MAX_CAPTURE_BYTES=32*1024*1024;
const ownedCaptureName=/^mesh-kvm-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.png$/;
const fail=code=>{throw Object.assign(Error(code),{code});};
const sha=value=>createHash('sha256').update(value).digest('hex');

async function regularStamp(file,maxBytes){
 let before,bytes,after;
 try{
  before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size<1||before.size>maxBytes)fail('MESH_KVM_LOCAL_STATE_INVALID');
  bytes=await fs.readFile(file);after=await fs.lstat(file);
 }catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!after.isFile()||after.isSymbolicLink()||before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||
  before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||bytes.length!==after.size)fail('MESH_KVM_LOCAL_STATE_CHANGED');
 return [sha(bytes),before.dev,before.ino,before.ctimeMs].join(':');
}

export async function meshKvmCredentialSeal(stateDir){
 return regularStamp(path.join(stateDir,'mesh-recovery.dpapi'),8192);
}

export async function readMeshKvmCredential({stateDir,deviceId,readKey=readMeshRecoveryKey}){
 const before=await meshKvmCredentialSeal(stateDir);
 if(before===null)return null;
 const credential=await readKey({stateDir,deviceId});
 if(typeof credential!=='string'||before!==await meshKvmCredentialSeal(stateDir))fail('MESH_KVM_CREDENTIAL_CHANGED');
 return {credential,seal:before};
}

async function terminalConnection(connectionDir){
 const file=path.join(connectionDir,'connection-status.json');
 try{
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size<2||stat.size>16384)fail('MESH_KVM_LOCAL_STATE_INVALID');
  const value=JSON.parse(await fs.readFile(file,'utf8'));
  if(typeof value.status!=='string')fail('MESH_KVM_LOCAL_STATE_INVALID');
  return ['revoked_or_invalid','replaced'].includes(value.status);
 }catch(error){if(error.code==='ENOENT')return false;throw error;}
}

async function controlSnapshot(config,connectionDir,privacy,tool){
 // Disconnect is independent of Stop and Private. A sidecar must never turn
 // an intentional offline selection into an alternate command channel.
 try{await fs.lstat(path.join(connectionDir,'CONNECTION_PAUSED'));fail('MESH_KVM_DISCONNECTED');}
 catch(error){if(error.code!=='ENOENT')throw error;}
 try{await fs.lstat(path.join(connectionDir,'MESH_KVM_SUSPENDED'));fail('MESH_KVM_SUSPENDED');}
 catch(error){if(error.code!=='ENOENT')throw error;}
 if(await terminalConnection(connectionDir))fail('MESH_KVM_CONNECTION_TERMINAL');
 if(await killSwitchActive(config))fail('KILL_SWITCH_ACTIVE');
 const privacyEpoch=privacy.begin(tool);
 const file=controlFile(config.stateDir),before=await regularStamp(file,2048);
 const selected=await readLocalControl(config.stateDir);
 const after=await regularStamp(file,2048);
 if(!before||before!==after||selected.enabled!==true)fail('MESH_FULL_CONTROL_REQUIRED');
 return {controlSeal:after,privacyEpoch};
}

async function assertSameControl(config,connectionDir,privacy,tool,begin){
 const end=await controlSnapshot(config,connectionDir,privacy,tool);
 privacy.assertCurrent(begin.privacyEpoch);
 if(end.controlSeal!==begin.controlSeal)fail('MESH_KVM_CONTROL_CHANGED');
}

export function createMeshKvmRuntime({runtime,config,connectionDir,credentialRecord,readSeal=meshKvmCredentialSeal,now=Date.now,
 removeCapture=file=>fs.rm(file,{force:true})}){
 if(!runtime?.agent?.registry||typeof runtime.call!=='function'||typeof config?.stateDir!=='string'||typeof connectionDir!=='string'||
  typeof credentialRecord!=='function'||typeof removeCapture!=='function')fail('MESH_KVM_CONFIG_INVALID');
 const captureDir=path.resolve(config.meshKvmCaptureDir??path.join(path.dirname(connectionDir),'PersonalCommands','mesh-kvm-captures'));
 const captures=new Map(),pendingDeletes=new Set(),inFlightTargets=new Set();
 let orphanBacklog=false;
 const captureDirectory=async create=>{
  const root=path.dirname(captureDir),rootStat=await fs.lstat(root),rootReal=await fs.realpath(root);
  if(!rootStat.isDirectory()||rootStat.isSymbolicLink()||path.normalize(rootReal).toLowerCase()!==path.normalize(root).toLowerCase())fail('MESH_KVM_CAPTURE_PATH_INVALID');
  if(create)try{await fs.mkdir(captureDir,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  let parent;try{parent=await fs.lstat(captureDir);}catch(error){if(error.code==='ENOENT'&&!create)return false;throw error;}
  const real=await fs.realpath(captureDir);
  if(!parent.isDirectory()||parent.isSymbolicLink()||path.normalize(real).toLowerCase()!==path.normalize(captureDir).toLowerCase())fail('MESH_KVM_CAPTURE_PATH_INVALID');
  return true;
 };
 const removeOwned=async file=>{
  if(path.dirname(file)!==captureDir||!ownedCaptureName.test(path.basename(file)))fail('MESH_KVM_CAPTURE_PATH_INVALID');
  pendingDeletes.add(file);
  try{await removeCapture(file);pendingDeletes.delete(file);return true;}
  catch{return false;}
 };
 const scanOrphans=async()=>{
  orphanBacklog=false;
  try{if(!await captureDirectory(false))return;}catch(error){if(error.code==='ENOENT')return;throw error;}
  let attempted=0;
  const directory=await fs.opendir(captureDir);
  for await(const entry of directory){
   const file=path.join(captureDir,entry.name);
   if(entry.isFile()&&ownedCaptureName.test(entry.name)&&!captures.has(file)&&!inFlightTargets.has(file)&&!pendingDeletes.has(file)){
    await removeOwned(file);
    if(++attempted>=MAX_CAPTURE_RECORDS){orphanBacklog=true;break;}
   }
  }
 };
 const prune=async()=>{
  for(const file of [...pendingDeletes])await removeOwned(file);
  for(const [file,entry] of captures)if(now()-entry.at>CAPTURE_TTL_MS){captures.delete(file);await removeOwned(file);}
  while(captures.size>MAX_CAPTURE_RECORDS){const file=captures.keys().next().value;captures.delete(file);await removeOwned(file);}
  if(!pendingDeletes.size)await scanOrphans();
 };
 const clearOrphans=scanOrphans;
 const validCaptureRead=async(args,begin,seal)=>{
  await prune();
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).sort().join(',')!=='byteLength,byteOffset,encoding,expectedSha256,path')return false;
  const saved=captures.get(args.path);
  if(!saved||now()-saved.at>CAPTURE_TTL_MS)return false;
  return saved.controlSeal===begin.controlSeal&&saved.privacyGeneration===begin.privacyEpoch.generation&&saved.credentialSeal===seal&&
   args.encoding==='base64'&&args.expectedSha256===saved.sha256&&Number.isSafeInteger(args.byteOffset)&&args.byteOffset>=0&&
   Number.isSafeInteger(args.byteLength)&&args.byteLength>0&&args.byteLength<=MAX_CAPTURE_PAGES&&args.byteOffset<saved.bytes;
 };
 const captureTarget=async args=>{
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(key=>key!=='returnBase64'&&key!=='operationId')||
   args.returnBase64!==undefined&&typeof args.returnBase64!=='boolean')fail('MESH_KVM_CAPTURE_PATH_REQUIRED');
  await prune();
  if(pendingDeletes.size||orphanBacklog)fail('MESH_KVM_CAPTURE_CLEANUP_PENDING');
  if(inFlightTargets.size>=4)fail('MESH_KVM_CAPTURE_BUSY');
  await captureDirectory(true);
  for(let attempt=0;attempt<3;attempt++){
   const target=path.join(captureDir,`mesh-kvm-${randomUUID()}.png`);
   try{await fs.lstat(target);}catch(error){if(error.code==='ENOENT'){inFlightTargets.add(target);return target;}throw error;}
  }
  fail('MESH_KVM_CAPTURE_EXISTS');
 };
 // The loopback classifies an unknown tool as a possible effect before
 // dispatch. A rejected tool cannot have an effect, so classify it as a
 // read-only denial and return an explicit not_started receipt.
 const denied={meta:{sideEffect:false}};
 const registry={get:tool=>allowedTools.has(tool)||tool==='filesystem.read'?runtime.agent.registry.get(tool):denied};
 return {agent:{get closed(){return runtime.agent.closed;},registry},call:async(tool,args,invocation)=>{
  if(!allowedTools.has(tool)&&tool!=='filesystem.read')fail('MESH_KVM_TOOL_DENIED');
  const record=credentialRecord();
  if(!record||record.seal!==await readSeal(connectionDir))fail('MESH_KVM_CREDENTIAL_CHANGED');
  const begin=await controlSnapshot(config,connectionDir,runtime.agent.privacy,tool);
  if(tool==='filesystem.read'&&!(await validCaptureRead(args,begin,record.seal)))fail('MESH_KVM_TOOL_DENIED');
  const target=tool==='screen.capture'?await captureTarget(args):null;
  // Always deliver the original PNG through the digest-bound continuation.
  // A large inline base64 frame could exceed the Mesh reply budget.
  const executionArgs=target?{...args,returnBase64:false,path:target}:args;
  let result,executionError;
  try{result=await runtime.call(tool,executionArgs,invocation);}catch(error){executionError=error;}
  try{
   await assertSameControl(config,connectionDir,runtime.agent.privacy,tool,begin);
   if(executionError)throw executionError;
   if(record.seal!==await readSeal(connectionDir))fail('MESH_KVM_CREDENTIAL_CHANGED');
   if(tool==='screen.capture'){
    const stat=await fs.lstat(target);
    if(result?.path!==target||!stat.isFile()||stat.isSymbolicLink()||stat.size!==result.bytes||stat.size<1||stat.size>MAX_CAPTURE_BYTES||
     !/^[a-f0-9]{64}$/.test(result.sha256??''))fail('MESH_KVM_CAPTURE_UNVERIFIED');
    captures.set(result.path,{sha256:result.sha256,bytes:result.bytes,at:now(),controlSeal:begin.controlSeal,
     privacyGeneration:begin.privacyEpoch.generation,credentialSeal:record.seal});await prune();
   }
   return result;
  }catch(error){if(target)await removeOwned(target);throw error;}
  finally{if(target)inFlightTargets.delete(target);}
 },pruneCaptures:prune,clearOrphans,cleanupPendingCount:()=>pendingDeletes.size+Number(orphanBacklog),
  async clearCaptures(){const files=[...captures.keys()];captures.clear();for(const file of files)await removeOwned(file);await prune();}};
}

export function createMeshKvmSidecar({runtime,config,connectionDir,deviceId,port=MESH_KVM_PORT,readCredential=readMeshKvmCredential,
 readSeal=meshKvmCredentialSeal,createListener=createMeshRecoveryLoopback,report=async()=>{},retryMs=2000,schedule=setInterval,cancel=clearInterval,
 now=Date.now,removeCapture=file=>fs.rm(file,{force:true})}={}){
 if(!runtime?.agent||typeof config?.stateDir!=='string'||typeof connectionDir!=='string'||typeof deviceId!=='string'||
  typeof readCredential!=='function'||typeof createListener!=='function'||typeof report!=='function'||
  !Number.isInteger(retryMs)||retryMs<100||retryMs>60000)fail('MESH_KVM_CONFIG_INVALID');
 let listener=null,record=null,timer=null,pending=null,closed=false,lastCode=null;
 const scoped=createMeshKvmRuntime({runtime,config,connectionDir,credentialRecord:()=>record,readSeal,now,removeCapture});
 const publish=async code=>{if(code===lastCode)return;lastCode=code;try{await report({at:new Date().toISOString(),code,listening:!!listener,providerConnectivity:'not_verified'});}catch{}};
 const refresh=()=>{
  if(closed)return Promise.resolve();
  if(pending)return pending;
  pending=(async()=>{
   await scoped.pruneCaptures();
   try{await controlSnapshot(config,connectionDir,runtime.agent.privacy,'screen.capture');}
   catch{await scoped.clearCaptures();}
   // Disconnect is a local choice. Drop the loopback as well as rejecting
   // every request so another process never revives a paused connection.
   try{await fs.lstat(path.join(connectionDir,'CONNECTION_PAUSED'));record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('DISCONNECTED');return;}
   catch(error){if(error.code!=='ENOENT'){record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('LOCAL_STATE_UNAVAILABLE');return;}}
   try{await fs.lstat(path.join(connectionDir,'MESH_KVM_SUSPENDED'));record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('SUSPENDED');return;}
   catch(error){if(error.code!=='ENOENT'){record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('LOCAL_STATE_UNAVAILABLE');return;}}
   try{if(await terminalConnection(connectionDir)){record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('CONNECTION_TERMINAL');return;}}
   catch{record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('LOCAL_STATE_UNAVAILABLE');return;}
   let latest;
   try{
    const seal=await readSeal(connectionDir);
    if(listener&&record&&seal===record.seal){await publish(scoped.cleanupPendingCount()?'CAPTURE_CLEANUP_PENDING':'LISTENING');return;}
    latest=seal===null?null:await readCredential({stateDir:connectionDir,deviceId});
   }
   catch{latest=null;await publish('CREDENTIAL_UNAVAILABLE');}
   if(!latest){record=null;if(listener){await listener.close();listener=null;}await scoped.clearCaptures();await publish('CREDENTIAL_UNAVAILABLE');return;}
   if(listener){if(latest.seal!==record?.seal||latest.credential!==record?.credential){listener.rotateCredential(latest.credential);record=latest;await scoped.clearCaptures();}await publish(scoped.cleanupPendingCount()?'CAPTURE_CLEANUP_PENDING':'LISTENING');return;}
   const candidate=createListener({runtime:scoped,deviceId,credential:latest.credential,stateDir:connectionDir,port});
   try{await candidate.start();listener=candidate;record=latest;await publish(scoped.cleanupPendingCount()?'CAPTURE_CLEANUP_PENDING':'LISTENING');}
   catch(error){await candidate.close().catch(()=>{});record=null;await publish(error.code==='EADDRINUSE'?'PORT_IN_USE':'LISTEN_FAILED');}
  })().catch(async()=>{
   // A changed or unreadable capture directory is a local-state fault. Close
   // the listener instead of leaving a live endpoint after a timer rejection.
   record=null;
   if(listener){await listener.close().catch(()=>{});listener=null;}
   await scoped.clearCaptures().catch(()=>{});
   await publish('LOCAL_STATE_UNAVAILABLE');
  }).finally(()=>{pending=null;});
  return pending;
 };
 return {
  async start(){if(closed)fail('MESH_KVM_CLOSED');if(timer)return;await scoped.clearOrphans();await refresh();timer=schedule(()=>{void refresh();},retryMs);},
  refresh,
  async close(){if(closed)return;closed=true;if(timer)cancel(timer);timer=null;await pending;if(listener)await listener.close();listener=null;record=null;
   let cleanupFailed=false;try{await scoped.clearCaptures();}catch{cleanupFailed=true;}
   await publish(cleanupFailed||scoped.cleanupPendingCount()?'STOPPED_CAPTURE_CLEANUP_PENDING':'STOPPED');},
  status:()=>({listening:!!listener,code:lastCode,port:listener?.address()?.port??null})
 };
}
