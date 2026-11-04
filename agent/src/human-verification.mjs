import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {AgentError} from './errors.mjs';

const tails=new Map(),maximumRecords=64,maximumRecordBytes=16384,maximumBytes=2*1024*1024;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const unavailable=()=>new AgentError('Human-verification state is unavailable; resolve it locally before browser automation.','HUMAN_VERIFICATION_STATE_UNAVAILABLE');
const text=value=>typeof value==='string'&&value.length>0;

export function verificationRecords(value){
 if(!object(value))throw unavailable();
 if(Object.hasOwn(value,'version')||Object.hasOwn(value,'guards')){
  if(value.version!==1||Object.keys(value).some(key=>!['version','guards'].includes(key))||!Array.isArray(value.guards)||value.guards.length<1||value.guards.length>maximumRecords+1||value.guards.some(row=>!object(row)||Object.hasOwn(row,'guards')))throw unavailable();
  if(value.guards.some(row=>Buffer.byteLength(JSON.stringify(row))>maximumRecordBytes))throw unavailable();
  return value.guards;
 }
 if(Buffer.byteLength(JSON.stringify(value))>maximumRecordBytes)throw unavailable();
 return [value];
}
export function verificationRecordActive(record,processExists=pid=>{try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}}){
 if(!Number.isSafeInteger(record.processId)||record.processId<2)return true;
 try{return processExists(record.processId)!==false;}catch{return true;}
}
export function sameVerificationDocument(a,b){
 if(a.browser!==b.browser||a.provider==='ACCESSIBILITY'||b.provider==='ACCESSIBILITY')return false;
 if(a.provider==='CDP'||b.provider==='CDP')return a.provider==='CDP'&&b.provider==='CDP'&&text(a.browserSessionId)&&a.browserSessionId===b.browserSessionId&&text(a.tabId)&&a.tabId===b.tabId;
 return Number.isSafeInteger(a.processId)&&a.processId>1&&a.processId===b.processId&&text(a.processStart)&&a.processStart===b.processStart&&text(a.windowId)&&a.windowId===b.windowId&&text(a.tabId)&&a.tabId===b.tabId;
}
async function read(file){
 let raw;try{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maximumBytes)throw unavailable();raw=await fs.readFile(file,'utf8');}catch(error){if(error.code==='ENOENT')return {raw:null,records:[]};throw error;}
 if(Buffer.byteLength(raw)>maximumBytes)throw unavailable();
 let value;try{value=JSON.parse(raw);}catch{throw unavailable();}
 return {raw,records:verificationRecords(value)};
}
export async function readVerificationRecords(file){return (await read(file)).records;}
async function update(file,change){
 const previous=tails.get(file)??Promise.resolve();
 const next=previous.catch(()=>{}).then(async()=>{
  const before=await read(file),records=change(before.records);
  if(JSON.stringify(records)===JSON.stringify(before.records))return records;
  const raw=records.length?JSON.stringify(records.length===1?records[0]:{version:1,guards:records},null,2):null;
  if(raw===before.raw)return records;
  // One runtime owns this state. Serialize both native producers and refuse a
  // concurrent external replacement rather than silently discarding its hold.
  if((await read(file)).raw!==before.raw)throw unavailable();
  if(raw===null){await fs.rm(file,{force:true});return records;}
  if(Buffer.byteLength(raw)>maximumBytes)throw unavailable();
  await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const temporary=file+'.tmp-'+randomUUID();
  try{await fs.writeFile(temporary,raw,{mode:0o600,flag:'wx'});await fs.rename(temporary,file);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
  return records;
 });
 tails.set(file,next);try{return await next;}finally{if(tails.get(file)===next)tails.delete(file);}
}
export async function recordVerification(file,record){
 if(!object(record))throw unavailable();
 record={...record,guardRevision:randomUUID()};
 if(Buffer.byteLength(JSON.stringify(record))>maximumRecordBytes)record={browser:record.browser,processId:record.processId,processStart:record.processStart,guardRevision:record.guardRevision,reason:'Human-verification details exceed bounded storage; resolve this browser locally.'};
 return update(file,records=>{
  const index=records.findIndex(row=>sameVerificationDocument(row,record)||row.provider==='ACCESSIBILITY'&&record.provider==='ACCESSIBILITY'&&row.browser===record.browser&&row.processId===record.processId&&row.processStart===record.processStart&&row.windowNumber===record.windowNumber&&row.accessibilityTabIndex===record.accessibilityTabIndex&&row.url===record.url);
  if(index>=0)return records.map((row,i)=>i===index?record:row);
  if(records.some(row=>row.capacityHold===true))return records;
  // Capacity exhaustion adds a global hold; it never evicts a known challenge.
  if(records.length>=maximumRecords)return [...records,{capacityHold:true,reason:'Human-verification state capacity exceeded; resolve it locally.'}];
  return [...records,record];
 });
}
export async function resolveVerification(file,current,{processExists,observedRecords}={}){
 if(!Array.isArray(observedRecords)||observedRecords.length>maximumRecords+1||observedRecords.some(record=>!object(record)))throw unavailable();
 const observed=new Set(observedRecords.map(record=>JSON.stringify(record)));
 let resolved=false;
 const records=await update(file,records=>records.filter(record=>{if(observed.has(JSON.stringify(record))&&sameVerificationDocument(record,current)){resolved=true;return false;}return true;}));
 return {resolved,records,activeRecords:records.filter(record=>verificationRecordActive(record,processExists))};
}
