import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {watch as watchState} from 'node:fs';
import path from 'node:path';
import {fork} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {jsonStable} from '../utils.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const fail=code=>Object.assign(Error(code),{code});
const hash=/^[a-f0-9]{64}$/;
export const currentRuntimeChild=fileURLToPath(new URL('./runtime-child.mjs',import.meta.url));
const inheritedEnvironment=new Set(['path','home','userprofile','homedrive','homepath','temp','tmp','tmpdir','systemroot','windir','systemdrive','comspec','localappdata','appdata','programdata','programfiles','programfiles(x86)','programw6432','processor_architecture','username','userdomain','user','logname','shell','lang','lc_all','lc_ctype','__cf_user_text_encoding','display','xdg_runtime_dir']);
export function runtimeChildEnvironment(environment=process.env){return Object.fromEntries(Object.entries(environment).filter(([name,value])=>inheritedEnvironment.has(name.toLowerCase())&&typeof value==='string'));}

// Opt-in host composition only. Installed bootstrap is deliberately unchanged.
// The existing DeviceWorker remains the sole cloud transport and session owner.
export class RuntimeBridge {
  #stages=new WeakMap();
  #historicalUnknownJobs=new Set();
  get historicalUnknownCount(){return this.#historicalUnknownJobs.size;}
  constructor({config,deviceToken,stateDir,verifyRelease,spawnChild=fork,controlTimeoutMs=10000,readinessTimeoutMs=30000,onRuntimeActivated=async()=>{},assertHostAuthority=()=>{},beforeRuntimeEnable=async()=>{},hosted=null,authorityCustody=null,custodyDirectory=null}){
    if(typeof verifyRelease!=='function'||typeof onRuntimeActivated!=='function'||typeof assertHostAuthority!=='function'||typeof beforeRuntimeEnable!=='function'||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||typeof deviceToken!=='string'||deviceToken.length<24||!Number.isSafeInteger(controlTimeoutMs)||controlTimeoutMs<1||controlTimeoutMs>60000||!Number.isSafeInteger(readinessTimeoutMs)||readinessTimeoutMs<1||readinessTimeoutMs>60000)throw fail('RUNTIME_BRIDGE_CONFIGURATION_INVALID');
    this.config=config;this.deviceToken=deviceToken;this.stateDir=stateDir;this.verifyRelease=verifyRelease;this.spawnChild=spawnChild;this.controlTimeoutMs=controlTimeoutMs;this.readinessTimeoutMs=readinessTimeoutMs;this.onRuntimeActivated=onRuntimeActivated;this.assertHostAuthority=assertHostAuthority;this.beforeRuntimeEnable=beforeRuntimeEnable;this.hosted=hosted;this.authorityCustody=authorityCustody;this.custodyDirectory=custodyDirectory;
    this.generation=0;this.active=null;this.ownedPeers=new Set();this.verifiedRuntimeRoots=new Set();this.pendingJobs=new Set();this.awaitingDelivery=new Map();this.unknownJobs=new Set();this.deliveryUnknownJobs=new Set();this.transition=null;this.unavailable=false;
  }
  async init({historicalUnknown=[]}={}){
    // Supplied only by the installed controller after signature, device and
    // historical repair validation. Keep exact unknown rows in the journal;
    // no result receipt or clean retirement is manufactured.
    if(!Array.isArray(historicalUnknown)||historicalUnknown.length>64||
      historicalUnknown.some((r,i)=>!r||Object.keys(r).sort().join(',')!=='name,sha256'||
        !/^[a-f0-9]{64}\.json$/.test(r.name??'')||!hash.test(r.sha256??'')||i>0&&historicalUnknown[i-1].name>=r.name))throw fail('RUNTIME_HISTORICAL_UNKNOWN_INVALID');
    if(historicalUnknown.length&&(!this.hosted||this.config.platform!=='darwin'))throw fail('RUNTIME_HISTORICAL_UNKNOWN_INVALID');
    const historical=new Map(historicalUnknown.map(r=>[r.name,r.sha256]));
    await fs.mkdir(this.stateDir,{recursive:true,mode:0o700});
    await this.#assertStore();
    const entries=await fs.opendir(this.stateDir);
    for await(const entry of entries){
      const name=entry.name;
      if(!/^[a-f0-9]{64}\.json$/.test(name))throw fail('RUNTIME_DISPATCH_STORE_INVALID');
      const {row,sha256}=await this.#readIntent(name,{checkStore:false});
      if(historical.has(name)){
        if(row.state!=='unknown'||row.resultSha256!==undefined||historical.get(name)!==sha256)throw fail('RUNTIME_HISTORICAL_UNKNOWN_INVALID');
        this.#historicalUnknownJobs.add(row.jobSha256);historical.delete(name);continue;
      }
      // A saved result proves the runtime call finished. A lost cloud delivery
      // acknowledgement still needs its replay tombstone, but no longer needs
      // to hold the runtime generation or strand the installed host on reboot.
      if(row.state!=='completed'){
        const terminalDeliveryUnknown=row.resultSha256!==undefined&&['awaiting_delivery','unknown'].includes(row.state);
        const target=terminalDeliveryUnknown?this.deliveryUnknownJobs:this.unknownJobs;
        if(target.size<10000)target.add(row.jobSha256);
        else if(terminalDeliveryUnknown)this.deliveryUnknownOverflow=true;
        else{this.unknownOverflow=true;this.unavailable=true;}
      }
    }
    if(historical.size)throw fail('RUNTIME_HISTORICAL_UNKNOWN_INVALID');
    this.controlEpoch=0;this.controlFaulted=false;
    try{this.controlWatcher=watchState(this.config.stateDir,{persistent:false},(_event,name)=>{if(name==null||['PRIVATE_HUMAN','PRIVATE_REMOTE.json','CONNECTION_PAUSED','full-control.json',path.basename(this.config.killSwitchFile)].includes(String(name)))this.controlEpoch++;});this.controlWatcher.on('error',()=>{this.controlFaulted=true;this.controlEpoch++;});}catch{this.controlFaulted=true;}
    return this;
  }
  async #assertStore(){
    let directory=path.resolve(this.stateDir);
    for(;;){const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink()||directory===path.resolve(this.stateDir)&&!ownerModeMatches(stat))throw fail('RUNTIME_DISPATCH_STORE_INVALID');const parent=path.dirname(directory);if(parent===directory)break;directory=parent;}
  }
  async #readIntent(name,{checkStore=true}={}){
    if(checkStore)await this.#assertStore();
    const file=path.join(this.stateDir,name),before=await fs.lstat(file);let handle;
    try{
      if(!before.isFile()||before.isSymbolicLink()||before.size>2048||!ownerModeMatches(before))throw Error();
      handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const after=await handle.stat();
      if(after.ino!==before.ino||after.dev!==before.dev||!after.isFile()||after.size>2048)throw Error();
      const raw=await handle.readFile();const row=JSON.parse(raw);
      if(row.version!==1||row.jobSha256+'.json'!==name||!hash.test(row.dispatchSha256??'')||!Number.isSafeInteger(row.generation)||row.generation<1||!['intent','awaiting_delivery','completed','unknown'].includes(row.state)||Object.keys(row).some(k=>!['version','jobSha256','dispatchSha256','generation','state','resultSha256'].includes(k))||row.resultSha256!==undefined&&!hash.test(row.resultSha256))throw Error();
      return {row,sha256:sha(raw)};
    }catch{throw fail('RUNTIME_DISPATCH_STORE_INVALID');}finally{await handle?.close();}
  }
  async #writeIntent(row,{reserve=false}={}){
    await this.#assertStore();
    const file=path.join(this.stateDir,row.jobSha256+'.json'),temporary=reserve?file:file+'.'+randomUUID()+'.tmp';let handle;
    try{handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify(row));await handle.sync();await handle.close();handle=null;if(!reserve)await fs.rename(temporary,file);await syncDirectory(this.stateDir);}
    finally{await handle?.close();if(!reserve)await fs.rm(temporary,{force:true}).catch(()=>{});}
  }
  #child(childPath,releaseDigest,releaseInput,verified={}){
    if(verified.runtimeRoot)this.verifiedRuntimeRoots.add(path.resolve(verified.runtimeRoot));
    const custody=this.authorityCustody?.(),authorityFd=custody?.lockFile?.fd;
    const child=this.spawnChild(childPath,[],{stdio:['ignore','ignore','ignore','ipc',...(Number.isInteger(authorityFd)&&authorityFd>=0?[authorityFd]:[])],serialization:'advanced',windowsHide:true,env:runtimeChildEnvironment(),execArgv:[]});
    const peer={child,generation:++this.generation,nonce:randomBytes(32).toString('hex'),custodyId:randomUUID(),sequence:0,pending:new Map(),releaseDigest,releaseInput,childPath,verified:structuredClone(verified),dead:false,state:'preflight',initializationStarted:false,authorityFd:Number.isInteger(authorityFd)&&authorityFd>=0};
    this.ownedPeers.add(peer);
    // IPC server-handle custody can keep Node's parent-side 'close' bookkeeping
    // alive after the actual child exited. Stdout/stderr are ignored; process
    // 'exit' is the OS retirement observation used here, never a guessed PID.
    peer.exited=new Promise(resolve=>child.once('exit',()=>{peer.dead=true;this.ownedPeers.delete(peer);resolve();for(const entry of peer.pending.values())entry.reject(fail('RUNTIME_CHILD_OUTCOME_UNKNOWN'));peer.pending.clear();}));
    child.on('error',()=>{for(const entry of peer.pending.values())entry.reject(fail('RUNTIME_CHILD_OUTCOME_UNKNOWN'));peer.pending.clear();});
    child.on('message',message=>{
      if(!message||message.protocol!==1||message.generation!==peer.generation||message.nonce!==peer.nonce||!Number.isSafeInteger(message.sequence))return;
      const entry=peer.pending.get(message.sequence);if(!entry)return;
      if(message.type==='accepted'){entry.accepted=true;return;}
      if(message.type!=='result'&&message.type!=='error')return;
      peer.pending.delete(message.sequence);
      if(message.type==='error')entry.reject(Object.assign(fail(/^[A-Z][A-Z0-9_]{1,95}$/.test(message.error?.code??'')?message.error.code:'RUNTIME_CHILD_FAILED'),{runtimeResponseConfirmed:true}));
      else entry.resolve(message.result);
    });
    return peer;
  }
  // These operations sample durable readiness (including the bounded native
  // maintenance observer). Other controls, exit waits and job deadlines retain
  // their existing independent budgets.
  #rpc(peer,type,body={},timeoutMs=['enable','metadata','quiesce','retire','quiesceForShutdown','retireForShutdown'].includes(type)?this.readinessTimeoutMs:this.controlTimeoutMs,sendHandle=undefined){
    if(peer.dead||!peer.child.connected)return Promise.reject(fail('RUNTIME_CHILD_OUTCOME_UNKNOWN'));
    const sequence=++peer.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{peer.pending.delete(sequence);reject(fail('RUNTIME_CHILD_OUTCOME_UNKNOWN'));},Math.max(1,timeoutMs));
      const done=fn=>value=>{clearTimeout(timer);fn(value);};
      peer.pending.set(sequence,{resolve:done(resolve),reject:done(reject),accepted:false});
      peer.child.send({protocol:1,generation:peer.generation,nonce:peer.nonce,sequence,type,...body},sendHandle,error=>{if(error){peer.pending.delete(sequence);clearTimeout(timer);reject(fail('RUNTIME_CHILD_OUTCOME_UNKNOWN'));}});
    });
  }
  async stageVerifiedRelease(input){
    this.assertHostAuthority();
    if(this.unavailable||this.cleanupPending)throw fail('RUNTIME_BRIDGE_UNAVAILABLE');
    const verified=await this.verifyRelease(input,{purpose:'stage'});
    this.assertHostAuthority();
    if(!verified||typeof verified.childPath!=='string'||!path.isAbsolute(verified.childPath)||!hash.test(verified.releaseDigest??''))throw fail('RUNTIME_RELEASE_NOT_VERIFIED');
    this.#validateDescriptor(verified);
    const peer=this.#child(verified.childPath,verified.releaseDigest,input,verified);
    try{const result=await this.#rpc(peer,'preflight');this.assertHostAuthority();if(result?.state!=='preflight'||result.protocol!==1)throw fail('RUNTIME_CANDIDATE_PREFLIGHT_INVALID');}
    catch(error){await this.#disposeDormant(peer);throw error;}
    const handle=Object.freeze({releaseDigest:verified.releaseDigest,pid:peer.child.pid,generation:peer.generation});this.#stages.set(handle,peer);return handle;
  }
  activateVerifiedRelease(handle,{recoveredEnableGuard=null}={}){
    if(this.transition)return Promise.resolve({decision:'defer',reason:'RUNTIME_TRANSITION_ACTIVE'});
    const peer=this.#stages.get(handle);if(!peer||peer.dead||peer.state!=='preflight')return Promise.reject(fail('RUNTIME_STAGE_INVALID'));
    let release;const barrier=new Promise(resolve=>{release=resolve;});this.transition=barrier;
    return this.#activate(peer,recoveredEnableGuard).finally(()=>{this.transition=null;release();});
  }
  async #activate(peer,recoveredEnableGuard){
    this.assertHostAuthority();
    const old=this.active,controlEpoch=this.controlEpoch;
    await this.#revalidate(peer);
    this.assertHostAuthority();
    if(this.controlFaulted)return {decision:'defer',reason:'RUNTIME_OWNER_CONTROLS_UNAVAILABLE'};
    if(this.unavailable||this.unknownJobs.size)return {decision:'defer',reason:'RUNTIME_OUTCOME_UNKNOWN'};
    if(this.pendingJobs.size||this.awaitingDelivery.size)return {decision:'defer',reason:'RUNTIME_BUSY'};
    if(old){
      let quiesced;
      try{quiesced=await this.#rpc(old,'quiesce');}
      catch(error){await this.#rpc(old,'resume').catch(()=>{this.unavailable=true;});throw error;}
      if(quiesced?.decision!=='quiesced')return {decision:'defer',reason:quiesced?.reason??'RUNTIME_RESOURCES_BUSY',...(quiesced?.readiness?{readiness:quiesced.readiness}:{})};
      try{this.assertHostAuthority();}catch(error){await this.#rpc(old,'resume');throw error;}
      if(this.controlEpoch!==controlEpoch){await this.#rpc(old,'resume');return {decision:'defer',reason:'RUNTIME_OWNER_CONTROLS_CHANGED'};}
      try{
        const retired=await this.#rpc(old,'retire');
        if(retired?.decision!=='retired')return {decision:'defer',reason:'RUNTIME_RESOURCES_CHANGED',...(retired?.readiness?{readiness:retired.readiness}:{})};
        await this.#waitExit(old);
      }catch(error){this.unavailable=true;throw error;}
      this.active=null;
    }
    try{
      this.assertHostAuthority();
      await this.#revalidate(peer);
      await this.#activatePeer(peer,controlEpoch,'activation',recoveredEnableGuard);
      this.active=peer;const metadataPublication=await this.#publishActiveMetadata();return {decision:'activated',metadataPublication,pid:peer.child.pid,generation:peer.generation,releaseDigest:peer.releaseDigest};
    }catch(error){
      if(!old&&recoveredEnableGuard&&error.code==='RUNTIME_WINDOWS_IDLE_RESTART_HELD'&&error.preAdmissionRetired===true)
        return {decision:'defer',reason:error.code,preAdmissionRetired:true};
      this.unavailable=true;
      // Activation initializes with routine admission paused and no dispatched
      // jobs. Only a confirmed exit before enable can authorize rollback.
      if(old&&peer.state!=='enabling'&&peer.state!=='active'&&!this.unknownJobs.size&&!this.pendingJobs.size){
        try{
          if(!peer.initializationStarted)await this.#disposeDormant(peer);
          await this.#waitExit(peer);
          this.assertHostAuthority();
          const verified=await this.verifyRelease(old.releaseInput,{purpose:'rollback',expectedReleaseDigest:old.releaseDigest});
          this.assertHostAuthority();
          if(verified?.childPath!==old.childPath||verified.releaseDigest!==old.releaseDigest)throw fail('RUNTIME_ROLLBACK_RELEASE_CHANGED');
          this.#validateDescriptor(verified);
          const restored=this.#child(verified.childPath,verified.releaseDigest,old.releaseInput,verified),epoch=this.controlEpoch;
          try{
            await this.#rpc(restored,'preflight');await this.#activatePeer(restored,epoch,'rollback');
            this.active=restored;const metadataPublication=await this.#publishActiveMetadata();this.unavailable=false;return {decision:'rolled_back',metadataPublication,failureCode:error.code??'RUNTIME_ACTIVATION_UNCONFIRMED',pid:restored.child.pid,generation:restored.generation,releaseDigest:restored.releaseDigest};
          }catch(restoreError){if(!restored.initializationStarted)await this.#disposeDormant(restored);throw restoreError;}
        }catch(rollbackError){throw fail(rollbackError.code??'RUNTIME_ROLLBACK_UNCONFIRMED');}
      }
      throw error;
    }
  }
  #waitExit(peer){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(fail('RUNTIME_RETIREMENT_UNCONFIRMED')),this.controlTimeoutMs);peer.exited.then(()=>{clearTimeout(timer);resolve();});});}
  async #stopPrepared(peer){
    const stopped=await this.#rpc(peer,'stopPrepared');
    if(stopped?.state!=='stopped')throw fail('RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED');
    await this.#waitExit(peer);
  }
  async #disposeDormant(peer){
    if(peer.dead)return;
    if(peer.initializationStarted||peer===this.active)throw fail('RUNTIME_CANDIDATE_NOT_DORMANT');
    peer.state='cleanup_pending';
    try{peer.child.kill();await this.#waitExit(peer);}catch{if(!this.unavailable)this.cleanupOnlyUnavailable=true;this.unavailable=true;throw fail('RUNTIME_CANDIDATE_CLEANUP_UNCONFIRMED');}
  }
  #validateDescriptor(verified){if(verified.sourceCommit!==undefined&&!/^[a-f0-9]{40}$/.test(verified.sourceCommit)||verified.treeDigest!==undefined&&!hash.test(verified.treeDigest)||verified.runtimeRoot!==undefined&&(typeof verified.runtimeRoot!=='string'||!path.isAbsolute(verified.runtimeRoot)))throw fail('RUNTIME_RELEASE_NOT_VERIFIED');}
  async #revalidate(peer,purpose='activation'){const verified=await this.verifyRelease(peer.releaseInput,{purpose,...(purpose==='rollback'?{expectedReleaseDigest:peer.releaseDigest}:{})});this.#validateDescriptor(verified??{});if(verified?.childPath!==peer.childPath||verified.releaseDigest!==peer.releaseDigest||['sourceCommit','treeDigest','runtimeRoot'].some(key=>verified[key]!==peer.verified[key]))throw fail('RUNTIME_RELEASE_CHANGED');}
  #activationConfig(peer){
    const config={...this.config};
    delete config.runtimeProvenanceRoot;config.release=null;
    config.runtimeProvenance={state:'unrecorded',sourceVerified:false,nativeVerified:false,immutableRelease:false,publisherAuthenticated:false};
    if(peer.verified.sourceCommit){
      config.release={sourceCommit:peer.verified.sourceCommit,treeDigest:peer.verified.treeDigest??null,releaseDigest:peer.releaseDigest};
      config.runtimeProvenance={state:'verified_runtime_tree',sourceCommit:peer.verified.sourceCommit,sourceVerified:true,nativeVerified:false,immutableRelease:false,publisherAuthenticated:false};
    }
    config.protectedRoots=[...new Set([...(config.protectedRoots??[]),...this.verifiedRuntimeRoots])];
    return config;
  }
  async #activatePeer(peer,controlEpoch,purpose='activation',recoveredEnableGuard=null){
    this.assertHostAuthority();
    const custody=this.authorityCustody?.();
    peer.state='activating';peer.initializationStarted=true;const result=await this.#rpc(peer,'activate',{config:this.#activationConfig(peer),deviceToken:this.deviceToken,...(this.hosted?{hosted:{...this.hosted,authorityFd:peer.authorityFd,custodyFile:path.join(this.custodyDirectory,peer.custodyId+'.json'),custodyId:peer.custodyId,releaseDigest:peer.releaseDigest}}:{})},this.controlTimeoutMs,custody?.server);
    if(result?.state!=='prepared')throw fail('RUNTIME_ACTIVATION_UNCONFIRMED');peer.state='prepared';
    try{
      await this.#revalidate(peer,purpose);this.assertHostAuthority();
      await recoveredEnableGuard?.();
      if(this.controlFaulted||controlEpoch!==this.controlEpoch)throw fail('RUNTIME_OWNER_CONTROLS_CHANGED');
      await this.beforeRuntimeEnable(structuredClone({...peer.verified,releaseDigest:peer.releaseDigest,input:peer.releaseInput,pid:peer.child.pid,generation:peer.generation,...(this.hosted?{custodyId:peer.custodyId}:{})}),{purpose});
      this.assertHostAuthority();
      await recoveredEnableGuard?.();
      if(this.controlFaulted||controlEpoch!==this.controlEpoch)throw fail('RUNTIME_OWNER_CONTROLS_CHANGED');
    }catch(error){
      await this.#stopPrepared(peer);
      if(recoveredEnableGuard&&['RUNTIME_WINDOWS_IDLE_RESTART_HELD','RUNTIME_OWNER_CONTROLS_CHANGED'].includes(error.code)){
        const blocked=fail('RUNTIME_WINDOWS_IDLE_RESTART_HELD');blocked.preAdmissionRetired=true;throw blocked;
      }
      throw error;
    }
    peer.state='enabling';let enabled;
    try{enabled=await this.#rpc(peer,'enable',recoveredEnableGuard?{windowsIdleRestart:true}:{});}
    catch(error){
      // Only this fixed child response is issued before enabling admission.
      // Timeouts or unacknowledged enable never authorize restoration.
      if(recoveredEnableGuard&&error.code==='RUNTIME_WINDOWS_IDLE_RESTART_HELD'&&error.runtimeResponseConfirmed===true){
        await this.#stopPrepared(peer);error.preAdmissionRetired=true;
      }
      throw error;
    }
    if(enabled?.state!=='active'||!Array.isArray(enabled.metadata?.tools)||enabled.metadata.tools.length>1000)throw fail('RUNTIME_ACTIVATION_UNCONFIRMED');peer.metadata=enabled.metadata;peer.state='active';
  }
  async call(tool,args,invocation={}){
    if(this.transition)await this.transition;
    this.assertHostAuthority();
    const {requestId,deadline,principal}=invocation.deviceJob??{};
    if(typeof requestId!=='string'||!requestId||requestId.length>256||!Number.isSafeInteger(deadline)||!hash.test(principal??'')||invocation.clientId!=='hub-'+principal)throw fail('RUNTIME_JOB_METADATA_INVALID');
    if(Date.now()>=deadline)throw fail('DEVICE_COMMAND_EXPIRED');
    if(invocation.signal?.aborted)throw fail('ACTION_CANCELLED');
    if(this.unavailable||!this.active||this.active.dead)throw fail('RUNTIME_BRIDGE_UNAVAILABLE');
    const peer=this.active,jobSha256=sha(requestId),row={version:1,jobSha256,dispatchSha256:sha(jsonStable({tool,args,requestId,deadline,principal,...(invocation.adminJob?{adminJob:invocation.adminJob}:{})})),generation:peer.generation,state:'intent'};
    // Reserve synchronously from the caller's perspective before any fs await;
    // replacement therefore cannot overtake a just-admitted dispatch.
    if(this.#historicalUnknownJobs.has(jobSha256)||this.pendingJobs.has(jobSha256))throw fail('RUNTIME_JOB_ALREADY_DISPATCHED');
    this.pendingJobs.add(jobSha256);
    try{
      try{await this.#writeIntent(row,{reserve:true});}catch(error){if(error.code==='EEXIST')throw fail('RUNTIME_JOB_ALREADY_DISPATCHED');throw error;}
      try{
        this.assertHostAuthority();
        const cancel=()=>{void this.#rpc(peer,'cancelOperation',{requestId}).catch(()=>{});};
        invocation.signal?.addEventListener('abort',cancel,{once:true});
        let result;try{const pending=this.#rpc(peer,'call',{tool,args,invocation:{clientId:invocation.clientId,deviceJob:{requestId,deadline,principal},...(invocation.adminJob?{adminJob:invocation.adminJob}:{})}},deadline-Date.now());if(invocation.signal?.aborted)cancel();result=await pending;}
        finally{invocation.signal?.removeEventListener('abort',cancel);}
        const completed={...row,state:invocation.deviceJob.deliveryTracked===true?'awaiting_delivery':'completed',resultSha256:sha(jsonStable(result))};
        await this.#writeIntent(completed);if(completed.state==='awaiting_delivery')this.awaitingDelivery.set(jobSha256,completed);return result;
      }catch(error){
        if(error.runtimeResponseConfirmed===true){
          const completed={...row,state:invocation.deviceJob.deliveryTracked===true?'awaiting_delivery':'completed',resultSha256:sha(jsonStable({error:{code:error.code}}))};
          try{await this.#writeIntent(completed);if(completed.state==='awaiting_delivery')this.awaitingDelivery.set(jobSha256,completed);}
          catch(persistenceError){this.unknownJobs.add(jobSha256);throw persistenceError;}
          throw error;
        }
        this.unknownJobs.add(jobSha256);try{this.assertHostAuthority();await this.#writeIntent({...row,state:'unknown'});}catch{}throw error;
      }
    }finally{this.pendingJobs.delete(jobSha256);}
  }
  get childPid(){return this.active?.child.pid??null;}
  get cleanupPending(){return [...this.ownedPeers].some(peer=>peer!==this.active&&(peer.state==='cleanup_pending'||peer.initializationStarted));}
  ownedRuntimeProcesses(){return [...this.ownedPeers].map(peer=>({pid:peer.child.pid??null,generation:peer.generation,state:peer.state,releaseDigest:peer.releaseDigest,initializationStarted:peer.initializationStarted,active:peer===this.active}));}
  activeRuntimeMetadata(){if(!this.active)return null;return structuredClone({...this.active.metadata,pid:this.active.child.pid,generation:this.active.generation,releaseDigest:this.active.releaseDigest});}
  async controlStatus(){
    if(this.transition)await this.transition;
    this.assertHostAuthority();const peer=this.active;
    if(this.unavailable||!peer||peer.dead)throw fail('RUNTIME_BRIDGE_UNAVAILABLE');
    const value=await this.#rpc(peer,'controlStatus',{},Math.min(3000,this.controlTimeoutMs));
    this.assertHostAuthority();
    if(peer!==this.active||!value||Object.keys(value).sort().join(',')!=='configuredMode,effectiveMode,selectionReason,sourceCommit'||!['observe','developer','full'].includes(value.configuredMode)||!['observe','developer','full'].includes(value.effectiveMode)||!/^[A-Z][A-Z0-9_]{0,95}$/.test(value.selectionReason??'')||value.sourceCommit!==null&&!/^[a-f0-9]{40}$/.test(value.sourceCommit??''))throw fail('RUNTIME_CONTROL_STATUS_INVALID');
    return value;
  }
  async #publishActiveMetadata(){try{await this.onRuntimeActivated(this.activeRuntimeMetadata());this.metadataPublicationPending=false;return 'confirmed';}catch{this.metadataPublicationPending=true;return 'pending';}}
  refreshActiveRuntimeMetadata(){
    if(this.transition)return this.transition.then(()=>this.refreshActiveRuntimeMetadata());
    let release;this.transition=new Promise(resolve=>{release=resolve;});
    return this.#refreshMetadata().finally(()=>{this.transition=null;release();});
  }
  async #refreshMetadata(){if(!this.active||this.active.dead)throw fail('RUNTIME_BRIDGE_UNAVAILABLE');const peer=this.active,metadata=await this.#rpc(peer,'metadata');if(this.active!==peer||!Array.isArray(metadata?.tools)||metadata.tools.length>1000)throw fail('RUNTIME_METADATA_CHANGED');peer.metadata=metadata;return {metadataPublication:await this.#publishActiveMetadata(),metadata:this.activeRuntimeMetadata()};}
  deviceResultEvidence(requestId){
    this.assertHostAuthority();const row=this.awaitingDelivery.get(sha(requestId));
    return row?{generation:row.generation,dispatchSha256:row.dispatchSha256,resultSha256:row.resultSha256}:null;
  }
  async inspectRecoveredResult(requestId,evidence){
    this.assertHostAuthority();const key=sha(requestId);
    if(this.pendingJobs.has(key)||this.awaitingDelivery.has(key)||this.#historicalUnknownJobs.has(key))throw fail('RUNTIME_RESULT_RECOVERY_UNAVAILABLE');
    const {row}=await this.#readIntent(key+'.json');
    if(!['completed','awaiting_delivery','unknown'].includes(row.state)||!row.resultSha256||row.generation!==evidence?.generation||row.dispatchSha256!==evidence?.dispatchSha256||row.resultSha256!==evidence?.resultSha256)throw fail('RUNTIME_RESULT_RECOVERY_MISMATCH');
    this.assertHostAuthority();return row;
  }
  async noteRecoveredResult(requestId,evidence){
    const row=await this.inspectRecoveredResult(requestId,evidence);
    if(row.state!=='completed')await this.#writeIntent({...row,state:'completed'});
    this.assertHostAuthority();this.deliveryUnknownJobs.delete(row.jobSha256);
  }
  async noteDeviceJobDelivery(requestId,{confirmed}={}){
    const key=sha(requestId),row=this.awaitingDelivery.get(key);if(!row)return;
    try{
      await this.#writeIntent({...row,state:confirmed===true?'completed':'unknown'});
      if(confirmed!==true){if(this.deliveryUnknownJobs.size<10000)this.deliveryUnknownJobs.add(key);else this.deliveryUnknownOverflow=true;}
    }
    catch(error){this.unknownJobs.add(key);throw error;}
    finally{this.awaitingDelivery.delete(key);}
  }
  // Trusted installed-host ingress only. Identity is verified by the parent
  // registry and restored again by the child; caller-selected deviceJob fields
  // cannot reach this path. It shares the replacement fence and durable unknown
  // outcome hold with cloud dispatch without inventing cloud delivery ACKs.
  async hostOperation(operation,{identity,requestId=randomUUID(),deadline=Date.now()+30*60_000,signal}={}){
    if(!this.hosted)throw fail('RUNTIME_HOST_OPERATION_UNAVAILABLE');
    if(this.transition)await this.transition;
    this.assertHostAuthority();
    if(this.unavailable||!this.active||this.active.dead)throw fail('RUNTIME_BRIDGE_UNAVAILABLE');
    if(typeof requestId!=='string'||!requestId||requestId.length>200||!Number.isSafeInteger(deadline)||Date.now()>=deadline)throw fail('RUNTIME_HOST_OPERATION_INVALID');
    if(signal?.aborted)throw fail('ACTION_CANCELLED');
    const peer=this.active,jobSha256=sha('host:'+requestId),row={version:1,jobSha256,dispatchSha256:sha(jsonStable({operation,identity,requestId,deadline})),generation:peer.generation,state:'intent'};
    if(this.#historicalUnknownJobs.has(jobSha256)||this.pendingJobs.has(jobSha256))throw fail('RUNTIME_JOB_ALREADY_DISPATCHED');
    this.pendingJobs.add(jobSha256);
    try{
      try{await this.#writeIntent(row,{reserve:true});}catch(error){if(error.code==='EEXIST')throw fail('RUNTIME_JOB_ALREADY_DISPATCHED');throw error;}
      try{
        this.assertHostAuthority();const cancel=()=>{void this.#rpc(peer,'cancelOperation',{requestId}).catch(()=>{});};signal?.addEventListener('abort',cancel,{once:true});
        let result;try{const pending=this.#rpc(peer,'hostOperation',{requestId,deadline,identity,operation},deadline-Date.now());if(signal?.aborted)cancel();result=await pending;}
        finally{signal?.removeEventListener('abort',cancel);}
        await this.#writeIntent({...row,state:'completed',resultSha256:sha(jsonStable(result))});return result;
      }catch(error){
        if(error.runtimeResponseConfirmed===true){try{await this.#writeIntent({...row,state:'completed',resultSha256:sha(jsonStable({error:{code:error.code}}))});}catch(persistenceError){this.unknownJobs.add(jobSha256);throw persistenceError;}throw error;}
        this.unknownJobs.add(jobSha256);try{this.assertHostAuthority();await this.#writeIntent({...row,state:'unknown'});}catch{}throw error;
      }
    }finally{this.pendingJobs.delete(jobSha256);}
  }
  async discardStage(handle){const peer=this.#stages.get(handle);if(!peer||peer.initializationStarted)throw fail('RUNTIME_STAGE_INVALID');await this.#disposeDormant(peer);this.#stages.delete(handle);}
  async cleanupDormantCandidates(){
    if(this.transition)return {decision:'defer',reason:'RUNTIME_TRANSITION_ACTIVE'};
    for(const peer of this.ownedPeers)if(!peer.initializationStarted&&peer!==this.active)await this.#disposeDormant(peer);
    // A failed dormant-only termination did not dispatch any new generation.
    // Clear only that specific hold after every dormant exit is confirmed;
    // activation/IPC/receipt uncertainty never uses this recovery path.
    if(this.cleanupOnlyUnavailable&&!this.cleanupPending){this.assertHostAuthority();this.cleanupOnlyUnavailable=false;this.unavailable=false;}
    return {decision:this.cleanupPending?'defer':'cleaned',cleanupPending:this.cleanupPending};
  }
  // Only terminal shutdown permits idle retirement under local control holds.
  retire({shutdownOnly=false}={}){
    if(this.unavailable||this.cleanupPending||this.pendingJobs.size||this.awaitingDelivery.size||this.unknownJobs.size||this.transition)return Promise.resolve({decision:'defer'});
    let release;this.transition=new Promise(resolve=>{release=resolve;});
    return this.#retire(shutdownOnly).finally(()=>{this.transition=null;release();});
  }
  async #retire(shutdownOnly){const peer=this.active;if(!peer){this.controlWatcher?.close();return {decision:'retired'};}const q=await this.#rpc(peer,shutdownOnly?'quiesceForShutdown':'quiesce');if(q.decision!=='quiesced')return {decision:'defer',readiness:q.readiness};const r=await this.#rpc(peer,shutdownOnly?'retireForShutdown':'retire');if(r.decision==='retired'){await peer.exited;this.active=null;this.controlWatcher?.close();}return r;}
}
