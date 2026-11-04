import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import net from 'node:net';
import {generateKeyPairSync,sign,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {canonical,sha256,UPDATE_CHANNEL,PROTOTYPE_MARKER} from '../../src/updates/prototype-manifest.mjs';
import {PrototypeUpdateSupervisor} from '../../src/updates/prototype-supervisor.mjs';

export function workerSource(version,behavior={}){return `// Owned update fixture; never an installed Personal Commands executor.
import fs from 'node:fs/promises';import path from 'node:path';
const root=path.resolve(process.argv[2]),version=${JSON.stringify(version)},behavior=${JSON.stringify(behavior)};
if(!path.basename(root).startsWith('pc-update-fixture-')||await fs.readFile(path.join(root,'.prototype-only'),'utf8')!==${JSON.stringify(PROTOTYPE_MARKER)})throw Error('FIXTURE_ROOT_REQUIRED');
let probes=0,jobs=0,draining=false;const finish=()=>{if(draining&&!jobs){process.disconnect?.();process.exitCode=0;}};
const send=x=>{if(process.connected)process.send(x,()=>{});};
process.on('message',async m=>{try{
 if(m.kind==='probe'){probes++;if(behavior.failSecondProbe&&probes>1)return send({rpcId:m.rpcId,error:'FIXTURE_HEALTH_FAILURE'});return send({rpcId:m.rpcId,result:{nonce:m.nonce,pid:process.pid,version:behavior.wrongVersion?'wrong-version':version,capabilities:behavior.capabilities??['commands','receipts','browser-media']}});}
 if(m.kind==='shutdown'){draining=true;send({rpcId:m.rpcId,result:{accepted:true}});setTimeout(finish,10);return;}
 if(m.kind!=='append'||draining)return send({rpcId:m.rpcId,error:'FIXTURE_OPERATION_DENIED'});
 jobs++;try{await new Promise(r=>setTimeout(r,m.delayMs));const row={operationId:m.operationId,marker:m.marker,version,generation:m.generation,pid:process.pid};await fs.appendFile(path.join(root,'effects.jsonl'),JSON.stringify(row)+'\\n');if(behavior.dropReply!==m.marker)send({rpcId:m.rpcId,result:row});}finally{jobs--;finish();}
 }catch{send({rpcId:m.rpcId,error:'FIXTURE_WORKER_ERROR'});}});
process.on('disconnect',()=>{draining=true;if(!jobs)process.exitCode=0;});
`;}
export async function fixtureChannel(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),artifacts=new Map(),requests=[];let published=null;
 const faults={corrupt:false,unavailable:false,delayMs:0,oversize:false};
 const server=http.createServer(async(req,res)=>{
  requests.push(req.url);if(faults.unavailable){res.writeHead(503);return res.end('fixture unavailable');}
  if(req.url==='/release'){if(!published){res.writeHead(404);return res.end();}res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(published));}
  const blob=artifacts.get(req.url);if(!blob){res.writeHead(404);return res.end();}
  if(faults.delayMs)await delay(faults.delayMs);
  res.setHeader('Content-Type','application/javascript');res.end(faults.oversize?Buffer.concat([blob,Buffer.from('extra')]):faults.corrupt?Buffer.from(blob.toString().replace('Owned','Wrong')):blob);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 function envelope(manifest){const payload=Buffer.from(canonical(manifest));return {keyId:'fixture-key',payload:payload.toString('base64'),signature:sign(null,payload,privateKey).toString('base64')};}
 function offer(version,sequence,{deviceIds=['fixture-device'],accountId='fixture-account',behavior={},requiredCapabilities=['commands','receipts'],overrides={}}={}){
  const bytes=Buffer.from(workerSource(version,behavior)),digest=sha256(bytes),url=origin+'/artifacts/'+digest+'.mjs';artifacts.set('/artifacts/'+digest+'.mjs',bytes);
  const manifest={schema:1,kind:'owned-fixture-mjs-v1',channel:UPDATE_CHANNEL,accountId,deviceIds,releaseId:version,sequence,issuedAt:Date.now()-1000,expiresAt:Date.now()+3600000,protocolVersion:1,stateVersion:1,requiredCapabilities,artifacts:[{platform:process.platform,arch:process.arch,sha256:digest,bytes:bytes.length,url}],...overrides};
  return envelope(manifest);
 }
 return {origin,keys:new Map([['fixture-key',publicKey]]),publicKey,offer,envelope,faults,requests,artifacts,publish:e=>{published=e;},get published(){return published;},close:async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));}};
}
export async function makeRoot(){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-update-fixture-'));await fs.writeFile(path.join(root,'.prototype-only'),PROTOTYPE_MARKER,{flag:'wx'});return fs.realpath(root);}
export async function rig(t,{channel,root,autoActivate=false,deviceId='fixture-device',hooks,capabilities=['commands','receipts','browser-media'],bootstrap=true}={}){
 const ownChannel=!channel;channel??=await fixtureChannel();root??=await makeRoot();
 const supervisor=new PrototypeUpdateSupervisor({root,keys:channel.keys,origin:channel.origin,accountId:'fixture-account',deviceId,capabilities,hooks,autoActivate});
 try{await supervisor.init();}
 catch(error){await supervisor.close().catch(()=>{});if(ownChannel)await channel.close().catch(()=>{});await fs.rm(root,{recursive:true,force:true});throw error;}
 let closed=false;const close=async()=>{if(closed)return;await supervisor.close();closed=true;};
 const cleanup=async()=>{let failure;
  try{await close();}catch(error){failure=error;}
  try{if(ownChannel)await channel.close();}catch(error){failure??=error;}
  try{await fs.rm(root,{recursive:true,force:true});}catch(error){failure??=error;}
  if(failure)throw failure;
 };
 try{if(bootstrap){await supervisor.receive(channel.offer('v1',1,{deviceIds:[deviceId]}));await supervisor.activate();}}
 catch(error){await cleanup().catch(()=>{});throw error;}
 t?.after(cleanup);
 return {supervisor,root,channel,close};
}
export async function until(predicate,label='condition',timeoutMs=6000){const start=Date.now();while(Date.now()-start<timeoutMs){if(await predicate())return;await delay(10);}throw Error('Timed out waiting for '+label);}
export async function effects(root){try{return (await fs.readFile(path.join(root,'effects.jsonl'),'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}}
export async function stableTransport(supervisor){
 const sockets=new Set();const server=net.createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));let buffer='';const connectionId=randomUUID();socket.setEncoding('utf8');socket.on('data',part=>{buffer+=part;if(buffer.length>200000){socket.destroy();return;}let line;while((line=buffer.indexOf('\n'))>=0){const text=buffer.slice(0,line);buffer=buffer.slice(line+1);void (async()=>{let message;try{message=JSON.parse(text);const result=message.kind==='health'?{...supervisor.status(),connectionId}:message.kind==='append'?await supervisor.submit(message.operationId,message.input):(()=>{throw Error('Unsupported fixture request')})();socket.write(JSON.stringify({id:message.id,result})+'\n');}catch(error){socket.write(JSON.stringify({id:message?.id,error:error.code??error.message})+'\n');}})();}});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const socket=net.connect(server.address().port,'127.0.0.1');await new Promise((r,j)=>{socket.once('connect',r);socket.once('error',j)});socket.setEncoding('utf8');const pending=new Map();let buffer='',closures=0;
 socket.on('close',()=>{closures++;for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CONNECTION_CLOSED'));}pending.clear();});socket.on('error',()=>{});
 socket.on('data',part=>{buffer+=part;let line;while((line=buffer.indexOf('\n'))>=0){const message=JSON.parse(buffer.slice(0,line));buffer=buffer.slice(line+1);const p=pending.get(message.id);if(p){pending.delete(message.id);clearTimeout(p.timer);message.error?p.reject(Object.assign(Error(message.error),{code:message.error})):p.resolve(message.result);}}});
 const request=(kind,extra={})=>new Promise((resolve,reject)=>{const id=randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error('FIXTURE_CLIENT_TIMEOUT'));},8000);pending.set(id,{resolve,reject,timer});socket.write(JSON.stringify({id,kind,...extra})+'\n');});
 return {request,get closures(){return closures;},close:async()=>{assert.equal(pending.size,0);socket.end();await new Promise(r=>socket.once('close',r));for(const s of sockets)s.end();await new Promise(r=>server.close(r));}};
}
