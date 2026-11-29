import {fork} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {supervisorChildContext,selectSupervisorRelease,verifySupervisorHandoff} from './supervisor-handoff.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {SupervisorStatusProjection} from './supervisor-status.mjs';
import {watchWindowsDeviceDrain} from './windows-device-drain.mjs';
import {holdMacHttpRecovery} from './mac-http-recovery-hold.mjs';

const fail=code=>{throw updateError(code);};
const hex=/^[a-f0-9]{64}$/;
const recoveryRequiredExit=79;

async function selectedChannelHash(stateDir,selection){
 const file=path.join(stateDir,'release-channel.json');
 let handle;
 try{
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>262144)return null;
  handle=await fs.open(file,'r');
  const opened=await handle.stat();
  if(opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size)return null;
  const buffer=Buffer.alloc(stat.size+1),{bytesRead}=await handle.read(buffer,0,buffer.length,0);
  if(bytesRead!==stat.size)return null;
  const bytes=buffer.subarray(0,bytesRead),{checksum,...channel}=JSON.parse(bytes.toString('utf8'));
  if(checksum!==sha256(canonical(channel))||channel.deviceId!==selection.deviceId||channel.selected?.digest!==selection.digest||
     typeof channel.selected.input?.root!=='string'||path.relative(selection.root,channel.selected.input.root)!=='')return null;
  return sha256(bytes);
 }catch{return null;}
 finally{await handle?.close().catch(()=>{});}
}

// This small installed trampoline holds no endpoint authority and runs no cloud
// poller. Its immutable public trust configuration verifies the selected full
// supervisor before every launch, including a reboot and an update handoff.
export async function runSupervisorBootstrap({config,bootstrap,kind,spawnChild=fork,select=selectSupervisorRelease,verifyHandoff=verifySupervisorHandoff,onLaunch=()=>{},maxHandoffs=1000}={}){
 if(supervisorChildContext())return {handled:false};
 if(!['cloud','http','stdio','browser'].includes(kind)||!Number.isSafeInteger(maxHandoffs)||maxHandoffs<1||maxHandoffs>10000)fail('SUPERVISOR_CONFIGURATION_INVALID');
 const windowsCloud=config.platform==='win32'&&kind==='cloud';
 const projection=windowsCloud?new SupervisorStatusProjection({stateDir:bootstrap.stateDir}):null;
 let currentChild=null,draining=false,count=0;
 const requestDrain=()=>{
  if(draining)return;
  draining=true;
  // Windows child.kill() terminates the process before it can release custody.
  // Disconnect runs the selected supervisor's ordinary orphan retirement.
  try{if(currentChild?.connected)currentChild.disconnect();}catch{} // The native launcher still bounds the wait.
 };
 const drain=windowsCloud?watchWindowsDeviceDrain(bootstrap.stateDir,requestDrain):null;
 const drained=()=>({handled:true,exitCode:0,reason:'SUPERVISOR_DRAIN_REQUESTED',handoffs:count});
 try{
 if(drain){await drain.check();if(draining)return drained();}
 let selection=await select({config,bootstrap});
 for(;;){
  // A→B can happen under one Windows launcher. Bind startup evidence to
  // the selected fork, so a later channel replacement cannot inherit it.
  const releaseChannelSha256=drain?.requestBasename?await selectedChannelHash(bootstrap.stateDir,selection):null;
  if(drain){await drain.check();if(draining)return drained();}
  const nonce=randomBytes(32).toString('hex');
  // NODE_OPTIONS/NODE_PATH can preload code before the verified entry. Never
  // carry them across the trust boundary; ordinary existing owner settings stay.
  const env={...process.env};for(const key of Object.keys(env))if(['node_options','node_path','pc_device_drain_request'].includes(key.toLowerCase()))delete env[key];
  const child=spawnChild(selection.entryPath,[kind,nonce,selection.sourceCommit,selection.digest,selection.deviceId,selection.treeDigest],{execPath:selection.nodePath,execArgv:[],stdio:['inherit','inherit','inherit','ipc'],serialization:'advanced',windowsHide:true,env});
  currentChild=child;
  const exited=new Promise((resolve,reject)=>{child.once('error',()=>reject(updateError('SUPERVISOR_LAUNCH_FAILED')));child.once('exit',(code,signal)=>resolve({code,signal}));});
  // A failed OS spawn has no PID and emits its error asynchronously. Observe
  // that failure before attempting to bind any private status generation.
  if(projection&&!Number.isSafeInteger(child.pid)){await exited;fail('SUPERVISOR_LAUNCH_FAILED');}
  const status=projection?.bind({child,nonce,selection});
  let intent=null;
  let stopping=false;const forward=signal=>{stopping=true;if(windowsCloud)requestDrain();else child.kill(signal);};
  const interrupt=()=>forward('SIGINT'),terminate=()=>forward('SIGTERM');
  process.on('SIGINT',interrupt);process.on('SIGTERM',terminate);
  const receive=message=>{
   if(message?.type==='supervisor-status'){status?.accept(message);return;}
   if(draining||stopping)return;
   if(message?.protocol!==1||message.type!=='supervisor-handoff'||message.nonce!==nonce||message.fromDigest!==selection.digest||!hex.test(message.toDigest??'')||typeof message.requestId!=='string')return;
   if(intent&&(intent.toDigest!==message.toDigest||intent.requestId!==message.requestId))return;
   intent={nonce,requestId:message.requestId,fromDigest:selection.digest,toDigest:message.toDigest,fromPid:child.pid};
  };
  child.on('message',receive);onLaunch({pid:child.pid,supervisorSourceCommit:selection.sourceCommit,supervisorReleaseDigest:selection.digest});
  let outcome;try{outcome=await exited;}
  finally{currentChild=null;child.off('message',receive);process.off('SIGINT',interrupt);process.off('SIGTERM',terminate);await status?.retire();}
  // An unconfirmed crash never starts an older source or fabricates a clean
  // handoff. Existing OS startup recovery may retry the same durable selection.
  // Revocation/supersession wins even if this generation previously proposed
  // an update. A pending handoff must not turn a terminal worker into a retry.
  if(!outcome.signal){
   if([77,78].includes(outcome.code))return {handled:true,exitCode:outcome.code,reason:'SUPERVISOR_PROCESS_TERMINAL',handoffs:count};
   if(windowsCloud&&outcome.code===recoveryRequiredExit)return {handled:true,exitCode:recoveryRequiredExit,reason:'UPDATE_CHANNEL_RECOVERY_REQUIRED',handoffs:count,
    ...(releaseChannelSha256&&{releaseChannelSha256,drainRequestBasename:drain.requestBasename})};
  }
  // The native Mac LaunchAgent uses KeepAlive. Repeatedly starting the
  // same unqualified executor cannot repair missing custody. Keep only
  // the verified monitor alive for this exact recovery-required exit.
  // Neither an ordinary crash nor an unclean handoff authorizes a runtime.
  if(config.platform==='darwin'&&kind==='http'&&!stopping&&!outcome.signal&&outcome.code===recoveryRequiredExit){
   await holdMacHttpRecovery({stateDir:bootstrap.stateDir,selection});
   return {handled:true,exitCode:0,reason:'UPDATE_CHANNEL_RECOVERY_REQUIRED',handoffs:count};
  }
  if(drain){await drain.check();if(draining)return {...drained(),exitCode:outcome.code===0?0:1};}
  if(!intent||stopping)return {handled:true,exitCode:[77,78].includes(outcome.code)?outcome.code:outcome.code===0?0:1,reason:outcome.signal?'SUPERVISOR_PROCESS_SIGNAL':outcome.code===0?null:'SUPERVISOR_PROCESS_FAILED',handoffs:count};
  if(outcome.code!==0||outcome.signal)fail('SUPERVISOR_HANDOFF_UNCONFIRMED');
  const record=await verifyHandoff(bootstrap,intent);
  if(drain){await drain.check();if(draining)return drained();}
  const next=await select({config,bootstrap});
  if(next.digest!==intent.toDigest||next.sourceCommit!==record.toSourceCommit||next.root!==record.toRoot)fail('SUPERVISOR_SELECTION_CHANGED');
  if(++count>maxHandoffs)fail('SUPERVISOR_HANDOFF_LIMIT');
  selection=next;
 }
 }finally{drain?.close();}
}
