import {fork} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {supervisorChildContext,selectSupervisorRelease,verifySupervisorHandoff} from './supervisor-handoff.mjs';
import {updateError} from '../updates/prototype-manifest.mjs';
import {SupervisorStatusProjection} from './supervisor-status.mjs';

const fail=code=>{throw updateError(code);};
const hex=/^[a-f0-9]{64}$/;

// This small installed trampoline holds no endpoint authority and runs no cloud
// poller. Its immutable public trust configuration verifies the selected full
// supervisor before every launch, including a reboot and an update handoff.
export async function runSupervisorBootstrap({config,bootstrap,kind,spawnChild=fork,select=selectSupervisorRelease,verifyHandoff=verifySupervisorHandoff,onLaunch=()=>{},maxHandoffs=1000}={}){
 if(supervisorChildContext())return {handled:false};
 if(!['cloud','http','stdio','browser'].includes(kind)||!Number.isSafeInteger(maxHandoffs)||maxHandoffs<1||maxHandoffs>10000)fail('SUPERVISOR_CONFIGURATION_INVALID');
 let selection=await select({config,bootstrap}),count=0;
 const projection=config.platform==='win32'&&kind==='cloud'?new SupervisorStatusProjection({stateDir:bootstrap.stateDir}):null;
 for(;;){
  const nonce=randomBytes(32).toString('hex');
  // NODE_OPTIONS/NODE_PATH can preload code before the verified entry. Never
  // carry them across the trust boundary; ordinary existing owner settings stay.
  const env={...process.env};for(const key of Object.keys(env))if(['node_options','node_path'].includes(key.toLowerCase()))delete env[key];
  const child=spawnChild(selection.entryPath,[kind,nonce,selection.sourceCommit,selection.digest,selection.deviceId,selection.treeDigest],{execPath:selection.nodePath,execArgv:[],stdio:['inherit','inherit','inherit','ipc'],serialization:'advanced',windowsHide:true,env});
  const exited=new Promise((resolve,reject)=>{child.once('error',()=>reject(updateError('SUPERVISOR_LAUNCH_FAILED')));child.once('exit',(code,signal)=>resolve({code,signal}));});
  // A failed OS spawn has no PID and emits its error asynchronously. Observe
  // that failure before attempting to bind any private status generation.
  if(projection&&!Number.isSafeInteger(child.pid)){await exited;fail('SUPERVISOR_LAUNCH_FAILED');}
  const status=projection?.bind({child,nonce,selection});
  let intent=null;
  let stopping=false;const forward=signal=>{stopping=true;child.kill(signal);};
  const interrupt=()=>forward('SIGINT'),terminate=()=>forward('SIGTERM');
  process.on('SIGINT',interrupt);process.on('SIGTERM',terminate);
  const receive=message=>{
   if(message?.type==='supervisor-status'){status?.accept(message);return;}
   if(message?.protocol!==1||message.type!=='supervisor-handoff'||message.nonce!==nonce||message.fromDigest!==selection.digest||!hex.test(message.toDigest??'')||typeof message.requestId!=='string')return;
   if(intent&&(intent.toDigest!==message.toDigest||intent.requestId!==message.requestId))return;
   intent={nonce,requestId:message.requestId,fromDigest:selection.digest,toDigest:message.toDigest,fromPid:child.pid};
  };
  child.on('message',receive);onLaunch({pid:child.pid,supervisorSourceCommit:selection.sourceCommit,supervisorReleaseDigest:selection.digest});
  let outcome;try{outcome=await exited;}
  finally{child.off('message',receive);process.off('SIGINT',interrupt);process.off('SIGTERM',terminate);await status?.retire();}
  // An unconfirmed crash never starts an older source or fabricates a clean
  // handoff. Existing OS startup recovery may retry the same durable selection.
  // Revocation/supersession wins even if this generation previously proposed
  // an update. A pending handoff must not turn a terminal worker into a retry.
  if([77,78].includes(outcome.code)&&!outcome.signal)return {handled:true,exitCode:outcome.code,reason:'SUPERVISOR_PROCESS_TERMINAL',handoffs:count};
  if(!intent||stopping)return {handled:true,exitCode:[77,78].includes(outcome.code)?outcome.code:outcome.code===0?0:1,reason:outcome.signal?'SUPERVISOR_PROCESS_SIGNAL':outcome.code===0?null:'SUPERVISOR_PROCESS_FAILED',handoffs:count};
  if(outcome.code!==0||outcome.signal)fail('SUPERVISOR_HANDOFF_UNCONFIRMED');
  const record=await verifyHandoff(bootstrap,intent);
  const next=await select({config,bootstrap});
  if(next.digest!==intent.toDigest||next.sourceCommit!==record.toSourceCommit||next.root!==record.toRoot)fail('SUPERVISOR_SELECTION_CHANGED');
  if(++count>maxHandoffs)fail('SUPERVISOR_HANDOFF_LIMIT');
  selection=next;
 }
}
