import {setTimeout as delay} from 'node:timers/promises';

const terminal=new Set(['DEVICE_AUTHENTICATION_REQUIRED','DEVICE_UNKNOWN_OR_REVOKED','DEVICE_SESSION_SUPERSEDED']);

// Announce may fail while the cloud database is unavailable. Retain the
// already-authenticated local recovery listener and retry the normal worker
// connection; a transient announce failure must not exit the whole process.
export async function runAnnouncedWorker({worker,announce,afterAnnounce=async()=>{},pause=delay}={}){
 let failures=0;
 while(!worker.stopped){
  try{
   await announce();worker.announced=true;failures=0;
   await afterAnnounce();
   await worker.run();return;
  }catch(error){
   if(terminal.has(error.code)){worker.stop(error.code);return;}
   failures++;
   await worker.status('reconnecting',{reasonCode:error.code??'DEVICE_ANNOUNCE_UNAVAILABLE'}).catch(()=>{});
   if(worker.stopped)return;
   await pause(Math.min(30000,500*2**Math.min(failures,6)));
  }
 }
}
