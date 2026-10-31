import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';

const fail=code=>Object.assign(Error(code),{code});
const actions=new Set(['list','invite','enroll','revoke','announce','heartbeat','describe','poll','submit','admin_submit','complete','result','ack']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const sessionPattern=/^[a-zA-Z0-9_-]{1,80}$/;
const digest=value=>createHash('sha256').update(value).digest();
function authorized(header,token){
 if(typeof header!=='string'||!header.startsWith('Bearer '))return false;
 const candidate=header.slice(7);
 return candidate.length===token.length&&timingSafeEqual(digest(candidate),digest(token));
}
async function readJson(req,limit=800000){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))throw fail('JSON_REQUIRED');
 let size=0;const chunks=[];
 for await(const part of req){size+=part.length;if(size>limit)throw fail('CONNECTION_PAYLOAD_TOO_LARGE');chunks.push(part);}
 let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('JSON_INVALID');}
 if(!value||typeof value!=='object'||Array.isArray(value))throw fail('CONNECTION_INPUT_INVALID');
 return value;
}
const validAction=(action,body)=>typeof action==='string'&&actions.has(action)&&body&&typeof body==='object'&&!Array.isArray(body);
const validWait=body=>uuid.test(body.deviceId??'')&&hex.test(body.tokenHash??'')&&sessionPattern.test(body.session??'');
const safeCode=e=>typeof e?.code==='string'&&/^[A-Z][A-Z0-9_]{1,79}$/.test(e.code)?e.code:'CONNECTION_BROKER_STORAGE_UNAVAILABLE';

/** A protocol-compatible, single-process event notifier. The dispatcher must
 *  durably commit each command/receipt and enforce every identity/lease rule.
 *  No memory-only command queue is allowed. Multi-instance signaling is NOT
 *  supported: deployment must stay single-instance until external pub/sub and
 *  crash/failover tests pass. */
export function createBrokerServer({dispatch,ready=async()=>true,token,waitMs=20000}={}){
 if(typeof dispatch!=='function'||typeof ready!=='function'||typeof token!=='string'||token.length<43||!Number.isInteger(waitMs)||waitMs<1||waitMs>20000)throw fail('CONNECTION_BROKER_CONFIG_INVALID');
 const listeners=new Map();
 function wakeDevice(deviceId){for(const wake of listeners.get(deviceId)??[])wake();}
 function subscribe(deviceId,wake){
  let set=listeners.get(deviceId);if(!set){set=new Set();listeners.set(deviceId,set);}
  set.add(wake);
  return ()=>{set.delete(wake);if(!set.size)listeners.delete(deviceId);};
 }
 const server=createServer(async(req,res)=>{
  const send=(status,data)=>{
   if(res.headersSent||res.destroyed||res.writableEnded)return;
   res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
   res.end(JSON.stringify(data));
  };
  try{
   const path=new URL(req.url,'http://broker.local').pathname;
   if(path==='/health'&&req.method==='GET')return send(200,{service:'Personal Commands Broker',liveness:'alive',readiness:'not_checked'});
   if(!authorized(req.headers.authorization,token))return send(401,{error:{code:'CONNECTION_BROKER_AUTH_REQUIRED'}});
   if(path==='/ready'&&req.method==='GET'){
    const ok=await ready();return send(ok?200:503,{ready:ok,storage:ok?'available':'unavailable'});
   }
   if(req.method!=='POST'||!['/v1/dispatch','/v1/wait'].includes(path))return send(404,{error:{code:'NOT_FOUND'}});
   const input=await readJson(req);
   if(path==='/v1/dispatch'){
    if(!validAction(input.action,input.body))throw fail('CONNECTION_ACTION_INVALID');
    const result=await dispatch(input.action,input.body);
    // Wake only after the durable dispatcher has committed; never queue work
    // inside the broker's volatile memory.
    if(['submit','admin_submit'].includes(input.action)&&result?.accepted===true&&typeof input.body.deviceId==='string')wakeDevice(input.body.deviceId);
    return send(200,result);
   }
   if(!validWait(input))throw fail('DEVICE_INPUT_INVALID');
   const {deviceId,tokenHash,session}=input;
   let cancelTimeout,cleanup=()=>{};
   const disconnected=()=>cleanup();
   req.once('aborted',disconnected);res.once('close',disconnected);
   try{
    // Subscribe before the first durable poll to avoid lost-wakeup races.
    let wake;
    const signaled=new Promise(resolve=>{wake=resolve;});
    const remove=subscribe(deviceId,wake);
    cancelTimeout=setTimeout(wake,waitMs);
    cleanup=()=>{remove();clearTimeout(cancelTimeout);wake();};
    const first=await dispatch('poll',{deviceId,tokenHash,session,presence:true});
    if(first)return send(200,{job:first});
    await signaled;
    if(res.destroyed||res.writableEnded)return;
    // One final persistent check on signal/timeout; never extend presence.
    const job=await dispatch('poll',{deviceId,tokenHash,session,presence:false});
    return send(200,{job:job??null});
   }finally{cleanup();req.off('aborted',disconnected);res.off('close',disconnected);}
  }catch(error){
   const code=safeCode(error);
   send(code==='CONNECTION_BROKER_STORAGE_UNAVAILABLE'?503:code==='CONNECTION_PAYLOAD_TOO_LARGE'?413:400,{error:{code}});
  }
 });
 return server;
}
