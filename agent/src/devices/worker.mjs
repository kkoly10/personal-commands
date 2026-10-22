import {randomUUID,createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {hubRequest} from './transport.mjs';
import {publicOutput} from '../output-boundary.mjs';

export function cloudResult(result){
 const raw=JSON.stringify(result);
 // PostgreSQL JSONB cannot represent NUL or unpaired surrogate code units.
 // Preserve the execution/delivery distinction: upload a bounded explicit
 // failure instead of timing out, corrupting text or replaying the operation.
 const invalid=text=>text.includes('\0')||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
 let unsupported=false;JSON.parse(raw,(key,value)=>{if(invalid(key)||typeof value==='string'&&invalid(value))unsupported=true;return value;});
 if(unsupported)return {error:{code:'DEVICE_RESULT_ENCODING_UNSUPPORTED',message:'The operation executed, but its result contains text that the cloud receipt store cannot represent.'},effectOutcome:'executed_result_unavailable',retrySafe:false,resultSha256:createHash('sha256').update(raw).digest('hex'),...(typeof result?.sessionId==='string'&&result.sessionId.length<=256&&!invalid(result.sessionId)?{sessionId:result.sessionId,recoveryTool:'process.read'}:{}),...(/^[a-f0-9]{64}$/.test(result?.sourceSha256??'')?{sourceSha256:result.sourceSha256}:{}),instruction:'Inspect the existing target/session with an appropriate encoding. Use filesystem.read encoding=base64 for binary files. Do not rerun an effect to recover its result.'};
 if(Buffer.byteLength(raw)<=2*1024*1024-4096)return result;
 return {error:{code:'DEVICE_OUTPUT_TOO_LARGE',message:'The operation returned more data than the cloud response budget. Inspect its existing target/session before another effect.'},effectOutcome:'completed_result_unavailable',retrySafe:false,resultSha256:createHash('sha256').update(raw).digest('hex'),...(typeof result?.sessionId==='string'?{sessionId:result.sessionId,recoveryTool:'process.read'}:{}),...(typeof result?.sourceSha256==='string'?{sourceSha256:result.sourceSha256}:{}),instruction:'Use smaller read-only pages. For a process, read its existing session; do not run its command again to recover output.'};
}

export class DeviceWorker {
  constructor({config,runtime,request=hubRequest,stateDir,heartbeat=null,isStopped=()=>false,clientIdForPrincipal=p=>'hub-'+p,maxConcurrent=4}){
    if(!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>8)throw Object.assign(Error('DEVICE_CONCURRENCY_INVALID'),{code:'DEVICE_CONCURRENCY_INVALID'});
    this.config=config;this.runtime=runtime;this.request=request;this.stateDir=stateDir;this.session=randomUUID();this.stopped=false;this.failures=0;this.heartbeat=heartbeat;this.isStopped=isStopped;this.clientIdForPrincipal=clientIdForPrincipal;this.maxConcurrent=maxConcurrent;this.activeJobs=new Map();
  }
  async status(status,extra={}){
    const target=path.join(this.stateDir,'connection-status.json'),temporary=target+'.'+randomUUID()+'.tmp';
    try{await fs.writeFile(temporary,JSON.stringify({status,deviceId:this.config.deviceId,processId:process.pid,updatedAt:new Date().toISOString(),failures:this.failures,activeCommands:this.activeJobs.size,...(this.lastDeliveryFailure?{lastDeliveryFailure:this.lastDeliveryFailure}:{}),...extra}),{mode:0o600,flag:'wx'});await fs.rename(temporary,target);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
  }
  async once({background=false}={}){
    const {job}=await this.request(this.config,`/devices/${this.config.deviceId}/poll?session=${this.session}`,{timeoutMs:30000});
    this.failures=0;await this.status('connected');if(!job)return;
    if(!background)return this.execute(job);
    if(this.activeJobs.has(job.id))throw Object.assign(Error('DEVICE_DUPLICATE_DISPATCH'),{code:'DEVICE_DUPLICATE_DISPATCH'});
    const pending=this.execute(job).catch(async error=>{
      this.failures++;this.lastDeliveryFailure={requestId:job.id,reasonCode:error.code??'NETWORK_UNAVAILABLE',at:new Date().toISOString(),outcome:'delivery_unconfirmed'};
      // Reporting failure must not become an unhandled background rejection.
      await this.status('reconnecting',{reasonCode:error.code??'NETWORK_UNAVAILABLE',resultDeliveryUncertain:true}).catch(()=>{});
      if(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED'].includes(error.code))this.stop();
    }).finally(()=>this.activeJobs.delete(job.id));
    this.activeJobs.set(job.id,pending);
  }
  async execute(job){
    let result;let beating=false;const timer=this.heartbeat?setInterval(async()=>{if(beating)return;beating=true;try{await this.heartbeat(this.session);await this.status('working');}catch(e){if(['DEVICE_SESSION_SUPERSEDED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_AUTHENTICATION_REQUIRED'].includes(e.code))this.stop();}finally{beating=false;}},10000):null;
    try{
    if(this.stopped||this.isStopped())result={error:{code:'DEVICE_WORKER_STOPPED',outcome:'not_started'}};
    else if(Date.now()>=job.deadline)result={error:{code:'DEVICE_COMMAND_EXPIRED',outcome:'not_started'}};
    else if(typeof job.principal!=='string'||!/^[a-f0-9]{64}$/.test(job.principal))result={error:{code:'DEVICE_PRINCIPAL_INVALID',outcome:'not_started'}};
    else try{
      // Preserve runtime policy, privacy, idempotency and per-client ownership.
      // The hub is a trusted transport, not a source of human authority.
      result=publicOutput(await this.runtime.call(job.tool,job.args,{clientId:this.clientIdForPrincipal(job.principal)}));
    }catch(e){result={error:{code:e.code??'DEVICE_EXECUTION_FAILED',message:publicOutput(e.message)}};}
    // One attempt only. A lost acknowledgement is uncertain, never redelivery.
    await this.request(this.config,`/devices/${this.config.deviceId}/result`,{body:{id:job.id,session:this.session,result:cloudResult(result)}});
    }finally{clearInterval(timer);}
  }
  async run(){
    await this.status(this.announced?'connected':'connecting');
    while(!this.stopped&&!this.isStopped()){try{
      if(this.activeJobs.size>=this.maxConcurrent){await Promise.race(this.activeJobs.values());continue;}
      // The existing AgentRuntime arbitrates conflicting resources. Dispatch
      // independent work concurrently instead of making health wait for a shell.
      await this.once({background:true});
    }catch(error){
      this.failures++;await this.status('reconnecting',{reasonCode:error.code??'NETWORK_UNAVAILABLE'});
      if(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED'].includes(error.code)){await this.status(error.code==='DEVICE_SESSION_SUPERSEDED'?'replaced':'revoked_or_invalid');this.stop();break;}
      await delay(Math.min(30000,500*2**Math.min(this.failures,6))+Math.floor(Math.random()*500));
    }}
    await Promise.all(this.activeJobs.values());
  }
  stop(){this.stopped=true;}
}
