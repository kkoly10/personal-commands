import fs from 'node:fs/promises';
import path from 'node:path';
import {DeviceWorker} from '../devices/worker.mjs';
import {RuntimeBridge} from '../devices/runtime-bridge.mjs';
import {DeviceAuthority} from '../device-authority.mjs';
import {hubRequest} from '../devices/transport.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {createReleaseTreeVerifier,verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {supervisorChildContext} from './supervisor-handoff.mjs';
import {createSupervisorStatusPublisher} from './supervisor-status.mjs';
import {validateOfflineRepairStartup} from './offline-fleet-repair.mjs';
import {validateWindowsOfflineRepairStartup} from './windows-offline-fleet-repair.mjs';
import {validateMacOfflineRepairStartup,readMacHistoricalUnknownRecovery} from './mac-offline-fleet-repair.mjs';
import {captureWindowsIdleRestartEvidence,proveWindowsIdleRestart} from './windows-idle-restart.mjs';
import {watchWindowsRestartControls} from './windows-restart-controls.mjs';
import {DeviceResultOutbox} from '../devices/result-outbox.mjs';
import {ClientRegistry} from '../client-registry.mjs';
import {killSwitchActive} from '../policy.mjs';
import {PrivacyState} from '../privacy-state.mjs';

const fail=code=>{throw updateError(code);};
// Explicit opt-in composition. Enrollment, installed startup and publisher trust
// provisioning remain separate. This class never changes permissions or keys.
export class UpdatingCloudCompanion {
 constructor({config,connection,stateDir,releaseTrust,bootstrapTrampolineRelease=null,verifyTree,request=hubRequest,hosted=null,onRuntimeActivated=async()=>{}}){
  if(!config||!connection||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||!releaseTrust?.keys||typeof releaseTrust.accountId!=='string')fail('UPDATE_CONNECTION_CONFIGURATION_INVALID');
  this.config={...config,protectedRoots:[...new Set([...(config.protectedRoots??[]),stateDir])]};this.connection=connection;this.stateDir=stateDir;this.releaseTrust=releaseTrust;this.request=request;
  this.stateFile=path.join(stateDir,'release-channel.json');this.custodyDirectory=path.join(stateDir,'runtime-custody');this.hosted=hosted;this.state=null;this.stages=new Map();this.byDigest=new Map();this.serial=Promise.resolve();this.initialized=false;this.closed=false;this.closing=false;this.stateFault=false;this.activationFence=null;
  this.authority=new DeviceAuthority(hosted?this.config:{stateDir});
  this.resultOutbox=hosted?new DeviceResultOutbox({stateDir,connection,assertHeld:()=>this.authority.assertHeld()}):null;
  const localClients=hosted?new ClientRegistry(this.config):null;
  const resultPrivacy=new PrivacyState(this.config);
  const resultIdentity=principal=>{
   if(!/^[a-f0-9]{64}$/.test(principal??''))return null;
   const id=hosted?.legacyOwnerPrincipal===principal?'legacy-mcp':'hub-'+principal;
   const row=localClients?.read().clients.find(p=>p.clientId===id&&!p.revoked&&p.kind==='ai');
   return row?{clientId:row.clientId,kind:row.kind,generation:row.generation,digest:row.digest}:null;
  };
  const resultRecoveryAllowed=async record=>{
   try{
    this.authority.assertHeld();if(this.closed||this.closing||this.orphaned||this.stateFault||await killSwitchActive(this.config))return false;
    if(resultPrivacy.refresh().privateHuman)return false;
    for(const dir of new Set([this.config.stateDir,this.stateDir])){
     try{await fs.lstat(path.join(dir,'CONNECTION_PAUSED'));return false;}catch(error){if(error.code!=='ENOENT')return false;}
    }
    const current=resultIdentity(record.principal);if(!current||JSON.stringify(current)!==JSON.stringify(record.identity))return false;
    this.authority.assertHeld();return !this.closed&&!this.closing&&!this.orphaned&&!this.stateFault;
   }catch{return false;}
  };
  const verifier=verifyTree??createReleaseTreeVerifier(()=>this.context());
  const restartTrampoline={input:bootstrapTrampolineRelease,verify:async input=>{
   this.authority.assertHeld();
   const digest=sha256(Buffer.from(input.envelope.payload,'base64')),accepted=verifyRetainedReleaseOffer(input.envelope,this.context(),digest);
   if(accepted.manifest.sequence>this.state.highestSequence)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');
   const verified=await verifier(input,{purpose:'rollback',expectedReleaseDigest:digest});
   this.authority.assertHeld();
   return verified;
  }};
  this.restartTrampoline=restartTrampoline;
  this.bridge=new RuntimeBridge({config:this.config,deviceToken:connection.token,stateDir:path.join(stateDir,'runtime-dispatch'),hosted,custodyDirectory:this.custodyDirectory,authorityCustody:hosted?()=>this.authority:null,verifyRelease:async(input,verification)=>{
   const digest=sha256(Buffer.from(input.envelope.payload,'base64'));
   if(this.restoringDigest===digest&&this.state?.selected?.digest===digest)verification={purpose:'rollback',expectedReleaseDigest:digest};
   this.authority.assertHeld();const verified=await verifier(input,verification);this.authority.assertHeld();return verified;
  },assertHostAuthority:()=>this.authority.assertHeld(),beforeRuntimeEnable:async(descriptor,{purpose})=>{
   if(this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');
   this.authority.assertHeld();
   const transition=this.state?.transition,expected=purpose==='rollback'?transition?.from:transition?.to;
   if(!expected||expected.digest!==descriptor.releaseDigest)fail('UPDATE_SELECTION_COMMIT_INVALID');
   if(this.hosted&&this.config.platform==='win32'){
    // Witness capture is prospective. Native observation can be unavailable
    // on an ordinary boot without delaying admission beyond its bound or
    // turning an otherwise valid release into a failed update.
    try{
     const captured=await captureWindowsIdleRestartEvidence({config:this.config,stateDir:this.stateDir,state:this.state,context:supervisorChildContext(),descriptor,trampoline:restartTrampoline,assertHeld:()=>this.authority.assertHeld()});
     this.restartEvidence={phase:captured?'captured':'unavailable',reasonCode:captured?null:'WINDOWS_RESTART_EVIDENCE_INELIGIBLE'};
    }catch(error){
     this.restartEvidence={phase:'unavailable',reasonCode:/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'WINDOWS_RESTART_EVIDENCE_UNAVAILABLE'};
    }
    this.authority.assertHeld();if(this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');
   }
   // Selection is durable before the child's routine poller or RPC admission
   // starts. The transition remains a recovery marker until enable is confirmed;
   // failure to clear it cannot turn new effects into old-source effects.
   await this.persist({...this.state,selected:{input:descriptor.input,digest:descriptor.releaseDigest,...(descriptor.custodyId?{custodyId:descriptor.custodyId}:{})},transition:{...transition,phase:purpose==='rollback'?'rollback_prepared':'prepared'}});
  },onRuntimeActivated:async metadata=>{
   this.authority.assertHeld();
   if(!metadata?.tools?.length)fail('UPDATE_RUNTIME_CATALOG_INVALID');
   // Activation registers only the local catalog. A cloud outage must not hold
   // the native transition or activation fence, including initial startup.
   if(this.catalogRuntimeGeneration!==metadata.generation){this.catalogRuntimeGeneration=metadata.generation;this.worker.invalidateAnnouncement();}
   await onRuntimeActivated(metadata);
  }});
  const runtime={call:async(...args)=>{if(this.activationFence)await this.activationFence;this.authority.assertHeld();if(this.stateFault)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');return this.bridge.call(...args);},noteDeviceJobDelivery:(...args)=>{this.authority.assertHeld();return this.bridge.noteDeviceJobDelivery(...args);},
   deviceResultEvidence:id=>this.bridge.deviceResultEvidence(id),inspectRecoveredResult:(...args)=>this.bridge.inspectRecoveredResult(...args),
   noteRecoveredResult:(...args)=>this.bridge.noteRecoveredResult(...args)};
  const context=supervisorChildContext();this.statusPublisher=hosted&&this.config.platform==='win32'&&context?.kind==='cloud'?createSupervisorStatusPublisher(context):null;
  this.worker=new DeviceWorker({config:connection,runtime,stateDir,request,statusPublisher:this.statusPublisher,resultOutbox:this.resultOutbox,resultIdentity,resultRecoveryAllowed,isStopped:()=>this.closed,statusMetadata:async()=>{
   const evidence=this.restartEvidence?{restartEvidence:{...this.restartEvidence}}:{};
   try{return {control:await this.bridge.controlStatus(),...evidence};}
   catch{return {control:{configuredMode:'unknown',effectiveMode:'unknown',selectionReason:'LOCAL_CONTROL_STATUS_UNAVAILABLE',sourceCommit:null},...evidence};}
  },heartbeat:session=>request(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}}),announce:session=>this.publishCloudCatalog(session)});
 }
 async publishCloudCatalog(session){
  const worker=this.worker;
  this.authority.assertHeld();
  if(session!==worker.session||this.closed||this.closing||this.orphaned||this.stateFault||worker.stopped||worker.pollingPaused)fail('UPDATE_CHANNEL_UNAVAILABLE');
  if(this.activationFence)await this.activationFence;
  if(this.bridge.transition)await this.bridge.transition;
  if(this.bridge.metadataPublicationPending){
   const result=await this.bridge.refreshActiveRuntimeMetadata();
   if(result.metadataPublication!=='confirmed')fail('UPDATE_CATALOG_PUBLICATION_PENDING');
  }
  this.authority.assertHeld();
  if(this.closed||this.closing||this.orphaned||this.stateFault||worker.stopped||worker.pollingPaused)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const metadata=this.bridge.activeRuntimeMetadata(),generation=metadata?.generation,revision=worker.announcementRevision;
  if(!metadata?.tools?.length||this.bridge.active?.dead||this.bridge.unavailable)fail('UPDATE_RUNTIME_CATALOG_INVALID');
  if(!worker.firstAnnouncementConfirmed){
   await worker.recoverPendingResults({beforeAnnounce:true});
   if(worker.stopped)fail(worker.terminalReason??'DEVICE_WORKER_STOPPED');
  }
  const current=()=>session===worker.session&&revision===worker.announcementRevision&&this.bridge.activeRuntimeMetadata()?.generation===generation&&!this.bridge.active?.dead&&!this.bridge.unavailable&&!this.bridge.transition&&!this.activationFence&&!this.stateFault&&!this.closed&&!this.closing&&!this.orphaned&&!worker.stopped&&!worker.pollingPaused;
  this.authority.assertHeld();
  if(!current())return false;
  await this.request(this.connection,`/devices/${this.connection.deviceId}/announce`,{body:{hostname:this.config.hostname,capabilities:metadata.tools.map(t=>t.name),tools:metadata.tools,session}});
  this.authority.assertHeld();
  // Even an ACK for an older catalog establishes this transport session, but
  // cannot authorize polling with stale capabilities after local replacement.
  worker.firstAnnouncementConfirmed=true;
  if(!current())return false;
  worker.announced=true;return true;
 }
 async #accept(envelope){
  this.authority.assertHeld();if(!this.initialized||this.closed||this.closing||this.stateFault||this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const accepted=verifyReleaseOffer(structuredClone(envelope),this.context());
  if(accepted.manifest.sequence===this.state.highestSequence&&accepted.digest===this.state.highestDigest)return accepted;
  try{await this.persist({...this.state,highestSequence:accepted.manifest.sequence,highestDigest:accepted.digest});}catch(error){this.stateFault=true;throw error;}
  return accepted;
 }
 // The watermark is committed before a downloader or archive parser sees an
 // accepted offer. This returns the module-private verified capability.
 acceptOffer(envelope){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(()=>this.#accept(envelope));}
 async withHostDispatch(fn){if(this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');if(this.activationFence)await this.activationFence;if(this.closeFence)await this.closeFence;this.authority.assertHeld();if(this.stateFault||this.closed||this.closing||this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');return fn();}
 context(){return {...this.releaseTrust,deviceId:this.connection.deviceId,platform:this.config.platform??process.platform,arch:process.arch,highestSequence:this.state?.highestSequence??0,highestDigest:this.state?.highestDigest??null};}
 work(fn){const pending=this.serial.then(fn);this.serial=pending.catch(()=>{});return pending;}
 async persist(next=this.state){this.authority.assertHeld();const value={...next};delete value.checksum;const text=JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n';await atomicPrivateWrite(this.stateFile,text);await syncDirectory(this.stateDir);this.authority.assertHeld();this.state=next;}
 async init(initialInput){
  if(this.initialized||this.initializing||this.closed||this.closing)fail('UPDATE_CHANNEL_ALREADY_INITIALIZED');this.initializing=true;
  let restartControls=null;
  let settled;this.initializationSettled=new Promise(resolve=>{settled=resolve;});
  try{
  await fs.mkdir(this.stateDir,{recursive:true,mode:0o700});const directory=await fs.lstat(this.stateDir);if(!directory.isDirectory()||directory.isSymbolicLink()||!ownerModeMatches(directory))fail('UPDATE_CHANNEL_STATE_INVALID');
  await this.authority.acquire();
  this.authority.assertHeld();
  let saved;
  try{const stat=await fs.lstat(this.stateFile);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>262144||!ownerModeMatches(stat))fail('UPDATE_CHANNEL_STATE_INVALID');saved=JSON.parse(await fs.readFile(this.stateFile,'utf8'));const {checksum,...value}=saved;if(checksum!==sha256(canonical(value)))fail('UPDATE_CHANNEL_STATE_INVALID');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  this.state=saved??{schemaVersion:1,accountId:this.releaseTrust.accountId,deviceId:this.connection.deviceId,channel:this.releaseTrust.channel,highestSequence:0,highestDigest:null,selected:null,transition:null};
  if(this.state.schemaVersion!==1||this.state.accountId!==this.releaseTrust.accountId||this.state.deviceId!==this.connection.deviceId||this.state.channel!==this.releaseTrust.channel||!Number.isSafeInteger(this.state.highestSequence)||this.state.highestSequence<0||this.state.highestSequence>0&&!/^[a-f0-9]{64}$/.test(this.state.highestDigest??''))fail('UPDATE_CHANNEL_STATE_INVALID');
  await fs.mkdir(this.custodyDirectory,{recursive:true,mode:0o700});const custody=await fs.lstat(this.custodyDirectory);if(!custody.isDirectory()||custody.isSymbolicLink()||!ownerModeMatches(custody))fail('UPDATE_CHANNEL_STATE_INVALID');
  this.authority.assertHeld();
  const validateColdRepair=this.config.platform==='win32'?validateWindowsOfflineRepairStartup:this.config.platform==='darwin'?validateMacOfflineRepairStartup:validateOfflineRepairStartup;
  const operatorColdRepair=this.state.selected?.operatorRepairId?await validateColdRepair({config:this.config,connection:this.connection,stateDir:this.stateDir,releaseTrust:this.releaseTrust,state:this.state}):false;
  const transitionFrom=this.config.platform==='darwin'&&!operatorColdRepair?this.state.transition?.from:null;
  let recoveredMacColdTransition=false,recoveredWindowsIdle=false;
  if(transitionFrom?.operatorRepairId){
   const expected=this.state.transition.phase==='prepared'?this.state.transition.to:transitionFrom;
   if(!['prepared','rollback_prepared'].includes(this.state.transition.phase)||!this.state.selected?.custodyId||this.state.selected.digest!==expected?.digest||sha256(canonical(this.state.selected.input))!==sha256(canonical(expected.input))){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
   const markerState={...this.state,selected:transitionFrom,transition:null};
   await validateMacOfflineRepairStartup({config:this.config,connection:this.connection,stateDir:this.stateDir,releaseTrust:this.releaseTrust,state:markerState,cleanTransitionCustody:{custodyId:this.state.selected.custodyId,digest:this.state.selected.digest}});
   recoveredMacColdTransition=true;
  }
  if(operatorColdRepair){
   // Only a verified cold operator selection can omit the old runtime's clean
   // custody. Normal beforeRuntimeEnable consumes it by committing new custody
   // before admitting any new operation; later crashes use ordinary recovery.
   this.state={...this.state,transition:null};
  }else if(this.state.transition||this.hosted&&this.state.selected?.custodyId){
   if(!this.hosted){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
   // Acquiring the same OS mutex excludes a still-live inherited custody holder.
   // Its exact clean receipt additionally proves that it drained all resources,
   // rather than being killed with an external operation still outstanding.
   for(const selected of [this.state.selected,...(recoveredMacColdTransition?[]:[this.state.transition?.from])].filter(Boolean)){
    if(!/^[a-f0-9-]{36}$/.test(selected.custodyId??'')){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
    const file=path.join(this.custodyDirectory,selected.custodyId+'.json');
    let st;
    try{st=await fs.lstat(file);}catch(error){
     if(error.code==='ENOENT'&&this.config.platform==='win32'&&this.state.transition===null&&selected===this.state.selected){
      restartControls=watchWindowsRestartControls(this.config,this.stateDir);
      recoveredWindowsIdle=await proveWindowsIdleRestart({config:this.config,stateDir:this.stateDir,state:this.state,context:supervisorChildContext(),trampoline:this.restartTrampoline,assertHeld:()=>this.authority.assertHeld()}).catch(async()=>{await restartControls.assertClear();return false;});
      if(recoveredWindowsIdle)continue;
     }
     this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');
    }
    let receipt;try{if(!st.isFile()||st.isSymbolicLink()||st.size>2048||!ownerModeMatches(st))throw Error();receipt=JSON.parse(await fs.readFile(file,'utf8'));}catch{this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
    if(receipt.version!==1||receipt.clean!==true||receipt.custodyId!==selected.custodyId||receipt.releaseDigest!==selected.digest){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
   }
   if(!this.state.selected){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
   this.state={...this.state,transition:null};
  }
  if(this.state.selected){const retained=verifyRetainedReleaseOffer(this.state.selected.input?.envelope,this.context(),this.state.selected.digest);if(retained.manifest.sequence>this.state.highestSequence)fail('UPDATE_CHANNEL_STATE_INVALID');this.restoringDigest=this.state.selected.digest;}
  const historicalUnknown=this.hosted&&this.config.platform==='darwin'?
   await readMacHistoricalUnknownRecovery({config:this.config,stateDir:this.stateDir,connection:this.connection,releaseTrust:this.releaseTrust,state:this.state}):[];
  await this.bridge.init({historicalUnknown});if(this.hosted&&(this.bridge.unknownJobs.size||recoveredWindowsIdle&&(this.bridge.deliveryUnknownJobs.size||this.bridge.unknownOverflow||this.bridge.deliveryUnknownOverflow))){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}await this.persist();this.initialized=true;
  try{
   const input=this.state.selected?.input??initialInput;if(!input)fail('UPDATE_INITIAL_RELEASE_REQUIRED');
   const handle=await this.#stage(input,{restoring:Boolean(this.restoringDigest)});
   if(handle)this.initialResult=await this.#activate(handle,recoveredWindowsIdle?restartControls.assertClear:null);else this.initialResult={decision:'already_active'};
   if(this.initialResult.preAdmissionRetired){this.initialized=false;fail('RUNTIME_WINDOWS_IDLE_RESTART_HELD');}
   return this;
  }finally{this.restoringDigest=null;}
  }catch(error){if(!this.initialized){await this.bridge.retire().catch(()=>{});await this.authority.release();}throw error;}
  finally{restartControls?.close();this.initializing=false;settled();}
 }
 async #stage(input,{restoring=false}={}){
  this.authority.assertHeld();if(!this.initialized||this.closed||this.closing||this.stateFault||this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const captured=structuredClone({root:input?.root,envelope:input?.envelope}),accepted=restoring?verifyRetainedReleaseOffer(captured.envelope,this.context(),this.state.selected.digest):verifyReleaseOffer(captured.envelope,this.context());
  if(this.bridge.activeRuntimeMetadata()?.releaseDigest===accepted.digest)return null;
  const cached=this.byDigest.get(accepted.digest);if(cached)return cached;
  for(const [handle] of this.stages){await this.bridge.discardStage(handle);this.stages.delete(handle);}
  this.byDigest.clear();
  if(!restoring){try{await this.persist({...this.state,highestSequence:accepted.manifest.sequence,highestDigest:accepted.digest});}catch(error){this.stateFault=true;throw error;}}
  const handle=await this.bridge.stageVerifiedRelease(captured);this.authority.assertHeld();this.stages.set(handle,{input:captured,accepted});this.byDigest.set(accepted.digest,handle);return handle;
 }
 stageRelease(input){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(()=>this.#stage(input));}
 async #activate(handle,recoveredEnableGuard=null){
  this.authority.assertHeld();if(this.closed||this.closing||this.orphaned)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const staged=this.stages.get(handle);if(!staged)fail('UPDATE_STAGE_INVALID');
  if(!this.restoringDigest&&staged.accepted.digest!==this.state.highestDigest)fail('UPDATE_STAGE_SUPERSEDED');
  if(this.stateFault||this.state.transition)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');
  let release;this.activationFence=new Promise(resolve=>{release=resolve;});
  const prior=this.state;
  try{
   await this.persist({...this.state,transition:{from:this.state.selected,to:{input:staged.input,digest:staged.accepted.digest},phase:'staged'}});
   const result=await this.bridge.activateVerifiedRelease(handle,{recoveredEnableGuard});
   this.authority.assertHeld();
   if(recoveredEnableGuard&&result.preAdmissionRetired){
    // The candidate acknowledged stopPrepared and the OS verified its exit.
    // Restore the prior exact selection/evidence for the next ordinary retry.
    await this.persist(prior);this.stages.delete(handle);this.byDigest.delete(staged.accepted.digest);return result;
   }
   if(result.decision==='activated'){if(this.state.selected?.digest!==staged.accepted.digest)fail('UPDATE_SELECTION_COMMIT_INVALID');this.stages.delete(handle);this.byDigest.delete(staged.accepted.digest);}
   else if(result.decision==='rolled_back'){this.stages.delete(handle);this.byDigest.delete(staged.accepted.digest);}
   await this.persist({...this.state,transition:null});return result;
  }catch(error){this.stateFault=true;throw error;}
  finally{this.activationFence=null;release();}
 }
 activateStaged(handle){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(()=>this.#activate(handle));}
 applyRelease(input){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(async()=>{const handle=await this.#stage(input);return handle?this.#activate(handle):{decision:'already_active',releaseDigest:this.state.selected?.digest};});}
 status(){const actual=this.bridge.activeRuntimeMetadata();return {initialized:this.initialized,closed:this.closed,recoveryRequired:this.stateFault,historicalUnknownCount:this.bridge.historicalUnknownCount,dispatchResidueCount:this.bridge.dispatchResidueCount??0,cleanupPending:this.bridge.cleanupPending,desiredSequence:this.state?.highestSequence??0,selectedReleaseDigest:this.state?.selected?.digest??null,actualReleaseDigest:actual?.releaseDigest??null,sourceCommit:actual?.release?.sourceCommit??null,workerPid:actual?.pid??null,session:this.worker.session,staged:this.stages.size,metadataPublicationPending:Boolean(this.bridge.metadataPublicationPending||!this.worker.announced),restartEvidence:this.restartEvidence?{...this.restartEvidence}:null,resultOutbox:{...this.worker.resultOutboxStatus}};}
 run(){this.authority.assertHeld();if(!this.initialized||this.closing||this.stateFault||this.orphaned||!this.bridge.activeRuntimeMetadata())fail('UPDATE_CHANNEL_UNAVAILABLE');return this.worker.run();}
 close({resumeOnDefer=true,shutdownOnly=false}={}){if(this.closed)return Promise.resolve({closed:true});if(this.closing)return Promise.reject(updateError('UPDATE_CHANNEL_CLOSING'));this.closing=true;let release;this.closeFence=new Promise(resolve=>{release=resolve;});this.worker.pausePolling();return this.work(async()=>{try{
  if(this.initializationSettled)await this.initializationSettled;
  // A previously issued long poll may still claim a job. Pause future polls,
  // let that exact claim finish/register normally, and never lose or replay it.
  const deadline=Date.now()+35000;
  while(!this.worker.drainState().drained){if(this.worker.activeJobs.size||Date.now()>=deadline)return {closed:false,decision:'defer',reason:'DEVICE_TRANSPORT_BUSY'};await delay(20);}
  const cleanup=await this.bridge.cleanupDormantCandidates();if(cleanup.cleanupPending)return {closed:false,decision:'defer',reason:'RUNTIME_CANDIDATE_CLEANUP_PENDING',cleanupPending:true};
  for(const [handle] of this.stages){await this.bridge.discardStage(handle);this.stages.delete(handle);}this.byDigest.clear();
  const result=await this.bridge.retire({shutdownOnly});if(result.decision!=='retired')return {closed:false,...result};
  this.closed=true;this.worker.stop();await this.worker.statusWrites;this.statusPublisher?.close();await this.authority.release();return {closed:true};
 }finally{this.closing=false;this.closeFence=null;release();if(!this.closed&&resumeOnDefer&&!this.orphaned)this.worker.resumePolling();}});}
}
