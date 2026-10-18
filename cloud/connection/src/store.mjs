import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const digest=x=>createHash('sha256').update(String(x)).digest('hex');
const fail=code=>Object.assign(Error(code),{code});
export class ConnectionStore {
 constructor({url,key,transport,fetchImpl=fetch,wait=delay}){this.url=url;this.key=key;this.transport=transport;this.fetch=fetchImpl;this.wait=wait;}
 async rpc(action,body={}){
  const r=await this.fetch(this.url+'/rest/v1/rpc/pc_connection_dispatch',{method:'POST',headers:{apikey:this.key,'content-type':'application/json'},body:JSON.stringify({p_transport:this.transport,p_action:action,p_body:body}),signal:AbortSignal.timeout(10000)});
  const result=await r.json();if(!r.ok)throw fail(/^[A-Z_]+$/.test(result.message)?result.message:'CONNECTION_DATABASE_UNAVAILABLE');return result;
 }
 list(){return this.rpc('list');}
 async invite({label,platform,ttlMs=300000}){
  if(typeof label!=='string'||!label.trim()||label.length>80||!['darwin','win32','linux'].includes(platform))throw fail('PAIRING_INPUT_INVALID');
  const invitation=randomBytes(32).toString('base64url'),expiresAt=Date.now()+Math.min(300000,Math.max(1000,ttlMs));
  await this.rpc('invite',{tokenHash:digest(invitation),label,platform,expiresAt});return {invitation,expiresAt};
 }
 async enroll({invitation,platform,hostname,capabilities}){
  if(typeof invitation!=='string'||invitation.length<32||typeof hostname!=='string'||hostname.length>120||!Array.isArray(capabilities)||capabilities.length>200||capabilities.some(c=>typeof c!=='string'||c.length>100))throw fail('DEVICE_METADATA_INVALID');
  const deviceId=randomUUID(),token=randomBytes(32).toString('base64url');
  await this.rpc('enroll',{invitationHash:digest(invitation),platform,hostname,capabilities,deviceId,tokenHash:digest(token)});return {deviceId,token};
 }
 revoke(deviceId){return this.rpc('revoke',{deviceId});}
 announce(deviceId,token,metadata){return this.rpc('announce',{...metadata,deviceId,tokenHash:digest(token)});}
 async poll(deviceId,token,session){
  if(typeof session!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(session))throw fail('DEVICE_SESSION_INVALID');
  const until=Date.now()+20000;
  do{const job=await this.rpc('poll',{deviceId,tokenHash:digest(token),session});if(job)return job;await this.wait(750);}while(Date.now()<until);
  return null;
 }
 complete(deviceId,token,body){return this.rpc('complete',{...body,deviceId,tokenHash:digest(token)});}
 async call({deviceId,tool,args={},principal}){
  if(typeof principal!=='string'||!/^[a-f0-9]{64}$/.test(principal)||typeof tool!=='string'||tool.length>100||!args||typeof args!=='object'||Array.isArray(args)||Buffer.byteLength(JSON.stringify(args))>65536)throw fail('DEVICE_INPUT_INVALID');
  const id=randomUUID(),deadline=Date.now()+55000;
  await this.rpc('submit',{id,deviceId,tool,args,principal,deadline});
  while(Date.now()<deadline+1000){
   const receipt=await this.rpc('result',{id,deviceId});
   if(!['queued','dispatched'].includes(receipt.state)){
    await this.rpc('ack',{id,deviceId}).catch(()=>{});return receipt.result??{error:{code:'DEVICE_RESULT_ALREADY_DELIVERED',outcome:'unknown'}};
   }
   await this.wait(200);
  }
  return {error:{code:'DEVICE_REQUEST_TIMEOUT',outcome:'unknown',retrySafe:false}};
 }
}
