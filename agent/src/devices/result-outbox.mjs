import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,createCipheriv,createDecipheriv,hkdfSync,randomBytes,randomUUID} from 'node:crypto';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';

const fail=code=>Object.assign(Error(code),{code});
const hex=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const maximumBody=2*1024*1024,maximumFile=3*1024*1024,capacity=32,retentionMs=86400000;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const evidenceValid=e=>exact(e,['generation','dispatchSha256','resultSha256'])&&Number.isSafeInteger(e.generation)&&e.generation>0&&hex.test(e.dispatchSha256)&&hex.test(e.resultSha256);
const identityValid=i=>exact(i,['clientId','kind','generation','digest'])&&typeof i.clientId==='string'&&/^[A-Za-z0-9][A-Za-z0-9:_-]{0,79}$/.test(i.clientId)&&i.kind==='ai'&&Number.isSafeInteger(i.generation)&&i.generation>0&&hex.test(i.digest);
function validateRecord(r,name){
 if(!exact(r,['version','deviceId','origin','body','deadline','createdAt','evidence','identity','principal'])||r.version!==1||
    !uuid.test(r.deviceId)||typeof r.body!=='string'||Buffer.byteLength(r.body)>maximumBody||
    !Number.isSafeInteger(r.createdAt)||r.createdAt<1||!Number.isSafeInteger(r.deadline)||r.deadline<1||
    r.deadline>r.createdAt+2*60*60*1000||!evidenceValid(r.evidence)||!identityValid(r.identity)||!hex.test(r.principal))throw fail('RESULT_OUTBOX_INVALID');
 let body;try{body=JSON.parse(r.body);}catch{throw fail('RESULT_OUTBOX_INVALID');}
 if(!exact(body,['id','session','result'])||!uuid.test(body.id)||!uuid.test(body.session)||sha(body.id)+'.json'!==name)throw fail('RESULT_OUTBOX_INVALID');
 return body;
}

// The verified installed parent already owns the enrolled transport token and
// native authority. This separate bounded store contains only result packets,
// not command arguments or new execution intent. Payloads (including read
// results) are encrypted and authenticated under a device/domain-specific key.
export class DeviceResultOutbox{
 #serial=Promise.resolve();#key;
 constructor({stateDir,connection,assertHeld,clock=Date.now}){
  if(!path.isAbsolute(stateDir)||typeof assertHeld!=='function'||!uuid.test(connection.deviceId??'')||typeof connection.token!=='string'||connection.token.length<24)throw fail('RESULT_OUTBOX_CONFIGURATION_INVALID');
  let url;try{url=new URL(connection.url);}catch{throw fail('RESULT_OUTBOX_CONFIGURATION_INVALID');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw fail('RESULT_OUTBOX_CONFIGURATION_INVALID');
  this.directory=path.join(stateDir,'result-outbox');this.deviceId=connection.deviceId;this.origin=url.origin;this.assertHeld=assertHeld;this.clock=clock;
  this.#key=Buffer.from(hkdfSync('sha256',connection.token,connection.deviceId,'personal-commands-result-outbox-v1:'+url.origin,32));
 }
 #work(fn){const p=this.#serial.then(fn);this.#serial=p.catch(()=>{});return p;}
 #aad(name){return Buffer.from(JSON.stringify(['pc-result-outbox-v1',this.deviceId,this.origin,name]));}
 async #directory(){
  this.assertHeld();
  await fs.mkdir(this.directory,{mode:0o700}).catch(error=>{if(error.code!=='EEXIST')throw error;});
  for(let d=this.directory;;d=path.dirname(d)){
   const stat=await fs.lstat(d);
   if(!stat.isDirectory()||stat.isSymbolicLink()||d===this.directory&&!ownerModeMatches(stat))throw fail('RESULT_OUTBOX_STATE_INVALID');
   if(path.dirname(d)===d)break;
  }
  this.assertHeld();
 }
 async #read(name){
  if(!/^[a-f0-9]{64}\.json$/.test(name))throw fail('RESULT_OUTBOX_INVALID');
  const file=path.join(this.directory,name),before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||!ownerModeMatches(before)||before.size<1||before.size>maximumFile)throw fail('RESULT_OUTBOX_INVALID');
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  let raw;
  try{
   const a=await handle.stat();if(!a.isFile()||a.dev!==before.dev||a.ino!==before.ino||a.size!==before.size||a.mtimeMs!==before.mtimeMs||a.ctimeMs!==before.ctimeMs)throw fail('RESULT_OUTBOX_CHANGED');
   raw=await handle.readFile();const b=await handle.stat(),c=await fs.lstat(file);
   if(raw.length!==a.size||a.size!==b.size||a.mtimeMs!==b.mtimeMs||a.ctimeMs!==b.ctimeMs||!c.isFile()||c.isSymbolicLink()||c.dev!==a.dev||c.ino!==a.ino||c.size!==a.size||c.mtimeMs!==a.mtimeMs||c.ctimeMs!==a.ctimeMs)throw fail('RESULT_OUTBOX_CHANGED');
  }finally{await handle.close();}
  try{
   const wire=JSON.parse(raw);
   if(!exact(wire,['version','iv','tag','ciphertext'])||wire.version!==1||!/^[a-f0-9]{24}$/.test(wire.iv)||!/^[a-f0-9]{32}$/.test(wire.tag)||typeof wire.ciphertext!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(wire.ciphertext))throw Error();
   const decipher=createDecipheriv('aes-256-gcm',this.#key,Buffer.from(wire.iv,'hex'));decipher.setAAD(this.#aad(name));decipher.setAuthTag(Buffer.from(wire.tag,'hex'));
   const record=JSON.parse(Buffer.concat([decipher.update(Buffer.from(wire.ciphertext,'base64')),decipher.final()]).toString('utf8'));
   const body=validateRecord(record,name);
   if(record.deviceId!==this.deviceId||record.origin!==this.origin)throw Error();
   return {name,record,body,fileSha256:sha(raw)};
  }catch{throw fail('RESULT_OUTBOX_INVALID');}
 }
 async #remove(entry){
  this.assertHeld();const current=await this.#read(entry.name);
  if(current.fileSha256!==entry.fileSha256)throw fail('RESULT_OUTBOX_CHANGED');
  this.assertHeld();await fs.unlink(path.join(this.directory,entry.name));await syncDirectory(this.directory);
 }
 async #scan(){
  await this.#directory();
  const names=await fs.readdir(this.directory);
  // Interrupted exclusive publications may leave encrypted temporary files.
  // They are never admitted as result records and never automatically replayed.
  if(names.length>capacity*2)throw fail('RESULT_OUTBOX_LIMIT');
  const entries=[];let invalid=0,expired=0;
  for(const name of names.sort()){
   if(!/^[a-f0-9]{64}\.json$/.test(name)){invalid++;continue;}
   let entry;try{entry=await this.#read(name);}catch{invalid++;continue;}
   if(entry.record.deadline+retentionMs<=this.clock()){
    // Only authenticated expired payloads are pruned. The independent
    // dispatch journal/replay fence is never removed by this store.
    try{await this.#remove(entry);expired++;}catch{invalid++;}
   }else entries.push(entry);
  }
  return {entries,invalid,expired};
 }
 put({body,deadline,evidence,identity,principal}){
  return this.#work(async()=>{
   const id=JSON.parse(body).id,name=sha(id)+'.json';
   const record={version:1,deviceId:this.deviceId,origin:this.origin,body,deadline,createdAt:this.clock(),evidence,identity,principal};
   validateRecord(record,name);
   const existing=await this.#scan();
   const prior=existing.entries.find(e=>e.name===name);
   if(prior){if(prior.record.body!==body||prior.record.deadline!==deadline||JSON.stringify(prior.record.evidence)!==JSON.stringify(evidence)||JSON.stringify(prior.record.identity)!==JSON.stringify(identity)||prior.record.principal!==principal)throw fail('RESULT_OUTBOX_CONFLICT');return prior;}
   if(existing.entries.length+existing.invalid>=capacity)throw fail('RESULT_OUTBOX_LIMIT');
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.#key,iv);cipher.setAAD(this.#aad(name));
   const ciphertext=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final()]);
   const wire=JSON.stringify({version:1,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('base64')});
   if(Buffer.byteLength(wire)>maximumFile)throw fail('RESULT_OUTBOX_LIMIT');
   const file=path.join(this.directory,name),temporary=file+'.tmp-'+randomUUID(),handle=await fs.open(temporary,'wx',0o600);
   try{
    try{await handle.writeFile(wire);await handle.sync();}finally{await handle.close();}
    this.assertHeld();await fs.link(temporary,file);await syncDirectory(this.directory);
    return await this.#read(name);
   }finally{await fs.rm(temporary,{force:true}).catch(()=>{});}
  });
 }
 scan(){return this.#work(()=>this.#scan());}
 acknowledge(entry){return this.#work(async()=>{await this.#directory();await this.#remove(entry);});}
}
