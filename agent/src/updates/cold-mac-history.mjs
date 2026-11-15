import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {TaskJournal} from '../tasks/task-journal.mjs';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {readIdempotencyHistory,idempotencyBlocksUpdate,terminalAppExecutionUnconfirmed} from './runtime-readiness.mjs';
import {observeFrozenTaskCheckpoint,recheckFrozenTaskCheckpoints} from './frozen-task-checkpoint.mjs';
import {observeFrozenUnpublishedDocument,recheckFrozenUnpublishedDocuments} from './frozen-document-checkpoint.mjs';

const hex=/^[a-f0-9]{64}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const identity=s=>[s.dev,s.ino,s.size,s.birthtimeMs,s.mtimeMs,s.ctimeMs,s.uid,s.mode].join(':');

async function names(dir){
 const st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()||!ownerModeMatches(st))fail('COLD_MAC_HISTORY_DIRECTORY_INVALID');
 const list=(await fs.readdir(dir)).sort(),after=await fs.lstat(dir);
 if(identity(st)!==identity(after))fail('COLD_MAC_HISTORY_CHANGED');
 if(list.length>10000)fail('COLD_MAC_HISTORY_LIMIT');return list;
}
async function file(file,max=8*1024*1024,{owner=true}={}){
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||owner&&!ownerModeMatches(before)||before.size>max)fail('COLD_MAC_HISTORY_FILE_INVALID');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
 try{
  const opened=await handle.stat();if(identity(before)!==identity(opened))fail('COLD_MAC_HISTORY_CHANGED');
  const bytes=await handle.readFile(),after=await handle.stat(),current=await fs.lstat(file);
  if(bytes.length!==before.size||identity(before)!==identity(after)||identity(after)!==identity(current))fail('COLD_MAC_HISTORY_CHANGED');
  return {bytes,identity:identity(after),sha256:hash(bytes)};
 }finally{await handle.close();}
}
async function exists(filePath){try{await fs.lstat(filePath);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}
async function outputDirectory(dir){
 let st;try{st=await fs.lstat(dir);}catch(error){if(error.code==='ENOENT')return {path:dir,absent:true};throw error;}
 if(!st.isDirectory()||st.isSymbolicLink()||await fs.realpath(dir)!==dir)fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
 return {path:dir,identity:identity(st)};
}
async function outputFile(filePath,expectedHash,expectedSize){
 let saved;try{saved=await file(filePath,128*1024*1024,{owner:false});}catch(error){if(error.code==='ENOENT')return {path:filePath,absent:true};throw error;}
 if(expectedHash!==undefined&&(saved.sha256!==expectedHash||expectedSize!==undefined&&saved.bytes.length!==expectedSize))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
 return {path:filePath,identity:saved.identity,sha256:saved.sha256};
}
async function scratch(job){
 const st=await fs.lstat(job);if(!st.isDirectory()||st.isSymbolicLink()||!ownerModeMatches(st))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
 const files=[];
 for(const name of await names(job)){
  if(!['read.json','result.json'].includes(name)&&!/^source\.(?:docx|xlsx|pdf|png|jpe?g|tiff?)$/.test(name))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
  const saved=await file(path.join(job,name));files.push({name,identity:saved.identity,sha256:saved.sha256});
 }
 if(identity(st)!==identity(await fs.lstat(job)))fail('COLD_MAC_HISTORY_CHANGED');
 return {kind:'read_scratch',path:job,identity:identity(st),files};
}

export function terminalAppAbsentFromProcessList(listing){
 if(typeof listing!=='string'||!listing.endsWith('\n'))fail('COLD_MAC_HISTORY_TERMINAL_UNKNOWN');
 const rows=listing.trimEnd().split('\n');if(!rows.length||rows.some(row=>!/^\s*[1-9][0-9]*\s+.+\s*$/.test(row)))fail('COLD_MAC_HISTORY_TERMINAL_UNKNOWN');
 return !rows.some(row=>{const executable=row.replace(/^\s*[1-9][0-9]*\s+/,'').trim();return executable==='Terminal'||/(?:^|\/)Terminal\.app\/Contents\/MacOS\/Terminal$/.test(executable);});
}
function terminalAppAbsent(){
 const listing=execFileSync('/bin/ps',['-axo','pid=,comm='],{encoding:'utf8',timeout:5000,maxBuffer:4*1024*1024});
 return terminalAppAbsentFromProcessList(listing);
}
async function confirmedOutput(command,artifact){
 let c;try{c=JSON.parse(command.bytes);}catch{fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');}
 if(c?.version!==1||!hex.test(c.inputSha256??'')||c.inputSha256!==artifact.inputSha256||!/^[a-f0-9]{32}$/.test(c.runId??'')||typeof c.outputRoot!=='string'||!path.isAbsolute(c.outputRoot)||c.path!==path.join(c.outputRoot,'office-'+c.runId+'.json')||c.path!==artifact.path||path.dirname(artifact.path)!==c.outputRoot)fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
 const output=c.outputRoot,directory=await outputDirectory(output);
 const paths=[{path:artifact.path,sha256:artifact.sha256},...artifact.files.map(f=>({path:path.join(output,f.name),sha256:f.sha256,size:f.size}))],saved=[];
 if(new Set(artifact.files.map(f=>f.name)).size!==artifact.files.length||artifact.files.some(f=>!f.name.startsWith('office-'+c.runId+'-')))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
 for(const item of paths){
  if(path.dirname(item.path)!==output||!path.isAbsolute(item.path))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
  const observed=await outputFile(item.path,item.sha256,item.size);saved.push(observed);
  if(item.path===artifact.path&&!observed.absent){
   const manifestFile=await file(item.path,128*1024*1024,{owner:false});
   if(manifestFile.identity!==observed.identity||manifestFile.sha256!==observed.sha256)fail('COLD_MAC_HISTORY_CHANGED');
   let manifest;try{manifest=JSON.parse(manifestFile.bytes);}catch{fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');}
   if(manifest?.version!==1||manifest.runId!==c.runId||manifest.inputSha256!==c.inputSha256||JSON.stringify(manifest.files)!==JSON.stringify(artifact.files))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
  }
 }
 if(directory.absent&&saved.some(item=>!item.absent))fail('COLD_MAC_HISTORY_CHANGED');
 return {directory,files:saved};
}

// Used only after the old Mac service and worker have stopped. It is a
// read-only proof about three historical journal classes, not a general
// authority or a permit to ignore live resources, controls or other journals.
export async function inspectColdMacHistoricalReadiness({stateDir,idempotencyFile}={}){
 try{
  if(process.platform!=='darwin'||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||path.resolve(stateDir)!==stateDir||idempotencyFile!==path.join(stateDir,'idempotency.jsonl'))fail('COLD_MAC_HISTORY_SCOPE_INVALID');
  const root=await fs.lstat(stateDir);if(!root.isDirectory()||root.isSymbolicLink()||!ownerModeMatches(root))fail('COLD_MAC_HISTORY_SCOPE_INVALID');
  const idempotencyBefore=await file(idempotencyFile,16*1024*1024);
  const receipts=await readIdempotencyHistory(idempotencyFile,8*1024*1024);
  if([...receipts.values()].some(idempotencyBlocksUpdate))fail('COLD_MAC_HISTORY_INVOCATION_PENDING');
  const unresolvedTerminal=[...receipts.values()].some(terminalAppExecutionUnconfirmed);
  if(unresolvedTerminal&&!terminalAppAbsent())fail('COLD_MAC_HISTORY_TERMINAL_ACTIVE');
  const taskDir=path.join(stateDir,'tasks'),taskNames=await names(taskDir),taskJournal=new TaskJournal({stateDir}),taskProofs=[],taskSnapshots=[];
  for(const name of taskNames){
   if(!/^[a-f0-9]{64}\.json$/.test(name))fail('COLD_MAC_HISTORY_TASK_INVALID');
   const p=path.join(taskDir,name),saved=await file(p,65536),r=await taskJournal._read(name.slice(0,-5),{bytes:saved.bytes});
   if(!r)fail('COLD_MAC_HISTORY_TASK_INVALID');
   if(r.status==='uncertain'){
    const proof=observeFrozenTaskCheckpoint({file:p,stateDir,bytes:saved.bytes,receipts});
    if(!proof)fail('COLD_MAC_HISTORY_TASK_PENDING');taskProofs.push(proof);
   }else if(!['completed','failed'].includes(r.status))fail('COLD_MAC_HISTORY_TASK_PENDING');
   taskSnapshots.push({path:p,identity:saved.identity,sha256:saved.sha256});
  }
  const documentDir=path.join(stateDir,'documents'),documentNames=await names(documentDir),documentProofs=[],documentSnapshots=[];
  for(const name of documentNames){
   if(/^read-[A-Za-z0-9]{6}$/.test(name)){documentSnapshots.push(await scratch(path.join(documentDir,name)));continue;}
   if(!hex.test(name))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
   const job=path.join(documentDir,name),st=await fs.lstat(job);if(!st.isDirectory()||st.isSymbolicLink()||!ownerModeMatches(st))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
   const confirmedPath=path.join(job,'confirmed.json');
   if(!await exists(confirmedPath)){
    const proof=observeFrozenUnpublishedDocument({job,stateDir});
    if(!proof)fail('COLD_MAC_HISTORY_DOCUMENT_PENDING');documentProofs.push(proof);
    documentSnapshots.push({path:job,sha256:hash(JSON.stringify(proof))});
    continue;
   }
   const saved=await file(confirmedPath),confirmed=JSON.parse(saved.bytes),command=await file(path.join(job,'command.json'));
   const a=confirmed.artifact;
   if(confirmed.commandSha256!==command.sha256||a?.version!==1||a.reconciled!==true||!hex.test(a.sha256??'')||!hex.test(a.inputSha256??'')||typeof a.path!=='string'||!Array.isArray(a.files)||a.files.length<1||a.files.length>32||a.files.some(f=>typeof f?.name!=='string'||path.basename(f.name)!==f.name||!hex.test(f.sha256??'')||!Number.isSafeInteger(f.size)||f.size<0))fail('COLD_MAC_HISTORY_DOCUMENT_INVALID');
   const outputs=await confirmedOutput(command,a);
   documentSnapshots.push({kind:'confirmed',path:confirmedPath,identity:saved.identity,sha256:saved.sha256,commandPath:path.join(job,'command.json'),commandIdentity:command.identity,commandSha256:command.sha256,outputs});
  }
  const idempotencyAfter=await file(idempotencyFile,16*1024*1024);
  if(unresolvedTerminal&&!terminalAppAbsent())fail('COLD_MAC_HISTORY_TERMINAL_ACTIVE');
  if(idempotencyBefore.identity!==idempotencyAfter.identity||idempotencyBefore.sha256!==idempotencyAfter.sha256||JSON.stringify(taskNames)!==JSON.stringify(await names(taskDir))||JSON.stringify(documentNames)!==JSON.stringify(await names(documentDir)))fail('COLD_MAC_HISTORY_CHANGED');
  for(const saved of taskSnapshots){const current=await file(saved.path,65536);if(current.identity!==saved.identity||current.sha256!==saved.sha256)fail('COLD_MAC_HISTORY_CHANGED');}
  recheckFrozenTaskCheckpoints(taskProofs);recheckFrozenUnpublishedDocuments(documentProofs);
  for(const saved of documentSnapshots){
   if(saved.kind==='read_scratch'){if(JSON.stringify(await scratch(saved.path))!==JSON.stringify(saved))fail('COLD_MAC_HISTORY_CHANGED');continue;}
   if(!saved.identity)continue;
   const current=await file(saved.path);if(current.identity!==saved.identity||current.sha256!==saved.sha256)fail('COLD_MAC_HISTORY_CHANGED');
   const command=await file(saved.commandPath);if(command.identity!==saved.commandIdentity||command.sha256!==saved.commandSha256)fail('COLD_MAC_HISTORY_CHANGED');
   if(JSON.stringify(await outputDirectory(saved.outputs.directory.path))!==JSON.stringify(saved.outputs.directory))fail('COLD_MAC_HISTORY_CHANGED');
   for(const output of saved.outputs.files)if(JSON.stringify(await outputFile(output.path))!==JSON.stringify(output))fail('COLD_MAC_HISTORY_CHANGED');
  }
  const snapshot={idempotency:{identity:idempotencyAfter.identity,sha256:idempotencyAfter.sha256},tasks:taskSnapshots,documents:documentSnapshots};
  return {safe:true,reasonCodes:[],fingerprint:hash(JSON.stringify(snapshot)),counts:{idempotency:receipts.size,tasks:taskSnapshots.length,frozenTasks:taskProofs.length,documents:documentSnapshots.length,frozenDocuments:documentProofs.length}};
 }catch(error){
  return {safe:false,reasonCodes:[/^[A-Z][A-Z0-9_]{0,95}$/.test(error?.code??'')?error.code:'COLD_MAC_HISTORY_UNAVAILABLE'],fingerprint:null};
 }
}
