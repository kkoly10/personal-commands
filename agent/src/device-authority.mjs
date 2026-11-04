import net from 'node:net';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {AgentError} from './errors.mjs';

// Kernel-released mutex, not a credentials endpoint. Explicit owner-service
// keys retain the legacy TCP guard for interoperability with installed releases.
// Isolated state uses full-namespace pipes (Windows), Linux abstract sockets,
// or an inherited BSD flock (Mac), so unrelated TCP ports cannot masquerade
// as another browser/helper.
export class DeviceAuthority {
  constructor(config){this.config=config;this.server=null;this.lockFile=null;}
  async acquireFile(state){
    let handle;
    try{
      handle=await fs.open(path.join(state,'.personal-commands-authority.lock'),constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW,0o600);
      if(!(await handle.stat()).isFile())throw new AgentError('Authority lock artifact is not a regular file.','DEVICE_AUTHORITY_UNAVAILABLE');
      // macOS lockf's descriptor mode acquires a BSD lock on the inherited
      // open-file description. It remains held by this FileHandle after lockf
      // exits, and the kernel releases it when this process closes/dies. No
      // persistent helper, PID guessing, stale deletion or lock-file writes.
      await new Promise((resolve,reject)=>{
        const child=spawn('/usr/bin/lockf',['-s','-t','0','3'],{stdio:['ignore','ignore','ignore',handle.fd]});
        const timer=setTimeout(()=>{child.kill('SIGKILL');},5000);
        child.once('error',()=>{clearTimeout(timer);reject(new AgentError('Kernel authority lock is unavailable.','DEVICE_AUTHORITY_UNAVAILABLE'));});
        child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(new AgentError('Authority lock could not be acquired.',code===75?'DEVICE_AUTHORITY_BUSY':'DEVICE_AUTHORITY_UNAVAILABLE'));});
      });
      this.lockFile=handle;handle=null;this.faulted=false;return this;
    }catch(error){if(error instanceof AgentError)throw error;throw new AgentError('Kernel authority lock is unavailable.','DEVICE_AUTHORITY_UNAVAILABLE');}
    finally{await handle?.close();}
  }
  async acquire(){
    if(this.acquiring)throw new AgentError('Runtime is already initializing.','DEVICE_AUTHORITY_BUSY');
    const pending=this.acquireOnce();this.acquiring=pending;
    try{return await pending;}finally{if(this.acquiring===pending)this.acquiring=null;}
  }
  async acquireOnce(){
    if(this.server||this.lockFile)throw new AgentError('Runtime already initialized.','DEVICE_AUTHORITY_BUSY');
    const state=await fs.realpath(this.config.stateDir);
    const explicitKey=this.config.deviceAuthorityKey!==undefined&&this.config.deviceAuthorityKey!==null;
    if(!explicitKey&&process.platform==='darwin')return this.acquireFile(state);
    const key=this.config.deviceAuthorityKey??(process.platform==='win32'?state.toLowerCase():state);
    const digest=createHash('sha256').update(key).digest();
    const endpoint=!explicitKey&&process.platform==='win32'?{path:'\\\\.\\pipe\\personal-commands-authority-'+digest.toString('hex'),exclusive:true}:
      !explicitKey&&process.platform==='linux'?{path:'\0personal-commands-authority-'+digest.toString('hex'),exclusive:true}:
      {host:'127.0.0.1',port:20000+digest.readUInt32BE(0)%40000,exclusive:true};
    const server=net.createServer(socket=>socket.destroy());
    await new Promise((resolve,reject)=>{
      server.once('error',error=>reject(new AgentError(
        error.code==='EADDRINUSE'&&process.platform==='linux'&&!explicitKey?'Authority is held by another process. Inspect the existing service before recovery.':
          error.code==='EADDRINUSE'?'Authority is held or its legacy TCP port is occupied. Inspect the existing service before recovery.':'Device authority mutex could not be acquired.',
        error.code==='EADDRINUSE'?'DEVICE_AUTHORITY_BUSY':'DEVICE_AUTHORITY_UNAVAILABLE')));
      server.listen(endpoint,resolve);
    });
    server.unref();this.server=server;this.faulted=false;
    server.on('error',()=>{this.faulted=true;});
    return this;
  }
  assertHeld(){if((!this.server?.listening&&!(this.lockFile?.fd>=0))||this.faulted)throw new AgentError('Device authority is not active.','DEVICE_AUTHORITY_UNAVAILABLE');}
  async release(){if(this.acquiring)await this.acquiring.catch(()=>{});const server=this.server,handle=this.lockFile;this.server=null;this.lockFile=null;if(handle)await handle.close();if(server)await new Promise(resolve=>server.close(()=>resolve()));}
}
