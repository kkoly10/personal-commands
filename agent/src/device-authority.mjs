import net from 'node:net';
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
