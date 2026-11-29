import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {randomBytes,randomUUID,createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {windowsHelper} from '../platform/windows.mjs';
import {tokenDigest} from '../client-registry.mjs';
import {createClientHttpHandler} from '../client-http.mjs';
import {createHttpIngressGate} from '../../apps/mcp-http/src/ingress.mjs';
import {localhostHostValidation,localhostOriginValidation} from '@modelcontextprotocol/node';

const clientId='windows-local-attach',uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const noncePattern=/^[a-f0-9]{64}$/,secretPattern=/^[A-Za-z0-9_-]{43}$/;
const fail=code=>Object.assign(Error(code),{code});
const token=()=>randomBytes(32).toString('base64url');
const nonce=()=>randomBytes(32).toString('hex');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const proof=(credential,parts)=>createHmac('sha256',credential.token).update(JSON.stringify(parts)).digest('hex');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&noncePattern.test(a)&&noncePattern.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const maxBody=4*1024*1024,maxReply=12*1024*1024;
const protect=value=>windowsHelper('secret',value,['-Action','protect']);
const unprotect=value=>windowsHelper('secret',value,['-Action','unprotect']);
const credentialFile=stateDir=>path.join(stateDir,'local-attach.dpapi');
export const windowsAttachStateDir=()=>path.resolve(process.env.AGENT_STATE_DIR??path.join(process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device'),'runtime'));

async function checkDirectory(directory){
 if(!path.isAbsolute(directory))throw fail('LOCAL_ATTACH_STATE_INVALID');
 for(let current=directory;;current=path.dirname(current)){
  const stat=await fs.lstat(current);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw fail('LOCAL_ATTACH_STATE_INVALID');
  if(path.dirname(current)===current)break;
 }
}
function validateCredential(value){
 if(!value||Object.keys(value).sort().join(',')!=='clientId,deviceId,token,version'||value.version!==1||value.clientId!==clientId||!uuid.test(value.deviceId??'')||!secretPattern.test(value.token??''))throw fail('LOCAL_ATTACH_CREDENTIAL_INVALID');
 return value;
}
export async function readWindowsAttachCredential(stateDir,{unseal=unprotect}={}){
 await checkDirectory(stateDir);
 const file=credentialFile(stateDir);
 let stat;try{stat=await fs.lstat(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<16||stat.size>8192)throw fail('LOCAL_ATTACH_CREDENTIAL_INVALID');
 const h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
 try{
  const opened=await h.stat();
  if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size||opened.mtimeMs!==stat.mtimeMs||opened.ctimeMs!==stat.ctimeMs)throw fail('LOCAL_ATTACH_STATE_CHANGED');
  const sealed=await h.readFile('utf8'),after=await h.stat(),current=await fs.lstat(file);
  if(after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs||current.isSymbolicLink()||current.dev!==opened.dev||current.ino!==opened.ino||!current.isFile()||current.size!==opened.size||current.mtimeMs!==opened.mtimeMs||current.ctimeMs!==opened.ctimeMs)throw fail('LOCAL_ATTACH_STATE_CHANGED');
  try{return validateCredential(JSON.parse(await unseal(sealed)));}catch{throw fail('LOCAL_ATTACH_CREDENTIAL_INVALID');}
 }finally{await h.close();}
}
// Called only by a running verified installed host. This enrolls one distinct
// local AI client under the existing same-user trust boundary. It never copies
// the cloud device token, replaces an existing client, or revives revocation.
export async function ensureWindowsAttachCredential({stateDir,deviceId,registry,seal=protect,unseal=unprotect,assertHeld=()=>{}}){
 if(!uuid.test(deviceId))throw fail('LOCAL_ATTACH_DEVICE_INVALID');
 assertHeld();
 const old=registry.read().clients.find(row=>row.clientId===clientId);
 const existing=await readWindowsAttachCredential(stateDir,{unseal});
 assertHeld();
 if(old||existing){
  if(!existing||existing.deviceId!==deviceId||!old||old.revoked||old.kind!=='ai'||old.digest!==tokenDigest(existing.token))throw fail('LOCAL_ATTACH_ENROLLMENT_UNAVAILABLE');
  return existing;
 }
 const credential={version:1,deviceId,clientId,token:token()};
 const sealed=await seal(JSON.stringify(credential));
 if(typeof sealed!=='string'||sealed.length<16||sealed.length>8192)throw fail('LOCAL_ATTACH_CREDENTIAL_INVALID');
 assertHeld();
 const file=credentialFile(stateDir),temp=file+'.'+randomUUID()+'.tmp',h=await fs.open(temp,'wx',0o600);
 try{
  try{await h.writeFile(sealed);await h.sync();}finally{await h.close();}
  await fs.link(temp,file); // never replace an existing enrollment
  assertHeld();
  registry.enrollNew({clientId,kind:'ai',digest:tokenDigest(credential.token)});
  const persisted=await readWindowsAttachCredential(stateDir,{unseal});
  assertHeld();
  if(persisted?.deviceId!==deviceId||persisted?.token!==credential.token||registry.authenticate(credential.token).clientId!==clientId)throw fail('LOCAL_ATTACH_ENROLLMENT_UNAVAILABLE');
  return persisted;
 }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
}
export function createWindowsAttachServer({runtime,credential,port=8790,clock=Date.now}){
 validateCredential(credential);
 const gate=createHttpIngressGate(),validateHost=localhostHostValidation(),validateOrigin=localhostOriginValidation();
 const handler=createClientHttpHandler(runtime),challenges=new Map();
 const active=()=>{const p=runtime.clientRegistry.authenticate(credential.token);if(p.clientId!==clientId||p.kind!=='ai')throw fail('LOCAL_ATTACH_ENROLLMENT_UNAVAILABLE');};
 const send=(res,status,body)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));};
 const server=http.createServer(async(req,res)=>{
  if(!gate.enter(req,res)||!validateHost(req,res)||!validateOrigin(req,res))return;
  try{
   // No ordinary bearer is accepted from the wire. The new local key never
   // leaves the two same-user processes; each challenge is consumed once.
   if(req.headers.authorization!==undefined)return send(res,401,{error:{code:'LOCAL_ATTACH_PROOF_REQUIRED'}});
   active();
   if(req.method==='GET'&&req.url==='/attach/challenge'){
    const clientNonce=req.headers['x-pc-attach-client'];
    if(!noncePattern.test(clientNonce??''))return send(res,400,{error:{code:'LOCAL_ATTACH_CHALLENGE_INVALID'}});
    const now=clock();for(const [key,expires] of challenges)if(expires<=now)challenges.delete(key);
    if(challenges.size>=256)return send(res,429,{error:{code:'LOCAL_ATTACH_BUSY'}});
    const challenge=nonce();challenges.set(challenge,now+30000);
    return send(res,200,{version:1,deviceId:credential.deviceId,challenge,proof:proof(credential,['pc-local-hello-v1',credential.deviceId,clientNonce,challenge])});
   }
   if(req.method!=='POST'||req.url!=='/mcp')return send(res,404,{error:{code:'NOT_FOUND'}});
   const challenge=req.headers['x-pc-attach-challenge'],signed=req.headers['x-pc-attach-proof'];
   if(!noncePattern.test(challenge??'')||!noncePattern.test(signed??'')||!challenges.has(challenge))return send(res,401,{error:{code:'LOCAL_ATTACH_PROOF_REQUIRED'}});
   const expires=challenges.get(challenge);challenges.delete(challenge);
   if(expires<=clock())return send(res,401,{error:{code:'LOCAL_ATTACH_PROOF_EXPIRED'}});
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))return send(res,415,{error:{code:'JSON_REQUIRED'}});
   let size=0;const chunks=[];
   for await(const part of req){size+=part.length;if(size>maxBody){req.destroy();return;}chunks.push(part);}
   const raw=Buffer.concat(chunks);
   if(expires<=clock())return send(res,401,{error:{code:'LOCAL_ATTACH_PROOF_EXPIRED'}});
   if(!equal(signed,proof(credential,['pc-local-request-v1',credential.deviceId,challenge,sha(raw)])))return send(res,401,{error:{code:'LOCAL_ATTACH_PROOF_INVALID'}});
   let parsed;try{parsed=JSON.parse(raw.toString('utf8'));}catch{return send(res,400,{error:{code:'JSON_REQUIRED'}});}
   // Existing registry generation, native owner control and host lifecycle
   // still decide every action. Authentication is internal, not a public API.
   active();req.headers.authorization='Bearer '+credential.token;
   await handler(req,res,parsed);
  }catch{if(!res.headersSent&&!res.destroyed)send(res,401,{error:{code:'LOCAL_ATTACH_UNAVAILABLE'}});else if(!res.destroyed)res.end();}
 });
 server.requestTimeout=180000;server.headersTimeout=10000;
 let closing;
 return {server,start:()=>new Promise((resolve,reject)=>{
  const failed=error=>{server.off('listening',ready);reject(error);};
  const ready=()=>{server.off('error',failed);server.on('error',()=>{});resolve(server.address().port);};
  server.once('error',failed);server.once('listening',ready);server.listen({host:'127.0.0.1',port,exclusive:true});
 }),prepare:()=>gate.prepare(),close:()=>closing??=(async()=>{
  challenges.clear();await handler.close();if(server.listening)await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
 })()};
}
async function exchange(url,{method,headers={},body,limit=maxReply,timeout=180000}){
 return new Promise((resolve,reject)=>{
  const req=http.request(url,{method,headers,agent:false,signal:AbortSignal.timeout(timeout)},async res=>{
   if(res.statusCode<200||res.statusCode>=300){res.destroy();reject(fail('MCP_LOOPBACK_HTTP_'+res.statusCode));return;}
   try{
    const chunks=[];let size=0;for await(const part of res){size+=part.length;if(size>limit){res.destroy();throw fail('MCP_LOOPBACK_RESPONSE_TOO_LARGE');}chunks.push(part);}
    resolve({body:Buffer.concat(chunks).toString('utf8'),contentType:res.headers['content-type']??''});
   }catch(error){reject(error);}
  });req.on('error',reject);req.end(body);
 });
}
export async function windowsAttachRequest(endpoint,credential,raw){
 validateCredential(credential);
 const url=new URL(endpoint);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||url.pathname!=='/mcp'||url.username||url.password||url.search||url.hash)throw fail('MCP_LOOPBACK_URL_INVALID');
 const clientNonce=nonce(),hello=await exchange(new URL('/attach/challenge',url),{method:'GET',headers:{'x-pc-attach-client':clientNonce},limit:4096,timeout:5000});
 let challenge;try{challenge=JSON.parse(hello.body);}catch{throw fail('LOCAL_ATTACH_SERVER_UNVERIFIED');}
 if(challenge?.version!==1||challenge.deviceId!==credential.deviceId||!noncePattern.test(challenge.challenge??'')||!equal(challenge.proof,proof(credential,['pc-local-hello-v1',credential.deviceId,clientNonce,challenge.challenge])))throw fail('LOCAL_ATTACH_SERVER_UNVERIFIED');
 const body=Buffer.from(raw,'utf8');if(body.length>maxBody)throw fail('MCP_LOOPBACK_REQUEST_TOO_LARGE');
 return exchange(url,{method:'POST',body,headers:{'content-type':'application/json',accept:'application/json, text/event-stream','content-length':body.length,'x-pc-attach-challenge':challenge.challenge,'x-pc-attach-proof':proof(credential,['pc-local-request-v1',credential.deviceId,challenge.challenge,sha(body)])}});
}
// An optional local ingress must not prevent the primary worker from starting
// or turn an address collision into a second executor.
export function createWindowsAttachLifecycle({host,port=8790,report=()=>{},ensure=ensureWindowsAttachCredential}){
 let pending=null,listener=null,settled=false,closed=false,closing=null;
 const publish=async(code)=>{try{await report({code,at:new Date().toISOString(),listening:!!listener});}catch{}};
 return {
  start(){return pending??=(async()=>{
   try{
    const credential=await ensure({stateDir:host.config.stateDir,deviceId:host.connection.deviceId,registry:host.clientRegistry,assertHeld:()=>{host.controller.authority.assertHeld();if(closed||host.controller.orphaned||host.controller.worker.stopped)throw fail('LOCAL_ATTACH_HOST_STOPPING');}});
    if(closed||host.controller.orphaned)return;
    const candidate=createWindowsAttachServer({runtime:host.runtimeFacade,credential,port});
    try{await candidate.start();}catch(error){await candidate.close().catch(()=>{});throw error;}
    if(closed||host.controller.orphaned){await candidate.close();return;}
    listener=candidate;await publish('LISTENING');
   }catch(error){await publish(/^[A-Z][A-Z0-9_]{1,95}$/.test(error?.code??'')?error.code:'LOCAL_ATTACH_UNAVAILABLE');}
  })().finally(()=>{settled=true;});},
  pauseForHandoff(){return pending&&!settled?{decision:'defer',reason:'LOCAL_ATTACH_STARTING'}:listener?.prepare()??{decision:'quiesced',resume:()=>{}};},
  close(){return closing??=(async()=>{closed=true;await pending;const old=listener;listener=null;await old?.close();await publish('STOPPED');})();}
 };
}
