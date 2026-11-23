import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

// The installed launcher owns this per-process, empty marker and its cleanup.
// It carries no configuration and identifies no process or authority to signal.
export function watchWindowsDeviceDrain(stateDir,onRequest){
 const request=process.env.PC_DEVICE_DRAIN_REQUEST;
 const valid=typeof request==='string'&&path.isAbsolute(request)&&path.resolve(request)===request&&
  /^\.worker-drain-[a-f0-9]{32}$/.test(path.basename(request))&&path.relative(stateDir,path.dirname(request))==='';
 let pending=null,handled=false,closed=false;
 const check=()=>{
  if(handled||closed||!valid)return Promise.resolve(handled);
  pending??=fs.lstat(request).catch(()=>null).then(marker=>{
   if(closed||!marker?.isFile()||marker.isSymbolicLink()||marker.size!==0)return false;
   // Direct legacy startup can observe the marker before its own handler exists.
   // In that case keep the request pending until the handler is ready.
   handled=onRequest()!==false;
   return true;
  }).finally(()=>{pending=null;});
  return pending;
 };
 const timer=valid?setInterval(()=>{void check().catch(()=>{});},200):null;
 timer?.unref();
 return {check,requestBasename:valid?path.basename(request):null,close:()=>{closed=true;clearInterval(timer);}};
}

// Legacy Windows has no full supervisor to own shutdown. Keep the worker's
// result transport and AgentRuntime alive until the actual drain completes.
export async function runLegacyWindowsDevice({stateDir,worker,agent,recovery,run}){
 let retiring=false;
 const drain=watchWindowsDeviceDrain(stateDir,()=>{retiring=true;worker.stop();});
 try{
  await drain.check();
  if(!retiring)await run();
 }finally{
  drain.close();
  if(retiring){
   // The direct cloud listener denies new effects once the worker is stopped.
   // Wait for an idle lease before closing its existing receipt transport.
   while(recovery&&recovery.pauseForHandoff().decision!=='quiesced')await delay(250);
   await recovery?.close();
   for(;;){
    try{
     const quiescence=await agent.tryQuiesceForShutdown();
     if(quiescence.decision==='quiesced'&&(await agent.retireForShutdown(quiescence.permit)).decision==='retired')break;
    }catch{
     // A failed retirement proof cannot justify exiting or force-closing work.
    }
    await delay(1000);
   }
  }else{
   await recovery?.close();
   await agent.close();
  }
 }
}
