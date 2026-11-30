import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {hubRequest} from '../devices/transport.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {canonical,sha256,updateError} from '../updates/prototype-manifest.mjs';
import {stageReleaseArtifact} from '../updates/release-offer.mjs';
import {readPrivateJson} from './bootstrap-config.mjs';
import {inspectMacRollbackHold} from './mac-offline-fleet-repair.mjs';

const fail=code=>{throw updateError(code);};
const reason=error=>/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'FLEET_UPDATE_FAILED';
const hex=/^[a-f0-9]{64}$/;
const phases=new Set(['pending','staging','staged','activating','deferred_busy','active','blocked','failed']);
// A single host-owned poller. Cloud transport remains alive during staging and
// activation; only the controller may admit/swap a runtime at its idle fence.
export class FleetUpdater {
 constructor({controller,connection,releaseTrust,storageDir,pollIntervalMs=30000,nativePins=null,request=hubRequest,fetchImpl=fetch,stageArtifact=stageReleaseArtifact,stageExecutable,wait=delay,onConverged=null,getSupervisorStatus=null,rollbackHold=null}){
  if(!controller||typeof controller.acceptOffer!=='function'||!connection?.deviceId||!releaseTrust?.channel||typeof storageDir!=='string'||!path.isAbsolute(storageDir)||!Number.isSafeInteger(pollIntervalMs)||pollIntervalMs<15000||pollIntervalMs>3600000)fail('FLEET_CONFIGURATION_INVALID');
  Object.assign(this,{controller,connection,releaseTrust,storageDir,pollIntervalMs,nativePins,request,fetchImpl,stageArtifact,stageExecutable,wait,onConverged,getSupervisorStatus,rollbackHold});
  this.file=path.join(storageDir,'poller.json');this.serial=Promise.resolve();this.abort=new AbortController();this.closed=false;this.initialized=false;this.stage=null;this.lastError=null;
 }
 async init(){
  if(this.initialized)fail('FLEET_ALREADY_INITIALIZED');
  await fs.mkdir(this.storageDir,{recursive:true,mode:0o700});
  let dir=path.resolve(this.storageDir);
  for(;;){const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||dir===path.resolve(this.storageDir)&&!ownerModeMatches(st))fail('FLEET_STORAGE_INVALID');const parent=path.dirname(dir);if(parent===dir)break;dir=parent;}
  const saved=await readPrivateJson(this.file,{optional:true});
  if(saved){const {checksum,...data}=saved;if(checksum!==sha256(canonical(data))||saved.schemaVersion!==1||saved.deviceId!==this.connection.deviceId||saved.channel!==this.releaseTrust.channel||!Number.isSafeInteger(saved.counter)||saved.counter<0)fail('FLEET_JOURNAL_INVALID');}
  this.state=saved??{schemaVersion:1,deviceId:this.connection.deviceId,channel:this.releaseTrust.channel,session:null,counter:0,pendingReport:null,lastReport:null,desiredDigest:null,phase:'pending',reasonCode:null};
  await this.persist();this.initialized=true;return this;
 }
 async persist(){const data={...this.state};delete data.checksum;await atomicPrivateWrite(this.file,JSON.stringify({...data,checksum:sha256(canonical(data))})+'\n');await syncDirectory(this.storageDir);}
 work(fn){const pending=this.serial.then(fn);this.serial=pending.catch(()=>{});return pending;}
 async flushReport(){
  const pending=this.state.pendingReport;if(!pending)return;
  // A new worker session cannot claim an old session's report. Its counter
  // starts independently; retained runtime provenance is observed afresh.
  if(pending.session!==this.controller.status().session){this.state.pendingReport=null;this.state.lastReport=null;await this.persist();return;}
  try{await this.request(this.connection,`/devices/${this.connection.deviceId}/release-status`,{body:pending,timeoutMs:15000});}
  catch(error){
   // A definitive stale-assignment rejection means this report was not
   // committed. A newer release must not be blocked by an obsolete report.
   // Network/timeout outcomes retain the exact receipt for reconciliation.
   if(error.code==='RELEASE_REPORT_ASSIGNMENT_STALE'){this.state.pendingReport=null;this.state.lastReport=null;await this.persist();return;}
   throw error;
  }
  this.state.lastReport=sha256(canonical(Object.fromEntries(Object.entries(pending).filter(([key])=>!['reportId','counter'].includes(key)))));this.state.pendingReport=null;await this.persist();
 }
 async report(phase,reasonCode=null){
  this.state.phase=phase;this.state.reasonCode=reasonCode;await this.persist();
  await this.flushReport();
  const actual=this.controller.status(),session=actual.session;
  if(typeof session!=='string'||!session)return;
  if(this.state.session!==session){this.state.session=session;this.state.counter=0;this.state.lastReport=null;}
  const observation={session,channel:this.releaseTrust.channel,desiredDigest:this.state.desiredDigest,phase,actualSourceCommit:/^[a-f0-9]{40}$/.test(actual.sourceCommit??'')?actual.sourceCommit:null,actualReleaseDigest:hex.test(actual.actualReleaseDigest??'')?actual.actualReleaseDigest:null,reasonCode};
  if(this.getSupervisorStatus){const supervisor=this.getSupervisorStatus();Object.assign(observation,{supervisorSourceCommit:/^[a-f0-9]{40}$/.test(supervisor?.supervisorSourceCommit??'')?supervisor.supervisorSourceCommit:null,supervisorReleaseDigest:hex.test(supervisor?.supervisorReleaseDigest??'')?supervisor.supervisorReleaseDigest:null,supervisorTreeDigest:hex.test(supervisor?.supervisorTreeDigest??'')?supervisor.supervisorTreeDigest:null});}
  if(sha256(canonical(observation))===this.state.lastReport)return;
  if(this.state.counter===Number.MAX_SAFE_INTEGER)fail('FLEET_REPORT_COUNTER_EXHAUSTED');
  this.state.pendingReport={...observation,reportId:randomUUID(),counter:++this.state.counter};
  await this.persist();await this.flushReport();
 }
 async artifactFile(accepted){
  const directory=path.join(this.storageDir,'archives');await fs.mkdir(directory,{recursive:true,mode:0o700});
  const directoryStat=await fs.lstat(directory);if(!directoryStat.isDirectory()||directoryStat.isSymbolicLink()||!ownerModeMatches(directoryStat))fail('FLEET_ARCHIVE_DRIFT');
  const file=path.join(directory,accepted.artifact.sha256+'.'+accepted.artifact.format);
  // A previous download may have committed before the process stopped. Verify
  // it instead of replaying a download or trusting a content-addressed name.
  const stat=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(stat){
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==accepted.artifact.bytes||!ownerModeMatches(stat))fail('FLEET_ARCHIVE_DRIFT');
   const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));try{const opened=await handle.stat();if(opened.ino!==stat.ino||opened.dev!==stat.dev||opened.size!==stat.size||opened.mtimeMs!==stat.mtimeMs||opened.ctimeMs!==stat.ctimeMs)fail('FLEET_ARCHIVE_DRIFT');const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let size=0;for(;;){const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;size+=bytesRead;if(size>accepted.artifact.bytes)fail('FLEET_ARCHIVE_DRIFT');hash.update(buffer.subarray(0,bytesRead));}const after=await handle.stat(),current=await fs.lstat(file);if(size!==accepted.artifact.bytes||after.ino!==stat.ino||after.dev!==stat.dev||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs||current.ino!==stat.ino||current.dev!==stat.dev||current.isSymbolicLink()||hash.digest('hex')!==accepted.artifact.sha256)fail('FLEET_ARCHIVE_DRIFT');}finally{await handle.close();}return file;
  }
  return (await this.stageArtifact(accepted,{directory,fetchImpl:this.fetchImpl,signal:this.abort.signal})).file;
 }
 async converge(accepted){
  const supervisor=this.getSupervisorStatus?.();
  if(this.onConverged&&!(supervisor?.supervisorSourceCommit===accepted.manifest.sourceCommit&&supervisor?.supervisorTreeDigest===accepted.artifact.treeDigest)){
   await this.report('activating','SUPERVISOR_UPDATE_PENDING');
   const outcome=await this.onConverged({accepted});
   if(outcome?.decision==='defer'){await this.report('deferred_busy',outcome.reason??'SUPERVISOR_BUSY');return outcome;}
   if(outcome?.decision==='not_supervised')fail('SUPERVISOR_NOT_ENABLED');
   if(outcome?.decision==='handoff')return outcome;
  }
  await this.report('active');return null;
 }
 tick(){return this.work(()=>this.#tick());}
 async #tick(){
  if(!this.initialized||this.closed)fail('FLEET_UNAVAILABLE');
  try{
   const available=()=>{const current=this.controller.status();if(current.recoveryRequired)fail('UPDATE_CHANNEL_RECOVERY_REQUIRED');return current;};
   if(available().metadataPublicationPending)return {decision:'defer',reason:'UPDATE_CATALOG_PUBLICATION_PENDING'};
   await this.flushReport();
   const current=available();if(current.metadataPublicationPending)return {decision:'defer',reason:'UPDATE_CATALOG_PUBLICATION_PENDING'};
   const query=new URLSearchParams({session:current.session,channel:this.releaseTrust.channel,arch:process.arch,protocolVersion:'1',stateVersion:'1'});
   const feed=await this.request(this.connection,`/devices/${this.connection.deviceId}/release?${query}`,{timeoutMs:15000});
   if(!feed?.assigned){this.state.desiredDigest=hex.test(feed?.digest??'')?feed.digest:null;await this.report('pending',typeof feed?.reason==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(feed.reason)?feed.reason:null);return {decision:'unassigned'};}
   // The controller writes the anti-downgrade watermark BEFORE this module
   // allocates or downloads any offered artifact bytes.
   const accepted=await this.controller.acceptOffer(feed.envelope);
   if(feed.digest!==accepted.digest||feed.sourceCommit!==accepted.manifest.sourceCommit||feed.sequence!==accepted.manifest.sequence)fail('FLEET_FEED_INCONSISTENT');
   this.state.desiredDigest=accepted.digest;await this.persist();
   const hold=await this.rollbackHold?.(accepted,current);
   if(hold?.targetDigest===accepted.digest){await this.report('blocked','RELEASE_ROLLBACK_HELD');return {decision:'held',reason:'RELEASE_ROLLBACK_HELD',releaseDigest:accepted.digest};}
   if(current.actualReleaseDigest===accepted.digest){const handoff=await this.converge(accepted);return handoff??{decision:'already_active',sourceCommit:current.sourceCommit};}
   if(this.stage?.digest!==accepted.digest){
    await this.report('staging');const file=await this.artifactFile(accepted);
    const stageExecutable=this.stageExecutable??(await import('../updates/executable-release.mjs')).stageExecutableRelease;
    const directory=path.join(this.storageDir,'releases');await fs.mkdir(directory,{recursive:true,mode:0o700});
    const staged=await stageExecutable(file,accepted,{directory,nativePins:this.nativePins});
    const handle=await this.controller.stageRelease({root:staged.root,envelope:accepted.envelope});
    this.stage={digest:accepted.digest,handle};await this.report('staged');
   }
   if(!this.stage.handle){const handoff=await this.converge(accepted);return handoff??{decision:'already_active'};}
   await this.report('activating');const result=await this.controller.activateStaged(this.stage.handle);
   if(result.decision==='activated'||result.decision==='already_active'){
    this.stage=null;const actual=this.controller.status();if(actual.actualReleaseDigest!==accepted.digest||actual.sourceCommit!==accepted.manifest.sourceCommit)fail('FLEET_ACTIVATION_UNCONFIRMED');const handoff=await this.converge(accepted);if(handoff)return handoff;
   }else if(result.decision==='defer'){await this.report('deferred_busy',/^[A-Z][A-Z0-9_]{0,95}$/.test(result.reason??'')?result.reason:'RUNTIME_BUSY');}
   else {this.stage=null;await this.report('failed','FLEET_ACTIVATION_ROLLED_BACK');}
   this.lastError=null;return result;
  }catch(error){
   if(this.closed||this.abort.signal.aborted)return {decision:'closed'};
   this.lastError=reason(error);
   const blocked=/^(RELEASE_|UPDATE_CHANNEL_|MAC_REPAIR_|FLEET_(BOOTSTRAP|TRUST|ARCHIVE|FEED|JOURNAL))/.test(this.lastError);
   try{await this.report(blocked?'blocked':'failed',this.lastError);}catch{/* Retain the exact pending report for reconciliation. */}
   return {decision:blocked?'blocked':'failed',reason:this.lastError};
  }
 }
 run(){if(this.running)return this.running;this.running=(async()=>{
  while(!this.closed){
   if(!this.initialized){
    // Reporting state is not release authority. A failed init must leave the
    // verified executor available and must not admit an unverified update.
    // Retry by rereading the original journal; never reset corrupt history.
    try{await this.init();this.startupError=null;}
    catch(error){this.startupError=reason(error);}
   }
   if(this.closed)break;
   if(this.initialized)await this.tick();
   try{await this.wait(this.pollIntervalMs,undefined,{signal:this.abort.signal});}catch(error){if(!this.closed)throw error;}
  }
 })();return this.running;}
 status(){
  const failure=this.startupError??this.runError,phase=this.state?.phase,code=failure??this.state?.reasonCode;
  return {initialized:this.initialized,closed:this.closed,phase:failure?'blocked':phases.has(phase)?phase:'pending',desiredDigest:typeof this.state?.desiredDigest==='string'&&hex.test(this.state.desiredDigest)?this.state.desiredDigest:null,reasonCode:typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,95}$/.test(code)?code:null,pendingReport:Boolean(this.state?.pendingReport)};
 }
 requestStop(){this.closed=true;this.abort.abort();}
 async close(){this.requestStop();await this.serial;await this.running;return {closed:true};}
}
export async function startFleetUpdater(host,bootstrap){
 if(host.fleetUpdater)return host.fleetUpdater;
 const {requestSupervisorHandoff}=await import('./supervisor-handoff.mjs');
 if(host.fleetUpdater)return host.fleetUpdater;
 if(host.closed||host.controller.orphaned||host.controller.closing||host.controller.worker.stopped)fail('FLEET_HOST_STOPPING');
 const updater=new FleetUpdater({...bootstrap,controller:host.controller,getSupervisorStatus:()=>host.status(),onConverged:()=>requestSupervisorHandoff(host),rollbackHold:()=>host.config.platform==='darwin'?inspectMacRollbackHold({config:host.config,connection:bootstrap.connection,stateDir:bootstrap.stateDir,releaseTrust:bootstrap.releaseTrust,state:host.controller.state}):null});
 host.fleetUpdater=updater;
 const previousMetadata=host.controller.worker.statusMetadata;
 host.controller.worker.statusMetadata=async()=>({...await previousMetadata?.(),fleetUpdate:updater.status()});
 // The verified host owns one optional updater. Neither its local reporting
 // initialization nor a failed report may prevent the host from serving.
 // Stop/retirement still owns the same updater and awaits its completion.
 updater.completion=updater.run();updater.completion.catch(error=>{updater.runError=reason(error);});return updater;
}
