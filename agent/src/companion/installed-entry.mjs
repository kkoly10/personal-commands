import fs from 'node:fs/promises';
import path from 'node:path';
import {createInstalledHost} from './installed-host.mjs';
import {startFleetUpdater} from './fleet-updater.mjs';
import {readMeshRecoveryKey,provisionMeshRecoveryKey} from '../devices/mesh-recovery-key.mjs';
import {createMeshRecoveryLoopback} from '../devices/mesh-recovery-loopback.mjs';
import {createMeshRecoveryLifecycle} from '../devices/mesh-recovery-lifecycle.mjs';
import {terminalWorkerExitCode} from '../devices/worker.mjs';
import {attachSupervisorHost,setSupervisorIngressHooks,supervisorChildContext} from './supervisor-handoff.mjs';
import {setTimeout as delay} from 'node:timers/promises';

// Signal shutdown uses the same noninterrupting retirement as monitor loss.
// Stop future claims immediately, but let a poll already issued register and
// deliver its job. A busy close result never counts as completed shutdown.
export function createInstalledCloudShutdown({host,recovery=null,wait=delay}){
 let closing;
 return ()=>{
  if(closing)return closing;
  host.controller.orphaned=true;host.controller.worker.pausePolling();host.fleetUpdater?.requestStop();
  closing=(async()=>{
   if(recovery){
    for(;;){const lease=recovery.pauseForHandoff();if(lease.decision==='quiesced')break;await wait(50);}
    await recovery.close();
   }
   const result=await host.retireOrphanedSupervisor();
   if(result?.closed!==true)throw Object.assign(Error(),{code:'SUPERVISOR_RETIREMENT_UNCONFIRMED'});
   return result;
  })();return closing;
 };
}

// Background Windows and paired foreground startup share exactly one stable
// host. Enrollment/Full selection and protected administrator setup are separate.
export async function runInstalledCloudHost(config,bootstrap){
 const host=await createInstalledHost({config,...bootstrap}),worker=host.controller.worker;
 attachSupervisorHost(host,{bootstrap});
 const assertParent=async()=>{const context=supervisorChildContext();if(context?.orphaned){await context.orphanRetirement;throw Object.assign(Error(),{code:'SUPERVISOR_PARENT_UNAVAILABLE'});}};
 await assertParent();
 const recovery=(config.platform??process.platform)==='win32'?createMeshRecoveryLifecycle({
  readCached:()=>readMeshRecoveryKey({stateDir:bootstrap.stateDir,deviceId:bootstrap.connection.deviceId}),
  provision:()=>provisionMeshRecoveryKey({stateDir:bootstrap.stateDir,connection:bootstrap.connection,session:worker.session}),
  createListener:credential=>createMeshRecoveryLoopback({runtime:host.meshRuntime,deviceId:bootstrap.connection.deviceId,credential,stateDir:bootstrap.stateDir}),
  report:state=>fs.writeFile(path.join(bootstrap.stateDir,'mesh-recovery-status.json'),JSON.stringify(state),{mode:0o600}),
  isStopped:()=>worker.stopped,onTerminal:code=>worker.stop(code)
 }):null;
 setSupervisorIngressHooks(host,{prepare:()=>recovery?.pauseForHandoff()??{decision:'quiesced',resume:()=>{}},close:async()=>{await recovery?.close();}});
 const shutdown=createInstalledCloudShutdown({host,recovery});
 const stop=()=>{void shutdown().catch(()=>{});};
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,stop);
 try{
  await recovery?.start();await assertParent();await recovery?.announced();await assertParent();await startFleetUpdater(host,bootstrap);await assertParent();
  await host.run();return {exitCode:terminalWorkerExitCode(worker.terminalReason),status:host.status()};
 }finally{
  for(const signal of ['SIGTERM','SIGINT'])process.off(signal,stop);
  await shutdown();
 }
}
