import {randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {hubRequest} from './transport.mjs';
import {publicOutput} from '../output-boundary.mjs';

export class DeviceWorker {
  constructor({config,runtime,request=hubRequest,stateDir,heartbeat=null,isStopped=()=>false,clientIdForPrincipal=p=>'hub-'+p}){this.config=config;this.runtime=runtime;this.request=request;this.stateDir=stateDir;this.session=randomUUID();this.stopped=false;this.failures=0;this.heartbeat=heartbeat;this.isStopped=isStopped;this.clientIdForPrincipal=clientIdForPrincipal;}
  async status(status,extra={}){
    const target=path.join(this.stateDir,'connection-status.json'),temporary=target+'.'+randomUUID()+'.tmp';
    try{await fs.writeFile(temporary,JSON.stringify({status,deviceId:this.config.deviceId,processId:process.pid,updatedAt:new Date().toISOString(),failures:this.failures,...extra}),{mode:0o600,flag:'wx'});await fs.rename(temporary,target);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
  }
  async once(){
    const {job}=await this.request(this.config,`/devices/${this.config.deviceId}/poll?session=${this.session}`,{timeoutMs:30000});
    this.failures=0;await this.status('connected');if(!job)return;
    let result;let beating=false;const timer=this.heartbeat?setInterval(async()=>{if(beating)return;beating=true;try{await this.heartbeat(this.session);await this.status('working');}catch(e){if(['DEVICE_SESSION_SUPERSEDED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_AUTHENTICATION_REQUIRED'].includes(e.code))this.stop();}finally{beating=false;}},10000):null;
    try{
    if(Date.now()>=job.deadline)result={error:{code:'DEVICE_COMMAND_EXPIRED',outcome:'not_started'}};
    else if(typeof job.principal!=='string'||!/^[a-f0-9]{64}$/.test(job.principal))result={error:{code:'DEVICE_PRINCIPAL_INVALID',outcome:'not_started'}};
    else try{
      // Preserve runtime policy, privacy, idempotency and per-client ownership.
      // The hub is a trusted transport, not a source of human authority.
      result=publicOutput(await this.runtime.call(job.tool,job.args,{clientId:this.clientIdForPrincipal(job.principal)}));
    }catch(e){result={error:{code:e.code??'DEVICE_EXECUTION_FAILED',message:publicOutput(e.message)}};}
    // One attempt only. A lost acknowledgement is uncertain, never redelivery.
    await this.request(this.config,`/devices/${this.config.deviceId}/result`,{body:{id:job.id,session:this.session,result}});
    }finally{clearInterval(timer);}
  }
  async run(){
    await this.status(this.announced?'connected':'connecting');
    while(!this.stopped&&!this.isStopped()){try{await this.once();}catch(error){
      this.failures++;await this.status('reconnecting',{reasonCode:error.code??'NETWORK_UNAVAILABLE'});
      if(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED'].includes(error.code)){await this.status(error.code==='DEVICE_SESSION_SUPERSEDED'?'replaced':'revoked_or_invalid');return;}
      await delay(Math.min(30000,500*2**Math.min(this.failures,6))+Math.floor(Math.random()*500));
    }}
  }
  stop(){this.stopped=true;}
}
