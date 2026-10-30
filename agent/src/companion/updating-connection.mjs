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

const fail=code=>{throw updateError(code);};
// Explicit opt-in composition. Enrollment, installed startup and publisher trust
// provisioning remain separate. This class never changes permissions or keys.
export class UpdatingCloudCompanion {
 constructor({config,connection,stateDir,releaseTrust,verifyTree,request=hubRequest}){
  if(!config||!connection||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||!releaseTrust?.keys||typeof releaseTrust.accountId!=='string')fail('UPDATE_CONNECTION_CONFIGURATION_INVALID');
  this.config={...config,protectedRoots:[...new Set([...(config.protectedRoots??[]),stateDir])]};this.connection=connection;this.stateDir=stateDir;this.releaseTrust=releaseTrust;this.request=request;
  this.stateFile=path.join(stateDir,'release-channel.json');this.state=null;this.stages=new Map();this.byDigest=new Map();this.serial=Promise.resolve();this.initialized=false;this.closed=false;this.closing=false;this.stateFault=false;this.activationFence=null;
  this.authority=new DeviceAuthority({stateDir});
  const verifier=verifyTree??createReleaseTreeVerifier(()=>this.context());
  this.bridge=new RuntimeBridge({config:this.config,deviceToken:connection.token,stateDir:path.join(stateDir,'runtime-dispatch'),verifyRelease:async(input,verification)=>{
   const digest=sha256(Buffer.from(input.envelope.payload,'base64'));
   if(this.restoringDigest===digest&&this.state?.selected?.digest===digest)verification={purpose:'rollback',expectedReleaseDigest:digest};
   this.authority.assertHeld();const verified=await verifier(input,verification);this.authority.assertHeld();return verified;
  },assertHostAuthority:()=>this.authority.assertHeld(),beforeRuntimeEnable:async(descriptor,{purpose})=>{
   this.authority.assertHeld();
   const transition=this.state?.transition,expected=purpose==='rollback'?transition?.from:transition?.to;
   if(!expected||expected.digest!==descriptor.releaseDigest)fail('UPDATE_SELECTION_COMMIT_INVALID');
   // Selection is durable before the child's routine poller or RPC admission
   // starts. The transition remains a recovery marker until enable is confirmed;
   // failure to clear it cannot turn new effects into old-source effects.
   await this.persist({...this.state,selected:{input:descriptor.input,digest:descriptor.releaseDigest},transition:{...transition,phase:purpose==='rollback'?'rollback_prepared':'prepared'}});
  },onRuntimeActivated:async metadata=>{
   this.authority.assertHeld();
   if(!metadata?.tools?.length)fail('UPDATE_RUNTIME_CATALOG_INVALID');
   this.worker.announced=false;
   await this.request(this.connection,`/devices/${this.connection.deviceId}/announce`,{body:{hostname:this.config.hostname,capabilities:metadata.tools.map(t=>t.name),tools:metadata.tools,session:this.worker.session}});this.authority.assertHeld();this.worker.announced=true;
  }});
  const runtime={call:async(...args)=>{if(this.activationFence)await this.activationFence;this.authority.assertHeld();if(this.stateFault)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');return this.bridge.call(...args);},noteDeviceJobDelivery:(...args)=>{this.authority.assertHeld();return this.bridge.noteDeviceJobDelivery(...args);}};
  this.worker=new DeviceWorker({config:connection,runtime,stateDir,request,isStopped:()=>this.closed,heartbeat:session=>request(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}}),announce:async()=>{
   const result=await this.bridge.refreshActiveRuntimeMetadata();if(result.metadataPublication!=='confirmed')fail('UPDATE_CATALOG_PUBLICATION_PENDING');
  }});
 }
 context(){return {...this.releaseTrust,deviceId:this.connection.deviceId,platform:this.config.platform??process.platform,arch:process.arch,highestSequence:this.state?.highestSequence??0,highestDigest:this.state?.highestDigest??null};}
 work(fn){const pending=this.serial.then(fn);this.serial=pending.catch(()=>{});return pending;}
 async persist(next=this.state){this.authority.assertHeld();const value={...next};delete value.checksum;const text=JSON.stringify({...value,checksum:sha256(canonical(value))})+'\n';await atomicPrivateWrite(this.stateFile,text);await syncDirectory(this.stateDir);this.authority.assertHeld();this.state=next;}
 async init(initialInput){
  if(this.initialized||this.initializing||this.closed||this.closing)fail('UPDATE_CHANNEL_ALREADY_INITIALIZED');this.initializing=true;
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
  this.authority.assertHeld();if(this.state.transition){this.stateFault=true;fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');}
  if(this.state.selected){const retained=verifyRetainedReleaseOffer(this.state.selected.input?.envelope,this.context(),this.state.selected.digest);if(retained.manifest.sequence>this.state.highestSequence)fail('UPDATE_CHANNEL_STATE_INVALID');this.restoringDigest=this.state.selected.digest;}
  await this.persist();await this.bridge.init();this.initialized=true;
  try{
   const input=this.state.selected?.input??initialInput;if(!input)fail('UPDATE_INITIAL_RELEASE_REQUIRED');
   const handle=await this.#stage(input,{restoring:Boolean(this.restoringDigest)});if(handle)this.initialResult=await this.#activate(handle);else this.initialResult={decision:'already_active'};
   return this;
  }finally{this.restoringDigest=null;}
  }catch(error){if(!this.initialized){await this.bridge.retire().catch(()=>{});await this.authority.release();}throw error;}
  finally{this.initializing=false;settled();}
 }
 async #stage(input,{restoring=false}={}){
  this.authority.assertHeld();if(!this.initialized||this.closed||this.closing||this.stateFault)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const captured=structuredClone({root:input?.root,envelope:input?.envelope}),accepted=restoring?verifyRetainedReleaseOffer(captured.envelope,this.context(),this.state.selected.digest):verifyReleaseOffer(captured.envelope,this.context());
  if(this.bridge.activeRuntimeMetadata()?.releaseDigest===accepted.digest)return null;
  const cached=this.byDigest.get(accepted.digest);if(cached)return cached;
  for(const [handle] of this.stages){await this.bridge.discardStage(handle);this.stages.delete(handle);}
  this.byDigest.clear();
  if(!restoring){try{await this.persist({...this.state,highestSequence:accepted.manifest.sequence,highestDigest:accepted.digest});}catch(error){this.stateFault=true;throw error;}}
  const handle=await this.bridge.stageVerifiedRelease(captured);this.authority.assertHeld();this.stages.set(handle,{input:captured,accepted});this.byDigest.set(accepted.digest,handle);return handle;
 }
 stageRelease(input){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(()=>this.#stage(input));}
 async #activate(handle){
  this.authority.assertHeld();if(this.closed||this.closing)fail('UPDATE_CHANNEL_UNAVAILABLE');
  const staged=this.stages.get(handle);if(!staged)fail('UPDATE_STAGE_INVALID');
  if(!this.restoringDigest&&staged.accepted.digest!==this.state.highestDigest)fail('UPDATE_STAGE_SUPERSEDED');
  if(this.stateFault||this.state.transition)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');
  let release;this.activationFence=new Promise(resolve=>{release=resolve;});
  try{
   await this.persist({...this.state,transition:{from:this.state.selected,to:{input:staged.input,digest:staged.accepted.digest},phase:'staged'}});
   const result=await this.bridge.activateVerifiedRelease(handle);
   this.authority.assertHeld();
   if(result.decision==='activated'){if(this.state.selected?.digest!==staged.accepted.digest)fail('UPDATE_SELECTION_COMMIT_INVALID');this.stages.delete(handle);this.byDigest.delete(staged.accepted.digest);}
   else if(result.decision==='rolled_back'){this.stages.delete(handle);this.byDigest.delete(staged.accepted.digest);}
   await this.persist({...this.state,transition:null});return result;
  }catch(error){this.stateFault=true;throw error;}
  finally{this.activationFence=null;release();}
 }
 activateStaged(handle){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(()=>this.#activate(handle));}
 applyRelease(input){if(this.initializing)return Promise.reject(updateError('UPDATE_CHANNEL_INITIALIZING'));return this.work(async()=>{const handle=await this.#stage(input);return handle?this.#activate(handle):{decision:'already_active',releaseDigest:this.state.selected?.digest};});}
 status(){const actual=this.bridge.activeRuntimeMetadata();return {initialized:this.initialized,closed:this.closed,recoveryRequired:this.stateFault,cleanupPending:this.bridge.cleanupPending,desiredSequence:this.state?.highestSequence??0,selectedReleaseDigest:this.state?.selected?.digest??null,actualReleaseDigest:actual?.releaseDigest??null,sourceCommit:actual?.release?.sourceCommit??null,workerPid:actual?.pid??null,session:this.worker.session,staged:this.stages.size,metadataPublicationPending:Boolean(this.bridge.metadataPublicationPending)};}
 run(){this.authority.assertHeld();if(!this.initialized||this.closing||this.stateFault||!this.bridge.activeRuntimeMetadata())fail('UPDATE_CHANNEL_UNAVAILABLE');return this.worker.run();}
 close(){if(this.closing)return Promise.reject(updateError('UPDATE_CHANNEL_CLOSING'));this.closing=true;return this.work(async()=>{try{
  if(this.initializationSettled)await this.initializationSettled;
  const cleanup=await this.bridge.cleanupDormantCandidates();if(cleanup.cleanupPending)return {closed:false,decision:'defer',reason:'RUNTIME_CANDIDATE_CLEANUP_PENDING',cleanupPending:true};
  for(const [handle] of this.stages){await this.bridge.discardStage(handle);this.stages.delete(handle);}this.byDigest.clear();
  const result=await this.bridge.retire();if(result.decision!=='retired')return {closed:false,...result};
  this.closed=true;this.worker.stop();await this.worker.statusWrites;await this.authority.release();return {closed:true};
 }finally{this.closing=false;}});}
}
