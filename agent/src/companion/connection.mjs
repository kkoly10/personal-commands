import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {DeviceWorker} from '../devices/worker.mjs';
import {hubRequest} from '../devices/transport.mjs';
import {windowsCloudRuntime} from '../devices/windows-cloud-runtime.mjs';
import {windowsHelper,windowsProviders} from '../platform/windows.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import extraCatalog from '../../protocol/device-extra-tools.json' with {type:'json'};

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function serviceUrl(value){
 let u;try{u=new URL(value);}catch{fail('INVALID_CONNECTION_URL');}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/')fail('INVALID_CONNECTION_URL');
 return u.origin;
}
async function readJson(file,{privateFile=false}={}){
 const s=await fs.lstat(file);
 if(!s.isFile()||s.isSymbolicLink()||s.size>600000||privateFile&&process.platform!=='win32'&&(s.mode&0o077)!==0)fail('CONNECTION_FILE_INVALID');
 try{return JSON.parse(await fs.readFile(file,'utf8'));}catch{fail('CONNECTION_FILE_INVALID');}
}
async function stateDirectory(dir){
 await fs.mkdir(dir,{recursive:true,mode:0o700});
 const s=await fs.lstat(dir);if(!s.isDirectory()||s.isSymbolicLink())fail('CONNECTION_STATE_INVALID');
 if(process.platform!=='win32')await fs.chmod(dir,0o700);
}
async function publishNewConnection(file,data){
 const temporary=file+'.'+randomUUID()+'.tmp',handle=await fs.open(temporary,'wx',0o600);
 try{
  try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}
  // Publish without replacing a connection another established entry point
  // saved while this invitation was in flight. Both files are on one volume.
  await fs.link(temporary,file);
 }finally{await fs.rm(temporary,{force:true});}
}
export function companionTools(agent){return [...agent.listTools().filter(t=>t.availability.supported&&!t.name.startsWith('devices.')),...extraCatalog];}
export async function readConnection(dir){
 let value;
 if(process.platform==='win32'){
  const file=path.join(dir,'cloud-connection.dpapi'),s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>600000)fail('CONNECTION_FILE_INVALID');
  try{value=JSON.parse(await windowsHelper('secret',await fs.readFile(file,'utf8'),['-Action','unprotect']));}catch{fail('CONNECTION_FILE_INVALID');}
 }else value=await readJson(path.join(dir,'device.json'),{privateFile:true});
 if(!value||typeof value.deviceId!=='string'||!uuid.test(value.deviceId)||typeof value.token!=='string'||!/^[A-Za-z0-9_-]{32,512}$/.test(value.token))fail('CONNECTION_FILE_INVALID');
 return {...value,url:serviceUrl(value.url)};
}
export async function connectCompanion({file,stateDir,platform=process.platform,hostname=os.hostname(),tools,request=hubRequest}){
 const invitation=await readJson(file),url=serviceUrl(invitation.url);
 if(invitation.protocolVersion!==1||invitation.platform!==platform||!['darwin','win32'].includes(platform)||typeof invitation.invitation!=='string'||!/^[A-Za-z0-9_-]{32,512}$/.test(invitation.invitation)||!Number.isFinite(invitation.expiresAt))fail('PAIRING_INPUT_INVALID');
 await stateDirectory(stateDir);
 const lock=new DeviceAuthority({stateDir,deviceAuthorityKey:'personal-commands-pair:'+await fs.realpath(stateDir)});await lock.acquire();
 try{
  let existing;try{existing=await readConnection(stateDir);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(existing){if(existing.url!==url)fail('DEVICE_ALREADY_CONNECTED_ELSEWHERE');return {alreadyConnected:true,deviceId:existing.deviceId};}
  const attempt=path.join(stateDir,'pairing-attempt.json');
  if(await fs.lstat(attempt).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))fail('PAIRING_OUTCOME_UNKNOWN');
  if(invitation.expiresAt<=Date.now())fail('PAIRING_INVALID_OR_EXPIRED');
  const hash=createHash('sha256').update(invitation.invitation).digest('hex');
  // Record intent before the one-use invitation can be consumed. This record
  // contains no credential; an uncertain enrollment is never repeated blindly.
  await atomicPrivateWrite(attempt,JSON.stringify({version:1,state:'attempted',url,invitationHash:hash,at:new Date().toISOString()}));
  try{
   const enrolled=await request({url,token:'pairing'},'/enroll',{body:{invitation:invitation.invitation,platform,hostname,capabilities:tools.map(t=>t.name),tools}});
   if(!enrolled||typeof enrolled.deviceId!=='string'||!uuid.test(enrolled.deviceId)||typeof enrolled.token!=='string'||!/^[A-Za-z0-9_-]{32,512}$/.test(enrolled.token))fail('CONNECTION_FILE_INVALID');
   const connection={url,deviceId:enrolled.deviceId,token:enrolled.token};
   if(process.platform==='win32')await publishNewConnection(path.join(stateDir,'cloud-connection.dpapi'),await windowsHelper('secret',JSON.stringify(connection),['-Action','protect']));
   else await publishNewConnection(path.join(stateDir,'device.json'),JSON.stringify(connection));
   await fs.rm(attempt);return {enrolled:true,deviceId:enrolled.deviceId};
  }catch(e){
   if(['PAIRING_INVALID_OR_EXPIRED','DEVICE_METADATA_INVALID','DEVICE_CATALOG_INVALID'].includes(e.code)){await fs.rm(attempt,{force:true});throw e;}
   fail('PAIRING_OUTCOME_UNKNOWN');
  }
 }finally{await lock.release();}
}
export async function connectionStatus(dir){
 let connection;try{connection=await readConnection(dir);}catch(e){if(e.code!=='ENOENT')return {configured:false,error:{code:e.code??'CONNECTION_FILE_INVALID'},reachability:'not_probed'};}
 let pairing='not_attempted';try{await fs.lstat(path.join(dir,'pairing-attempt.json'));pairing='outcome_unknown';}catch(e){if(e.code!=='ENOENT')pairing='unavailable';}
 let observation;try{observation=await readJson(path.join(dir,'connection-status.json'));}catch{}
 const at=Date.parse(observation?.updatedAt),ageMs=Date.now()-at;
 let observedProcessAlive=false;
 if(Number.isInteger(observation?.processId)&&observation.processId>0)try{process.kill(observation.processId,0);observedProcessAlive=true;}catch{}
 const recoveryHold=observation?.status==='recovery_required'&&observation?.reasonCode==='UPDATE_CHANNEL_RECOVERY_REQUIRED';
 const workerProcessAlive=!recoveryHold&&observedProcessAlive;
 return {configured:Boolean(connection),...(connection?{deviceId:connection.deviceId,service:connection.url}:{}),pairing:connection?'saved':pairing,reachability:'not_probed',
  cachedObservation:typeof observation?.status==='string'?observation.status:null,observationAgeMs:Number.isFinite(ageMs)?Math.max(0,ageMs):null,
  observationStale:!Number.isFinite(ageMs)||ageMs<0||ageMs>45000,workerProcessAlive,processIdentityVerified:false,
  ...(recoveryHold?{recoveryMonitorProcessAlive:observedProcessAlive,cachedReasonCode:'UPDATE_CHANNEL_RECOVERY_REQUIRED'}:{})};
}
export async function createCloudCompanion({config,connection,stateDir,request=hubRequest}){
 await stateDirectory(stateDir);
 const options={...config,protectedRoots:[...config.protectedRoots,stateDir]};
 // This existing authenticated adapter is platform-neutral apart from the
 // optional native providers. The Windows entry point retains its old name.
 const runtime=windowsCloudRuntime(options,{deviceToken:connection.token,capabilityProviders:config.platform==='win32'?windowsProviders(config):[]});
 try{
  await runtime.agent.init();
  const worker=new DeviceWorker({config:connection,runtime,stateDir,request,isStopped:()=>runtime.agent.closed,heartbeat:session=>request(connection,`/devices/${connection.deviceId}/heartbeat`,{body:{session}})});
  const tools=companionTools(runtime.agent);
  await request(connection,`/devices/${connection.deviceId}/announce`,{body:{hostname:config.hostname,capabilities:tools.map(t=>t.name),tools,session:worker.session}});worker.announced=true;
  return {runtime,worker,close:async()=>{worker.stop();await runtime.close();}};
 }catch(e){await runtime.close();throw e;}
}
