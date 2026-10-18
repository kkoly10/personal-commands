import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {inflateRawSync,gunzipSync} from 'node:zlib';
import {AgentError} from './errors.mjs';

export const SENSITIVE_MAX_BYTES=16*1024*1024;
export function isSensitiveGitPath(candidate) {
 const basename=String(candidate??'').replaceAll('\\','/').toLowerCase().split('/').filter(Boolean).at(-1)??'';
 if(!basename)return false;
 if(/^\.env(?:\..+)?\.(?:example|sample|template|dist)$/.test(basename))return false;
 if(basename==='.env'||/^\.env\./.test(basename)||basename==='.envrc')return true;
 if(['.npmrc','.pypirc','credentials','secrets.json','secrets.yaml','secrets.yml',
  'id_rsa','id_dsa','id_ecdsa','id_ed25519','application_default_credentials.json',
  'terraform.tfstate','terraform.tfstate.backup'].includes(basename))return true;
 return /\.(?:pem|p12|pfx|key|keystore|jks|kdbx|tfstate|tfvars)$/.test(basename)||
  /(?:private[-_.]?key|service[-_.]?account[-_.]?key)/.test(basename);
}
const credentialPatterns=[
 /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/,
 /\b(?:sk_(?:live|test)_|sb_secret_|sk-proj-|sk-ant-)[A-Za-z0-9_-]{12,}\b/,
 /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
 /\bAKIA[0-9A-Z]{16}\b/,
 /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/
];
function failInspection(){throw new AgentError('Cannot safely inspect selected transfer material within the bounded scan.','SENSITIVE_INSPECTION_UNAVAILABLE');}
function deny(){throw new AgentError('Selected transfer material contains a credential-like filename or recognized secret.','SENSITIVE_MATERIAL_DENIED');}

// Only recognized credential formats and explicit credential assignments are
// detected. This is an accident guard, not an arbitrary-code exfiltration sandbox.
function hasCredential(bytes,name){
 let text=bytes.toString('utf8');
 if(bytes.length>=2&&bytes[0]===0xff&&bytes[1]===0xfe)text+='\n'+bytes.subarray(2).toString('utf16le');
 else if(bytes.length>=2&&bytes[0]===0xfe&&bytes[1]===0xff){
  const copy=Buffer.from(bytes.subarray(2,bytes.length-(bytes.length%2)));copy.swap16();text+='\n'+copy.toString('utf16le');
 }else if(bytes.includes(0)&&bytes.length%2===0)text+='\n'+bytes.toString('utf16le');
 if(credentialPatterns.some(p=>p.test(text)))return true;
 for(const match of text.matchAll(/\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s"'<>]+/gi)){
  try{
   const password=decodeURIComponent(new URL(match[0]).password);
   if(password.length>=8&&!/^(?:\$|your[-_]|example|placeholder|changeme|password$|replace[-_]|\[)/i.test(password))return true;
  }catch{}
 }
 for(const match of text.matchAll(/\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g)){
  // Supabase's legacy anon key is explicitly publishable; service-role and
  // user session JWTs are credentials. No signature or token is returned.
  try{if(JSON.parse(Buffer.from(match[0].split('.')[1],'base64url')).role==='anon')continue;}catch{}
  return true;
 }
 // In source files an unquoted right-hand side can be an expression or a
 // reference, not a credential. Inspect quoted literals here; recognizable
 // token formats, private keys and database URLs remain checked above.
 const sourceFile=/\.(?:[cm]?js|jsx|tsx?|py|swift|rb|go)$/i.test(name);
 const assignments=/["']?\b(?:password|passwd|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|recovery[_-]?codes?)["']?\s*[:=]\s*(["']?)([^\s"'<>;,}\]]{12,})\1/gi;
 for(const match of text.matchAll(assignments)){
  if(sourceFile&&!match[1])continue;
  const value=match[2];
  // Documentation can contain the same unquoted function-call examples as
  // source. A call expression is not an embedded credential literal.
  if(!match[1]&&/^[A-Za-z_$][\w.$]*\(/.test(value))continue;
  if(/^(?:\$|process\.env\.|os\.environ|import\.meta\.env\.|env\.|undefined|null|replace[-_]|your[-_]|example|placeholder|changeme|not[-_]a[-_]|\[REDACTED\])/i.test(value))continue;
  if(/[a-z]/i.test(value)&&/[0-9]/.test(value))return true;
 }
 return false;
}
export function assertSafeTransferBytes(input,{name='',depth=0,budget={bytes:0}}={}){
 const bytes=Buffer.isBuffer(input)?input:Buffer.from(input);
 if(bytes.length>SENSITIVE_MAX_BYTES||depth>3)failInspection();
 budget.bytes+=bytes.length;if(budget.bytes>4*SENSITIVE_MAX_BYTES)failInspection();
 if(isSensitiveGitPath(name)||hasCredential(bytes,name))deny();
 try{
  if(bytes.length>=4&&[0x04034b50,0x06054b50].includes(bytes.readUInt32LE(0))){
   // Inspect ZIP members in memory; never extract untrusted paths to disk.
   let end=-1;
   for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
    if(bytes.readUInt32LE(i)===0x06054b50&&i+22+bytes.readUInt16LE(i+20)===bytes.length){end=i;break;}
   }
   if(end<0)failInspection();
   const count=bytes.readUInt16LE(end+10),size=bytes.readUInt32LE(end+12),offset=bytes.readUInt32LE(end+16);
   if(bytes.readUInt16LE(end+4)||bytes.readUInt16LE(end+6)||count!==bytes.readUInt16LE(end+8)||count>1000||offset+size!==end)failInspection();
   let cursor=offset;
   for(let n=0;n<count;n++){
    if(cursor+46>end||bytes.readUInt32LE(cursor)!==0x02014b50)failInspection();
    const flags=bytes.readUInt16LE(cursor+8),method=bytes.readUInt16LE(cursor+10),compressed=bytes.readUInt32LE(cursor+20),uncompressed=bytes.readUInt32LE(cursor+24);
    const len=bytes.readUInt16LE(cursor+28),extra=bytes.readUInt16LE(cursor+30),comment=bytes.readUInt16LE(cursor+32),local=bytes.readUInt32LE(cursor+42);
    if(flags&1||uncompressed>SENSITIVE_MAX_BYTES||cursor+46+len+extra+comment>end||local+30>offset||bytes.readUInt32LE(local)!==0x04034b50)failInspection();
    const member=bytes.subarray(cursor+46,cursor+46+len).toString('utf8');
    const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28);
    if(start+compressed>offset)failInspection();
    const packed=bytes.subarray(start,start+compressed);
    const plain=method===0?packed:method===8?inflateRawSync(packed,{maxOutputLength:SENSITIVE_MAX_BYTES}):null;
    if(!plain||plain.length!==uncompressed)failInspection();
    assertSafeTransferBytes(plain,{name:member,depth:depth+1,budget});
    cursor+=46+len+extra+comment;
   }
   if(cursor!==end)failInspection();
  }else if(bytes.length>=2&&bytes[0]===0x1f&&bytes[1]===0x8b){
   assertSafeTransferBytes(gunzipSync(bytes,{maxOutputLength:SENSITIVE_MAX_BYTES}),{name:name.replace(/\.gz$/i,''),depth:depth+1,budget});
  }else if(bytes.length>=512&&bytes.subarray(257,262).toString()==='ustar'){
   let cursor=0,count=0;
   while(cursor+512<=bytes.length&&bytes[cursor]!==0){
    if(++count>1000)failInspection();
    const field=(offset,size)=>bytes.subarray(cursor+offset,cursor+offset+size).toString('utf8').split('\0')[0];
    const member=[field(345,155),field(0,100)].filter(Boolean).join('/'),rawSize=field(124,12).trim();
    if(!/^[0-7]+$/.test(rawSize))failInspection();
    const size=parseInt(rawSize,8),type=field(156,1);
    if(cursor+512+size>bytes.length||!['','0','5'].includes(type))failInspection();
    assertSafeTransferBytes(bytes.subarray(cursor+512,cursor+512+size),{name:member,depth:depth+1,budget});
    cursor+=512+Math.ceil(size/512)*512;
   }
  }else if(/\.(?:zip|7z|rar|tar|tgz|gz|bz2|xz)$/i.test(name))failInspection();
 }catch(error){if(error?.code==='SENSITIVE_MATERIAL_DENIED'||error?.code==='SENSITIVE_INSPECTION_UNAVAILABLE')throw error;failInspection();}
 return {inspected:true,bytes:bytes.length};
}
export async function assertSafeTransferFile(file,{name=path.basename(file),budget}={}){
 if(isSensitiveGitPath(name))deny();
 let handle;
 try{
  handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const before=await handle.stat();
  if(!before.isFile()||before.size>SENSITIVE_MAX_BYTES)failInspection();
  const bytes=Buffer.alloc(before.size+1);
  const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
  const after=await handle.stat();
  if(bytesRead!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)failInspection();
  return assertSafeTransferBytes(bytes.subarray(0,bytesRead),{name,budget});
 }catch(error){if(error?.code==='SENSITIVE_MATERIAL_DENIED'||error?.code==='SENSITIVE_INSPECTION_UNAVAILABLE')throw error;failInspection();}
 finally{await handle?.close().catch(()=>{});}
}
