import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';

// First-party health summary, not a general protected-file reader. Tool
// arguments cannot choose the directory, filenames or returned fields.
const states=new Set(['connecting','connected','working','reconnecting','replaced','revoked_or_invalid']);
const events=new Set(['supervisor_started','worker_started','worker_exited','worker_unresponsive','retry_scheduled','worker_start_failed','supervisor_failed','disconnected','connection_requires_attention']);
const errors=new Set(['EPERM','EACCES','EBUSY','EISDIR','ENOTDIR','ENOENT','ENOSPC','EROFS','EMFILE','ENFILE','EIO','STATUS_WRITE_FAILED','DEVICE_STARTUP_FAILED','DEVICE_NETWORK_TIMEOUT','NETWORK_UNAVAILABLE','DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED','CONNECTION_DATABASE_TIMEOUT','CONNECTION_DATABASE_UNAVAILABLE','DEVICE_RESULT_ENCODING_UNSUPPORTED','DEVICE_OUTPUT_TOO_LARGE']);
// Fixed code categories only: never expose exception messages, paths, commands
// or arbitrary strings from the protected connection directory.
for(const code of ['DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE','CLIENT_REVOKED','ERR_MODULE_NOT_FOUND','ERR_DLOPEN_FAILED','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','DEVICE_TLS_REQUIRED','DEVICE_CONCURRENCY_INVALID'])errors.add(code);
// Bootstrap invokes the native DPAPI helper before the connection exists.
// Preserve its fixed public categories, never helper stderr or secret input.
for(const code of ['WINDOWS_HELPER_FAILED','WINDOWS_HELPER_TIMEOUT','WINDOWS_DESKTOP_UNAVAILABLE','CONFIG_INVALID','CONFIG_REQUIRED'])errors.add(code);
for(const code of ['SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID'])errors.add(code);
const integer=v=>Number.isSafeInteger(v)&&v>=0?v:undefined;
const timestamp=v=>typeof v==='string'&&v.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,7})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():undefined;
const reason=v=>errors.has(v)?v:undefined;
const fields=v=>Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined));

// Fixed, bounded projection of the native Mesh listener status. Never publish
// device HMACs, protected DPAPI content, file paths, or arbitrary error text.
const meshStatusCodes=new Set(['LISTENING','LISTENING_CACHED','LISTENING_CACHED_REFRESH_FAILED','NOT_PROVISIONED',
 'PROVISION_RETRY_PENDING','CACHED_RECOVERY_UNAVAILABLE','MESH_RECOVERY_UNAVAILABLE',
 'MESH_RECOVERY_PROVISION_FAILED','MESH_RECOVERY_LISTEN_FAILED','MESH_RECOVERY_CREDENTIAL_INVALID',
 'REVOKED_OR_SUPERSEDED','STOPPED']);
function meshStatusSummary(file,now){
 const status=parseOne(file);
 if(status.state!=='read')return {state:status.state,...(status.reason?{reason:status.reason}:{})};
 const value=status.value,at=timestamp(value.at);
 if(!at)return {state:'unavailable',reason:'INVALID_STATUS'};
 return fields({state:'observed',at,ageSeconds:Math.max(0,Math.round((now-Date.parse(at))/1000)),
  code:meshStatusCodes.has(value.code)?value.code:'UNCLASSIFIED',
  listening:typeof value.listening==='boolean'?value.listening:undefined,
  providerConnectivity:'not_verified'});
}


async function readFixed(dir,name,{tail=false,maximum=65536}={}){
 let handle;
 try{
  const target=path.join(dir,name),before=await fs.lstat(target);
  if(!before.isFile()||before.isSymbolicLink())return {state:'unavailable',reason:'NONREGULAR_ARTIFACT'};
  if(!tail&&before.size>maximum)return {state:'unavailable',reason:'SIZE_LIMIT'};
  handle=await fs.open(target,constants.O_RDONLY|(process.platform==='win32'?0:constants.O_NOFOLLOW));
  const stat=await handle.stat();
  if(!stat.isFile()||stat.dev!==before.dev||stat.ino!==before.ino)return {state:'unavailable',reason:'ARTIFACT_CHANGED'};
  if(!tail&&stat.size>maximum)return {state:'unavailable',reason:'SIZE_LIMIT'};
  const offset=tail?Math.max(0,stat.size-maximum):0,buffer=Buffer.alloc(Math.min(maximum,stat.size));
  const {bytesRead}=await handle.read(buffer,0,buffer.length,offset);
  let text=buffer.subarray(0,bytesRead).toString('utf8');
  if(offset)text=text.slice(text.indexOf('\n')+1);
  return {state:'read',text,limited:offset>0};
 }catch(error){return {state:error.code==='ENOENT'?'absent':'unavailable',...(error.code==='ENOENT'?{}:{reason:'READ_FAILED'})};}
 finally{await handle?.close().catch(()=>{});}
}

function parseOne(file){
 if(file.state!=='read')return {state:file.state,...(file.reason?{reason:file.reason}:{})};
 try{const value=JSON.parse(file.text);if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return {state:'read',value};}
 catch{return {state:'unavailable',reason:'INVALID_JSON'};}
}

function eventSummary(row){
 if(!row||!events.has(row.event)||!timestamp(row.at))return null;
 return fields({at:timestamp(row.at),event:row.event,supervisorPid:integer(row.supervisorPid),workerPid:integer(row.workerPid),
  exitCode:Number.isSafeInteger(row.exitCode)?row.exitCode:undefined,delaySeconds:integer(row.delaySeconds),
  errorType:['IOException','UnauthorizedAccessException','Win32Exception','RuntimeException','Exception'].includes(row.errorType)?row.errorType:undefined});
}

export async function connectionDiagnostics(config,{now=Date.now(),pid=process.pid}={}){
 const dir=config.deviceConnectionStateDir??((config.platform??process.platform)==='darwin'?path.join(config.stateDir,'devices/cloud'):null);
 if(!dir)return {state:'not_configured'};
 try{const stat=await fs.lstat(dir);if(!stat.isDirectory()||stat.isSymbolicLink())return {state:'unavailable',reason:'NONREGULAR_STATE_DIRECTORY'};}
 catch(error){return {state:error.code==='ENOENT'?'absent':'unavailable'};}
 const win=(config.platform??process.platform)==='win32';
 const [statusFile,previousFile,eventFile,failureFile,meshFile]=await Promise.all([
  readFixed(dir,'connection-status.json',{maximum:16384}),readFixed(dir,'supervisor-events.jsonl.1',{tail:true}),
  readFixed(dir,'supervisor-events.jsonl',{tail:true}),readFixed(dir,'startup-error.json',{maximum:8192}),
  win?readFixed(dir,'mesh-recovery-status.json',{maximum:2048}):Promise.resolve({state:'not_applicable'})
 ]);
 const status=parseOne(statusFile),failure=parseOne(failureFile),rows=[];
 let malformedRows=0;
 for(const file of [previousFile,eventFile])if(file.state==='read')for(const line of file.text.split(/\r?\n/).filter(Boolean)){
  try{const row=eventSummary(JSON.parse(line));if(row)rows.push(row);else malformedRows++;}catch{malformedRows++;}
 }
 const value=status.value??{},updatedAt=timestamp(value.updatedAt),processId=integer(value.processId);
 const telemetry=value.telemetry&&typeof value.telemetry==='object'?value.telemetry:{};
 const lastWriteFailure=telemetry.lastWriteFailure;
 const snapshot=status.state==='read'?fields({state:states.has(value.status)?value.status:'unknown',processId,updatedAt,
  matchesCurrentProcess:processId===pid,ageSeconds:updatedAt?Math.round((now-Date.parse(updatedAt))/1000):undefined,
  failures:integer(value.failures),activeCommands:integer(value.activeCommands),reasonCode:reason(value.reasonCode),
  telemetry:fields({failedWrites:integer(telemetry.failedWrites),lastWriteFailure:lastWriteFailure&&timestamp(lastWriteFailure.at)&&reason(lastWriteFailure.code)?{at:timestamp(lastWriteFailure.at),code:reason(lastWriteFailure.code),outcome:'telemetry_only'}:undefined})}):status;
 const lifecycle=rows.slice(-64);
 return {state:'observed',source:'fixed_first_party_lifecycle_fields',status:snapshot,
  ...(win?{meshRecovery:meshStatusSummary(meshFile,now)}:{}),
  supervisor:{state:eventFile.state,events:lifecycle,historyLimited:rows.length>64||Boolean(previousFile.limited||eventFile.limited),malformedRows,
   ...(eventFile.reason?{reason:eventFile.reason}:{})},
  lastWorkerFailure:failure.state==='read'?fields({state:'recorded',at:timestamp(failure.value.at),processId:integer(failure.value.processId),code:reason(failure.value.code)??'UNCLASSIFIED_FAILURE',phase:failure.value.phase==='startup_or_worker'?'startup_or_worker':undefined}):failure,
  interpretation:'Historical records are evidence, not proof of the current process cause. A stale or unreadable telemetry file alone does not establish that the connected agent is offline.'};
}
