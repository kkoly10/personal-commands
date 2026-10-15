import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {AgentError,PolicyError} from './errors.mjs';
import {jsonStable,sha256} from './utils.mjs';

const ALLOWED_SCOPED_TOOLS=new Set([
  'ui.click_element',
  'mail.send',
  'facetime.confirm_call',
  'facetime.answer',
  'credential.fill_keychain'
]);

function cleanedArgs(args={}){
 const clone={...args};
 delete clone.approvalId;
 delete clone.operationId;
 return clone;
}
function safeText(v,max=120){return String(v??'').replace(/[\r\n\t]+/g,' ').trim().slice(0,max);}
function summaryFor(tool,args){
 switch(tool){
  case 'ui.click_element': return `Press "${safeText(args.name)}" in ${safeText(args.expectedApp)}${args.expectedWindow?` / ${safeText(args.expectedWindow)}`:''}`;
  case 'mail.send': {
   const to=Array.isArray(args.to)?args.to:[args.to];
   return `Send email to ${to.filter(Boolean).map(v=>safeText(v,80)).join(', ')}${args.subject?` — "${safeText(args.subject,120)}"`:''}`;
  }
  case 'facetime.confirm_call': return `Place FaceTime call to ${safeText(args.target,160)}`;
  case 'facetime.answer': return 'Answer the currently ringing FaceTime call';
  case 'credential.fill_keychain': return `Fill a saved credential in ${safeText(args.expectedApp)} for ${safeText(args.expectedOrigin||args.server||args.service,160)}`;
  default:return `Authorize ${tool}`;
 }
}

export class ApprovalStore{
 constructor(config){
  this.config=config;
  this.dir=path.join(config.stateDir,'approvals');
  this.maxTtlMs=5*60_000;
 }
 async init(){await fs.mkdir(this.dir,{recursive:true,mode:0o700});await fs.chmod(this.dir,0o700).catch(()=>{});return this;}
 fingerprint(tool,args){return sha256(`${tool}:${jsonStable(cleanedArgs(args))}`);}
 file(id){if(!/^[0-9a-f-]{36}$/i.test(String(id)))throw new PolicyError('Invalid approval id.','APPROVAL_INVALID');return path.join(this.dir,`${id}.json`);}
 async request({tool,args={},ttlSeconds=120}){
  if(!ALLOWED_SCOPED_TOOLS.has(tool))throw new PolicyError('This tool is not eligible for scoped authorization.','APPROVAL_SCOPE_DENIED');
  const id=crypto.randomUUID(),now=Date.now();
  const ttl=Math.max(15_000,Math.min(Number(ttlSeconds||120)*1000,this.maxTtlMs));
  const record={id,tool,fingerprint:this.fingerprint(tool,args),summary:summaryFor(tool,args),createdAt:new Date(now).toISOString(),expiresAt:new Date(now+ttl).toISOString(),status:'pending'};
  await fs.writeFile(this.file(id),JSON.stringify(record),{mode:0o600,flag:'wx'});
  return {approvalId:id,tool,summary:record.summary,status:'pending',expiresAt:record.expiresAt};
 }
 async read(id){
  let record;
  try{record=JSON.parse(await fs.readFile(this.file(id),'utf8'));}catch(e){if(e?.code==='ENOENT')throw new PolicyError('Approval request not found.','APPROVAL_NOT_FOUND');throw e;}
  if(Date.now()>new Date(record.expiresAt).getTime()&&record.status!=='consumed')record.status='expired';
  return record;
 }
 async approve(id,authResult={}){
  const file=this.file(id),lock=file+'.lock';
  try{await fs.mkdir(lock,{mode:0o700});}catch(e){if(e?.code==='EEXIST')throw new PolicyError('Approval request is busy.','APPROVAL_BUSY');throw e;}
  try{
   const record=await this.read(id);
   if(record.status!=='pending')throw new PolicyError(`Approval request is ${record.status}.`,'APPROVAL_NOT_PENDING');
   const out={...record,status:'approved',approvedAt:new Date().toISOString(),authMethod:safeText(authResult.method||'local-auth',60)};
   await fs.writeFile(file,JSON.stringify(out),{mode:0o600});
   return {approvalId:id,tool:out.tool,summary:out.summary,status:out.status,expiresAt:out.expiresAt,authMethod:out.authMethod};
  }finally{await fs.rm(lock,{recursive:true,force:true}).catch(()=>{});}
 }
 async consume({approvalId,tool,args}){
  if(!approvalId)return false;
  const file=this.file(approvalId),lock=file+'.lock';
  try{await fs.mkdir(lock,{mode:0o700});}catch(e){if(e?.code==='EEXIST')throw new PolicyError('Approval request is busy.','APPROVAL_BUSY');throw e;}
  try{
   const record=await this.read(approvalId);
   if(record.status!=='approved')throw new PolicyError(`Approval request is ${record.status}.`,'APPROVAL_NOT_APPROVED');
   if(record.tool!==tool||record.fingerprint!==this.fingerprint(tool,args))throw new PolicyError('Approval does not match this exact action.','APPROVAL_MISMATCH');
   const out={...record,status:'consumed',consumedAt:new Date().toISOString()};
   await fs.writeFile(file,JSON.stringify(out),{mode:0o600});
   return true;
  }finally{await fs.rm(lock,{recursive:true,force:true}).catch(()=>{});}
 }
 async status(id){
  const r=await this.read(id);
  return {approvalId:r.id,tool:r.tool,summary:r.summary,status:r.status,createdAt:r.createdAt,expiresAt:r.expiresAt,approvedAt:r.approvedAt??null,consumedAt:r.consumedAt??null,authMethod:r.authMethod??null};
 }
}

export {ALLOWED_SCOPED_TOOLS};
