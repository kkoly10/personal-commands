import path from 'node:path';
import {loadConfig} from '../config.mjs';
import {loadInstalledHostConfig,readPrivateJson} from './bootstrap-config.mjs';
import {createInstalledHost} from './installed-host.mjs';
import {startFleetUpdater} from './fleet-updater.mjs';
import {attachSupervisorHost,supervisorChildContext} from './supervisor-handoff.mjs';
import {runSupervisorBootstrap} from './supervisor-bootstrap.mjs';
import {terminalWorkerExitCode} from '../devices/worker.mjs';

export function installBrowserServiceSignalHandlers(host){
 let stopping,closing;
 const stop=()=>{
  if(stopping)return;
  stopping=(async()=>{
   // An update owns its clean intent/IPC/exit sequence. A simultaneous service
   // stop must not exit between its retirement and durable handoff publication.
   const handoff=supervisorChildContext()?.inFlight;
   if(handoff&&(await handoff)?.decision==='handoff')return {decision:'handoff'};
   const retired=await host.retireOrphanedSupervisor();
   if(retired?.closed!==true)return {closed:false};
   const lateHandoff=supervisorChildContext()?.inFlight;
   if(lateHandoff&&lateHandoff!==handoff&&(await lateHandoff)?.decision==='handoff')return {decision:'handoff'};
   // The supervisor's referenced IPC channel survives ordinary host teardown.
   // Only confirmed clean retirement authorizes the explicit OS process exit.
   process.exit(0);
  })();
  stopping.catch(()=>{process.exitCode=1;});
 };
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,stop);
 return ()=>closing??=(async()=>{
  let closed;
  try{
   closed=await host.close();
   if(closed?.closed!==true)return {closed:false};
   if(stopping&&(await stopping)?.closed!==true)return {closed:false};
  }catch{process.exitCode=1;return {closed:false};}
  for(const signal of ['SIGTERM','SIGINT'])process.off(signal,stop);
  return closed;
 })();
}

// Existing operator-provisioned browser service, with its existing environment,
// profile directory and enrolled device identity. No desktop or shell catalog.
export async function startInstalledBrowserService(){
 if(process.platform!=='linux'||process.arch!=='x64')throw Object.assign(Error(),{code:'BROWSER_WORKER_LINUX_REQUIRED'});
 const file=process.env.PC_BROWSER_CONNECTION_FILE;
 if(typeof file!=='string'||!path.isAbsolute(file))throw Object.assign(Error(),{code:'BROWSER_WORKER_CONNECTION_REQUIRED'});
 const config=await loadConfig({runtimeRole:'browser-only-worker'});config.managedBrowserHeadless=true;config.deviceConnectionStateDir=path.dirname(file);
 config.protectedRoots=[...new Set([...(config.protectedRoots??[]),path.dirname(file)])];
 const bootstrap=await loadInstalledHostConfig(config,{readConnection:()=>readPrivateJson(file,{maxBytes:16384})});
 if(!bootstrap)throw Object.assign(Error(),{code:'FLEET_BROWSER_BOOTSTRAP_REQUIRED'});
 const monitor=await runSupervisorBootstrap({config,bootstrap,kind:'browser'});if(monitor.handled)return monitor;
 const host=await createInstalledHost({config,...bootstrap});attachSupervisorHost(host,{bootstrap});
 const parent=supervisorChildContext();if(parent?.orphaned){await parent.orphanRetirement;throw Object.assign(Error(),{code:'SUPERVISOR_PARENT_UNAVAILABLE'});}
 const closeService=installBrowserServiceSignalHandlers(host);
 try{await startFleetUpdater(host,bootstrap);await host.run();return {handled:true,exitCode:terminalWorkerExitCode(host.controller.worker.terminalReason)};}
 finally{if((await closeService())?.closed!==true)await new Promise(()=>{});}
}
