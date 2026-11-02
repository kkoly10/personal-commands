// Isolated development prototype. Nothing imports this from the live runtime.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {DeviceAuthority} from '../device-authority.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {verifyOffer,sha256,canonical,PROTOTYPE_MARKER,updateError} from './prototype-manifest.mjs';
import {PrototypeReceiptArchive} from './prototype-receipts.mjs';

const safeId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(x);
const liveChildren=new Set();

class FixtureWorker {
 constructor(file,root,version){
  this.version=version;this.pending=new Map();this.exited=false;this.exitCode=null;
  const env={};for(const key of ['PATH','SystemRoot','WINDIR','TEMP','TMP','HOME','USERPROFILE'])if(process.env[key])env[key]=process.env[key];
  this.child=fork(file,[root],{execArgv:[],env,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
  liveChildren.add(this);this.child.stdout.resume();this.child.stderr.resume();
  this.done=new Promise(resolve=>{this.child.once('exit',(code,signal)=>{this.exited=true;this.exitCode=code;liveChildren.delete(this);for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(updateError('UPDATE_WORKER_EXITED'));}this.pending.clear();resolve({code,signal});});});
  this.child.on('error',()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(updateError('UPDATE_WORKER_START_FAILED'));}this.pending.clear();});
  this.child.on('message',message=>{if(!message||typeof message!=='object')return;const pending=this.pending.get(message.rpcId);if(!pending)return;this.pending.delete(message.rpcId);clearTimeout(pending.timer);message.error?pending.reject(updateError(message.error)):pending.resolve(message.result);});
 }
 rpc(kind,input={},timeoutMs=2500){
  if(this.exited||!this.child.connected)return Promise.reject(updateError('UPDATE_WORKER_EXITED'));
  const rpcId=randomUUID();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(rpcId);reject(updateError('UPDATE_WORKER_REPLY_UNKNOWN'));},timeoutMs);this.pending.set(rpcId,{resolve,reject,timer});this.child.send({rpcId,kind,...input},error=>{if(error){const p=this.pending.get(rpcId);if(p){clearTimeout(p.timer);this.pending.delete(rpcId);p.reject(updateError('UPDATE_WORKER_DELIVERY_UNKNOWN'));}}});});
 }
 async probe(){const nonce=randomUUID(),r=await this.rpc('probe',{nonce});if(r?.nonce!==nonce||r.version!==this.version||r.pid!==this.child.pid||!Array.isArray(r.capabilities))throw updateError('UPDATE_HEALTH_MISMATCH');return r;}
 async stop(){if(this.exited)return this.done;await this.rpc('shutdown');const outcome=await Promise.race([this.done,sleep(3000).then(()=>{throw updateError('UPDATE_WORKER_SHUTDOWN_UNCONFIRMED');})]);if(outcome.code!==0||outcome.signal)throw updateError('UPDATE_WORKER_SHUTDOWN_UNCONFIRMED');return outcome;}
}

export class PrototypeUpdateSupervisor {
 constructor(options){
  this.options={...options};this.root=path.resolve(options.root);this.file=path.join(this.root,'coordinator.json');
  this.operations=new Map();this.queue=[];this.active=new Set();this.leases=new Map();this.current=null;this.candidate=null;this.retired=new Set();
  this.receiptArchive=new PrototypeReceiptArchive(this.root,options.accountId,options.deviceId);this.admissions=new Map();this.admissionSerial=Promise.resolve();this.pendingAdmissions=0;
  this.gate=false;this.closed=false;this.stopped=false;this.privateHuman=false;this.mutex=null;this.journalFault=false;this.serial=Promise.resolve();this.writes=Promise.resolve();this.timer=null;this.events=[];this.epoch=0;
 }
 serially(fn){const p=this.serial.then(fn);this.serial=p.catch(()=>{});return p;}
 context(extra={}){return {keys:this.options.keys,accountId:this.options.accountId,deviceId:this.options.deviceId,platform:this.options.platform??process.platform,arch:this.options.arch??process.arch,origin:this.options.origin,...extra};}
 async persist(){
  if(this.journal.archiveIndex)this.journal.archiveIndexDigest=sha256(canonical(this.journal.archiveIndex));
  const snapshot=canonical(this.journal);
  const next=this.writes.then(async()=>{await this.options.hooks?.beforePersist?.(JSON.parse(snapshot));await atomicPrivateWrite(this.file,snapshot+'\n');});
  this.writes=next.catch(()=>{this.journalFault=true;});return next;
 }
 async init(){
  if(!path.basename(this.root).startsWith('pc-update-fixture-')||await fs.readFile(path.join(this.root,'.prototype-only'),'utf8')!==PROTOTYPE_MARKER)throw updateError('UPDATE_PROTOTYPE_ROOT_REQUIRED');
  if((await fs.lstat(this.root)).isSymbolicLink()||await fs.realpath(this.root)!==this.root)throw updateError('UPDATE_PROTOTYPE_ROOT_INVALID');
  this.mutex=new DeviceAuthority({stateDir:this.root});await this.mutex.acquire();
  try{
   try{const stat=await fs.lstat(this.file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1048576)throw updateError('UPDATE_JOURNAL_INVALID');this.journal=JSON.parse(await fs.readFile(this.file,'utf8'));}
   catch(error){if(error.code!=='ENOENT')throw error;this.journal={schema:1,accountId:this.options.accountId,deviceId:this.options.deviceId,phase:'idle',highestSequence:0,highestDigest:null,selected:null,staged:null,transaction:null,generation:0,receipts:{},archiveIndex:{},archivedReceipts:0};await this.persist();}
   const j=this.journal;if(j.schema!==1||j.accountId!==this.options.accountId||j.deviceId!==this.options.deviceId||!Number.isSafeInteger(j.highestSequence)||!j.receipts||typeof j.receipts!=='object'||Array.isArray(j.receipts)||Object.keys(j.receipts).length>256)throw updateError('UPDATE_JOURNAL_INVALID');
   if(j.archiveIndex===undefined){if(j.archivedReceipts||await fs.lstat(this.receiptArchive.root).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))throw updateError('UPDATE_JOURNAL_INVALID');j.archiveIndex={};}
   if(!j.archiveIndex||typeof j.archiveIndex!=='object'||Array.isArray(j.archiveIndex)||Object.keys(j.archiveIndex).length>256||Object.entries(j.archiveIndex).some(([key,value])=>!/^[a-f0-9]{2}$/.test(key)||typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))||j.archivedReceipts!==undefined&&(!Number.isSafeInteger(j.archivedReceipts)||j.archivedReceipts<0)||j.archivedReceipts>0&&Object.keys(j.archiveIndex).length===0)throw updateError('UPDATE_JOURNAL_INVALID');this.receiptArchive.index=j.archiveIndex;
   if((j.archiveIndexDigest!==undefined||Object.keys(j.archiveIndex).length)&&j.archiveIndexDigest!==sha256(canonical(j.archiveIndex)))throw updateError('UPDATE_JOURNAL_INVALID');
   for(const [id,receipt] of Object.entries(j.receipts)){if(!safeId(id)||!/^([a-f0-9]{64})$/.test(receipt.fingerprint)||!['queued','intent','completed','unknown','not_started'].includes(receipt.status))throw updateError('UPDATE_JOURNAL_INVALID');if(receipt.status==='intent')receipt.status='unknown';if(receipt.status==='queued')receipt.status='not_started';}
   if(j.selected){this.current=await this.start(j.selected,{installed:true});await this.current.probe();this.watchCurrent(this.current);}
   if(j.transaction){j.phase='recovery_required';this.gate=true;}else if(j.staged)j.phase='staged';
   await this.persist();
   if(this.options.autoActivate!==false){this.timer=setInterval(()=>{this.activate().catch(error=>{this.lastActivationError=error.code??'UPDATE_ERROR';});},40);this.timer.unref();}
   return this;
  }catch(e){this.closed=true;try{await this.stopOwned(this.current);}catch{e.cleanupPending=true;throw e;}await this.mutex.release();throw e;}
 }
 async artifactFile(descriptor,{installed=false}={}){
  const accepted=verifyOffer(descriptor.envelope,this.context({allowExpiredInstalled:installed}));
  if(accepted.digest!==descriptor.digest)throw updateError('UPDATE_JOURNAL_INVALID');
  const file=path.join(this.root,'packages',accepted.artifact.sha256+'.mjs'),stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==accepted.artifact.bytes||sha256(await fs.readFile(file))!==accepted.artifact.sha256)throw updateError('UPDATE_PACKAGE_CORRUPT');
  return {file,accepted};
 }
 async start(descriptor,options={}){const {file,accepted}=await this.artifactFile(descriptor,options);return new FixtureWorker(file,this.root,accepted.manifest.releaseId);}
 watchCurrent(worker){worker.done.then(async()=>{if(this.current!==worker||this.closed)return;this.rejectQueued('UPDATE_WORKER_UNAVAILABLE');await this.persist();}).catch(()=>{this.journalFault=true;});}
 rejectQueued(code){for(const job of this.queue.splice(0)){const receipt=this.journal.receipts[job.id];receipt.status='not_started';receipt.code=code;this.operations.get(job.id)?.reject(updateError(code));this.operations.delete(job.id);}}
 async stopOwned(worker){
  if(!worker)return;this.retired.add(worker);
  try{await worker.stop();this.retired.delete(worker);}
  catch(error){this.lastRetirementError=error.code??'UPDATE_WORKER_SHUTDOWN_UNCONFIRMED';throw error;}
  finally{if(this.candidate===worker)this.candidate=null;}
 }
 async reconcileRetirements(){return this.serially(async()=>{for(const worker of [...this.retired])await this.stopOwned(worker);return this.status();});}
 async recoverWorker(){return this.serially(async()=>{
  if(this.closed||this.stopped||this.privateHuman||this.journalFault||this.active.size||this.pendingAdmissions||this.leases.size||this.journal.transaction||!this.current?.exited)throw updateError('UPDATE_RECOVERY_UNAVAILABLE');
  const epoch=this.epoch,previous=this.current;
  const guard=()=>{if(this.closed||this.stopped||this.privateHuman||this.epoch!==epoch||this.current!==previous||this.active.size||this.pendingAdmissions||this.leases.size)throw updateError('UPDATE_RECOVERY_UNAVAILABLE');};
  const worker=await this.start(this.journal.selected,{installed:true});
  try{guard();await worker.probe();guard();this.journal.phase='worker_recovered';await this.persist();guard();this.current=worker;this.watchCurrent(worker);return this.status();}
  catch(error){await this.stopOwned(worker).catch(()=>{});throw error;}
 });}
 async compactReceipts(){
  if(Object.keys(this.journal.receipts).length<256)return;
  for(const [id,receipt] of Object.entries(this.journal.receipts)){
   if(this.operations.has(id)||this.admissions.has(id)||!['completed','not_started'].includes(receipt.status))continue;
   await this.receiptArchive.put(id,receipt);delete this.journal.receipts[id];this.journal.archivedReceipts=(this.journal.archivedReceipts??0)+1;
   if(Object.keys(this.journal.receipts).length<=192)break;
  }
  await this.persist();await this.receiptArchive.committed();
 }
 async receive(envelope){return this.serially(async()=>{
  if(this.closed||this.journalFault)throw updateError('UPDATE_COORDINATOR_UNAVAILABLE');
  const accepted=verifyOffer(envelope,this.context()),{manifest,artifact,digest}=accepted,j=this.journal;
  if(j.transaction)throw updateError('UPDATE_RECOVERY_REQUIRED');
  if(manifest.sequence<j.highestSequence)throw updateError('UPDATE_DOWNGRADE_REJECTED');
  if(manifest.sequence===j.highestSequence&&j.highestDigest!==digest)throw updateError('UPDATE_EQUIVOCATION_REJECTED');
  if(j.selected?.digest===digest)return {...this.status(),replayed:true};
  j.highestSequence=manifest.sequence;j.highestDigest=digest;j.staged=null;j.phase='downloading';await this.persist();
  try{
   const response=await fetch(artifact.url,{redirect:'error',signal:AbortSignal.timeout(4000)});if(!response.ok)throw updateError('UPDATE_DOWNLOAD_FAILED');
   const reader=response.body.getReader(),chunks=[];let size=0;try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>artifact.bytes)throw updateError('UPDATE_PACKAGE_SIZE_INVALID');chunks.push(Buffer.from(part.value));}}finally{await reader.cancel().catch(()=>{});}
   const bytes=Buffer.concat(chunks);if(bytes.length!==artifact.bytes||sha256(bytes)!==artifact.sha256)throw updateError('UPDATE_PACKAGE_CORRUPT');
   const packages=path.join(this.root,'packages');await fs.mkdir(packages,{recursive:true});if((await fs.lstat(packages)).isSymbolicLink())throw updateError('UPDATE_PROTOTYPE_ROOT_INVALID');
   const target=path.join(packages,artifact.sha256+'.mjs');
   try{const st=await fs.lstat(target);if(!st.isFile()||st.isSymbolicLink()||sha256(await fs.readFile(target))!==artifact.sha256)throw updateError('UPDATE_PACKAGE_CORRUPT');}
   catch(error){if(error.code!=='ENOENT')throw error;await atomicPrivateWrite(target,bytes);}
   j.staged={envelope,digest};j.phase='staged';await this.persist();this.events.push({event:'staged',release:manifest.releaseId,current:this.current?.version??null});return this.status();
  }catch(error){j.phase='download_failed';await this.persist();throw error;}
 });}
 blockers(){
  const reasons=[];if(this.closed)reasons.push('closing');if(this.journalFault)reasons.push('journal-unavailable');if(this.stopped)reasons.push('owner-stop');if(this.privateHuman)reasons.push('private-human');if(this.active.size)reasons.push('inflight-operations');if(this.pendingAdmissions)reasons.push('pending-admissions');if([...this.retired].some(w=>!w.exited))reasons.push('worker-retirement-pending');
  if(this.leases.size)reasons.push(...new Set([...this.leases.values()].map(l=>l.kind)));
  if(Object.values(this.journal.receipts).some(r=>r.status==='unknown'))reasons.push('unknown-effect');
  if(this.current?.exited)reasons.push('current-worker-unavailable');
  if(this.journal.transaction)reasons.push('recovery-required');return reasons;
 }
 acquire(kind){
  if(!['process','browser','human-browser','download','document','maintenance','effect-unconfirmed'].includes(kind))throw updateError('UPDATE_LEASE_INVALID');
  if(this.gate||this.closed||this.stopped||this.privateHuman||this.journalFault)throw updateError('UPDATE_ADMISSION_PAUSED');
  const id=randomUUID(),lease={id,kind,generation:this.journal.generation};this.leases.set(id,lease);this.epoch++;let released=false;
  return {id,release:()=>{if(!released){released=true;this.leases.delete(id);this.epoch++;}}};
 }
 setStop(value){this.stopped=Boolean(value);this.epoch++;if(!value)this.pump();}
 setPrivateHuman(value){this.privateHuman=Boolean(value);this.epoch++;if(!value)this.pump();}
  status(){return {supervisorPid:process.pid,phase:this.journal?.phase??'uninitialized',activeRelease:this.current?.version??null,workerPid:this.current?.child.pid??null,generation:this.journal?.generation??0,staged:!!this.journal?.staged,queued:this.queue.length,inflight:this.active.size,gateClosed:this.gate,blockers:this.journal?this.blockers():['uninitialized'],retainedReceipts:Object.keys(this.journal?.receipts??{}).length,archivedReceipts:this.journal?.archivedReceipts??0,retirementPending:[...this.retired].filter(w=>!w.exited).length,transportOwner:'prototype-supervisor',liveCloudContinuityVerified:false};}
 submit(id,{marker,delayMs=0}){
  if(!safeId(id)||typeof marker!=='string'||!/^[-A-Za-z0-9_]{1,80}$/.test(marker)||!Number.isInteger(delayMs)||delayMs<0||delayMs>1500)return Promise.reject(updateError('UPDATE_FIXTURE_OPERATION_INVALID'));
  const fingerprint=sha256(canonical({marker,delayMs})),receipt=Object.hasOwn(this.journal.receipts,id)?this.journal.receipts[id]:undefined;
  if(receipt){if(receipt.fingerprint!==fingerprint)return Promise.reject(updateError('OPERATION_CONFLICT'));if(receipt.status==='completed')return Promise.resolve({...receipt.result,replayed:true});if(receipt.status==='unknown'||receipt.status==='intent'&&!this.operations.has(id))return Promise.reject(updateError('OPERATION_OUTCOME_UNKNOWN'));if(this.operations.has(id))return this.operations.get(id).promise;}
  const admission=this.admissions.get(id);if(admission)return admission.fingerprint===fingerprint?admission.promise:Promise.reject(updateError('OPERATION_CONFLICT'));
  if(this.pendingAdmissions+this.queue.length>=64)return Promise.reject(updateError('UPDATE_QUEUE_FULL'));
  let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});this.admissions.set(id,{fingerprint,promise});this.pendingAdmissions++;
  const admit=this.admissionSerial.then(async()=>{
   const currentReceipt=Object.hasOwn(this.journal.receipts,id)?this.journal.receipts[id]:null;
   const archived=currentReceipt??await this.receiptArchive.read(id);
   if(archived){if(archived.fingerprint!==fingerprint)throw updateError('OPERATION_CONFLICT');if(archived.status==='completed')return {replay:{...archived.result,replayed:true}};}
   if(this.closed||this.stopped||this.privateHuman||this.journalFault||this.journal.phase==='recovery_required'||!this.current)throw updateError('UPDATE_ADMISSION_PAUSED');
   if(this.current.exited)throw updateError('UPDATE_WORKER_UNAVAILABLE');
   await this.compactReceipts();
   if(this.closed||this.stopped||this.privateHuman||this.journalFault||!this.current||this.current.exited)throw updateError('UPDATE_ADMISSION_PAUSED');
   if(this.queue.length>=64||Object.keys(this.journal.receipts).length>=256&&!Object.hasOwn(this.journal.receipts,id))throw updateError('UPDATE_QUEUE_FULL');
   this.operations.set(id,{promise,resolve,reject});this.journal.receipts[id]={fingerprint,status:'queued'};this.queue.push({id,marker,delayMs});this.pump();
  });
  const admitted=()=>{this.admissions.delete(id);this.pendingAdmissions--;};
  this.admissionSerial=admit.then(result=>{admitted();if(result?.replay)resolve(result.replay);},error=>{admitted();if(error.code?.startsWith('UPDATE_RECEIPT_ARCHIVE'))this.journalFault=true;reject(error);});return promise;
 }
 pump(){
  if(this.gate||this.closed||this.stopped||this.privateHuman||this.journalFault||!this.current||this.current.exited)return;
  while(this.queue.length&&this.active.size<4){const job=this.queue.shift();this.active.add(job.id);const generation=this.journal.generation,worker=this.current;this.execute(job,worker,generation).catch(()=>{});}
 }
 async execute(job,worker,generation){
  const deferred=this.operations.get(job.id),receipt=this.journal.receipts[job.id];let dispatched=false;
  try{
   receipt.status='intent';await this.persist();
   if(this.stopped||this.privateHuman||this.closed)throw updateError('UPDATE_ADMISSION_PAUSED');
   dispatched=true;const result=await worker.rpc('append',{operationId:job.id,marker:job.marker,delayMs:job.delayMs,generation},4000);
   if(result?.operationId!==job.id||result.version!==worker.version||result.generation!==generation)throw updateError('UPDATE_EFFECT_REPLY_INVALID');
   receipt.status='completed';receipt.result=result;await this.persist();deferred.resolve(result);
  }catch(error){receipt.status=dispatched?'unknown':'not_started';receipt.code=error.code??'UPDATE_OPERATION_FAILED';await this.persist().catch(()=>{});deferred.reject(error);}
  finally{this.operations.delete(job.id);this.active.delete(job.id);this.pump();}
 }
 async activate(){return this.serially(async()=>{
  if(!this.journal?.staged||this.closed||this.journal.transaction)return this.status();
  const blocked=this.blockers();if(blocked.length){this.journal.phase='waiting';return this.status();}
  const descriptor=this.journal.staged,accepted=verifyOffer(descriptor.envelope,this.context());
  if(accepted.digest!==this.journal.highestDigest)throw updateError('UPDATE_SUPERSEDED');
  const required=accepted.manifest.requiredCapabilities;
  if(required.some(c=>!this.options.capabilities.includes(c))){this.journal.phase='configuration_blocked';return this.status();}
  this.journal.phase='preflight';await this.persist();let candidate;
  try{candidate=await this.start(descriptor);this.candidate=candidate;const health=await candidate.probe();if(required.some(c=>!health.capabilities.includes(c)))throw updateError('UPDATE_CAPABILITY_MISSING');await this.options.hooks?.afterPreflight?.();}
   catch(error){await this.stopOwned(candidate).catch(()=>{});this.candidate=null;this.journal.phase='preflight_failed';this.journal.staged=null;await this.persist();throw error;}
  // No await between the final idle check and closing admission. This is the
  // local generation fence; new requests now queue while health stays live.
  if(this.blockers().length){try{await this.stopOwned(candidate);}catch(error){this.journal.phase='waiting_retirement_pending';await this.persist();throw error;}this.journal.phase='waiting';return this.status();}
  this.gate=true;const epoch=this.epoch,previous=this.current,previousSelection=this.journal.selected,previousGeneration=this.journal.generation;
  const guard=()=>{if(this.closed||this.stopped||this.privateHuman||this.epoch!==epoch||this.active.size||this.leases.size)throw updateError('UPDATE_ACTIVATION_REVOKED');};
  let selected=false,published=false;
  try{
   this.journal.transaction={from:previousSelection,to:descriptor,generation:previousGeneration+1};this.journal.phase='activating';await this.persist();guard();
   await this.options.hooks?.beforeSelection?.();guard();
   await this.artifactFile(descriptor);guard();
   this.journal.selected=descriptor;this.journal.generation=previousGeneration+1;await this.persist();selected=true;
   await this.options.hooks?.afterSelection?.();guard();
   const final=await candidate.probe();guard();if(required.some(c=>!final.capabilities.includes(c)))throw updateError('UPDATE_CAPABILITY_MISSING');
   this.journal.transaction=null;this.journal.staged=null;this.journal.phase='verified';await this.persist();guard();
   this.current=candidate;this.watchCurrent(candidate);this.candidate=null;this.events.push({event:'activated',release:candidate.version,previous:previous?.version??null,queued:this.queue.length});
   published=true;if(previous)this.retired.add(previous);this.gate=false;this.pump();if(previous)await this.stopOwned(previous);return this.status();
  }catch(error){
   if(published){this.journal.phase='verified_retirement_pending';this.journal.retirementError=error.code??'UPDATE_RETIREMENT_UNCONFIRMED';await this.persist().catch(()=>{});return this.status();}
   this.journal.selected=previousSelection;this.journal.generation=previousGeneration;this.journal.phase='rolled_back';this.journal.staged=null;
   try{if(previous){const health=await previous.probe();if(health.version!==previous.version)throw updateError('UPDATE_ROLLBACK_UNVERIFIED');}this.journal.transaction=null;await this.persist();this.current=previous;this.gate=false;}
   catch{this.journal.phase='recovery_required';this.gate=true;await this.persist().catch(()=>{});}
   await this.stopOwned(candidate).catch(()=>{});this.candidate=null;this.events.push({event:'activation_refused',selected,reason:error.code??'UPDATE_ACTIVATION_FAILED'});this.pump();throw error;
  }
 });}
 async reconcile(){return this.serially(async()=>{
  if(!this.journal.transaction||this.active.size||this.leases.size||this.stopped||this.privateHuman)throw updateError('UPDATE_RECONCILIATION_UNAVAILABLE');
  if(!this.current||this.current.exited)throw updateError('UPDATE_RECOVERY_REQUIRED');
  const epoch=this.epoch,transaction=this.journal.transaction,worker=this.current;
  const guard=()=>{if(this.closed||this.stopped||this.privateHuman||this.epoch!==epoch||this.current!==worker||this.active.size||this.leases.size)throw updateError('UPDATE_RECONCILIATION_UNAVAILABLE');};
  try{await this.artifactFile(this.journal.selected,{installed:true});guard();await worker.probe();guard();this.journal.transaction=null;this.journal.staged=null;this.journal.phase='reconciled';await this.persist();guard();this.gate=false;this.pump();return this.status();}
  catch(error){this.journal.transaction=transaction;this.journal.phase='recovery_required';this.gate=true;await this.persist().catch(()=>{});throw error;}
 });}
 async close(){
  clearInterval(this.timer);await this.serial;await this.admissionSerial;
  if(this.active.size||this.leases.size)throw updateError('UPDATE_CLOSE_BUSY');
  this.closed=true;this.rejectQueued('UPDATE_ADMISSION_PAUSED');
  await this.persist().catch(()=>{});const workers=new Set([this.candidate,this.current,...this.retired].filter(Boolean));
  const results=await Promise.allSettled([...workers].map(worker=>this.stopOwned(worker)));
  if(results.some(result=>result.status==='rejected'))throw updateError('UPDATE_WORKER_SHUTDOWN_UNCONFIRMED');
  await this.mutex?.release();
 }
}
export function prototypeChildCount(){return liveChildren.size;}
