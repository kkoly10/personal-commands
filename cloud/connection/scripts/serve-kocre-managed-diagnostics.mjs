#!/usr/bin/env node
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {DeviceAuthority} from '../../../agent/src/device-authority.mjs';
import {syncDirectory} from '../../../agent/src/state-file-platform.mjs';
import {QA_TARGET,QA_TOOLS,qualificationConfig,summarizeResult,safeCode} from './qualify-kocre-managed-runtime.mjs';

// One explicit Atlas qualification, using the previously enrolled isolated Mac.
// This program is not a service and cannot submit, grant, revoke or list devices.
export const ATLAS_QA_TARGET=Object.freeze({...QA_TARGET,
 enrollmentId:'9f1111e8-6528-4c67-9540-e0182ae88dc5',
 deviceId:'7e3eb599-9aef-4b4c-8a62-efac91835e19',
 kocreDeviceId:'da1b2249-060c-46bd-a53f-8ff0a3fa85ba'
});
const ledgerName='atlas-diagnostic-session.json',receiptName='atlas-diagnostic-receipt.json',format='kocre-atlas-diagnostics-qa-v1';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/,hex=/^[a-f0-9]{64}$/;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const digest=value=>createHash('sha256').update(value).digest('hex');
export const canonicalResultSha256=value=>digest(JSON.stringify(value,(_key,current)=>object(current)?Object.fromEntries(Object.keys(current).sort().map(key=>[key,current[key]])):current));
const fail=code=>{throw Object.assign(Error(code),{code});};
const identity=()=>Object.fromEntries(['organizationId','enrollmentId','deviceId','integrationId','kocreDeviceId'].map(key=>[key,ATLAS_QA_TARGET[key]]));
export const atlasPrincipal=()=>digest(JSON.stringify(['pc-managed-enrollment-v1',ATLAS_QA_TARGET.integrationId,ATLAS_QA_TARGET.organizationId,ATLAS_QA_TARGET.enrollmentId]));

async function privatePath(target,{directory=false,maxBytes=5*1024*1024}={}){
 const stat=await fs.lstat(target);
 if(stat.isSymbolicLink()||(directory?!stat.isDirectory():!stat.isFile()))fail('QA_PRIVATE_PATH_INVALID');
 if(process.platform==='win32')fail('QA_WINDOWS_PRIVATE_ACL_NOT_QUALIFIED');
 if((stat.mode&0o077)!==0||typeof process.getuid==='function'&&stat.uid!==process.getuid())fail('QA_PRIVATE_PATH_REQUIRED');
 if(await fs.realpath(target)!==path.resolve(target))fail('QA_CANONICAL_PATH_REQUIRED');
 if(!directory&&stat.size>maxBytes)fail('QA_FILE_TOO_LARGE');return stat;
}
async function readPrivate(file,maxBytes){
 const before=await privatePath(file,{maxBytes}),handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const after=await handle.stat();if(after.dev!==before.dev||after.ino!==before.ino||after.size>(maxBytes??5*1024*1024))fail('QA_PRIVATE_PATH_CHANGED');
  try{return JSON.parse(await handle.readFile('utf8'));}catch{fail('QA_JSON_INVALID');}
 }finally{await handle.close();}
}
async function writePrivate(file,value){
 const temporary=file+'.'+randomUUID()+'.tmp';let handle;
 try{handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();await handle.close();handle=null;
  await fs.rename(temporary,file);await syncDirectory(path.dirname(file));
 }finally{await handle?.close();await fs.rm(temporary,{force:true});}
}
const maybeRead=file=>readPrivate(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});

export function validatePriorQualification(manifest,qaDir,{now=Date.now()}={}){
 if(manifest?.format!=='kocre-managed-runtime-qa-v1'||manifest.qaDir!==qaDir||manifest.url!==ATLAS_QA_TARGET.url||manifest.platform!=='darwin'||
  !['organizationId','enrollmentId','deviceId','integrationId'].every(key=>manifest[key]===ATLAS_QA_TARGET[key])||
  !uuid.test(manifest.qualificationId??'')||!hex.test(manifest.catalogSha256??'')||!hex.test(manifest.invitationHash??'')||
  !Number.isSafeInteger(manifest.consumedAt)||!manifest.enrollmentVerifiedAt||!manifest.probeVerifiedAt||
  !exact(manifest.requests,QA_TOOLS)||!QA_TOOLS.every(tool=>manifest.requests[tool]?.tool===tool&&manifest.requests[tool]?.stage==='completed'&&
   uuid.test(manifest.requests[tool]?.requestId??'')&&hex.test(manifest.requests[tool]?.resultSha256??'')))fail('QA_ATLAS_PRIOR_PROOF_REQUIRED');
 if(manifest.grant?.policyId!==ATLAS_QA_TARGET.policyId||!Number.isSafeInteger(manifest.grant?.revision)||manifest.grant.revision<1||
  !Number.isSafeInteger(manifest.grant?.expiresAt)||manifest.grant.expiresAt<now+150000)fail('QA_ATLAS_GRANT_WINDOW_REQUIRED');
 return manifest;
}
function validateConnection(connection,manifest){
 const saved=connection?.managedEnrollment;
 if(connection?.url!==ATLAS_QA_TARGET.url||connection.deviceId!==ATLAS_QA_TARGET.deviceId||!/^[A-Za-z0-9_-]{43}$/.test(connection.token??'')||
  saved?.protocolVersion!==2||saved.platform!=='darwin'||!['organizationId','enrollmentId','deviceId','integrationId'].every(key=>saved[key]===ATLAS_QA_TARGET[key])||
  saved.invitationHash!==manifest.invitationHash||saved.consumedAt!==manifest.consumedAt||!uuid.test(saved.attemptId??''))fail('QA_ATLAS_CONNECTION_MISMATCH');
}
function validateExistingLedger(state,manifest){
 if(state?.format!==format||state.qualificationId!==manifest.qualificationId||!uuid.test(state.attemptId??'')||
  !['organizationId','enrollmentId','deviceId','integrationId','kocreDeviceId'].every(key=>state[key]===ATLAS_QA_TARGET[key])||
  !exact(state.operations,QA_TOOLS)||!QA_TOOLS.every(tool=>state.operations[tool]?.tool===tool))fail('QA_ATLAS_LEDGER_MISMATCH');
}

export function validateAtlasJob(job,state,{now=Date.now()}={}){
 if(!exact(job,['id','tool','args','principal','deadline'])||!uuid.test(job.id??'')||!QA_TOOLS.includes(job.tool)||!exact(job.args,[])||
  job.principal!==atlasPrincipal()||!Number.isSafeInteger(job.deadline)||job.deadline<=now||job.deadline>state.grant.expiresAt||now>=state.expiresAt)
  fail('QA_ATLAS_JOB_SCOPE_DENIED');
 // The direct probe's IDs are permanently excluded from Atlas evidence.
 if(state.priorProbeRequestIds.includes(job.id))fail('QA_ATLAS_PROBE_JOB_DENIED');
 const row=state.operations[job.tool];
 if(row.stage!=='unused'||Object.values(state.operations).some(value=>value.requestId===job.id))fail('QA_ATLAS_BUDGET_CONSUMED');
 if(job.tool==='system.info'&&(state.operations['system.health'].stage!=='acknowledged'||state.operations['system.health'].verified!==true))fail('QA_ATLAS_JOB_ORDER_INVALID');
 return row;
}
export function publicAtlasReceipt(state,{historical=false}={}){
 return {version:1,scope:'isolated_atlas_diagnostic_delivery',state:state.phase,...identity(),attemptId:state.attemptId,
  startedAt:state.startedAt,finishedAt:state.finishedAt??null,expiresAt:state.expiresAt,runtimeClosed:state.runtimeClosed===true,
  ...(state.failure?{error:{code:state.failure.code}}:{}),nativeExecutedThisRun:!historical&&Object.values(state.operations).some(row=>row.resultSha256),
  operations:QA_TOOLS.map(tool=>state.operations[tool]).filter(row=>row.requestId).map(row=>({requestId:row.requestId,tool:row.tool,
   argsSha256:row.argsSha256,...(row.resultSha256?{resultSha256:row.resultSha256}:{}),acknowledged:row.stage==='acknowledged',
   verified:row.verified===true,...(row.summary?{summary:row.summary}:{})}))};
}

async function runtimeDependencies(){
 const [runtime,companion,transport]=await Promise.all([
  import('../../../agent/src/runtime.mjs'),import('../../../agent/src/companion/connection.mjs'),import('../../../agent/src/devices/transport.mjs')
 ]);return {...runtime,...companion,...transport};
}

export async function serveAtlasDiagnostics({qaDir},{dependencies=null,now=Date.now,workBudgetMs=125000,onReady=()=>{}}={}){
 if(typeof qaDir!=='string'||!path.isAbsolute(qaDir)||path.resolve(qaDir)!==qaDir||qaDir===os.homedir()||os.homedir().startsWith(qaDir+path.sep))fail('QA_USAGE');
 await privatePath(qaDir,{directory:true});
 const manifest=validatePriorQualification(await readPrivate(path.join(qaDir,'qualification.json'),100000),qaDir,{now:now()});
 for(const name of ['connection-state','runtime-state','empty-allowed-root'])await privatePath(path.join(qaDir,name),{directory:true});
 const authority=new DeviceAuthority({stateDir:qaDir});await authority.acquire();
 let companion,catalogRuntime,state,persist,primaryFailure;
 const ledgerFile=path.join(qaDir,ledgerName),receiptFile=path.join(qaDir,receiptName);
 try{
  // Read again while holding the same isolated QA mutex used by enroll/probe.
  const current=validatePriorQualification(await readPrivate(path.join(qaDir,'qualification.json'),100000),qaDir,{now:now()});
  if(canonicalResultSha256(current)!==canonicalResultSha256(manifest))fail('QA_ATLAS_PRIOR_PROOF_CHANGED');
  const prior=await maybeRead(ledgerFile);
  if(prior){
   validateExistingLedger(prior,manifest);
   if(prior.phase==='completed'&&prior.runtimeClosed===true&&QA_TOOLS.every(tool=>prior.operations[tool].stage==='acknowledged'&&prior.operations[tool].verified===true))return publicAtlasReceipt(prior,{historical:true});
   // Never turn an interrupted claim or upload into another native execution,
   // another session announcement, or a new tool budget. Reconcile its IDs.
   fail('QA_ATLAS_ATTEMPT_ALREADY_STARTED');
  }
  const deps=dependencies??await runtimeDependencies(),config=qualificationConfig(qaDir,'darwin'),connection=await deps.readConnection(config.deviceConnectionStateDir);
  validateConnection(connection,manifest);
  catalogRuntime=new deps.AgentRuntime(config);const tools=deps.companionTools(catalogRuntime);
  if(canonicalResultSha256(tools)!==manifest.catalogSha256)fail('QA_SOURCE_CATALOG_CHANGED');
  config.standingPermissions=Object.fromEntries(tools.filter(tool=>!QA_TOOLS.includes(tool.name)).map(tool=>[tool.name,'block']));
  await catalogRuntime.close();catalogRuntime=null;
  const started=now();state={format,...identity(),qualificationId:manifest.qualificationId,attemptId:randomUUID(),phase:'prepared',
   startedAt:new Date(started).toISOString(),expiresAt:started+Math.max(1,Math.min(125000,workBudgetMs)),grant:manifest.grant,
   priorProbeRequestIds:QA_TOOLS.map(tool=>manifest.requests[tool].requestId),
   operations:Object.fromEntries(QA_TOOLS.map(tool=>[tool,{tool,stage:'unused'}]))};
  let writes=Promise.resolve();persist=()=>{const snapshot=structuredClone(state);writes=writes.then(()=>writePrivate(ledgerFile,snapshot));return writes;};
  // The two-tool budget exists durably before this endpoint announces online.
  await persist();
  const remaining=()=>{const value=state.expiresAt-now();if(value<=0)fail('QA_ATLAS_TIME_LIMIT');return value;};
  const request=async(device,route,options={})=>{
   if(device.url!==ATLAS_QA_TARGET.url||device.deviceId!==ATLAS_QA_TARGET.deviceId||device.token!==connection.token||
    device.ca!==undefined||device.servername!==undefined||device.family!==undefined)fail('QA_ATLAS_TRANSPORT_SCOPE_DENIED');
   const url=new URL(route,ATLAS_QA_TARGET.url),base=`/devices/${ATLAS_QA_TARGET.deviceId}/`,action=url.pathname.slice(base.length);
   if(url.origin!==ATLAS_QA_TARGET.url||!url.pathname.startsWith(base)||!['announce','poll','heartbeat','result'].includes(action))fail('QA_ATLAS_ROUTE_DENIED');
   let row;
   if(action==='result'){
    const packet=options.body;
    if(!exact(packet,['id','session','result'])||!uuid.test(packet.session??'')||packet.session!==state.session)fail('QA_ATLAS_RESULT_SCOPE_DENIED');
    row=Object.values(state.operations).find(value=>value.requestId===packet.id);
    if(!row||!['claimed','produced','acknowledged'].includes(row.stage))fail('QA_ATLAS_RESULT_SCOPE_DENIED');
    const packetSha256=canonicalResultSha256(packet);
    if(row.packetSha256&&row.packetSha256!==packetSha256)fail('QA_ATLAS_RESULT_CHANGED');
    if(Buffer.byteLength(JSON.stringify(packet))>2*1024*1024)fail('QA_ATLAS_RESULT_TOO_LARGE');
    if(!row.packetSha256){
     row.packet=structuredClone(packet);row.packetSha256=packetSha256;row.resultSha256=canonicalResultSha256(packet.result);
     row.producedAt=new Date(now()).toISOString();row.stage='produced';
     try{row.summary=summarizeResult(row.tool,packet.result,'darwin');row.verified=true;}
     catch(error){row.summary={verified:false,error:{code:safeCode(error)}};row.verified=false;}
     // Store the exact private packet before upload. A lost acknowledgement
     // can only retransmit these same bytes through DeviceWorker's own retry.
     await persist();
    }
   }
   const result=await deps.hubRequest(device,route,{...options,timeoutMs:Math.max(1,Math.min(options.timeoutMs??25000,remaining()))});
   if(action==='poll'&&result?.job){
    const job=result.job;
    try{row=validateAtlasJob(job,state,{now:now()});}
    catch(error){state.rejectedJob={at:new Date(now()).toISOString(),requestId:uuid.test(job.id??'')?job.id:null,code:safeCode(error)};await persist();throw error;}
    Object.assign(row,{stage:'claimed',requestId:job.id,argsSha256:canonicalResultSha256(job.args),jobSha256:canonicalResultSha256(job),
     jobDeadline:job.deadline,claimedAt:new Date(now()).toISOString()});
    // A failed durable write must prevent this job reaching native execution.
    await persist();
   }
   if(action==='result'){
    if(result?.accepted!==true)fail('QA_ATLAS_RESULT_ACK_UNCONFIRMED');
    row.stage='acknowledged';row.acknowledgedAt=new Date(now()).toISOString();await persist();
   }
   return result;
  };
  // createCloudCompanion creates its session before the announcement. Record
  // that announced session before polling, without selecting a different one.
  const announcingRequest=async(device,route,options)=>{
   if(new URL(route,ATLAS_QA_TARGET.url).pathname.endsWith('/announce')){
    if(!uuid.test(options?.body?.session??''))fail('QA_ATLAS_SESSION_INVALID');
    if(state.session&&state.session!==options.body.session)fail('QA_ATLAS_SESSION_CHANGED');
    state.session=options.body.session;await persist();
   }
   return request(device,route,options);
  };
  companion=await deps.createCloudCompanion({config,connection,stateDir:config.deviceConnectionStateDir,request:announcingRequest});
  state.phase='serving';await persist();
  await onReady({event:'ready',mode:'atlas-diagnostics',...identity(),attemptId:state.attemptId,expiresAt:state.expiresAt,toolBudget:[...QA_TOOLS]});
  while(!QA_TOOLS.every(tool=>state.operations[tool].stage==='acknowledged')){
   remaining();await companion.worker.once();
   if(Object.values(state.operations).some(row=>row.stage==='acknowledged'&&row.verified!==true))fail('QA_ATLAS_NATIVE_DIAGNOSTIC_FAILED');
  }
  state.phase='completed';state.finishedAt=new Date(now()).toISOString();await persist();
 }catch(error){
  primaryFailure=error;
  if(state){state.phase='failed';state.failure={code:safeCode(error),at:new Date(now()).toISOString()};state.finishedAt=state.failure.at;await persist?.().catch(()=>{});}
 }finally{
  try{
   if(companion){companion.worker.stop();await companion.close();}
   if(catalogRuntime)await catalogRuntime.close();
   if(state){state.runtimeClosed=true;await persist();await writePrivate(receiptFile,publicAtlasReceipt(state));}
  }catch(error){primaryFailure??=error;}
  await authority.release();
 }
 if(primaryFailure)throw primaryFailure;
 return publicAtlasReceipt(state);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let watchdog;
 try{
  if(process.argv.length!==4||process.argv[2]!=='--qa-dir'||!path.isAbsolute(process.argv[3]))fail('QA_USAGE');
  if(process.platform!=='darwin')fail(process.platform==='win32'?'QA_WINDOWS_PRIVATE_ACL_NOT_QUALIFIED':'QA_NATIVE_MAC_REQUIRED');
  watchdog=setTimeout(()=>{process.stderr.write(JSON.stringify({event:'failed',error:{code:'QA_ATLAS_HARD_TIME_LIMIT'},identityRetained:true})+'\n');process.exit(1);},150000);
  const result=await serveAtlasDiagnostics({qaDir:path.resolve(process.argv[3])},{onReady:value=>process.stdout.write(JSON.stringify(value)+'\n')});
  process.stdout.write(JSON.stringify({event:'finished',...result})+'\n');
 }catch(error){process.stderr.write(JSON.stringify({event:'failed',error:{code:safeCode(error)},identityRetained:true,
  instruction:'Retain the same private ledger and reconcile its recorded request IDs; do not start another tool budget.'})+'\n');process.exitCode=1;}
 finally{clearTimeout(watchdog);}
}
