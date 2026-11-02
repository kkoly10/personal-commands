import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {syncDirectory,ownerModeMatches} from '../state-file-platform.mjs';
import {setTimeout as delay} from 'node:timers/promises';

const fail=code=>Object.assign(Error(code),{code});
const hash=/^[a-f0-9]{64}$/;
const statuses=new Set(['connecting','connected','working','reconnecting','replaced','revoked_or_invalid']);
const modes=new Set(['observe','developer','full','unknown']);
const bodyKeys=new Set(['status','deviceId','processId','updatedAt','control','failures','activeCommands','lastDeliveryFailure','reasonCode','resultDeliveryUncertain','telemetry']);
function statusBody(value,{deviceId,pid}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!bodyKeys.has(key))||value.deviceId!==deviceId||value.processId!==pid||!statuses.has(value.status)||typeof value.updatedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.updatedAt)||!Number.isFinite(Date.parse(value.updatedAt))||Buffer.byteLength(JSON.stringify(value))>16384)throw fail('SUPERVISOR_STATUS_INVALID');
 for(const key of ['failures','activeCommands'])if(value[key]!==undefined&&(!Number.isSafeInteger(value[key])||value[key]<0))throw fail('SUPERVISOR_STATUS_INVALID');
 if(value.reasonCode!==undefined&&!/^[A-Z][A-Z0-9_]{0,95}$/.test(value.reasonCode))throw fail('SUPERVISOR_STATUS_INVALID');
 const age=Date.now()-Date.parse(value.updatedAt);if(age>120000||age< -30000)throw fail('SUPERVISOR_STATUS_STALE');
 if(value.control&&(!modes.has(value.control.configuredMode??'unknown')||!modes.has(value.control.effectiveMode)||!/^[A-Z][A-Z0-9_]{0,95}$/.test(value.control.selectionReason??'')||value.control.sourceCommit!==undefined&&value.control.sourceCommit!==null&&!/^[a-f0-9]{40}$/.test(value.control.sourceCommit)))throw fail('SUPERVISOR_STATUS_INVALID');
 return structuredClone(value);
}

// Created only from the verified child entry's private context. Models and
// ordinary worker config cannot select a monitor, nonce or status destination.
export function createSupervisorStatusPublisher(context,{channel=process,timeoutMs=3000}={}){
 if(!context||!hash.test(context.nonce??'')||!hash.test(context.digest??'')||typeof channel.send!=='function')throw fail('SUPERVISOR_STATUS_CONFIGURATION_INVALID');
 let sequence=0,closed=false;const pending=new Map();
 const receive=message=>{
  if(message?.protocol!==1||message.type!=='supervisor-status-ack'||message.nonce!==context.nonce||message.digest!==context.digest||!Number.isSafeInteger(message.sequence))return;
  const entry=pending.get(message.sequence);if(!entry)return;pending.delete(message.sequence);clearTimeout(entry.timer);
  if(message.persisted===true)entry.resolve();else entry.reject(fail('SUPERVISOR_STATUS_WRITE_FAILED'));
 };
 const disconnect=()=>{for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(fail('SUPERVISOR_PARENT_UNAVAILABLE'));}pending.clear();};
 channel.on('message',receive);channel.on('disconnect',disconnect);
 const publish=body=>{
  if(closed||context.orphaned||!channel.connected||sequence===Number.MAX_SAFE_INTEGER)return Promise.reject(fail('SUPERVISOR_PARENT_UNAVAILABLE'));
  const current=++sequence;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{pending.delete(current);reject(fail('SUPERVISOR_STATUS_ACK_UNKNOWN'));},timeoutMs);pending.set(current,{resolve,reject,timer});
   const sent=error=>{if(error){const entry=pending.get(current);if(entry){pending.delete(current);clearTimeout(timer);reject(fail('SUPERVISOR_PARENT_UNAVAILABLE'));}}};
   try{channel.send({protocol:1,type:'supervisor-status',nonce:context.nonce,digest:context.digest,sequence:current,body},sent);}catch(error){sent(error);}
  });
 };
 publish.close=()=>{closed=true;channel.off('message',receive);channel.off('disconnect',disconnect);disconnect();};return publish;
}

// One serial writer lives in the stable start-device monitor, across A→B.
// The native watcher can retain its existing exact monitor PID/path/start check.
export class SupervisorStatusProjection {
 constructor({stateDir,monitorPid=process.pid}){if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)||!Number.isSafeInteger(monitorPid)||monitorPid<1)throw fail('SUPERVISOR_STATUS_CONFIGURATION_INVALID');this.stateDir=stateDir;this.monitorPid=monitorPid;this.serial=Promise.resolve();this.current=null;}
 bind({child,nonce,selection}){
  if(this.current?.active||!Number.isSafeInteger(child?.pid)||!hash.test(nonce??'')||!hash.test(selection?.digest??'')||!hash.test(selection?.treeDigest??'')||!/^[a-f0-9]{40}$/.test(selection?.sourceCommit??''))throw fail('SUPERVISOR_STATUS_CONFIGURATION_INVALID');
  const generation={child,nonce,selection,active:true,sequence:0,last:null};this.current=generation;
  const ack=(message,persisted)=>{try{if(child.connected)child.send({protocol:1,type:'supervisor-status-ack',nonce,digest:selection.digest,sequence:message.sequence,persisted},()=>{});}catch{}};
  return {
   accept:message=>{
    if(message?.protocol!==1||message.type!=='supervisor-status'||message.nonce!==nonce||message.digest!==selection.digest||!Number.isSafeInteger(message.sequence)||message.sequence<=generation.sequence||!generation.active||this.current!==generation)return false;
    let body;try{body=statusBody(message.body,{deviceId:selection.deviceId,pid:child.pid});}catch{ack(message,false);return false;}
    generation.sequence=message.sequence;generation.last=body;
    const write=this.serial.then(async()=>{if(!generation.active||this.current!==generation)throw fail('SUPERVISOR_STATUS_STALE');await this.write(generation,body);ack(message,true);});
    this.serial=write.catch(()=>{ack(message,false);});return true;
   },
   retire:async()=>{
    generation.active=false;await this.serial;
    // A child loss/handoff is not another heartbeat. Invalidate a connected
    // display using its last observed timestamp; never refresh stale telemetry.
    if(this.current===generation&&generation.last&&!['replaced','revoked_or_invalid'].includes(generation.last.status))await this.write(generation,{...generation.last,status:'reconnecting',reasonCode:'SUPERVISOR_PROCESS_EXITED'},{retirement:true}).catch(()=>{});
   }
  };
 }
 async write(generation,body,{retirement=false}={}){
  for(let attempt=0;attempt<4;attempt++){
   try{return await this.writeOnce(generation,body,{retirement});}
   catch(error){if(attempt===3||!['EPERM','EACCES','EBUSY'].includes(error.code)||this.current!==generation||!retirement&&!generation.active)throw error;await delay([20,60,140][attempt]);}
  }
 }
 async writeOnce(generation,body,{retirement=false}={}){
  if(this.current!==generation||!retirement&&!generation.active)throw fail('SUPERVISOR_STATUS_STALE');
  const directory=await fs.lstat(this.stateDir);if(!directory.isDirectory()||directory.isSymbolicLink()||!ownerModeMatches(directory))throw fail('SUPERVISOR_STATUS_DIRECTORY_INVALID');
  const temporary=path.join(this.stateDir,'connection-status.json.'+randomUUID()+'.tmp'),target=path.join(this.stateDir,'connection-status.json');let handle;
  try{
   handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify({...body,processId:this.monitorPid,supervisor:{processId:generation.child.pid,sourceCommit:generation.selection.sourceCommit,releaseDigest:generation.selection.digest,treeDigest:generation.selection.treeDigest}}));await handle.sync();await handle.close();handle=null;
   if(this.current!==generation||!retirement&&!generation.active)throw fail('SUPERVISOR_STATUS_STALE');
   await fs.rename(temporary,target);await syncDirectory(this.stateDir);
  }finally{await handle?.close();await fs.rm(temporary,{force:true}).catch(()=>{});}
 }
}
