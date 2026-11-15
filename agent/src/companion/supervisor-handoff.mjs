import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {readPrivateJson} from './bootstrap-config.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {validateMacOfflineRepairStartup,inspectMacRollbackHold} from './mac-offline-fleet-repair.mjs';

const fail=code=>{throw updateError(code);};
const hex=/^[a-f0-9]{64}$/;
const source=/^[a-f0-9]{40}$/;
const childKey=Symbol.for('personal-commands.supervisor-child.v1');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');

export const supervisorHandoffFile=bootstrap=>path.join(bootstrap.stateDir,'supervisor-handoff.json');
export function supervisorChildContext(){return globalThis[childKey]??null;}
// Set only by the verified child entry before importing an effectful application.
// The stable monitor is its OS parent; this is not a public/client tool route.
export function initializeSupervisorChild(context){
 if(supervisorChildContext()||!context||!hex.test(context.nonce??'')||!hex.test(context.digest??'')||!hex.test(context.treeDigest??'')||!source.test(context.sourceCommit??'')||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(context.deviceId??'')||!['cloud','http','stdio','browser'].includes(context.kind)||typeof process.send!=='function')fail('SUPERVISOR_CHILD_CONTEXT_INVALID');
 const value={...context,host:null,bootstrap:null,closeIngress:async()=>{},prepareIngress:async()=>({decision:'quiesced',resume:()=>{}}),inFlight:null};globalThis[childKey]=value;return value;
}

function retireOrphan(context,exit){
 const host=context.host??context.pendingHost;
 if(!host)return;
 host.controller.orphaned=true;host.controller.worker.pausePolling();host.fleetUpdater?.requestStop();
 if(context.orphanRetirement)return;
 context.orphanRetirement=(async()=>{
  // Disconnect can arrive while controller.init is between filesystem awaits.
  // Its enable gate sees orphaned synchronously and cannot start fresh work.
  if(host.controller.initializationSettled)await host.controller.initializationSettled;
  if(!host.controller.initialized){exit(1);return {closed:true,initializationFailed:true};}
  for(;;){
   const ingress=await context.prepareIngress();
   if(ingress?.decision==='quiesced'&&typeof ingress.resume==='function'){context.orphanIngressLease=ingress;break;}
   // Keep admitted HTTP/Mesh receipt delivery and live streams intact. New
   // endpoint effects/claims are already permanently denied above.
   await delay(250);
  }
  const result=await host.retireOrphanedSupervisor();
  if(result?.closed!==true)fail('SUPERVISOR_ORPHAN_RETIREMENT_UNCONFIRMED');
  await context.closeIngress();exit(1);return result;
 })();
 // A cleanup failure never kills an unconfirmed native/external operation or
 // releases its authority. Preserve the process/custody for explicit recovery.
 context.orphanRetirement.catch(error=>{context.orphanError=typeof error?.code==='string'?error.code:'SUPERVISOR_ORPHAN_RETIREMENT_UNCONFIRMED';});
}
export function watchSupervisorParent({exit=code=>process.exit(code)}={}){
 const context=supervisorChildContext();if(!context)fail('SUPERVISOR_CHILD_CONTEXT_INVALID');
 if(context.parentWatch)return context.parentWatch;
 const lost=()=>{context.orphaned=true;context.orphanExit=exit;retireOrphan(context,exit);};
 process.once('disconnect',lost);context.parentWatch=()=>process.off('disconnect',lost);
 if(!process.connected)lost();return context.parentWatch;
}

async function assertPristineInitialState(stateDir){
 for(const name of ['runtime-dispatch','runtime-custody']){
  const directory=path.join(stateDir,name),stat=await fs.lstat(directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(stat&&(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat)||(await fs.readdir(directory)).length))fail('SUPERVISOR_INITIAL_STATE_NOT_PRISTINE');
 }
}
export async function selectSupervisorRelease({config,bootstrap,verifyTree=verifyExecutableReleaseTree,validateMacRepair=validateMacOfflineRepairStartup,inspectRollbackHold=inspectMacRollbackHold}){
 if(!config||!bootstrap?.releaseTrust||!bootstrap.connection?.deviceId||typeof bootstrap.stateDir!=='string'||!path.isAbsolute(bootstrap.stateDir))fail('SUPERVISOR_CONFIGURATION_INVALID');
 const state=await readPrivateJson(path.join(bootstrap.stateDir,'release-channel.json'),{optional:true});
 const context={...bootstrap.releaseTrust,deviceId:bootstrap.connection.deviceId,platform:config.platform??process.platform,arch:config.arch??process.arch};
 let input,accepted;
 if(state){
  const {checksum,...value}=state;
  if(checksum!==sha256(canonical(value))||state.schemaVersion!==1||state.accountId!==context.accountId||state.channel!==context.channel||state.deviceId!==context.deviceId||!Number.isSafeInteger(state.highestSequence)||state.highestSequence<0||(state.highestSequence===0?state.highestDigest!==null:!hex.test(state.highestDigest??'')))fail('SUPERVISOR_SELECTED_STATE_INVALID');
  // A retained selection may have a transition marker after a crash. The
  // selected host must acquire the single device authority and validate clean
  // custody/dispatch receipts before enabling any effect; never fall back here.
  if(state.selected===null){
   if(state.transition!==null)fail('SUPERVISOR_SELECTED_STATE_INVALID');
   // First initialization persists its channel before staging a child. Such a
   // pristine interruption may retry the fresh signed initial release, but no
   // custody/dispatch history may be discarded to manufacture that condition.
   await assertPristineInitialState(bootstrap.stateDir);
   input=bootstrap.initialRelease;if(!input||typeof input.root!=='string'||!path.isAbsolute(input.root))fail('SUPERVISOR_INITIAL_RELEASE_REQUIRED');
   accepted=verifyReleaseOffer(input.envelope,{...context,highestSequence:state.highestSequence,highestDigest:state.highestDigest});
  }else{
   if(!hex.test(state.selected?.digest??'')||typeof state.selected.input?.root!=='string'||!path.isAbsolute(state.selected.input.root))fail('SUPERVISOR_SELECTED_STATE_INVALID');
   input=state.selected.input;accepted=verifyRetainedReleaseOffer(input.envelope,context,state.selected.digest);
   if(accepted.manifest.sequence>state.highestSequence||accepted.manifest.sequence===state.highestSequence&&accepted.digest!==state.highestDigest)fail('SUPERVISOR_SELECTED_STATE_INVALID');
   // A rolled-back Mac selection keeps the older signed runtime child, but its
   // old supervisor cannot understand the Darwin cold-repair marker. Keep the
   // independently verified target supervisor until the marker is consumed.
   // A crash after custody commit may leave the marker in transition.from;
   // select the target supervisor there too, so it can verify clean custody.
   const marker=(config.platform??process.platform)==='darwin'?(state.selected.operatorRepairId?state.selected:state.transition?.from?.operatorRepairId?state.transition.from:null):null;
   if(marker){
    const markerState=marker===state.selected?state:{...state,selected:marker,transition:null};
    if(marker!==state.selected){
     const expected=state.transition?.phase==='prepared'?state.transition.to:marker;
     if(!state.transition||!['prepared','rollback_prepared'].includes(state.transition.phase)||state.transition.from!==marker||!exact(state.selected,['input','digest','custodyId'])||!exact(expected,['input','digest'])&&state.transition.phase==='prepared'||state.selected.digest!==expected?.digest||sha256(canonical(state.selected.input))!==sha256(canonical(expected.input)))fail('SUPERVISOR_SELECTED_STATE_INVALID');
    }
    const recovery=await validateMacRepair({config,connection:bootstrap.connection,stateDir:bootstrap.stateDir,releaseTrust:bootstrap.releaseTrust,state:markerState,returnSupervisorInput:true,...(marker!==state.selected?{cleanTransitionCustody:{custodyId:state.selected.custodyId,digest:state.selected.digest}}:{})});
    if(!recovery)fail('SUPERVISOR_SELECTED_STATE_INVALID');
    if(recovery!==true){
     input=recovery.input;accepted=verifyRetainedReleaseOffer(input.envelope,context,recovery.digest);
     if(accepted.manifest.sequence!==state.highestSequence||accepted.digest!==state.highestDigest)fail('SUPERVISOR_SELECTED_STATE_INVALID');
    }
   }else if((config.platform??process.platform)==='darwin'){
    const hold=await inspectRollbackHold({config,connection:bootstrap.connection,stateDir:bootstrap.stateDir,releaseTrust:bootstrap.releaseTrust,state});
    if(hold){input=hold.targetInput;accepted=verifyRetainedReleaseOffer(input.envelope,context,hold.targetDigest);if(accepted.manifest.sequence>state.highestSequence||accepted.manifest.sequence===state.highestSequence&&accepted.digest!==state.highestDigest)fail('SUPERVISOR_SELECTED_STATE_INVALID');}
   }
  }
 }else{
  await assertPristineInitialState(bootstrap.stateDir);
  input=bootstrap.initialRelease;if(!input||typeof input.root!=='string'||!path.isAbsolute(input.root))fail('SUPERVISOR_INITIAL_RELEASE_REQUIRED');
  accepted=verifyReleaseOffer(input.envelope,context);
 }
 const verified=await verifyTree(input.root,accepted,{nativePins:bootstrap.nativePins});
 const root=verified.runtimeRoot,entryPath=path.join(root,'src','companion','supervisor-entry.mjs'),nodePath=path.join(root,'runtime',(config.platform??process.platform)==='win32'?'node.exe':'node');
 for(const file of [entryPath,nodePath]){const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||!stat.size)fail('SUPERVISOR_ENTRY_INVALID');}
 return {root,entryPath,nodePath,digest:accepted.digest,sourceCommit:accepted.manifest.sourceCommit,treeDigest:accepted.artifact.treeDigest,sequence:accepted.manifest.sequence,deviceId:context.deviceId,envelope:accepted.envelope};
}

async function writeHandoff(bootstrap,value){
 const directory=bootstrap.stateDir,stat=await fs.lstat(directory);
 if(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat))fail('SUPERVISOR_STATE_INVALID');
 await atomicPrivateWrite(supervisorHandoffFile(bootstrap),JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n');await syncDirectory(directory);
}
function send(message){return new Promise((resolve,reject)=>{if(!process.connected||typeof process.send!=='function')return reject(updateError('SUPERVISOR_PARENT_UNAVAILABLE'));process.send(message,error=>error?reject(updateError('SUPERVISOR_PARENT_UNAVAILABLE')):resolve());});}

export function attachSupervisorHost(host,{bootstrap,closeIngress}={}){
 const context=supervisorChildContext();if(!context)return false;
 if(context.host&&context.host!==host)fail('SUPERVISOR_DUPLICATE_HOST');
 if(!host?.config||!bootstrap||bootstrap.connection.deviceId!==context.deviceId)fail('SUPERVISOR_HOST_INVALID');
 context.host=host;context.bootstrap=bootstrap;if(closeIngress)context.closeIngress=closeIngress;
 host.supervisorSourceCommit=context.sourceCommit;host.supervisorReleaseDigest=context.digest;host.supervisorTreeDigest=context.treeDigest;
 if(context.orphaned)retireOrphan(context,context.orphanExit??(code=>process.exit(code)));
 return true;
}
export function setSupervisorIngressShutdown(host,closeIngress){const context=supervisorChildContext();if(!context)return false;if(context.host!==host||typeof closeIngress!=='function')fail('SUPERVISOR_HOST_INVALID');context.closeIngress=closeIngress;return true;}
export function setSupervisorIngressHooks(host,{prepare,close}={}){const context=supervisorChildContext();if(!context)return false;if(context.host!==host||typeof prepare!=='function'||typeof close!=='function')fail('SUPERVISOR_HOST_INVALID');context.prepareIngress=prepare;context.closeIngress=close;return true;}

// Called after runtime convergence. A fresh release replaces the full host and
// its Node/dependencies as well as the execution child. The minimal persistent
// trampoline remains a verifier/monitor, with no device worker or native tools.
export async function requestSupervisorHandoff(host,{select=selectSupervisorRelease,sendMessage=send,exit=code=>process.exit(code)}={}){
 const context=supervisorChildContext();
 if(!context)return {decision:'not_supervised'};
 if(context.host!==host||!context.bootstrap)fail('SUPERVISOR_HOST_INVALID');
 if(!process.connected||typeof process.send!=='function')fail('SUPERVISOR_PARENT_UNAVAILABLE');
 if(context.inFlight)return context.inFlight;
 context.inFlight=(async()=>{
  const target=await select({config:host.config,bootstrap:context.bootstrap});
  if(target.treeDigest===context.treeDigest)return {decision:'already_current',supervisorSourceCommit:context.sourceCommit};
  // Stdio has one initialized JSON-RPC connection tied to this process. A
  // replacement cannot inherit that protocol state; apply on the next start.
  if(context.kind==='stdio')return {decision:'defer',reason:'SUPERVISOR_STDIO_SESSION_ACTIVE'};
  if(typeof host.closeForHandoff!=='function')fail('SUPERVISOR_RETIREMENT_UNAVAILABLE');
  const ingress=await context.prepareIngress();
  if(ingress?.decision!=='quiesced'||typeof ingress.resume!=='function')return {decision:'defer',reason:ingress?.reason??'SUPERVISOR_CLIENT_SESSION_ACTIVE'};
  const requestId=randomUUID(),record={schemaVersion:1,deviceId:context.deviceId,accountId:context.bootstrap.releaseTrust.accountId,channel:context.bootstrap.releaseTrust.channel,requestId,nonce:context.nonce,fromDigest:context.digest,fromSourceCommit:context.sourceCommit,fromPid:process.pid,toDigest:target.digest,toSourceCommit:target.sourceCommit,toRoot:target.root,phase:'prepared'};
  try{await writeHandoff(context.bootstrap,record);}catch(error){await ingress.resume();throw error;}
  // The host pauses future claims, drains an issued poll and outstanding result
  // delivery, retires all native/routine resources and releases its OS authority.
  // A busy/unknown result preserves the old process and cannot launch a peer.
  let closed;try{closed=await host.closeForHandoff();}catch(error){if(!host.closed)await ingress.resume();throw error;}
  if(closed?.closed!==true){await ingress.resume();await writeHandoff(context.bootstrap,{...record,phase:'deferred'});return {decision:'defer',reason:closed?.reason??'SUPERVISOR_BUSY'};}
  await context.closeIngress();
  await writeHandoff(context.bootstrap,{...record,phase:'clean'});
  await sendMessage({protocol:1,type:'supervisor-handoff',nonce:context.nonce,requestId,fromDigest:context.digest,toDigest:target.digest});
  // Only a confirmed clean retirement reaches this exit. The monitor still
  // waits for the OS exit before verifying/launching the next selected host.
  exit(0);return {decision:'handoff',supervisorSourceCommit:target.sourceCommit};
 })();
 try{return await context.inFlight;}finally{context.inFlight=null;}
}

export async function verifySupervisorHandoff(bootstrap,{nonce,requestId,fromDigest,toDigest,fromPid}){
 const record=await readPrivateJson(supervisorHandoffFile(bootstrap));
 const {checksum,...value}=record;
 if(!exact(record,['schemaVersion','deviceId','accountId','channel','requestId','nonce','fromDigest','fromSourceCommit','fromPid','toDigest','toSourceCommit','toRoot','phase','checksum'])||checksum!==sha256(canonical(value))||record.schemaVersion!==1||record.phase!=='clean'||record.deviceId!==bootstrap.connection.deviceId||record.accountId!==bootstrap.releaseTrust.accountId||record.channel!==bootstrap.releaseTrust.channel||record.nonce!==nonce||record.requestId!==requestId||record.fromDigest!==fromDigest||record.toDigest!==toDigest||record.fromPid!==fromPid||!source.test(record.fromSourceCommit??'')||!source.test(record.toSourceCommit??'')||typeof record.toRoot!=='string'||!path.isAbsolute(record.toRoot))fail('SUPERVISOR_HANDOFF_UNCONFIRMED');
 return record;
}
