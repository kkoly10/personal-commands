import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {PolicyError} from './errors.mjs';
import {ownerModeMatches,syncDirectorySync} from './state-file-platform.mjs';

export const tokenDigest=token=>createHash('sha256').update(String(token)).digest('hex');
const denied=()=>new PolicyError('Client credential is unavailable or revoked.','CLIENT_REVOKED');
// Local enrollment metadata contains digests only. Secret credentials stay in
// Keychain. This is the existing same-user Trusted Host boundary, not a vault
// against arbitrary code running as the owner. There is no MCP enrollment API.
export class ClientRegistry {
 constructor(config){this.file=path.join(config.stateDir,'clients.json');this.sentinel=this.file+'.initialized';this.config=config;}
 read(){
  try{const before=fs.lstatSync(this.file);if(before.isSymbolicLink()||!before.isFile())throw denied();const fd=fs.openSync(this.file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   try{const st=fs.fstatSync(fd);if(!st.isFile()||st.size>65536||st.ino!==before.ino||st.dev!==before.dev||!ownerModeMatches(st))throw denied();
    const r=JSON.parse(fs.readFileSync(fd,'utf8'));
    if(r.version!==1||!Array.isArray(r.clients)||r.clients.length>100)throw denied();
    const ids=new Set(),digests=new Set();for(const p of r.clients){if(!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(p.clientId)||!['human','ai','automation'].includes(p.kind)||!/^[a-f0-9]{64}$/.test(p.digest)||!Number.isSafeInteger(p.generation)||p.generation<1||typeof p.revoked!=='boolean'||ids.has(p.clientId)||digests.has(p.digest))throw denied();ids.add(p.clientId);digests.add(p.digest);}
    return r;
   }finally{fs.closeSync(fd);}
  }catch{throw denied();}
 }
 init(){
  fs.mkdirSync(path.dirname(this.file),{recursive:true,mode:0o700});
  if(!fs.existsSync(this.file)){
   if(fs.existsSync(this.sentinel))throw denied();
   if(!this.config.localMcpToken)throw denied();
   this.write({version:1,clients:[{clientId:'legacy-mcp',kind:'ai',digest:tokenDigest(this.config.localMcpToken),generation:1,revoked:false}]});
  }
  this.read();fs.writeFileSync(this.sentinel,'1',{mode:0o600});return this;
 }
 write(value){const tmp=this.file+'.tmp-'+randomUUID();try{const fd=fs.openSync(tmp,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,this.file);syncDirectorySync(path.dirname(this.file));}finally{try{fs.unlinkSync(tmp);}catch{}}}
 _update(fn){const lock=this.file+'.lock';try{fs.mkdirSync(lock,{mode:0o700});}catch{throw new PolicyError('Client enrollment is busy.','CLIENT_REGISTRY_BUSY');}try{const r=this.read();fn(r);this.write(r);return this.read();}finally{fs.rmdirSync(lock);}}
 enroll({clientId,kind,digest}){if(!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(clientId)||!['human','ai','automation'].includes(kind)||!/^[a-f0-9]{64}$/.test(digest))throw denied();return this._update(r=>{const old=r.clients.find(x=>x.clientId===clientId);if(old?.digest===digest&&old.kind===kind&&!old.revoked)return;r.clients=r.clients.filter(x=>x.clientId!==clientId);r.clients.push({clientId,kind,digest,generation:(old?.generation??0)+1,revoked:false});if(r.clients.filter(p=>p.digest===digest).length!==1||r.clients.length>100)throw denied();});}
 enrollNew({clientId,kind,digest}){
  if(!/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(clientId)||!['human','ai','automation'].includes(kind)||!/^[a-f0-9]{64}$/.test(digest))throw denied();
  return this._update(r=>{if(r.clients.some(p=>p.clientId===clientId||p.digest===digest)||r.clients.length>=100)throw denied();r.clients.push({clientId,kind,digest,generation:1,revoked:false});});
 }
 revoke(clientId){return this._update(r=>{const p=r.clients.find(x=>x.clientId===clientId);if(!p)throw denied();p.revoked=true;p.generation++;});}
 authenticate(token){
  if(typeof token!=='string'||token.length<24||token.length>512)throw denied();
  const p=this.read().clients.find(x=>x.digest===tokenDigest(token)&&!x.revoked);if(!p)throw denied();
  const assertActive=()=>{const current=this.read().clients.find(x=>x.clientId===p.clientId);if(!current||current.revoked||current.generation!==p.generation||current.digest!==p.digest)throw denied();};
  return {...p,verified:true,assertActive};
 }
 // Trusted scheduler recovery only; HTTP/MCP inputs cannot select this owner.
 restoreSavedOwner(owner){
  const check=()=>{const p=this.read().clients.find(x=>x.clientId===owner.clientId&&!x.revoked);if(!p||p.kind!==owner.kind||p.generation!==owner.generation)throw denied();return p;};
  const p=check();return {...p,verified:true,assertActive:()=>{check();}};
 }
}
