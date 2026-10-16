import fs from 'node:fs';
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
      this.onWatchEvent(name);
    });this.watcher.on('error',()=>{this.faulted=true;this.generation++;this.onChange(this.snapshot());});}
    catch{this.faulted=true;}
    return this;
  }
  onWatchEvent(name) {
    const sensitive=new Set([
      path.basename(this.marker),path.basename(this.file),
      path.basename(this.config.killSwitchFile)
    ]);
    if(name!=null&&!sensitive.has(String(name)))return;
    const before=this.signature;
    const state=this.refresh();
    // macOS may report a null filename for changes to unrelated audit, job
    // or idempotency files. Do not invent a privacy transition if the real
    // privacy state stayed unchanged.
    if(name!=null&&before===this.signature&&
       String(name)!==path.basename(this.file)) {
      // Named marker/kill events may represent a rapid on/off transition,
      // even when the final file state is unchanged. Preserve the barrier.
      this.generation++;
    }
    this.onChange(this.snapshot());
    return state;
  }
  refresh(){
    let local='absent',remote={version:1,active:false,epoch:0};
    try{const st=fs.lstatSync(this.marker,{bigint:true});local=String(st.ino)+':'+String(st.mtimeNs)+':'+String(st.ctimeNs);}
    catch(e){if(e.code!=='ENOENT'){local='unreadable';this.faulted=true;}}
    try{
      const st=fs.lstatSync(this.file);if(!st.isFile()||st.isSymbolicLink()||st.size>4096)throw Error('Invalid privacy state');
      remote=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(remote.version!==1||typeof remote.active!=='boolean'||!Number.isSafeInteger(remote.epoch)||remote.epoch<0)throw Error('Invalid privacy state');
    }catch(e){if(e.code!=='ENOENT'||this.remoteRecordSeen){this.faulted=true;remote={version:1,active:true,epoch:0};}}
    if(remote.epoch>0)this.remoteRecordSeen=true;
    const signature=local+'|'+JSON.stringify(remote);
    if(this.signature!==null&&signature!==this.signature)this.generation++;
    this.signature=signature;this.localActive=local!=='absent';this.remote=remote;
    return this.snapshot();
  }
  snapshot(){return {generation:this.generation,privateHuman:this.localActive||this.remote?.active===true||this.faulted};}
  remoteActive(){this.refresh();return this.remote.active||this.faulted;}
  setRemote(active){
    if(this.closed)throw new PolicyError('Privacy authority is closed.','AGENT_CLOSED');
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
  close(){this.closed=true;this.watcher?.close();}
}
