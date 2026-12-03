import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {DeviceAuthority} from '../device-authority.mjs';
import {DeviceWorker} from '../devices/worker.mjs';
import {hubRequest} from '../devices/transport.mjs';
import {windowsCloudRuntime} from '../devices/windows-cloud-runtime.mjs';
import {windowsHelper,windowsProviders} from '../platform/windows.mjs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {syncDirectory} from '../state-file-platform.mjs';
import extraCatalog from '../../protocol/device-extra-tools.json' with {type:'json'};

const fail=(code,details={})=>{throw Object.assign(Error(code),{code,...details});};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const managedAttemptName=process.platform==='win32'?'managed-pairing-attempt.dpapi':'managed-pairing-attempt.json';
const managedInputFields=['protocolVersion','url','invitation','organizationId','enrollmentId','platform','expiresAt'];
const managedBodyFields=['protocolVersion','invitation','organizationId','enrollmentId','attemptId','deviceId','tokenHash','platform','hostname','capabilities','tools'];
const terminalManagedErrors=new Set(['INTEGRATION_INVITATION_INVALID','INTEGRATION_ENROLLMENT_REVOKED','INTEGRATION_CONSUME_CONFLICT','INTEGRATION_DEVICE_EXISTS','INTEGRATION_INPUT_INVALID']);
const hashText=value=>createHash('sha256').update(value).digest('hex');
const exactFields=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
const exists=file=>fs.lstat(file).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;});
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
async function protectedJson(file){
 if(process.platform!=='win32')return readJson(file,{privateFile:true});
 const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>1200000)fail('CONNECTION_FILE_INVALID');
 try{const value=await windowsHelper('secret',await fs.readFile(file,'utf8'),['-Action','unprotect']);if(Buffer.byteLength(value)>600000)fail('CONNECTION_FILE_INVALID');return JSON.parse(value);}catch{fail('CONNECTION_FILE_INVALID');}
}
const encodePrivate=value=>process.platform==='win32'?windowsHelper('secret',JSON.stringify(value),['-Action','protect']):JSON.stringify(value);
function validateManagedInvitation(invitation,platform){
 if(!exactFields(invitation,managedInputFields)||invitation.protocolVersion!==2||
    !['darwin','win32'].includes(platform)||invitation.platform!==platform||
    typeof invitation.invitation!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(invitation.invitation)||
    !uuid.test(invitation.organizationId??'')||!uuid.test(invitation.enrollmentId??'')||
    !Number.isSafeInteger(invitation.expiresAt)||invitation.expiresAt<=0)fail('PAIRING_INPUT_INVALID');
}
function validateManagedAttempt(attempt,invitation,url){
 const body=attempt?.body;
 if(!attempt||attempt.version!==2||attempt.state!=='attempted'||typeof attempt.url!=='string'||
    !Number.isSafeInteger(attempt.expiresAt)||typeof attempt.invitationHash!=='string'||
    typeof attempt.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(attempt.token)||
    !exactFields(body,managedBodyFields)||body.protocolVersion!==2||
    !uuid.test(body.attemptId??'')||!uuid.test(body.deviceId??'')||
    body.tokenHash!==hashText(attempt.token)||!Array.isArray(body.tools)||!Array.isArray(body.capabilities)||
    typeof body.hostname!=='string'||body.tools.some(tool=>!tool||typeof tool.name!=='string')||
    JSON.stringify(body.capabilities)!==JSON.stringify(body.tools.map(tool=>tool.name)))fail('PAIRING_STATE_INVALID');
 if(attempt.url!==url||attempt.invitationHash!==hashText(invitation.invitation)||body.invitation!==invitation.invitation||
    body.organizationId!==invitation.organizationId||body.enrollmentId!==invitation.enrollmentId||
    body.platform!==invitation.platform||attempt.expiresAt!==invitation.expiresAt)fail('PAIRING_ATTEMPT_MISMATCH');
 return attempt;
}
function managedResultMatches(enrolled,attempt){
 const body=attempt.body;
 return exactFields(enrolled,['protocolVersion','integrationId','organizationId','enrollmentId','attemptId','deviceId','platform','consumedAt'])&&
  enrolled.protocolVersion===2&&typeof enrolled.integrationId==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(enrolled.integrationId)&&
  ['organizationId','enrollmentId','attemptId','deviceId','platform'].every(key=>enrolled[key]===body[key])&&
  Number.isSafeInteger(enrolled.consumedAt)&&enrolled.consumedAt>0;
}
async function connectManaged({invitation,url,stateDir,platform,hostname,tools,request}){
 validateManagedInvitation(invitation,platform);
 await stateDirectory(stateDir);
 const lock=new DeviceAuthority({stateDir,deviceAuthorityKey:'personal-commands-pair:'+await fs.realpath(stateDir)});await lock.acquire();
 try{
  let existing;try{existing=await readConnection(stateDir);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(existing){
   const saved=existing.managedEnrollment;
   if(existing.url!==url||saved?.protocolVersion!==2||saved.deviceId!==existing.deviceId||saved.organizationId!==invitation.organizationId||
      saved.enrollmentId!==invitation.enrollmentId||saved.platform!==platform||saved.invitationHash!==hashText(invitation.invitation))fail('DEVICE_ADOPTION_REQUIRED');
   const pendingFile=path.join(stateDir,managedAttemptName);
   if(await exists(pendingFile)){
    const pending=validateManagedAttempt(await protectedJson(pendingFile),invitation,url);
    if(pending.body.deviceId!==existing.deviceId||pending.body.attemptId!==saved.attemptId||pending.token!==existing.token)fail('PAIRING_STATE_INVALID');
    // A failed final directory sync may have left both records. Finish that
    // local publication before discarding the recoverable private intent.
    await syncDirectory(stateDir);await fs.rm(pendingFile);await syncDirectory(stateDir);
   }
   return {alreadyConnected:true,protocolVersion:2,deviceId:existing.deviceId,organizationId:saved.organizationId,enrollmentId:saved.enrollmentId};
  }
  // The old Windows pairing entry point has a distinct credential filename.
  // A managed invitation must never adopt or replace that established owner.
  if(await exists(path.join(stateDir,'connection.dpapi')))fail('DEVICE_ADOPTION_REQUIRED');
  if(await exists(path.join(stateDir,'pairing-attempt.json')))fail('PAIRING_OUTCOME_UNKNOWN');
  const attemptFile=path.join(stateDir,managedAttemptName);
  let attempt;
  try{attempt=validateManagedAttempt(await protectedJson(attemptFile),invitation,url);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!attempt){
   if(invitation.expiresAt<=Date.now())fail('PAIRING_INVALID_OR_EXPIRED');
   if(typeof hostname!=='string'||!hostname.trim()||hostname.length>120||/[\x00-\x1f\x7f]/.test(hostname)||
      !Array.isArray(tools)||tools.length>200||tools.some(tool=>!tool||typeof tool.name!=='string'||tool.name.length>100||
       !tool.inputSchema||typeof tool.description!=='string'))fail('PAIRING_INPUT_INVALID');
   const token=randomBytes(32).toString('base64url');
   const body={protocolVersion:2,invitation:invitation.invitation,organizationId:invitation.organizationId,enrollmentId:invitation.enrollmentId,
    attemptId:randomUUID(),deviceId:randomUUID(),tokenHash:hashText(token),platform,hostname,capabilities:tools.map(tool=>tool.name),tools};
   let serialized;try{serialized=JSON.stringify({version:2,state:'attempted',url,invitationHash:hashText(invitation.invitation),expiresAt:invitation.expiresAt,token,body});}catch{fail('PAIRING_INPUT_INVALID');}
   if(Buffer.byteLength(serialized)>600000||Buffer.byteLength(JSON.stringify(tools))>512000)fail('PAIRING_INPUT_INVALID');
   attempt=validateManagedAttempt(JSON.parse(serialized),invitation,url);
   // The endpoint owns its credential. Sync the exact request and secret before
   // the hub can consume the invitation; an interrupted reply can then recover
   // by replaying this request without receiving or replacing a bearer token.
   await atomicPrivateWrite(attemptFile,await encodePrivate(attempt));
  }
  // Windows keeps the existing file-sync/atomic-publication guarantees; its
  // helper explicitly makes no directory-fsync or sudden-power-loss claim.
  await syncDirectory(stateDir);
  try{
   const enrolled=await request({url,token:'pairing'},'/enroll/managed',{body:attempt.body});
   if(!managedResultMatches(enrolled,attempt))fail('PAIRING_RESPONSE_INVALID');
   const managedEnrollment={...enrolled,invitationHash:attempt.invitationHash};
   const connection={url,deviceId:attempt.body.deviceId,token:attempt.token,managedEnrollment};
   await publishNewConnection(path.join(stateDir,process.platform==='win32'?'cloud-connection.dpapi':'device.json'),await encodePrivate(connection));
   await syncDirectory(stateDir);await fs.rm(attemptFile);await syncDirectory(stateDir);
   return {enrolled:true,protocolVersion:2,deviceId:connection.deviceId,organizationId:enrolled.organizationId,enrollmentId:enrolled.enrollmentId};
  }catch(error){
   // A definitive rejection is useful to the installer; preserve its immutable
   // intent for diagnosis. Unknown outcomes never reset identity or secret.
   if(terminalManagedErrors.has(error.code))fail(error.code);
   fail('PAIRING_OUTCOME_UNKNOWN',{pairingProtocolVersion:2,retrySameConnectionFile:true});
  }
 }finally{await lock.release();}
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
 if(invitation.protocolVersion===2)return connectManaged({invitation,url,stateDir,platform,hostname,tools,request});
 if(invitation.protocolVersion!==1||invitation.platform!==platform||!['darwin','win32'].includes(platform)||typeof invitation.invitation!=='string'||!/^[A-Za-z0-9_-]{32,512}$/.test(invitation.invitation)||!Number.isFinite(invitation.expiresAt))fail('PAIRING_INPUT_INVALID');
 await stateDirectory(stateDir);
 const lock=new DeviceAuthority({stateDir,deviceAuthorityKey:'personal-commands-pair:'+await fs.realpath(stateDir)});await lock.acquire();
 try{
  let existing;try{existing=await readConnection(stateDir);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(existing){if(existing.url!==url)fail('DEVICE_ALREADY_CONNECTED_ELSEWHERE');return {alreadyConnected:true,deviceId:existing.deviceId};}
  const attempt=path.join(stateDir,'pairing-attempt.json');
  if(await exists(path.join(stateDir,managedAttemptName)))fail('PAIRING_OUTCOME_UNKNOWN');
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
 if(pairing==='not_attempted')try{await fs.lstat(path.join(dir,managedAttemptName));pairing='outcome_unknown';}catch(e){if(e.code!=='ENOENT')pairing='unavailable';}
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
