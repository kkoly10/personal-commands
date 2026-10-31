import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {assertNoUnmanagedMeshInstall} from './windows-installer-guard.mjs';
import {submitSignedAdminJob} from './admin-job-ticket.mjs';
const digest=x=>createHash('sha256').update(String(x)).digest('hex');
const fail=code=>Object.assign(Error(code),{code});
const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
export class ConnectionStore {
 constructor({url,key,transport,broker=null,fetchImpl=fetch,wait=delay,adminTicketPrivateKey=null}){this.url=url;this.key=key;this.transport=transport;this.broker=broker;this.fetch=fetchImpl;this.wait=wait;this.adminTicketPrivateKey=adminTicketPrivateKey;}
 async rpc(action,body={}){
  let r,result;
  const broker=!!this.broker;
  try{
   r=await this.fetch(broker?this.broker.origin+'/v1/dispatch':this.url+'/rest/v1/rpc/pc_connection_dispatch',{
    method:'POST',headers:broker?{'authorization':'Bearer '+this.broker.token,'content-type':'application/json'}:{apikey:this.key,'content-type':'application/json'},
    body:JSON.stringify(broker?{action,body}:{p_transport:this.transport,p_action:action,p_body:body}),
    signal:AbortSignal.timeout(10000)
   });
   result=await r.json();
  }catch(error){
   // A failed response does not prove a mutation failed to commit. The caller
   // must reconcile its exact durable receipt; never reissue a changed job.
   throw fail(error?.name==='TimeoutError'?(broker?'CONNECTION_BROKER_TIMEOUT':'CONNECTION_DATABASE_TIMEOUT'):(broker?'CONNECTION_BROKER_UNAVAILABLE':'CONNECTION_DATABASE_UNAVAILABLE'));
  }
  const code=broker?result?.error?.code:result?.message;
  if(!r.ok)throw fail(typeof code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(code)?code:(broker?'CONNECTION_BROKER_UNAVAILABLE':'CONNECTION_DATABASE_UNAVAILABLE'));
  if(broker&&result===undefined)throw fail('CONNECTION_BROKER_INVALID_RESPONSE');
  return result;
 }
 list(){return this.rpc('list');}
 async invite({label,platform,ttlMs=86400000}){
  if(typeof label!=='string'||!label.trim()||label.length>80||!['darwin','win32','linux'].includes(platform))throw fail('PAIRING_INPUT_INVALID');
  const invitation=randomBytes(32).toString('base64url'),expiresAt=Date.now()+Math.min(86400000,Math.max(1000,ttlMs));
  await this.rpc('invite',{tokenHash:digest(invitation),label,platform,expiresAt});return {invitation,expiresAt};
 }
 async enroll({invitation,platform,hostname,capabilities,tools=[]}){
  if(typeof invitation!=='string'||invitation.length<32||typeof hostname!=='string'||hostname.length>120||!Array.isArray(capabilities)||capabilities.length>200||capabilities.some(c=>typeof c!=='string'||c.length>100))throw fail('DEVICE_METADATA_INVALID');
  const deviceId=randomUUID(),token=randomBytes(32).toString('base64url');
  this.validateCatalog(tools,capabilities);await this.rpc('enroll',{invitationHash:digest(invitation),platform,hostname,capabilities,tools,deviceId,tokenHash:digest(token)});return {deviceId,token};
 }
 revoke(deviceId){return this.rpc('revoke',{deviceId});}
 validateCatalog(tools,capabilities){if(!Array.isArray(capabilities)||capabilities.length>200||capabilities.some(c=>typeof c!=='string'||c.length>100)||!Array.isArray(tools)||tools.length>200||Buffer.byteLength(JSON.stringify(tools))>512000||tools.some(t=>!t||!capabilities.includes(t.name)||!t.inputSchema||typeof t.description!=='string'))throw fail('DEVICE_CATALOG_INVALID');}
 announce(deviceId,token,metadata){this.validateCatalog(metadata.tools??[],metadata.capabilities);return this.rpc('announce',{...metadata,deviceId,tokenHash:digest(token)});}
 describe(deviceId){return this.rpc('describe',{deviceId});}
 heartbeat(deviceId,token,session){return this.rpc('heartbeat',{deviceId,tokenHash:digest(token),session});}
 receipt(deviceId,id,principal){return this.rpc('result',{deviceId,id,principal});}
 async poll(deviceId,token,session,{signal}={}){
  if(typeof session!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(session))throw fail('DEVICE_SESSION_INVALID');
  if(this.broker)return this.brokerWait(deviceId,token,session,{signal});
  const until=Date.now()+20000;let presence=true,emptyChecks=0;
  do{
   if(signal?.aborted)return null;
   const job=await this.rpc('poll',{deviceId,tokenHash:digest(token),session,presence});presence=false;
   if(job)return job;
   if(signal?.aborted)return null;
   const remaining=until-Date.now();if(remaining<=0)break;
   // Each empty check is a database transaction. Back off within this HTTP
   // request; a new request still proves presence immediately. A queued job
   // waits at most five seconds while the database is healthy.
   const pause=Math.min(remaining,5000,1000*2**Math.min(emptyChecks,3));emptyChecks++;
   try{await this.wait(pause,undefined,{signal});}catch(e){if(signal?.aborted)return null;throw e;}
  }while(Date.now()<until);
  return null;
 }
 async brokerWait(deviceId,token,session,{signal}={}){
  if(signal?.aborted)return null;
  let response,data;
  try{
   response=await this.fetch(this.broker.origin+'/v1/wait',{
    method:'POST',headers:{authorization:'Bearer '+this.broker.token,'content-type':'application/json'},
    body:JSON.stringify({deviceId,tokenHash:digest(token),session}),
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)
   });
   data=await response.json();
  }catch(error){
   if(signal?.aborted)return null;
   throw fail(error?.name==='TimeoutError'?'CONNECTION_BROKER_TIMEOUT':'CONNECTION_BROKER_UNAVAILABLE');
  }
  if(!response.ok){const code=data?.error?.code;throw fail(typeof code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(code)?code:'CONNECTION_BROKER_UNAVAILABLE');}
  if(!data||!Object.hasOwn(data,'job'))throw fail('CONNECTION_BROKER_INVALID_RESPONSE');
  return data.job;
 }
 complete(deviceId,token,body){return this.rpc('complete',{...body,deviceId,tokenHash:digest(token)});}
 async call({deviceId,tool,args={},principal,requestId}){
  if(typeof principal!=='string'||!/^[a-f0-9]{64}$/.test(principal)||typeof tool!=='string'||tool.length>100||!args||typeof args!=='object'||Array.isArray(args))throw fail('DEVICE_INPUT_INVALID');
  assertNoUnmanagedMeshInstall(tool,args);
  const argumentsBytes=Buffer.byteLength(JSON.stringify(args));
  if(argumentsBytes>65536)throw Object.assign(fail('DEVICE_INPUT_TOO_LARGE'),{maximumArgumentsBytes:65536,actualArgumentsBytes:argumentsBytes,effectOutcome:'not_started'});
  if(requestId!==undefined&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(requestId))throw fail('DEVICE_REQUEST_ID_INVALID');
  const id=requestId??randomUUID(),deadline=Date.now()+55000,executionDeadline=Date.now()+Math.max(55000,Math.min(Number(args.timeoutMs)||120000,1800000)+15000);
  try{
   if(tool==='system.admin.exec'){
    if(!this.adminTicketPrivateKey)throw fail('ADMIN_TICKET_SIGNER_NOT_CONFIGURED');
    await submitSignedAdminJob(this,{id,deviceId,tool,args,principal,deadline:executionDeadline,dispatchDeadline:deadline},{privateKey:this.adminTicketPrivateKey});
   }else await this.rpc('submit',{id,deviceId,tool,args,principal,deadline:executionDeadline,dispatchDeadline:deadline,fingerprint:digest(stable({deviceId,tool,args,principal}))});
   while(Date.now()<deadline+1000){
    const receipt=await this.rpc('result',{id,deviceId});
    if(!['queued','dispatched'].includes(receipt.state)){
     return {...receipt.result,requestId:id,requestState:receipt.state};
    }
    await this.wait(200);
   }
   const receipt=await this.receipt(deviceId,id,principal);
   if(['queued','dispatched'].includes(receipt.state))return {requestId:id,requestState:receipt.state,pending:true,instruction:'The computer is still working. Check devices.receipt with this deviceId and requestId. Do not replay the action.'};
   return {...receipt.result,requestId:id,requestState:receipt.state};
  }catch(error){
   if(['CONNECTION_DATABASE_TIMEOUT','CONNECTION_DATABASE_UNAVAILABLE','CONNECTION_BROKER_TIMEOUT','CONNECTION_BROKER_UNAVAILABLE','CONNECTION_BROKER_INVALID_RESPONSE','CONNECTION_BROKER_STORAGE_UNAVAILABLE','ADMIN_TICKET_STORAGE_UNCONFIRMED'].includes(error?.code))Object.assign(error,{requestId:id,deviceId,effectOutcome:'unknown'});
   throw error;
  }
 }
}
