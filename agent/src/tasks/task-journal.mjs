import {STEP_KEY_STRATEGY,validTaskFailure} from './task-execution-evidence.mjs';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError} from '../errors.mjs';
import {validTaskRequestReceipt,sameTaskRequestReceipt} from './task-request-context.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
const keyOf=(client,id)=>createHash('sha256').update(client+'\0'+id).digest('hex');
const states=new Set(['queued','running','committing','completed','failed','paused','uncertain']);
// Durable execution metadata and effect tombstones, not plaintext task inputs.
// Resuming an uncertain external effect needs reconciliation, never an implicit retry.
export class TaskJournal {
 constructor(config){this.dir=path.join(config.stateDir,'tasks');this.queue=new Map();}
 async init(){await fs.mkdir(this.dir,{recursive:true,mode:0o700});}
 async _serial(key,fn){const previous=this.queue.get(key)??Promise.resolve();const next=previous.catch(()=>{}).then(fn);this.queue.set(key,next);try{return await next;}finally{if(this.queue.get(key)===next)this.queue.delete(key);}}
 async _read(key,{bytes}={}){
  let handle;try{
   if(bytes===undefined){const file=path.join(this.dir,key+'.json');const before=await fs.lstat(file);if(before.isSymbolicLink()||!before.isFile())throw Error('Invalid journal file');handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);const st=await handle.stat();if(!st.isFile()||st.size>65536||!ownerModeMatches(st)||st.ino!==before.ino||st.dev!==before.dev)throw Error('Invalid journal file');bytes=await handle.readFile();}
   if(!Buffer.isBuffer(bytes)||bytes.length>65536)throw Error('Invalid journal file');
   const r=JSON.parse(bytes.toString('utf8'));if(r.version!==1||r.id!==key||!states.has(r.status)||typeof r.fingerprint!=='string')throw Error('Invalid journal');if(r.requestContext!==undefined&&!validTaskRequestReceipt(r.requestContext))throw Error('Invalid task request context');if(r.stepKeyStrategy!==undefined&&r.stepKeyStrategy!==STEP_KEY_STRATEGY||r.failure!==undefined&&!validTaskFailure(r.failure))throw Error('Invalid task evidence');
   if(!Number.isInteger(r.steps)||r.steps<1||r.steps>100||!Number.isInteger(r.completedSteps)||r.completedSteps<0||r.completedSteps>r.steps||r.status==='completed'&&r.completedSteps!==r.steps||r.inFlight&&(!Number.isInteger(r.inFlight.index)||r.inFlight.index!==r.completedSteps||r.inFlight.index>=r.steps||typeof r.inFlight.tool!=='string'||typeof r.inFlight.sideEffect!=='boolean')||r.receipts&&(!Array.isArray(r.receipts)||r.receipts.length>100))throw Error('Invalid checkpoint');return r;
  }catch(e){if(e.code==='ENOENT')return null;throw new AgentError('Task history is corrupt; recovery required.','TASK_HISTORY_CORRUPT');}finally{await handle?.close();}
 }
 async _write(record){const file=path.join(this.dir,record.id+'.json'),tmp=file+'.tmp-'+randomUUID();const h=await fs.open(tmp,'wx',0o600);try{await h.writeFile(JSON.stringify(record));await h.sync();}finally{await h.close();}try{await fs.rename(tmp,file);await syncDirectory(this.dir);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}}
 async begin({clientId,operationId,fingerprint,steps,resume=false,requestContext,stepKeyStrategy}){
  if(stepKeyStrategy!==undefined&&stepKeyStrategy!==STEP_KEY_STRATEGY)throw new AgentError('Invalid task key strategy.','INVALID_ARGUMENT');
  if(requestContext!==undefined&&!validTaskRequestReceipt(requestContext))throw new AgentError('Invalid task request context.','INVALID_ARGUMENT');
  const key=keyOf(clientId,operationId);
  return this._serial(key,async()=>{
   const prior=await this._read(key);
   // Omitting context on continuation reuses it; changing or retroactively
   // inventing the original request for an existing task is rejected.
   if(prior&&requestContext!==undefined&&!sameTaskRequestReceipt(prior.requestContext,requestContext))throw new AgentError('Task request context changed.','TASK_REQUEST_CONTEXT_CONFLICT');
   if(prior){if(prior.fingerprint!==fingerprint)throw new AgentError('Task ID was already used for different steps.','TASK_CONFLICT');
    if(prior.status==='completed')return {...prior,replay:true};
    if(resume)return prior;
    throw new AgentError('Task is pending or uncertain; inspect and reconcile before retrying.','TASK_RECONCILIATION_REQUIRED');}
   const record={version:1,id:key,fingerprint,...(stepKeyStrategy?{stepKeyStrategy}:{}),status:'queued',steps,completedSteps:0,...(requestContext?{requestContext}:{}),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await this._write(record);return record;
  });
 }
 async update(key,changes){return this._serial(key,async()=>{const r=await this._read(key);if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');if(r.status==='completed')return r;
  const next={...r,...changes,requestContext:r.requestContext,stepKeyStrategy:r.stepKeyStrategy,id:key,version:1,updatedAt:new Date().toISOString()};if(!states.has(next.status))throw new AgentError('Invalid task state.','TASK_STATE_INVALID');await this._write(next);return next;});}
 async status({clientId,operationId}){const r=await this._read(keyOf(clientId,operationId));if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');return r;}
}
