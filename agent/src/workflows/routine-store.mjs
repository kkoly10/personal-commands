import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';
import {jsonStable} from '../utils.mjs';
import {prepareWorkflow} from './deterministic-engine.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';

const digest=x=>createHash('sha256').update(x).digest('hex');
const operation=/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const statuses=new Set(['queued','running','submitted','completed','failed','uncertain']);
const fail=(message,code='ROUTINE_INPUT_INVALID')=>{throw new AgentError(message,code);};
const strict=(x,keys)=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!keys.includes(k)))fail('Invalid routine fields.');};
export function prepareRoutine(request,now=Date.now()){
 strict(request,['operationId','name','workflow','input','trigger','condition','enabled']);
 if(!operation.test(request.operationId??'')||typeof request.name!=='string'||!request.name.trim()||request.name.length>120)fail('A routine name and stable operation ID are required.');
 prepareWorkflow({workflow:request.workflow,input:request.input,operationId:request.operationId});
 const trigger=request.trigger??{type:'manual'};
 strict(trigger,['type','at','everyMs','path','name']);
 const triggerFields={manual:['type'],once:['type','at'],interval:['type','everyMs'],'file.changed':['type','path'],event:['type','name']};
 const allowed=Object.hasOwn(triggerFields,trigger.type)?triggerFields[trigger.type]:null;
 if(!allowed||Object.keys(trigger).some(k=>!allowed.includes(k)))fail('Unsupported trigger.');
 if(trigger.type==='once'&&(typeof trigger.at!=='string'||!Number.isFinite(Date.parse(trigger.at))||Date.parse(trigger.at)<now-60000))fail('Choose a future date for a one-time routine.');
 if(trigger.type==='interval'&&(!Number.isSafeInteger(trigger.everyMs)||trigger.everyMs<60000||trigger.everyMs>366*86400000))fail('Repeat interval must be at least one minute.');
 if(trigger.type==='file.changed'&&(typeof trigger.path!=='string'||!path.isAbsolute(trigger.path)||trigger.path.length>2048))fail('Watched file must be an absolute permitted path.');
 if(trigger.type==='event'&&(typeof trigger.name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(trigger.name)))fail('Invalid event name.');
 const condition=request.condition??null;
 if(condition!==null){strict(condition,['type','path']);if(condition.type!=='file.exists'||typeof condition.path!=='string'||!path.isAbsolute(condition.path)||condition.path.length>2048)fail('Invalid file condition.');}
 if(request.enabled!==undefined&&typeof request.enabled!=='boolean')fail('Invalid enabled selection.');
 return {name:request.name.trim(),workflow:request.workflow,input:structuredClone(request.input),trigger:structuredClone(trigger),condition:structuredClone(condition),enabled:request.enabled!==false};
}

// Saved inputs are private owner data in a protected 0600 state file, never
// returned by metadata/history APIs. Execution uses the existing policy engine.
export class RoutineStore{
 constructor(config,{clock=()=>Date.now(),execute,preflight,validatePath,readStamp,pollDownload}={}){
  this.file=path.join(config.stateDir,'routines.json');this.clock=clock;this.execute=execute;this.preflight=preflight;this.validatePath=validatePath;this.pollDownload=pollDownload;this.readStamp=readStamp??(async p=>{try{const x=await fs.stat(p);return x.isFile()?[x.dev,x.ino,x.size,x.mtimeMs,x.ctimeMs].join(':'):null;}catch(e){if(e.code==='ENOENT')return null;throw e;}});
  this.state={version:1,routines:[],runs:[]};this.serial=Promise.resolve();this.closed=false;this.fault=null;
 }
 async init({start=true}={}){
  try{
   let handle;try{const before=await fs.lstat(this.file);if(before.isSymbolicLink()||!before.isFile())throw Error();handle=await fs.open(this.file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const st=await handle.stat();if(!st.isFile()||st.size>4*1024**2||!ownerModeMatches(st)||st.ino!==before.ino||st.dev!==before.dev)throw Error();const s=JSON.parse(await handle.readFile('utf8'));this._validate(s);this.state=s;}finally{await handle?.close();}
   await this._mutate(s=>{for(const run of s.runs)if(run.status==='running'){run.status='uncertain';run.reason='RESTART_DURING_RUN';const routine=s.routines.find(x=>x.id===run.routineId);if(routine){routine.enabled=false;routine.reason=run.reason;}}});
  }catch(e){if(e.code!=='ENOENT')this.fault='ROUTINE_STATE_CORRUPT';}
  if(start){this.timer=setInterval(()=>this.tick().catch(()=>{this.fault='ROUTINE_RUNNER_FAULT';}),1000);this.timer.unref();}return this;
 }
 _validate(s){
  if(s.version!==1||!Array.isArray(s.routines)||!Array.isArray(s.runs)||s.routines.length>100||s.runs.length>500)throw Error();
  const ids=new Set();for(const r of s.routines){if(!/^[a-f0-9]{64}$/.test(r.id)||ids.has(r.id)||!r.owner||!/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(r.owner.clientId)||!['ai','human','automation'].includes(r.owner.kind)||!Number.isSafeInteger(r.owner.generation)||r.owner.generation<1||typeof r.deleted!=='boolean'||typeof r.enabled!=='boolean'||!Number.isSafeInteger(r.sequence)||r.sequence<0||!Number.isFinite(r.nextAt)&&r.nextAt!==null)throw Error();ids.add(r.id);prepareRoutine({...r.definition,operationId:r.operationId},Number.NEGATIVE_INFINITY);if(!/^[a-f0-9]{64}$/.test(r.fingerprint)||digest(jsonStable(r.definition))!==r.fingerprint)throw Error();}
  const runs=new Set();for(const r of s.runs){if(!/^[a-f0-9]{64}$/.test(r.id)||runs.has(r.id)||!ids.has(r.routineId)||!statuses.has(r.status)||!Number.isSafeInteger(r.sequence)||r.sequence<1||typeof r.operationId!=='string')throw Error();runs.add(r.id);}
 }
 async _mutate(fn){const next=this.serial.catch(()=>{}).then(async()=>{if(this.fault)fail('Saved routines need local state recovery.',this.fault);const s=structuredClone(this.state),result=await fn(s);const text=JSON.stringify(s);if(Buffer.byteLength(text)>4*1024**2)fail('Saved routine storage is full.','ROUTINE_CAPACITY');const tmp=this.file+'.tmp-'+randomUUID();let h;try{h=await fs.open(tmp,'wx',0o600);await h.writeFile(text);await h.sync();await h.close();h=null;await fs.rename(tmp,this.file);await syncDirectory(path.dirname(this.file));this.state=s;return result;}finally{await h?.close();await fs.rm(tmp,{force:true}).catch(()=>{});}});this.serial=next;return next;}
 _public(r){return {id:r.id,name:r.definition.name,workflow:r.definition.workflow,trigger:r.definition.trigger,condition:r.definition.condition,enabled:r.enabled,deleted:r.deleted,nextAt:r.nextAt===null?null:new Date(r.nextAt).toISOString(),reason:r.reason??null,ownerClientId:r.owner.clientId};}
 _owned(s,id,owner){const r=s.routines.find(x=>x.id===id&&!x.deleted&&x.owner.clientId===owner.clientId);if(!r)fail('Routine unavailable.','ROUTINE_NOT_FOUND');return r;}
 _busy(s,r){return s.runs.some(x=>x.routineId===r.id&&(['queued','running','uncertain'].includes(x.status)||x.status==='submitted'&&x.result?.downloadId));}
 _enqueue(s,r,key){
  const id=digest(r.id+'\0'+key),prior=s.runs.find(x=>x.id===id);if(prior)return prior;
  if(this._busy(s,r))fail('Routine already has queued, running or uncertain work.','ROUTINE_BUSY');
  if(s.runs.filter(x=>['queued','running','uncertain'].includes(x.status)).length>=32)fail('Routine queue is full.','ROUTINE_QUEUE_FULL');
  // Never evict an occurrence ID: a reused event/manual ID must not repeat a
  // send after the lower-level idempotency retention window has elapsed.
  if(s.runs.length>=500)fail('Routine history is full; archive/reconcile locally before adding work.','ROUTINE_CAPACITY');
  const run={id,routineId:r.id,sequence:++r.sequence,operationId:'routine-'+id,status:'queued',createdAt:new Date(this.clock()).toISOString(),reason:null};s.runs.push(run);return run;
 }
 async save(request,owner){
  const definition=prepareRoutine(request,this.clock());for(const p of [definition.trigger.type==='file.changed'?definition.trigger.path:null,definition.condition?.path].filter(Boolean))await this.validatePath(p);
  const id=digest(owner.clientId+'\0'+request.operationId),fingerprint=digest(jsonStable(definition));
  const stamp=definition.trigger.type==='file.changed'?await this.readStamp(definition.trigger.path):null;
  return this._mutate(s=>{const prior=s.routines.find(x=>x.id===id);if(prior){if(prior.fingerprint!==fingerprint||prior.deleted)fail('Operation ID already identifies a different or removed routine.','ROUTINE_CONFLICT');return {...this._public(prior),replay:true};}if(s.routines.length>=100)fail('Routine storage is full.','ROUTINE_CAPACITY');const r={id,operationId:request.operationId,owner:{clientId:owner.clientId,kind:owner.kind,generation:owner.generation},definition,fingerprint,enabled:definition.enabled,deleted:false,sequence:0,nextAt:definition.trigger.type==='once'?Date.parse(definition.trigger.at):definition.trigger.type==='interval'?this.clock()+definition.trigger.everyMs:null,stamp};s.routines.push(r);return this._public(r);});
 }
 list(owner){return {fault:this.fault,routines:this.state.routines.filter(x=>!x.deleted&&x.owner.clientId===owner.clientId).map(x=>this._public(x))};}
 history(owner,id){const r=this._owned(this.state,id,owner);return {routine:this._public(r),runs:this.state.runs.filter(x=>x.routineId===id).slice(-50).map(x=>({...x}))};}
 async setEnabled(owner,{id,enabled}){if(typeof enabled!=='boolean')fail('Invalid enabled selection.');return this._mutate(s=>{const r=this._owned(s,id,owner);if(enabled&&s.runs.some(x=>x.routineId===id&&x.status==='uncertain'))fail('Reconcile the uncertain previous effect before resuming.','ROUTINE_RECONCILIATION_REQUIRED');r.enabled=enabled;r.reason=null;if(!enabled)for(const run of s.runs)if(run.routineId===id&&run.status==='queued'){run.status='failed';run.reason='ROUTINE_PAUSED';}return this._public(r);});}
 async remove(owner,{id}){return this._mutate(s=>{const r=this._owned(s,id,owner);if(s.runs.some(x=>x.routineId===id&&x.status==='running'))fail('Routine is executing; wait for its outcome.','ROUTINE_BUSY');r.enabled=false;r.deleted=true;for(const x of s.runs)if(x.routineId===id&&x.status==='queued'){x.status='failed';x.reason='ROUTINE_REMOVED';}return {id,removed:true};});}
 async run(owner,{id,operationId}){if(!operation.test(operationId??''))fail('A stable operation ID is required.');return this._mutate(s=>{const r=this._owned(s,id,owner);return {...this._enqueue(s,r,'manual:'+operationId)};});}
 async emit(owner,{name,operationId}){if(typeof name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(name)||!operation.test(operationId??''))fail('Invalid authenticated event.');return this._mutate(s=>{const runs=[];for(const r of s.routines)if(r.enabled&&!r.deleted&&r.owner.clientId===owner.clientId&&r.definition.trigger.type==='event'&&r.definition.trigger.name===name){if(this._busy(s,r)&&!s.runs.some(x=>x.id===digest(r.id+'\0event:'+operationId)))continue;runs.push({...this._enqueue(s,r,'event:'+operationId)});}return {runs};});}
 async _condition(r){if(!r.definition.condition)return true;const p=r.definition.condition.path;await this.validatePath(p);return (await this.readStamp(p))!==null;}
 pauseAdmission(){this.admissionPaused=true;}
 resumeAdmission(){this.admissionPaused=false;}
 async tick(){if(this.closed||this.fault||this.ticking||this.admissionPaused)return;const work=this._tick();this.ticking=work;try{await work;}finally{if(this.ticking===work)this.ticking=null;}}
 async _tick(){
  if(this.pollDownload)for(const run of [...this.state.runs].filter(x=>x.status==='submitted'&&x.result?.downloadId)){
   const r=this.state.routines.find(x=>x.id===run.routineId);try{const job=await this.pollDownload(r.owner,run.result.downloadId);if(['completed','failed','cancelled','interrupted'].includes(job.status))await this._mutate(s=>{const x=s.runs.find(x=>x.id===run.id);x.status=job.status==='completed'?'completed':'failed';x.reason=job.status==='completed'?null:'DOWNLOAD_'+job.status.toUpperCase();x.result={...x.result,downloadStatus:job.status,bytesReceived:job.bytesReceived};});}catch(e){if(e.code==='CLIENT_REVOKED')await this._mutate(s=>{const x=s.runs.find(x=>x.id===run.id);x.status='failed';x.reason='CLIENT_REVOKED';});else if(e.code==='DOWNLOAD_NOT_FOUND')await this._mutate(s=>{const x=s.runs.find(x=>x.id===run.id);x.status='uncertain';x.reason='DOWNLOAD_RECEIPT_UNAVAILABLE';const item=s.routines.find(x=>x.id===run.routineId);item.enabled=false;item.reason='RECONCILIATION_REQUIRED';});}
  }
  for(const snapshot of [...this.state.routines]){
   if(this.closed)break;if(!snapshot.enabled||snapshot.deleted||this._busy(this.state,snapshot))continue;
   let stamp=snapshot.stamp;try{if(!await this._condition(snapshot))continue;if(snapshot.definition.trigger.type==='file.changed'){await this.validatePath(snapshot.definition.trigger.path);stamp=await this.readStamp(snapshot.definition.trigger.path);if(stamp===snapshot.stamp)continue;}else if(snapshot.nextAt===null||snapshot.nextAt>this.clock())continue;}catch{continue;}
   await this._mutate(s=>{const r=s.routines.find(x=>x.id===snapshot.id);if(!r||!r.enabled||r.deleted||this._busy(s,r))return;const key=r.definition.trigger.type==='file.changed'?'file:'+digest(String(stamp))+':'+r.sequence:'due:'+r.nextAt;this._enqueue(s,r,key);r.stamp=stamp;r.nextAt=r.definition.trigger.type==='interval'?this.clock()+r.definition.trigger.everyMs:null;}).catch(async e=>{if(e.code==='ROUTINE_CAPACITY'){await this._mutate(s=>{const r=s.routines.find(x=>x.id===snapshot.id);r.enabled=false;r.reason='ROUTINE_CAPACITY';});}else if(!['ROUTINE_QUEUE_FULL','ROUTINE_BUSY'].includes(e.code))throw e;});
  }
  // One effect at a time and one pending occurrence per routine. Missed intervals
  // coalesce to one occurrence; restarting never replays a running external send.
  for(const snapshot of [...this.state.runs].filter(x=>x.status==='queued')){
   if(this.closed)break;const r=this.state.routines.find(x=>x.id===snapshot.routineId);if(!r||r.deleted)continue;
   try{await this.preflight(r.owner,r.definition);if(!await this._condition(r))continue;}catch(e){if(e.code==='CLIENT_REVOKED')await this._mutate(s=>{const item=s.routines.find(x=>x.id===r.id);item.enabled=false;item.reason='CLIENT_REVOKED';const run=s.runs.find(x=>x.id===snapshot.id);run.status='failed';run.reason='CLIENT_REVOKED';});continue;}
   const claimed=await this._mutate(s=>{const run=s.runs.find(x=>x.id===snapshot.id),current=s.routines.find(x=>x.id===r.id);if(this.closed||run.status!=='queued'||current.deleted)return false;run.status='running';run.startedAt=new Date(this.clock()).toISOString();return true;});if(!claimed)continue;
   try{
    const result=await this.execute(r.owner,{workflow:r.definition.workflow,input:r.definition.input,operationId:snapshot.operationId});
    await this._mutate(s=>{const run=s.runs.find(x=>x.id===snapshot.id);run.status='submitted';run.finishedAt=new Date(this.clock()).toISOString();run.result={...(typeof result?.id==='string'?{downloadId:result.id}:{}),...(typeof result?.sent==='boolean'?{sent:result.sent}:{}),resultDigest:digest(jsonStable(result))};});
   }catch(e){await this._mutate(s=>{const run=s.runs.find(x=>x.id===snapshot.id);run.status='uncertain';run.reason=e.code??'ROUTINE_EXECUTION_UNCERTAIN';run.finishedAt=new Date(this.clock()).toISOString();const item=s.routines.find(x=>x.id===r.id);item.enabled=false;item.reason='RECONCILIATION_REQUIRED';});}
  }
 }
 async close(){this.closed=true;clearInterval(this.timer);await this.ticking;await this.serial.catch(()=>{});}
}
