import {randomUUID,createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {publicPolicyErrorDetails} from '../authorization/policy-error-details.mjs';
import {hubRequest} from './transport.mjs';
import {publicOutput,publicTransportOutput} from '../output-boundary.mjs';
import {jsonStable} from '../utils.mjs';

const terminalReasons=new Set(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED']);
const transientDeliveryFailures=new Set(['DEVICE_NETWORK_TIMEOUT','CONNECTION_DATABASE_TIMEOUT','CONNECTION_DATABASE_UNAVAILABLE','ECONNRESET','ETIMEDOUT','EPIPE','ENETUNREACH','EHOSTUNREACH','EAI_AGAIN','ECONNREFUSED']);
export function terminalWorkerExitCode(reason){return reason==='DEVICE_SESSION_SUPERSEDED'?78:terminalReasons.has(reason)?77:0;}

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
  constructor({config,runtime,request=hubRequest,stateDir,heartbeat=null,announce=null,isStopped=()=>false,clientIdForPrincipal=p=>'hub-'+p,maxConcurrent=4,statusMetadata=null,statusPublisher=null}){
    if(!Number.isInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>8)throw Object.assign(Error('DEVICE_CONCURRENCY_INVALID'),{code:'DEVICE_CONCURRENCY_INVALID'});
    if(statusPublisher!==null&&typeof statusPublisher!=='function')throw Object.assign(Error('DEVICE_STATUS_PUBLISHER_INVALID'),{code:'DEVICE_STATUS_PUBLISHER_INVALID'});
    this.config=config;this.runtime=runtime;this.request=request;this.stateDir=stateDir;this.session=randomUUID();this.stopped=false;this.failures=0;this.heartbeat=heartbeat;this.announce=announce;this.isStopped=isStopped;this.clientIdForPrincipal=clientIdForPrincipal;this.maxConcurrent=maxConcurrent;this.activeJobs=new Map();this.statusWrites=Promise.resolve();this.failedStatusWrites=0;this.statusMetadata=statusMetadata;this.statusPublisher=statusPublisher;
    this.pollingPaused=false;this.inFlightPolls=0;this.inFlightAnnouncements=0;this.pollingWaiters=new Set();
  }
  status(status,extra={}){
    // Telemetry is not command execution. A Windows reader/virus scanner can
    // temporarily prevent rename; losing that write must never discard a
    // claimed command, terminate the worker or repeat an already-run effect.
    this.statusWrites=this.statusWrites.then(async()=>{
      const target=path.join(this.stateDir,'connection-status.json');
      for(let attempt=0;attempt<4;attempt++){
        const temporary=target+'.'+randomUUID()+'.tmp';
        try{
          const terminal=this.terminalReason?{status:this.terminalReason==='DEVICE_SESSION_SUPERSEDED'?'replaced':'revoked_or_invalid',reasonCode:this.terminalReason}:{};
          let metadata;try{metadata=await this.statusMetadata?.();}catch{metadata={control:{effectiveMode:'unknown',selectionReason:'LOCAL_CONTROL_STATUS_UNAVAILABLE'}};}
          const body={...(metadata?.control?{control:metadata.control}:{}),status,deviceId:this.config.deviceId,processId:process.pid,updatedAt:new Date().toISOString(),failures:this.failures,activeCommands:this.activeJobs.size,...(this.lastDeliveryFailure?{lastDeliveryFailure:this.lastDeliveryFailure}:{}),...extra,...terminal,telemetry:{failedWrites:this.failedStatusWrites,...(this.lastStatusWriteFailure?{lastWriteFailure:this.lastStatusWriteFailure}:{})}};
          if(this.statusPublisher){await this.statusPublisher(body);return {written:true};}
          await fs.writeFile(temporary,JSON.stringify(body),{mode:0o600,flag:'wx'});
          await fs.rename(temporary,target);return {written:true};
        }catch(error){
          if(attempt<3&&['EPERM','EACCES','EBUSY'].includes(error.code)){await delay([20,60,140][attempt]);continue;}
          this.failedStatusWrites++;
          this.lastStatusWriteFailure={at:new Date().toISOString(),code:['EPERM','EACCES','EBUSY','EISDIR','ENOTDIR','ENOENT','ENOSPC','EROFS','EMFILE','ENFILE','EIO'].includes(error.code)?error.code:'STATUS_WRITE_FAILED',outcome:'telemetry_only'};
          return {written:false,...this.lastStatusWriteFailure};
        }finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
      }
    });
    return this.statusWrites;
  }
  async once({background=false}={}){
    if(this.pollingPaused)return {paused:true};
    this.inFlightPolls++;
    try{
    const {job}=await this.request(this.config,`/devices/${this.config.deviceId}/poll?session=${this.session}`,{timeoutMs:30000});
    this.failures=0;await this.status('connected');if(!job)return;
    if(!background)return this.execute(job);
    if(this.activeJobs.has(job.id))throw Object.assign(Error('DEVICE_DUPLICATE_DISPATCH'),{code:'DEVICE_DUPLICATE_DISPATCH'});
    const pending=this.execute(job).catch(async error=>{
      this.failures++;this.lastDeliveryFailure={requestId:job.id,reasonCode:error.code??'NETWORK_UNAVAILABLE',at:new Date().toISOString(),outcome:'delivery_unconfirmed'};
      if(terminalReasons.has(error.code))this.stop(error.code);
      // Reporting failure must not become an unhandled background rejection.
      await this.status('reconnecting',{reasonCode:error.code??'NETWORK_UNAVAILABLE',resultDeliveryUncertain:true}).catch(()=>{});
    }).finally(()=>this.activeJobs.delete(job.id));
    this.activeJobs.set(job.id,pending);
    }finally{this.inFlightPolls--;}
  }
  async execute(job){
    let result;let beating=false;const timer=this.heartbeat?setInterval(async()=>{if(beating)return;beating=true;try{await this.heartbeat(this.session);await this.status('working');}catch(e){if(terminalReasons.has(e.code))this.stop(e.code);}finally{beating=false;}},10000):null;
    try{
    if(this.stopped||this.isStopped())result={error:{code:'DEVICE_WORKER_STOPPED',outcome:'not_started'}};
    else if(Date.now()>=job.deadline)result={error:{code:'DEVICE_COMMAND_EXPIRED',outcome:'not_started'}};
    else if(typeof job.principal!=='string'||!/^[a-f0-9]{64}$/.test(job.principal))result={error:{code:'DEVICE_PRINCIPAL_INVALID',outcome:'not_started'}};
    else if(job.tool==='system.admin.exec'&&(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(job.adminTicket??'')||
      typeof job.adminArgsCanonical!=='string'||job.adminArgsCanonical!==jsonStable(job.args)||
      !/^[a-f0-9]{64}$/.test(job.fingerprint??'')||!Number.isSafeInteger(job.dispatchDeadline)||
      job.dispatchDeadline<=Date.now()||job.dispatchDeadline>job.deadline))result={error:{code:'ADMIN_JOB_TRANSPORT_INVALID',outcome:'not_started'}};
    else try{
      // Preserve runtime policy, privacy, idempotency and per-client ownership.
      // The hub is a trusted transport, not a source of human authority.
      result=publicTransportOutput(job.tool,await this.runtime.call(job.tool,job.args,{clientId:this.clientIdForPrincipal(job.principal),
        deviceJob:{requestId:job.id,deadline:job.deadline,principal:job.principal,deliveryTracked:true},
        ...(job.tool==='system.admin.exec'?{adminJob:{requestId:job.id,deviceId:this.config.deviceId,principal:job.principal,
          fingerprint:job.fingerprint,dispatchDeadline:job.dispatchDeadline,deadline:job.deadline,
          adminTicket:job.adminTicket,adminArgsCanonical:job.adminArgsCanonical}}:{})}));
    }catch(e){result={...(['RUNTIME_CHILD_OUTCOME_UNKNOWN','RUNTIME_JOB_ALREADY_DISPATCHED'].includes(e.code)?{effectOutcome:'unknown',retrySafe:false}:{}),error:{code:e.code??'DEVICE_EXECUTION_FAILED',message:publicOutput(e.message),...publicPolicyErrorDetails(e),
      ...(e.code==='WINDOWS_NATIVE_FAILED'&&typeof e.details?.nativeType==='string'&&/^[A-Za-z][A-Za-z0-9]{0,79}$/.test(e.details.nativeType)?{nativeType:e.details.nativeType}:{})}};}
    // A result upload cannot execute the native action again. Capture its
    // exact already-produced body once; permit one bounded retransmission in
    // the same live session. Older hubs may refuse a duplicate as stale;
    // that is still delivery uncertainty, never a success receipt.
    try{
      const config=this.config,deviceId=config.deviceId,url=config.url,token=config.token,session=this.session;
      const route=`/devices/${deviceId}/result`,body=JSON.stringify({id:job.id,session,result:cloudResult(result)});
      const eligible=()=>!this.stopped&&!this.isStopped()&&this.config===config&&config.deviceId===deviceId&&config.url===url&&config.token===token&&this.session===session&&Date.now()<job.deadline;
      try{await this.request(config,route,{body:JSON.parse(body)});}
      catch(error){
        if(!transientDeliveryFailures.has(error?.code)||!eligible())throw error;
        await delay(100);
        if(!eligible())throw error;
        const timeoutMs=Math.max(1,Math.min(25000,job.deadline-Date.now()));
        const receipt=await this.request(config,route,{body:JSON.parse(body),timeoutMs});
        if(receipt?.accepted!==true)throw Object.assign(Error('Result acknowledgement unconfirmed.'),{code:'DEVICE_RESULT_ACK_UNCONFIRMED'});
      }
    }catch(error){await this.runtime.noteDeviceJobDelivery?.(job.id,{confirmed:false});throw error;}
    await this.runtime.noteDeviceJobDelivery?.(job.id,{confirmed:true});
    }finally{clearInterval(timer);}
  }
  async run(){
    await this.status(this.announced?'connected':'connecting');
    while(!this.stopped&&!this.isStopped()){try{
      // Announcement is repeatable metadata for this SAME session, not a
      // command. A temporary TLS/network failure must not crash bootstrap or
      // permit polling before identity/catalog publication is acknowledged.
      if(this.pollingPaused){await new Promise(resolve=>this.pollingWaiters.add(resolve));continue;}
      if(this.announce&&!this.announced){this.inFlightAnnouncements++;try{await this.announce(this.session);this.announced=true;}finally{this.inFlightAnnouncements--;}}
      if(this.stopped||this.isStopped())break;
      if(this.activeJobs.size>=this.maxConcurrent){await Promise.race(this.activeJobs.values());continue;}
      // The existing AgentRuntime arbitrates conflicting resources. Dispatch
      // independent work concurrently instead of making health wait for a shell.
      await this.once({background:true});
    }catch(error){
      this.failures++;if(terminalReasons.has(error.code))this.stop(error.code);
      await this.status('reconnecting',{reasonCode:error.code??'NETWORK_UNAVAILABLE'});
      if(this.stopped)break;
      await delay(Math.min(30000,500*2**Math.min(this.failures,6))+Math.floor(Math.random()*500));
    }}
    await Promise.all(this.activeJobs.values());
    if(this.terminalReason)await this.status('reconnecting');
    await this.statusWrites;
  }
  pausePolling(){this.pollingPaused=true;return this.drainState();}
  resumePolling(){this.pollingPaused=false;for(const resolve of this.pollingWaiters)resolve();this.pollingWaiters.clear();}
  drainState(){return {paused:this.pollingPaused,inFlightPolls:this.inFlightPolls,inFlightAnnouncements:this.inFlightAnnouncements,activeJobs:this.activeJobs.size,drained:this.inFlightPolls===0&&this.inFlightAnnouncements===0&&this.activeJobs.size===0};}
  stop(reason){if(terminalReasons.has(reason))this.terminalReason??=reason;this.stopped=true;this.resumePolling();}
}
