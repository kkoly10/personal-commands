#!/usr/bin/env node
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {syncDirectory} from '../../../agent/src/state-file-platform.mjs';
import {DeviceAuthority} from '../../../agent/src/device-authority.mjs';

// A temporary source-runtime qualification, not an installer or owner-device
// adoption path. No grant, owner API, service, local-control or update operation
// is available here. Keep all state, invitation and dedicated integration auth
// in one new private directory, outside every installed endpoint's state.
export const QA_TARGET=Object.freeze({
 url:'https://personal-commands-connection.vercel.app',
 integrationId:'kocre-production',
 organizationId:'4650f892-80da-404c-a17a-0b1e10ea5eb1',
 policyId:'kocre-health-diagnostics-v1'
});
export const QA_TOOLS=Object.freeze(['system.health','system.info']);
const format='kocre-managed-runtime-qa-v1',uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/,object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(x,(_key,value)=>object(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
const hash=x=>sha(canonical(x));
const exact=(x,keys)=>object(x)&&Object.keys(x).length===keys.length&&keys.every(key=>Object.hasOwn(x,key));
const fail=code=>{throw Object.assign(Error(code),{code});};
export const safeCode=error=>/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'QA_FAILED';
const within=(file,root)=>file===root||file.startsWith(root+path.sep);

export function parseArguments(args){
 const mode=args.shift();if(!['enroll','probe'].includes(mode))fail('QA_USAGE');
 const values={};
 while(args.length){const key=args.shift(),value=args.shift();if(!['--qa-dir','--connection'].includes(key)||!value||values[key])fail('QA_USAGE');values[key]=value;}
 if(!values['--qa-dir']||!path.isAbsolute(values['--qa-dir'])||mode==='probe'&&values['--connection'])fail('QA_USAGE');
 const qaDir=path.resolve(values['--qa-dir']),connectionFile=values['--connection']??path.join(qaDir,'connection.pcdevice');
 // A fixed private input path prevents reuse of an invitation in Downloads or
 // a shared directory and makes exact retry independent of command-line input.
 if(!path.isAbsolute(connectionFile)||path.resolve(connectionFile)!==path.join(qaDir,'connection.pcdevice'))fail('QA_CONNECTION_PATH_INVALID');
 return {mode,qaDir,connectionFile};
}

async function ownedPrivate(target,{directory=false,maxBytes=100000}={}){
 const before=await fs.lstat(target);
 if(before.isSymbolicLink()||(directory?!before.isDirectory():!before.isFile()))fail('QA_PRIVATE_PATH_INVALID');
 // This first source-runtime gate is qualified on the native Mac. Do not
 // describe POSIX mode bits as Windows ACL verification.
 if(process.platform==='win32')fail('QA_WINDOWS_PRIVATE_ACL_NOT_QUALIFIED');
 if((before.mode&0o077)!==0||typeof process.getuid==='function'&&before.uid!==process.getuid())fail('QA_PRIVATE_PATH_REQUIRED');
 if(await fs.realpath(target)!==path.resolve(target))fail('QA_CANONICAL_PATH_REQUIRED');
 if(!directory&&before.size>maxBytes)fail('QA_FILE_TOO_LARGE');
 return before;
}
async function readPrivateJson(file,maxBytes=100000){
 const before=await ownedPrivate(file,{maxBytes}),handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const after=await handle.stat();if(after.dev!==before.dev||after.ino!==before.ino||after.size>maxBytes)fail('QA_PRIVATE_PATH_CHANGED');
  try{return JSON.parse(await handle.readFile('utf8'));}catch{fail('QA_JSON_INVALID');}
 }finally{await handle.close();}
}
async function privateDirectory(dir){
 try{await fs.mkdir(dir,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
 await ownedPrivate(dir,{directory:true});
}
async function writePrivateJson(file,value){
 const tmp=file+'.'+randomUUID()+'.tmp';let handle;
 try{handle=await fs.open(tmp,'wx',0o600);await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();await handle.close();handle=null;
  await fs.rename(tmp,file);await syncDirectory(path.dirname(file));
 }finally{await handle?.close();await fs.rm(tmp,{force:true});}
}
const maybeRead=file=>readPrivateJson(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});

export function validateInvitation(input,platform){
 if(!exact(input,['protocolVersion','url','invitation','organizationId','enrollmentId','platform','expiresAt'])||input.protocolVersion!==2||
  input.url!==QA_TARGET.url||input.organizationId!==QA_TARGET.organizationId||!uuid.test(input.enrollmentId??'')||
  !['darwin','win32'].includes(platform)||input.platform!==platform||!/^[A-Za-z0-9_-]{43}$/.test(input.invitation??'')||
  !Number.isSafeInteger(input.expiresAt)||input.expiresAt<=0)fail('QA_HANDOFF_SCOPE_INVALID');
 return input;
}
export function validateIntegration(input,manifest){
 if(!exact(input,['version','url','integrationId','organizationId','enrollmentId','token'])||input.version!==1||input.url!==QA_TARGET.url||
  input.integrationId!==QA_TARGET.integrationId||input.organizationId!==QA_TARGET.organizationId||input.enrollmentId!==manifest.enrollmentId||
  !/^pci_v1_[A-Za-z0-9_-]{43}$/.test(input.token??''))fail('QA_INTEGRATION_SCOPE_INVALID');
 return input;
}
function context(manifest){return {organizationId:manifest.organizationId,enrollmentId:manifest.enrollmentId,deviceId:manifest.deviceId};}
function principal(manifest){return sha(JSON.stringify(['pc-managed-enrollment-v1',QA_TARGET.integrationId,manifest.organizationId,manifest.enrollmentId]));}

export function qualificationConfig(qaDir,platform=process.platform){
 const stateDir=path.join(qaDir,'runtime-state');
 return {
  name:'Kocre managed runtime qualification',version:'0.4.0',hostname:'kocre-qa-isolated',platform,arch:process.arch,
  runtimeRole:'desktop',release:null,runtimeProvenance:{state:'source_qualification',sourceVerified:false,nativeVerified:false,immutableRelease:false,publisherAuthenticated:false},
  accessScope:'custom',allowedRoots:[path.join(qaDir,'empty-allowed-root')],protectedRoots:[qaDir],
  mode:'observe',policyProfile:'observe',authorizationPolicyEnforced:true,controlBasis:'restricted',trustedTargets:[],standingPermissions:{},
  enableProcessExecution:false,enableHostShell:false,enableTerminalApp:false,enableScreenCapture:false,enableUiAutomation:false,
  enableClipboard:false,enableBrowserControl:false,enableFaceTime:false,enableDownloads:false,enableAppManagement:false,
  enableCredentialBroker:false,enableMailAutomation:false,enableAppleScript:false,browserRelayUrl:null,managedBrowserHeadless:true,
  allowGitPush:false,allowNetworkCommands:false,allowCoordinateClicks:false,allowFaceTimeCalls:false,allowAppUpdates:false,
  allowAppInstalls:false,allowUnsignedApps:false,allowMailSend:false,allowInsecureHttpDownloads:false,quarantineDownloads:true,
  allowCatastrophic:false,allowUnlistedExecutables:false,allowedExecutables:new Set(),
  maxReadBytes:1024,maxWriteBytes:1024,maxDownloadBytes:1024,maxToolOutputBytes:2*1024*1024,processTimeoutMs:1000,
  processMaxConcurrent:1,processSessionMaxLines:100,searchMaxFiles:100,searchMaxFileBytes:1024,
  stateDir,deviceConnectionStateDir:path.join(qaDir,'connection-state'),fullControlFile:path.join(stateDir,'full-control.json'),
  killSwitchFile:path.join(stateDir,'KILL_SWITCH'),auditLogFile:path.join(stateDir,'audit.jsonl'),
  idempotencyFile:path.join(stateDir,'idempotency.jsonl'),humanVerificationGuardFile:path.join(stateDir,'HUMAN_VERIFICATION_REQUIRED.json'),
  idempotencyTtlHours:24,enforceTaskSnapshots:true,localMcpToken:'',mcpHost:'127.0.0.1',mcpPort:8790
 };
}

function validateManifest(manifest,qaDir,input){
 if(!object(manifest)||manifest.format!==format||manifest.qaDir!==qaDir||manifest.url!==QA_TARGET.url||manifest.integrationId!==QA_TARGET.integrationId||
  manifest.organizationId!==input.organizationId||manifest.enrollmentId!==input.enrollmentId||manifest.platform!==input.platform||
  manifest.invitationHash!==sha(input.invitation)||manifest.invitationExpiresAt!==input.expiresAt||!uuid.test(manifest.qualificationId??'')||
  !exact(manifest.requests,QA_TOOLS)||!object(manifest.recovery)||!QA_TOOLS.every(tool=>manifest.requests[tool]?.tool===tool&&uuid.test(manifest.requests[tool]?.requestId??''))||
  new Set(QA_TOOLS.map(tool=>manifest.requests[tool].requestId)).size!==2)fail('QA_MANIFEST_MISMATCH');
}
function validateConnection(connection,manifest){
 const saved=connection?.managedEnrollment;
 if(connection?.url!==QA_TARGET.url||!uuid.test(connection?.deviceId??'')||!/^[A-Za-z0-9_-]{43}$/.test(connection?.token??'')||
  saved?.protocolVersion!==2||saved.integrationId!==QA_TARGET.integrationId||saved.organizationId!==manifest.organizationId||
  saved.enrollmentId!==manifest.enrollmentId||saved.deviceId!==connection.deviceId||saved.platform!==manifest.platform||
  saved.invitationHash!==manifest.invitationHash||!uuid.test(saved.attemptId??'')||!Number.isSafeInteger(saved.consumedAt)||
  manifest.deviceId&&manifest.deviceId!==connection.deviceId)fail('QA_CONNECTION_MISMATCH');
 return saved;
}
function validateConsumeReply(reply,body){
 if(!exact(reply,['protocolVersion','integrationId','organizationId','enrollmentId','attemptId','deviceId','platform','consumedAt'])||
  reply.protocolVersion!==2||reply.integrationId!==QA_TARGET.integrationId||!Number.isSafeInteger(reply.consumedAt)||reply.consumedAt<=0||
  !['organizationId','enrollmentId','attemptId','deviceId','platform'].every(key=>reply[key]===body[key]))fail('QA_CONSUME_RECEIPT_MISMATCH');
}
export function validateStatus(status,manifest,{now=Date.now()}={}){
 if(status?.version!==1||status.integrationId!==QA_TARGET.integrationId||status.organizationId!==manifest.organizationId||
  status.enrollmentId!==manifest.enrollmentId||status.invitationHash!==manifest.invitationHash||status.expiresAt!==manifest.invitationExpiresAt||
  status.platform!==manifest.platform||status.consumedAt!==manifest.consumedAt||status.phase!=='consumed'||
  status.device?.id!==manifest.deviceId||status.device?.platform!==manifest.platform||!['online','offline'].includes(status.device?.status))fail('QA_HUB_STATUS_MISMATCH');
 const grant=status.grant;
 if(grant?.active!==true||grant.policyId!==QA_TARGET.policyId||grant.revokedAt!==null||!Number.isSafeInteger(grant.revision)||grant.revision<1||
  !Number.isSafeInteger(grant.expiresAt)||grant.expiresAt<now+90000)fail('QA_OPERATOR_DIAGNOSTIC_GRANT_REQUIRED');
 if(manifest.grant&&(manifest.grant.revision!==grant.revision||manifest.grant.expiresAt!==grant.expiresAt))fail('QA_GRANT_CHANGED');
 return {policyId:grant.policyId,revision:grant.revision,expiresAt:grant.expiresAt};
}
export function validateCapabilities(value,manifest,tools){
 const scope=value?.serviceScope,expected=tools.filter(tool=>QA_TOOLS.includes(tool.name)).map(({name,description,inputSchema,annotations})=>({name,description,inputSchema,...(annotations?{annotations}:{})}));
 if(value?.device?.id!==manifest.deviceId||value.catalogSource!=='DEVICE_ANNOUNCEMENT'||!Array.isArray(value.tools)||value.tools.length!==2||
  value.catalogSha256!==sha(JSON.stringify(value.tools))||hash(value.tools)!==hash(expected)||
  scope?.grantId!==`kocre:${QA_TARGET.integrationId}:${manifest.enrollmentId}`||scope.deviceId!==manifest.deviceId||
  scope.organizationId!==manifest.organizationId||scope.enrollmentId!==manifest.enrollmentId||scope.policyId!==QA_TARGET.policyId||
  scope.revision!==manifest.grant.revision||Date.parse(scope.expiresAt)!==manifest.grant.expiresAt||
  canonical(scope.toolNames)!==canonical(value.tools.map(tool=>tool.name)))fail('QA_CAPABILITIES_MISMATCH');
 return {catalogSha256:value.catalogSha256,toolNames:value.tools.map(tool=>tool.name),revision:scope.revision};
}
export function summarizeResult(tool,result,platform){
 if(!object(result)||result.error)fail('QA_NATIVE_DIAGNOSTIC_FAILED');
 if(tool==='system.health'){
  if(result.ok!==true||result.mode!=='observe'||result.configuredMode!=='observe'||result.policyProfile!=='observe'||result.ownerTrustActive!==false||
   result.authorizationBasis!=='restricted'||result.localConsentStatus!=='LOCAL_CONTROL_NOT_SELECTED'||result.processSessions!==0||
   result.killSwitchActive!==false||!Number.isFinite(Date.parse(result.timestamp)))fail('QA_HEALTH_POLICY_MISMATCH');
  return {ok:true,mode:'observe',ownerTrustActive:false,processSessions:0,localControlSelected:false};
 }
 if(tool!=='system.info'||result.platform!==platform||!Number.isSafeInteger(result.cpus)||result.cpus<1||
  !Number.isFinite(result.totalMemoryBytes)||result.totalMemoryBytes<=0||typeof result.hostname!=='string'||typeof result.home!=='string'||
  typeof result.arch!=='string'||typeof result.node!=='string')fail('QA_SYSTEM_INFO_INVALID');
 return {platformMatches:true,systemInfoShapeVerified:true};
}

async function runtimeDependencies(){
 const [runtime,companion,transport,windows]=await Promise.all([
  import('../../../agent/src/runtime.mjs'),import('../../../agent/src/companion/connection.mjs'),
  import('../../../agent/src/devices/transport.mjs'),import('../../../agent/src/platform/windows.mjs')
 ]);
 return {...runtime,...companion,...transport,...windows};
}

export async function runQualification(options,controls={}){
 const {mode,qaDir,connectionFile}=options;
 if(!['enroll','probe'].includes(mode)||typeof qaDir!=='string'||!path.isAbsolute(qaDir)||path.resolve(qaDir)!==qaDir||
  connectionFile!==path.join(qaDir,'connection.pcdevice')||qaDir===os.homedir()||within(os.homedir(),qaDir))fail('QA_USAGE');
 await ownedPrivate(qaDir,{directory:true});
 const input=validateInvitation(await readPrivateJson(connectionFile,4096),controls.platform??process.platform),manifest=await maybeRead(path.join(qaDir,'qualification.json'));
 if(manifest)validateManifest(manifest,qaDir,input);
 else if((await fs.readdir(qaDir)).some(name=>!['connection.pcdevice','integration.json','.personal-commands-authority.lock'].includes(name)))fail('QA_FRESH_PRIVATE_DIRECTORY_REQUIRED');
 // Kernel-released, isolated ownership prevents two qualification processes
 // from replacing each other's manifest or generating different request IDs.
 const authority=new DeviceAuthority({stateDir:qaDir});await authority.acquire();
 try{return await runOwnedQualification(options,controls);}finally{await authority.release();}
}

async function runOwnedQualification(options,{dependencies=null,platform=process.platform,now=Date.now,workBudgetMs=65000}={}){
 const {mode,qaDir,connectionFile}=options;
 if(!['enroll','probe'].includes(mode)||!path.isAbsolute(qaDir)||path.resolve(qaDir)!==qaDir||
  connectionFile!==path.join(qaDir,'connection.pcdevice')||qaDir===os.homedir()||within(os.homedir(),qaDir))fail('QA_USAGE');
 await ownedPrivate(qaDir,{directory:true});
 const input=validateInvitation(await readPrivateJson(connectionFile,4096),platform),manifestFile=path.join(qaDir,'qualification.json');
 let manifest=await maybeRead(manifestFile);
 if(!manifest){
  if(mode!=='enroll')fail('QA_ENROLL_FIRST');
  if((await fs.readdir(qaDir)).some(name=>!['connection.pcdevice','integration.json','.personal-commands-authority.lock'].includes(name)))fail('QA_FRESH_PRIVATE_DIRECTORY_REQUIRED');
  if(input.expiresAt<=now())fail('QA_INVITATION_EXPIRED');
  manifest={format,qaDir,qualificationId:randomUUID(),url:QA_TARGET.url,integrationId:QA_TARGET.integrationId,organizationId:input.organizationId,
   enrollmentId:input.enrollmentId,platform,invitationHash:sha(input.invitation),invitationExpiresAt:input.expiresAt,createdAt:new Date(now()).toISOString(),
   recovery:{},requests:Object.fromEntries(QA_TOOLS.map(tool=>[tool,{tool,requestId:randomUUID(),stage:'planned'}]))};
  await writePrivateJson(manifestFile,manifest);
 }
 validateManifest(manifest,qaDir,input);
 let writes=Promise.resolve();const persist=()=>{const snapshot=structuredClone(manifest);writes=writes.then(()=>writePrivateJson(manifestFile,snapshot));return writes;};
 for(const name of ['connection-state','runtime-state','empty-allowed-root'])await privateDirectory(path.join(qaDir,name));
 const deps=dependencies??await runtimeDependencies(),config=qualificationConfig(qaDir,platform),deadline=now()+Math.min(65000,workBudgetMs);
 const remaining=()=>{const time=deadline-now();if(time<=0)fail('QA_TIME_LIMIT');return time;};
 const network=(connection,route,options={})=>{
  if(connection.url!==QA_TARGET.url||new URL(route,QA_TARGET.url).origin!==QA_TARGET.url||connection.ca!==undefined||connection.servername!==undefined||connection.family!==undefined)fail('QA_TRANSPORT_SCOPE_INVALID');
  return deps.hubRequest(connection,route,{...options,timeoutMs:Math.max(1,Math.min(options.timeoutMs??20000,remaining()))});
 };
 let catalogRuntime,companion,pump;
 try{
  catalogRuntime=new deps.AgentRuntime(config,{capabilityProviders:platform==='win32'?deps.windowsProviders(config):[]});
  const tools=deps.companionTools(catalogRuntime);
  if(!QA_TOOLS.every(name=>tools.some(tool=>tool.name===name)))fail('QA_NATIVE_CATALOG_INCOMPLETE');
  // There is no standalone filesystem flag. Every declared root is empty and
  // protected, and every non-diagnostic tool is denied by the existing profile.
  config.standingPermissions=Object.fromEntries(tools.filter(tool=>!QA_TOOLS.includes(tool.name)).map(tool=>[tool.name,'block']));
  const catalogSha256=hash(tools);
  if(manifest.catalogSha256&&manifest.catalogSha256!==catalogSha256)fail('QA_SOURCE_CATALOG_CHANGED');
  manifest.catalogSha256=catalogSha256;await persist();
  await catalogRuntime.close();catalogRuntime=null;

  if(mode==='enroll'){
   const request=async(connection,route,options)=>{
    if(route!=='/enroll/managed'||connection.token!=='pairing')fail('QA_ENROLL_ROUTE_DENIED');
    const body=options.body,bodySha256=hash(body);
    if(body.organizationId!==manifest.organizationId||body.enrollmentId!==manifest.enrollmentId||body.platform!==manifest.platform||
     sha(body.invitation)!==manifest.invitationHash||!uuid.test(body.deviceId??'')||!uuid.test(body.attemptId??''))fail('QA_ENROLL_BODY_MISMATCH');
    if(manifest.recovery.requestSha256&&manifest.recovery.requestSha256!==bodySha256)fail('QA_ENROLL_REPLAY_CHANGED');
    manifest.recovery.requestSha256=bodySha256;manifest.recovery.attemptId=body.attemptId;manifest.recovery.deviceId=body.deviceId;await persist();
    const result=await network(connection,route,options);validateConsumeReply(result,body);
    if(!manifest.recovery.droppedReceiptSha256){
     manifest.recovery.droppedReceiptSha256=hash(result);manifest.recovery.droppedAt=new Date(now()).toISOString();await persist();
     // The hub really committed and replied. Deliberately lose only this
     // response; connectCompanion must retain and replay its private intent.
     fail('ECONNRESET');
    }
    if(hash(result)!==manifest.recovery.droppedReceiptSha256)fail('QA_ENROLL_RECEIPT_CHANGED');
    manifest.recovery.replayedReceiptSha256=hash(result);manifest.recovery.replayedAt=new Date(now()).toISOString();await persist();
    return result;
   };
   const attempt=()=>deps.connectCompanion({file:connectionFile,stateDir:config.deviceConnectionStateDir,platform,hostname:config.hostname,tools,request});
   if(!manifest.recovery.droppedReceiptSha256){
    try{await attempt();fail('QA_RESPONSE_LOSS_NOT_OBSERVED');}
    catch(error){if(error.code!=='PAIRING_OUTCOME_UNKNOWN'||!manifest.recovery.droppedReceiptSha256)throw error;}
   }
   await attempt();
   const connection=await deps.readConnection(config.deviceConnectionStateDir),saved=validateConnection(connection,manifest);
   if(!manifest.recovery.replayedReceiptSha256||manifest.recovery.replayedReceiptSha256!==manifest.recovery.droppedReceiptSha256||
    saved.attemptId!==manifest.recovery.attemptId||connection.deviceId!==manifest.recovery.deviceId)fail('QA_REPLAY_PROOF_INCOMPLETE');
   manifest.deviceId=connection.deviceId;manifest.consumedAt=saved.consumedAt;manifest.enrollmentVerifiedAt=new Date(now()).toISOString();await persist();
   return {mode,qualified:true,scope:'isolated_source_runtime_enrollment',...context(manifest),integrationId:manifest.integrationId,
    platform,liveLostResponseRecovery:true,requestSha256:manifest.recovery.requestSha256,receiptSha256:manifest.recovery.replayedReceiptSha256,
    nextStep:'Authorize health diagnostics for this exact enrollment through the Kocre operator flow, then run probe.'};
  }

  if(!manifest.enrollmentVerifiedAt||!manifest.deviceId||!manifest.recovery.replayedReceiptSha256)fail('QA_ENROLL_FIRST');
  const connection=await deps.readConnection(config.deviceConnectionStateDir);validateConnection(connection,manifest);
  const integration=validateIntegration(await readPrivateJson(path.join(qaDir,'integration.json'),4096),manifest);
  const integrationRequest=(route,body)=>{
   if(!['/integrations/enrollments/status','/integrations/capabilities','/integrations/call','/integrations/receipt'].includes(route))fail('QA_INTEGRATION_ROUTE_DENIED');
   return network({url:integration.url,token:integration.token},route,{body,timeoutMs:20000});
  };
  const status=await integrationRequest('/integrations/enrollments/status',{organizationId:manifest.organizationId,enrollmentId:manifest.enrollmentId,invitationHash:manifest.invitationHash});
  manifest.grant=validateStatus(status,manifest,{now:now()});await persist();
  const rows=Object.values(manifest.requests),expectedPrincipal=principal(manifest),executedThisRun=new Set();let pumpFailure;
  const deviceRequest=async(device,route,options={})=>{
   if(device.deviceId!==connection.deviceId||device.token!==connection.token)fail('QA_DEVICE_SCOPE_INVALID');
   const url=new URL(route,QA_TARGET.url),base=`/devices/${connection.deviceId}/`,action=url.pathname.slice(base.length);
   if(!url.pathname.startsWith(base)||!['announce','poll','heartbeat','result'].includes(action))fail('QA_DEVICE_ROUTE_DENIED');
   if(action==='result'){
    const row=rows.find(row=>row.requestId===options.body?.id);if(!row)fail('QA_UNEXPECTED_JOB');
    const result=options.body.result,resultSha256=hash(result),summary=summarizeResult(row.tool,result,platform);
    if(row.nativeResultSha256&&row.nativeResultSha256!==resultSha256)fail('QA_NATIVE_RESULT_CHANGED');
    row.nativeResultSha256=resultSha256;row.nativeSummary=summary;row.nativeObservedAt??=new Date(now()).toISOString();executedThisRun.add(row.requestId);await persist();
   }
   const result=await network(device,route,options);
   if(action==='poll'&&result?.job){
    const job=result.job,row=rows.find(row=>row.requestId===job.id);
    if(!row||row.tool!==job.tool||job.principal!==expectedPrincipal||!exact(job.args,[])||row.stage!=='submit_attempted')fail('QA_UNEXPECTED_JOB');
   }
   if(action==='result'&&result?.accepted===true){const row=rows.find(row=>row.requestId===options.body.id);row.deliveryAcknowledgedAt=new Date(now()).toISOString();await persist();}
   return result;
  };
  companion=await deps.createCloudCompanion({config,connection,stateDir:config.deviceConnectionStateDir,request:deviceRequest});
  manifest.capabilities=validateCapabilities(await integrationRequest('/integrations/capabilities',context(manifest)),manifest,tools);await persist();
  // Drive the genuine worker's normal poll/execute/result path. No diagnostic
  // handler is invoked directly by this qualification program.
  pump=(async()=>{while(!companion.worker.stopped&&now()<deadline){try{await companion.worker.once();}catch(error){pumpFailure=error;break;}}})();
  const reconcile=async row=>{
   const body={...context(manifest),requestId:row.requestId};
   let receipt;
   try{receipt=await integrationRequest('/integrations/receipt',body);}catch(error){if(error.code!=='DEVICE_REQUEST_UNKNOWN')throw error;}
   if(!receipt){
    if(row.stage!=='planned')fail('QA_RECEIPT_UNKNOWN_KEEP_REQUEST_ID');
    row.stage='submit_attempted';row.submittedAt=new Date(now()).toISOString();await persist();
    try{
     const reply=await integrationRequest('/integrations/call',{...body,tool:row.tool,args:{}});
     if(reply?.requestId!==row.requestId||!['queued','dispatched','completed','unknown','not_started'].includes(reply.requestState))fail('QA_CALL_RECEIPT_MISMATCH');
    }catch(error){
     // A lost submission reply is reconciled with this exact UUID, never a new
     // call. Only bounded transport uncertainty allows receipt polling.
     if(!['DEVICE_NETWORK_TIMEOUT','ECONNRESET','ETIMEDOUT','EPIPE','CONNECTION_DATABASE_TIMEOUT','CONNECTION_DATABASE_UNAVAILABLE'].includes(error.code))throw error;
     row.callReplyUncertain=true;await persist();
    }
   }
   while(true){
    remaining();if(pumpFailure)throw pumpFailure;
    receipt=await integrationRequest('/integrations/receipt',body);
    if(receipt?.requestId!==row.requestId||!Number.isSafeInteger(receipt.deadline)||!['queued','dispatched','completed','unknown','not_started'].includes(receipt.state))fail('QA_RECEIPT_INVALID');
    if(receipt.state==='completed'){
     const summary=summarizeResult(row.tool,receipt.result,platform),resultSha256=hash(receipt.result);
     if(!hex.test(row.nativeResultSha256??'')||row.nativeResultSha256!==resultSha256)fail('QA_NATIVE_RECEIPT_MISMATCH');
     row.stage='completed';row.receiptSha256=hash(receipt);row.resultSha256=resultSha256;row.summary=summary;row.reconciledAt=new Date(now()).toISOString();await persist();return;
    }
    if(!['queued','dispatched'].includes(receipt.state)){row.receiptState=receipt.state;await persist();fail('QA_DIAGNOSTIC_OUTCOME_UNCONFIRMED');}
    await delay(Math.min(300,remaining()));
   }
  };
  // Both IDs were durably recorded before enrollment. Parallel calls let the
  // single real worker service both within the bounded qualification window.
  const settled=await Promise.allSettled(rows.map(reconcile));for(const result of settled)if(result.status==='rejected')throw result.reason;
  manifest.probeVerifiedAt=new Date(now()).toISOString();await persist();
  return {mode,qualified:true,scope:'isolated_source_runtime_diagnostics',...context(manifest),integrationId:manifest.integrationId,platform,
   grantRevision:manifest.grant.revision,catalogSha256:manifest.capabilities.catalogSha256,
   diagnostics:rows.map(({tool,requestId,resultSha256,receiptSha256,summary})=>({tool,requestId,resultSha256,receiptSha256,summary,nativeExecutedThisRun:executedThisRun.has(requestId)})),
   nextStep:'Disconnect this exact enrollment through Kocre; retain the private QA state as evidence.'};
 }catch(error){manifest.lastFailure={mode,code:safeCode(error),at:new Date(now()).toISOString()};await persist().catch(()=>{});throw error;}
 finally{
  if(companion){companion.worker.stop();await pump;await companion.close();}
  if(catalogRuntime)await catalogRuntime.close();
  await writes;
 }
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let watchdog;
 try{
  const options=parseArguments(process.argv.slice(2));
  if(process.platform!=='darwin')fail(process.platform==='win32'?'QA_WINDOWS_PRIVATE_ACL_NOT_QUALIFIED':'QA_NATIVE_MAC_REQUIRED');
  // Normal work ends at 65 seconds, leaving time to drain an existing long poll
  // and close the runtime. A hard bound handles a genuinely stuck native close.
  watchdog=setTimeout(()=>{process.stderr.write(JSON.stringify({qualified:false,error:{code:'QA_HARD_TIME_LIMIT'},identityRetained:true})+'\n');process.exit(1);},90000);
  const result=await runQualification(options);process.stdout.write(JSON.stringify(result)+'\n');
 }catch(error){process.stderr.write(JSON.stringify({qualified:false,error:{code:safeCode(error)},identityRetained:true,retry:'Preserve the same private directory and request IDs; reconcile before any replacement.'})+'\n');process.exitCode=1;}
 finally{clearTimeout(watchdog);}
}
