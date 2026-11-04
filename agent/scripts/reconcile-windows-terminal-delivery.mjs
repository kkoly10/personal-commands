// One-job, offline-safe journal classification for an installed Windows host.
// This script is intentionally standalone so a hash-bound administrator job
// can run it without importing or replacing the active Personal Commands tree.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const exactKeys=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');

async function regular(file,max){
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>max)fail('TERMINAL_DELIVERY_FILE_INVALID');
 return stat;
}
async function directory(file){
 const stat=await fs.lstat(file);
 if(!stat.isDirectory()||stat.isSymbolicLink())fail('TERMINAL_DELIVERY_PATH_INVALID');
}
async function noLinkedAncestors(file){
 let cursor=path.resolve(file);
 for(;;){await directory(cursor);const parent=path.dirname(cursor);if(parent===cursor)return;cursor=parent;}
}
async function durableNew(file,bytes){
 let handle;
 try{handle=await fs.open(file,'wx',0o600);await handle.writeFile(bytes);await handle.sync();}
 finally{await handle?.close();}
 await syncDirectory(path.dirname(file));
}
async function syncDirectory(dir){
 // Windows cannot fsync directories through Node. The file is synced there;
 // the receipt reports the remaining power-loss durability limit.
 if(process.platform==='win32')return false;
 const handle=await fs.open(dir,'r');try{await handle.sync();}finally{await handle.close();}return true;
}
function journalRow(bytes,name){
 let row;try{row=JSON.parse(bytes.toString('utf8'));}catch{fail('TERMINAL_DELIVERY_JOURNAL_INVALID');}
 if(!exactKeys(row,['version','jobSha256','dispatchSha256','generation','state','resultSha256'])||row.version!==1||row.jobSha256+'.json'!==name||!hex.test(row.jobSha256)||!hex.test(row.dispatchSha256)||!hex.test(row.resultSha256)||!Number.isSafeInteger(row.generation)||row.generation<1||!['unknown','awaiting_delivery','completed'].includes(row.state))fail('TERMINAL_DELIVERY_JOURNAL_INVALID');
 return row;
}
async function liveControls(controlDir,stateDir){
 await noLinkedAncestors(controlDir);
 for(const directory of new Set([controlDir,stateDir]))for(const marker of ['KILL_SWITCH','PRIVATE_HUMAN','CONNECTION_PAUSED'])if(await fs.lstat(path.join(directory,marker)).then(()=>true,e=>e.code==='ENOENT'?false:fail('TERMINAL_DELIVERY_CONTROL_INVALID')))fail('TERMINAL_DELIVERY_CONTROL_HOLD');
 const remote=path.join(controlDir,'PRIVATE_REMOTE.json');
 if(await fs.lstat(remote).then(()=>true,e=>e.code==='ENOENT'?false:fail('TERMINAL_DELIVERY_CONTROL_INVALID'))){
  await regular(remote,4096);let state;try{state=JSON.parse(await fs.readFile(remote,'utf8'));}catch{fail('TERMINAL_DELIVERY_CONTROL_INVALID');}
  if(state?.version!==1||typeof state.active!=='boolean'||!Number.isSafeInteger(state.epoch)||state.epoch<0)fail('TERMINAL_DELIVERY_CONTROL_INVALID');
  if(state.active)fail('TERMINAL_DELIVERY_CONTROL_HOLD');
 }
 const full=path.join(controlDir,'full-control.json');await regular(full,2048);let selection;
 try{selection=JSON.parse(await fs.readFile(full,'utf8'));}catch{fail('TERMINAL_DELIVERY_CONTROL_INVALID');}
 if(!exactKeys(selection,['version','mode','noticeVersion','confirmedOnDevice','updatedAt'])||selection.version!==1||selection.noticeVersion!==1||selection.mode!=='full'||selection.confirmedOnDevice!==true||typeof selection.updatedAt!=='string')fail('TERMINAL_DELIVERY_CONTROL_HOLD');
}

// A cloud call executing this script has its own live journal reservation.
// That one ID may be pending; no other unresolved runtime work is admitted.
async function inventory(dispatchDir,targetSha,selfSha){
 const entries=await fs.readdir(dispatchDir);
 if(entries.length>100000)fail('TERMINAL_DELIVERY_STORE_INVALID');
 let seenTarget=false,seenSelf=selfSha===null;
 for(const name of entries){
  if(!/^[a-f0-9]{64}\.json$/.test(name))fail('TERMINAL_DELIVERY_STORE_INVALID');
  const file=path.join(dispatchDir,name);await regular(file,2048);
  let row;try{row=JSON.parse(await fs.readFile(file,'utf8'));}catch{fail('TERMINAL_DELIVERY_STORE_INVALID');}
  if(row?.version!==1||row.jobSha256+'.json'!==name||!hex.test(row.dispatchSha256??'')||!Number.isSafeInteger(row.generation)||row.generation<1||!['intent','awaiting_delivery','completed','unknown'].includes(row.state)||row.resultSha256!==undefined&&!hex.test(row.resultSha256)||Object.keys(row).some(k=>!['version','jobSha256','dispatchSha256','generation','state','resultSha256'].includes(k)))fail('TERMINAL_DELIVERY_STORE_INVALID');
  if(row.jobSha256===targetSha){seenTarget=true;continue;}
  if(row.jobSha256===selfSha){seenSelf=true;continue;}
  if(row.state!=='completed')fail('TERMINAL_DELIVERY_OTHER_JOB_UNRESOLVED');
 }
 if(!seenTarget||!seenSelf)fail('TERMINAL_DELIVERY_JOB_MISSING');
}

export async function reconcileWindowsTerminalDelivery({stateDir,controlDir,deviceId,requestId,selfRequestId=null,dispatchSha256,resultSha256,originalSha256}){
 if(typeof stateDir!=='string'||!path.isAbsolute(stateDir)||typeof controlDir!=='string'||!path.isAbsolute(controlDir)||!uuid.test(deviceId??'')||!uuid.test(requestId??'')||selfRequestId!==null&&!uuid.test(selfRequestId)||![dispatchSha256,resultSha256,originalSha256].every(v=>hex.test(v??''))||requestId===selfRequestId)fail('TERMINAL_DELIVERY_ARGUMENTS_INVALID');
 await noLinkedAncestors(stateDir);await liveControls(controlDir,stateDir);
 const dispatchDir=path.join(stateDir,'runtime-dispatch');await directory(dispatchDir);
 const jobSha256=sha(requestId),selfSha=selfRequestId===null?null:sha(selfRequestId),name=jobSha256+'.json';
 const target=path.join(dispatchDir,name),beforeStat=await regular(target,2048),before=await fs.readFile(target),row=journalRow(before,name);
 if(row.dispatchSha256!==dispatchSha256||row.resultSha256!==resultSha256||!['unknown','completed'].includes(row.state))fail('TERMINAL_DELIVERY_TARGET_CHANGED');
 const alreadyReconciled=row.state==='completed';
 if(!alreadyReconciled&&sha(before)!==originalSha256)fail('TERMINAL_DELIVERY_TARGET_CHANGED');
 const statusFile=path.join(stateDir,'connection-status.json');await regular(statusFile,16384);
 let status;try{status=JSON.parse(await fs.readFile(statusFile,'utf8'));}catch{fail('TERMINAL_DELIVERY_STATUS_INVALID');}
 const failure=status?.lastDeliveryFailure;
 if(status.deviceId!==deviceId||!['connected','working'].includes(status.status)||!Number.isSafeInteger(status.activeCommands)||status.activeCommands>1||typeof status.updatedAt!=='string'||Math.abs(Date.now()-Date.parse(status.updatedAt))>120000||failure?.requestId!==requestId||failure?.reasonCode!=='CONNECTION_DATABASE_TIMEOUT'||failure?.outcome!=='delivery_unconfirmed'||!Number.isFinite(Date.parse(failure.at))||!alreadyReconciled&&Math.abs(Date.parse(failure.at)-beforeStat.mtimeMs)>120000)fail('TERMINAL_DELIVERY_STATUS_INVALID');
 await inventory(dispatchDir,jobSha256,selfSha);
 const recoveryRoot=path.join(stateDir,'terminal-delivery-reconciliation');
 try{await fs.mkdir(recoveryRoot,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 await directory(recoveryRoot);await syncDirectory(stateDir);
 const operationDir=path.join(recoveryRoot,jobSha256);
 try{await fs.mkdir(operationDir,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
 await directory(operationDir);await syncDirectory(recoveryRoot);
 const backup=path.join(operationDir,'original.json'),ledger=path.join(operationDir,'delivery-unconfirmed.json');
 if(!alreadyReconciled){
  try{await durableNew(backup,before);}catch(e){if(e.code!=='EEXIST')throw e;await regular(backup,2048);if(sha(await fs.readFile(backup))!==originalSha256)fail('TERMINAL_DELIVERY_BACKUP_CHANGED');}
 }
 const account={version:1,kind:'runtime_result_confirmed_delivery_unconfirmed',deviceId,requestId,jobSha256,dispatchSha256,resultSha256,originalSha256,reasonCode:failure.reasonCode,failureAt:failure.at};
 const ledgerBytes=Buffer.from(JSON.stringify(account)+'\n');
 if(!alreadyReconciled){
  try{await durableNew(ledger,ledgerBytes);}catch(e){if(e.code!=='EEXIST')throw e;await regular(ledger,4096);if(sha(await fs.readFile(ledger))!==sha(ledgerBytes))fail('TERMINAL_DELIVERY_LEDGER_CHANGED');}
 }
 await regular(backup,2048);await regular(ledger,4096);
 const original=await fs.readFile(backup),savedLedger=await fs.readFile(ledger);
 if(sha(original)!==originalSha256||journalRow(original,name).state!=='unknown'||sha(savedLedger)!==sha(ledgerBytes))fail('TERMINAL_DELIVERY_BACKUP_CHANGED');
 const originalRow=journalRow(original,name),completed=Buffer.from(JSON.stringify({...originalRow,state:'completed'}));
 if(alreadyReconciled){
  if(sha(before)!==sha(completed))fail('TERMINAL_DELIVERY_TARGET_CHANGED');
  return {reconciled:true,idempotent:true,deviceId,jobSha256,originalSha256,completedSha256:sha(completed),resultSha256,deliveryConfirmed:false,backup,ledger,restartPerformed:false,directoryFsync:process.platform!=='win32'};
 }
 await liveControls(controlDir,stateDir);await inventory(dispatchDir,jobSha256,selfSha);
 const again=await fs.readFile(target);if(sha(again)!==originalSha256)fail('TERMINAL_DELIVERY_TARGET_CHANGED');
 const temporary=target+'.'+randomUUID()+'.tmp';
 try{await durableNew(temporary,completed);await fs.rename(temporary,target);await syncDirectory(dispatchDir);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
 const after=await fs.readFile(target);if(sha(after)!==sha(completed)||journalRow(after,name).state!=='completed'||sha(await fs.readFile(backup))!==originalSha256)fail('TERMINAL_DELIVERY_COMMIT_UNCONFIRMED');
 return {reconciled:true,deviceId,jobSha256,originalSha256,completedSha256:sha(completed),resultSha256,deliveryConfirmed:false,backup,ledger,restartPerformed:false,directoryFsync:process.platform!=='win32'};
}

if(process.argv[1]&&(process.platform==='win32'?fileURLToPath(import.meta.url).toLowerCase()===path.resolve(process.argv[1]).toLowerCase():fileURLToPath(import.meta.url)===path.resolve(process.argv[1]))){
 if(process.platform!=='win32')fail('WINDOWS_REQUIRED');
 const values=new Map();for(let i=2;i<process.argv.length;i+=2){if(!/^--[a-z-]+$/.test(process.argv[i]??'')||process.argv[i+1]===undefined||values.has(process.argv[i]))fail('TERMINAL_DELIVERY_ARGUMENTS_INVALID');values.set(process.argv[i],process.argv[i+1]);}
 const expected=['--state-dir','--control-dir','--device-id','--request-id','--self-request-id','--dispatch-sha','--result-sha','--original-sha'];
 if(values.size!==expected.length||expected.some(k=>!values.has(k)))fail('TERMINAL_DELIVERY_ARGUMENTS_INVALID');
 reconcileWindowsTerminalDelivery({stateDir:values.get('--state-dir'),controlDir:values.get('--control-dir'),deviceId:values.get('--device-id'),requestId:values.get('--request-id'),selfRequestId:values.get('--self-request-id'),dispatchSha256:values.get('--dispatch-sha'),resultSha256:values.get('--result-sha'),originalSha256:values.get('--original-sha')}).then(result=>{process.stdout.write(JSON.stringify(result)+'\n');},error=>{process.stderr.write((error.code??'TERMINAL_DELIVERY_REPAIR_FAILED')+'\n');process.exitCode=1;});
}
