import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError} from '../errors.mjs';
const keyOf=(client,id)=>createHash('sha256').update(client+'\0'+id).digest('hex');
const states=new Set(['queued','running','completed','uncertain']);
// Durable execution metadata and effect tombstones, not plaintext task inputs.
// Resuming an uncertain external effect needs reconciliation, never an implicit retry.
export class TaskJournal {
 constructor(config){this.dir=path.join(config.stateDir,'tasks');this.queue=new Map();}
 async init(){await fs.mkdir(this.dir,{recursive:true,mode:0o700});}
 async _serial(key,fn){const previous=this.queue.get(key)??Promise.resolve();const next=previous.catch(()=>{}).then(fn);this.queue.set(key,next);try{return await next;}finally{if(this.queue.get(key)===next)this.queue.delete(key);}}
 async _read(key){
  try{const file=path.join(this.dir,key+'.json');const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>16384)throw Error('Invalid journal file');
   const r=JSON.parse(await fs.readFile(file,'utf8'));if(r.version!==1||r.id!==key||!states.has(r.status)||typeof r.fingerprint!=='string')throw Error('Invalid journal');return r;
  }catch(e){if(e.code==='ENOENT')return null;throw new AgentError('Task history is corrupt; recovery required.','TASK_HISTORY_CORRUPT');}
 }
 async _write(record){const file=path.join(this.dir,record.id+'.json'),tmp=file+'.tmp-'+randomUUID();const h=await fs.open(tmp,'wx',0o600);try{await h.writeFile(JSON.stringify(record));await h.sync();}finally{await h.close();}try{await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}}
 async begin({clientId,operationId,fingerprint,steps}){
  const key=keyOf(clientId,operationId);
  return this._serial(key,async()=>{
   const prior=await this._read(key);
   if(prior){if(prior.fingerprint!==fingerprint)throw new AgentError('Task ID was already used for different steps.','TASK_CONFLICT');
    if(prior.status==='completed')return {...prior,replay:true};
    throw new AgentError('Task is pending or uncertain; inspect and reconcile before retrying.','TASK_RECONCILIATION_REQUIRED');}
   const record={version:1,id:key,fingerprint,status:'queued',steps,completedSteps:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await this._write(record);return record;
  });
 }
 async update(key,changes){return this._serial(key,async()=>{const r=await this._read(key);if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');if(r.status==='completed')return r;
  const next={...r,...changes,id:key,version:1,updatedAt:new Date().toISOString()};if(!states.has(next.status))throw new AgentError('Invalid task state.','TASK_STATE_INVALID');await this._write(next);return next;});}
 async status({clientId,operationId}){const r=await this._read(keyOf(clientId,operationId));if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');return r;}
}
