import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ownerModeMatches} from '../state-file-platform.mjs';

const invalid=()=>Object.assign(Error('RUNTIME_DISPATCH_STORE_INVALID'),{code:'RUNTIME_DISPATCH_STORE_INVALID'});
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const canonicalName=/^[a-f0-9]{64}\.json$/;
const temporaryName=/^([a-f0-9]{64}\.json)\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/;
const fields=new Set(['version','jobSha256','dispatchSha256','generation','state','resultSha256']);
const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ctimeMs===b.ctimeMs&&a.nlink===b.nlink;
const digest=b=>createHash('sha256').update(b).digest('hex');

export async function assertDispatchDirectory(directory){
 if(!path.isAbsolute(directory))throw invalid();
 const root=path.resolve(directory);
 for(let current=root;;current=path.dirname(current)){
  const stat=await fs.lstat(current);
  if(!stat.isDirectory()||stat.isSymbolicLink()||current===root&&!ownerModeMatches(stat))throw invalid();
  if(path.dirname(current)===current)break;
 }
}

async function readBytes(directory,name,{temporary=false}={}){
 const file=path.join(directory,name);let handle;
 try{
  const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size>2048||!ownerModeMatches(before)||temporary&&before.nlink!==1)throw invalid();
  handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const opened=await handle.stat();
  if(!opened.isFile()||!same(before,opened))throw invalid();
  const buffer=Buffer.alloc(before.size+1);
  let length=0;
  while(length<buffer.length){
   const {bytesRead}=await handle.read(buffer,length,buffer.length-length,length);
   if(!bytesRead)break;
   length+=bytesRead;
  }
  const after=await handle.stat(),current=await fs.lstat(file);
  if(length!==before.size||!same(opened,after)||!same(opened,current)||current.isSymbolicLink()||!current.isFile())throw invalid();
  return buffer.subarray(0,length);
 }catch{throw invalid();}finally{await handle?.close();}
}

export async function readDispatchRecord(directory,name,{checkStore=true}={}){
 if(!canonicalName.test(name))throw invalid();
 if(checkStore)await assertDispatchDirectory(directory);
 const raw=await readBytes(directory,name);
 let row;
 try{row=JSON.parse(raw);}catch{throw invalid();}
 if(!row||row.version!==1||!hex(row.jobSha256)||row.jobSha256+'.json'!==name||!hex(row.dispatchSha256)||!Number.isSafeInteger(row.generation)||row.generation<1||
  !['intent','awaiting_delivery','completed','unknown'].includes(row.state)||Object.keys(row).some(key=>!fields.has(key))||
  row.resultSha256!==undefined&&!hex(row.resultSha256))throw invalid();
 return {name,row,sha256:digest(raw),bytes:raw.length};
}

// The canonical file is the durable reservation/replay fence. Only a rename
// commits a replacement. Our exact temporary namespace is never authoritative:
// retain those bytes as interrupted-publication evidence, not a result receipt.
// An orphaned temporary or invalid canonical record still prevents recovery.
export async function* scanDispatchJournal(directory){
 await assertDispatchDirectory(directory);
 const entries=await fs.opendir(directory);
 for await(const entry of entries){
  const name=entry.name;
  if(canonicalName.test(name)){yield {kind:'record',...await readDispatchRecord(directory,name,{checkStore:false})};continue;}
  const temporary=temporaryName.exec(name);
  if(!temporary)throw invalid();
  const canonical=await readDispatchRecord(directory,temporary[1],{checkStore:false});
  const raw=await readBytes(directory,name,{temporary:true});
  const rechecked=await readDispatchRecord(directory,temporary[1],{checkStore:false});
  if(rechecked.sha256!==canonical.sha256)throw invalid();
  yield {kind:'residue',name,sha256:digest(raw),bytes:raw.length,canonicalName:canonical.name,canonicalSha256:canonical.sha256};
 }
}

// Existing cold-history consumers keep their exact canonical inventory shape.
// Residues are separately bound into the observation only when present, so
// existing no-residue signed repair records retain their historical format.
export async function snapshotDispatchJournal(directory,validate,{includeBytes=true}={}){
 const dispatch=[],dispatchResidues=[];
 for await(const item of scanDispatchJournal(directory)){
  const {kind,name,sha256,bytes,row,...rest}=item;
  if(kind==='record'){
   await validate(row,name,sha256);
   dispatch.push({name,sha256,...(includeBytes?{bytes}:{})});
  }else dispatchResidues.push({name,sha256,bytes,...rest});
 }
 const byName=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0;
 dispatch.sort(byName);dispatchResidues.sort(byName);
 if(dispatchResidues.length){const committed=new Map(dispatch.map(r=>[r.name,r.sha256]));if(dispatchResidues.some(r=>committed.get(r.canonicalName)!==r.canonicalSha256))throw invalid();}
 return {dispatch,...(dispatchResidues.length?{dispatchResidues}:{})};
}
