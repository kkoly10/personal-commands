import fs from 'node:fs';
import path from 'node:path';
const root=process.cwd();
const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const edit=(p,a,b)=>{const s=fs.readFileSync(p,'utf8');if(s.split(a).length!==2)throw Error('Exact replacement failed: '+p+' '+a.slice(0,100));fs.writeFileSync(p,s.replace(a,b));};
put('src/device-authority.mjs',String.raw`import net from 'node:net';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AgentError} from './errors.mjs';

// Kernel-released mutex, not a credentials endpoint. Crash recovery does not
// require unsafe stale-file deletion. Hash collisions fail closed (busy).
export class DeviceAuthority {
  constructor(config){this.config=config;this.server=null;}
  async acquire(){
    if(this.server)throw new AgentError('Runtime already initialized.','DEVICE_AUTHORITY_BUSY');
    const state=await fs.realpath(this.config.stateDir);
    const key=this.config.deviceAuthorityKey??state;
    const port=20000+createHash('sha256').update(key).digest().readUInt32BE(0)%40000;
    const server=net.createServer(socket=>socket.destroy());
    await new Promise((resolve,reject)=>{
      server.once('error',error=>reject(new AgentError(
        error.code==='EADDRINUSE'?'Another device authority is already running. Connect to that service instead.':'Device authority mutex could not be acquired.',
        error.code==='EADDRINUSE'?'DEVICE_AUTHORITY_BUSY':'DEVICE_AUTHORITY_UNAVAILABLE')));
      server.listen({host:'127.0.0.1',port,exclusive:true},resolve);
    });
    server.unref();this.server=server;
    server.on('error',()=>{this.faulted=true;});
    return this;
  }
  assertHeld(){if(!this.server||this.faulted)throw new AgentError('Device authority is not active.','DEVICE_AUTHORITY_UNAVAILABLE');}
  release(){const server=this.server;this.server=null;if(!server)return Promise.resolve();return new Promise(resolve=>server.close(()=>resolve()));}
}
`);
put('src/privacy-state.mjs',String.raw`import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PolicyError} from './errors.mjs';

// One runtime owns this local state. A persistent privacy latch is separate
// from expiring viewer credentials and the remembered Trusted Owner profile.
export class PrivacyState {
  constructor(config,{onChange=()=>{}}={}){
    this.config=config;this.file=path.join(config.stateDir,'PRIVATE_REMOTE.json');
    this.marker=path.join(config.stateDir,'PRIVATE_HUMAN');this.generation=0;
    this.onChange=onChange;this.signature=null;this.localActive=false;this.faulted=false;
  }
  init(){
    this.refresh();
    try{this.watcher=fs.watch(this.config.stateDir,{persistent:false},(_event,name)=>{
      if(name===null||[path.basename(this.marker),path.basename(this.file),path.basename(this.config.killSwitchFile)].includes(String(name))){
        this.generation++;this.refresh();this.onChange(this.snapshot());
      }
    });this.watcher.on('error',()=>{this.faulted=true;this.generation++;this.onChange(this.snapshot());});}
    catch{this.faulted=true;}
    return this;
  }
  refresh(){
    let local='absent',remote={version:1,active:false,epoch:0};
    try{const st=fs.lstatSync(this.marker,{bigint:true});local=String(st.ino)+':'+String(st.mtimeNs)+':'+String(st.ctimeNs);}
    catch(e){if(e.code!=='ENOENT'){local='unreadable';this.faulted=true;}}
    try{
      const st=fs.lstatSync(this.file);if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('Invalid privacy state');
      remote=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(remote.version!==1||typeof remote.active!=='boolean'||!Number.isSafeInteger(remote.epoch)||remote.epoch<0)throw Error('Invalid privacy state');
    }catch(e){if(e.code!=='ENOENT'){this.faulted=true;remote={version:1,active:true,epoch:0};}}
    const signature=local+'|'+JSON.stringify(remote);
    if(this.signature!==null&&signature!==this.signature)this.generation++;
    this.signature=signature;this.localActive=local!=='absent';this.remote=remote;
    return this.snapshot();
  }
  snapshot(){return {generation:this.generation,privateHuman:this.localActive||this.remote?.active===true||this.faulted};}
  remoteActive(){this.refresh();return this.remote.active||this.faulted;}
  setRemote(active){
    this.refresh();if(this.faulted&&!active)throw new PolicyError('Private state needs local recovery.','PRIVATE_STATE_CORRUPT');
    const next={version:1,active:Boolean(active),epoch:this.remote.epoch+1};
    const temporary=this.file+'.tmp-'+randomUUID();
    try{const fd=fs.openSync(temporary,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(next));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temporary,this.file);}
    catch(error){this.faulted=true;throw new PolicyError('Privacy state could not be persisted.','PRIVATE_STATE_UNAVAILABLE');}
    finally{try{fs.unlinkSync(temporary);}catch{}}
    this.generation++;this.refresh();this.onChange(this.snapshot());
  }
  begin(tool){const s=this.refresh();if(tool!=='system.health'&&s.privateHuman)throw new PolicyError('Private Human blocks AI access.','PRIVATE_HUMAN_ACTIVE');return {generation:s.generation,sensitive:tool!=='system.health'};}
  assertCurrent(operation){const s=this.refresh();if(operation?.sensitive&&(s.privateHuman||operation.generation!==s.generation))throw new PolicyError('Operation crossed a privacy barrier; result withheld.','PRIVATE_HUMAN_TRANSITION');}
  close(){this.watcher?.close();}
}
`);
put('src/output-boundary.mjs',String.raw`// Output-side protection is separate from audit input redaction. This handles
// recognized secrets and explicit secret fields; it is not a proof against
// arbitrary encoded exfiltration by unrestricted owner-authorized host code.
const patterns=[
 /\b(?:sk_(?:live|test)_|sb_secret_|sk-proj-|sk-ant-)[A-Za-z0-9_-]{12,}\b/g,
 /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
 /\bAKIA[0-9A-Z]{16}\b/g,
 /\bxox[baprs]-[A-Za-z0-9-]{18,}\b/g,
 /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|$)/g,
 /((?:password|passwd|access[_-]?token|api[_-]?key|client[_-]?secret)\s*[=:]\s*)([^\s"'<>]{8,})/gi
];
const secretKey=/^(?:password|passwd|accessToken|access_token|refreshToken|refresh_token|apiKey|api_key|clientSecret|client_secret|privateKey|private_key|recoveryCode)$/i;
export function redactText(text){let out=String(text);for(const p of patterns)out=out.replace(p,'[REDACTED]');return out;}
export function publicOutput(value,depth=0){
 if(depth>40)return '[OUTPUT_DEPTH_LIMIT]';
 if(typeof value==='string')return redactText(value);
 if(Array.isArray(value))return value.map(v=>publicOutput(v,depth+1));
 if(value&&typeof value==='object'){
  const clean={};for(const [k,v]of Object.entries(value))Object.defineProperty(clean,k,{value:secretKey.test(k)?'[REDACTED]':publicOutput(v,depth+1),enumerable:true});return clean;
 }
 return value;
}
`);
// Remote privacy latch survives timeout/revocation and is released only by an
// authenticated explicit setMode handback, never by merely pairing a viewer.
edit('src/remote/session-manager.mjs',"onHumanTakeover = () => {} } = {})", "onHumanTakeover = () => {}, privacyState = null } = {})");
edit('src/remote/session-manager.mjs','    this.clock = clock;','    this.clock = clock;\n    this.privacyState = privacyState;\n    this.privateLatch = privacyState?.remoteActive() ?? false;');
edit('src/remote/session-manager.mjs',"    if (mode === 'PRIVATE_HUMAN') {\n      this.privacyEpoch += 1;", "    if (mode === 'PRIVATE_HUMAN') {\n      this.privateLatch = true;\n      this.privacyState?.setRemote(true);\n      this.privacyEpoch += 1;");
edit('src/remote/session-manager.mjs',"    if (nextMode === 'PRIVATE_HUMAN') {\n      session.aiScopes", "    if (nextMode === 'PRIVATE_HUMAN') {\n      this.privateLatch = true;\n      this.privacyState?.setRemote(true);\n      session.aiScopes");
edit('src/remote/session-manager.mjs','      session.aiScopes = new Set(requestedScopes);',"      const anotherPrivate=[...this.sessions.values()].some(s=>s.sessionId!==sessionId&&s.mode==='PRIVATE_HUMAN');\n      if(!anotherPrivate){this.privacyState?.setRemote(false);this.privateLatch=false;this.privacyEpoch++;}\n      session.aiScopes = new Set(requestedScopes);");
edit('src/remote/session-manager.mjs',"    return [...this.sessions.values()].some((session) => session.mode === 'PRIVATE_HUMAN');", "    return this.privateLatch || this.privacyState?.remoteActive() === true || [...this.sessions.values()].some((session) => session.mode === 'PRIVATE_HUMAN');");
// Correct wildcard separators accidentally accepted in the scope classifier.
let session=fs.readFileSync('src/remote/session-manager.mjs','utf8');session=session.replaceAll('|download)./', '|download)\\./').replaceAll('|shell)./', '|shell)\\./').replaceAll('|finder)./', '|finder)\\./');fs.writeFileSync('src/remote/session-manager.mjs',session);
edit('src/coordination/resource-arbiter.mjs',"  if (/^app\\./.test(tool)) return [resource('named', 'mac:app-management')];", "  if (/^app\\./.test(tool)) return [foreground(), resource('named', 'mac:app-management')];");
// Expiration evicts result payloads, not the fact that an effect was attempted.
edit('src/idempotency.mjs',"        if (e?.operationId && now - new Date(e.ts).getTime() <= this.ttlMs) fresh.set(e.operationId, e);\n      } catch {}", "        if(typeof e?.operationId!=='string'||typeof e.tool!=='string'||typeof e.fingerprint!=='string'||!Number.isFinite(Date.parse(e.ts))||!['reserved','completed','failed_or_uncertain'].includes(e.status))throw Error('Invalid journal record');\n        if(now-new Date(e.ts).getTime()>this.ttlMs&&e.status==='completed'){delete e.result;e.resultStored=false;}\n        fresh.set(e.operationId,e);\n      } catch {throw new AgentError('Execution history is corrupt; reconcile before further effects.','IDEMPOTENCY_HISTORY_CORRUPT');}");
edit('src/idempotency.mjs',"      if (error?.code === 'ENOENT') return '';", "      if (error?.code === 'ENOENT' && this.entries.size===0) return '';\n      if(error?.code==='ENOENT')throw new AgentError('Execution history unexpectedly disappeared.','IDEMPOTENCY_HISTORY_CORRUPT');");
edit('src/idempotency.mjs',"    this.entries = fresh;", "    if(!raw.trim()&&this.entries.size>0)throw new AgentError('Execution history was truncated.','IDEMPOTENCY_HISTORY_CORRUPT');\n    this.entries = fresh;");
edit('src/idempotency.mjs',"    this.entries.set(entry.operationId, entry);\n    await fs.appendFile(this.file, JSON.stringify(entry) + '\\n', { encoding: 'utf8', mode: 0o600 });", "    const handle=await fs.open(this.file,'a',0o600);\n    try{await handle.writeFile(JSON.stringify(entry)+'\\n');await handle.sync();}finally{await handle.close();}\n    this.entries.set(entry.operationId, entry);");
edit('src/idempotency.mjs',"    const live = [...this.entries.values()]\n      .filter((e) => now - new Date(e.ts).getTime() <= this.ttlMs)\n      .slice(-this.maxEntries);", "    const live = [...this.entries.values()].map(e=>{\n      if(now-new Date(e.ts).getTime()>this.ttlMs){const {result,...rest}=e;return {...rest,resultStored:false};}return e;\n    });");
edit('src/idempotency.mjs',"      if (existing && Date.now() - new Date(existing.ts).getTime() > this.ttlMs) {\n        this.entries.delete(operationId);\n        existing = null;\n      }", "      // Attempt tombstones never expire into a new automatically executable operation.");
console.log(JSON.stringify({privacyLatch:true,historyRetention:true,outputBoundaryModule:true,deviceAuthorityModule:true,applicationFocusLock:true}));
