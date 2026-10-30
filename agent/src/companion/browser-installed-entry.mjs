import path from 'node:path';
import {loadConfig} from '../config.mjs';
import {loadInstalledHostConfig,readPrivateJson} from './bootstrap-config.mjs';
import {createInstalledHost} from './installed-host.mjs';
import {startFleetUpdater} from './fleet-updater.mjs';
import {attachSupervisorHost,supervisorChildContext} from './supervisor-handoff.mjs';
import {runSupervisorBootstrap} from './supervisor-bootstrap.mjs';
import {terminalWorkerExitCode} from '../devices/worker.mjs';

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
 const stop=()=>{void host.retireOrphanedSupervisor().catch(()=>{process.exitCode=1;});};
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,stop);
 try{await startFleetUpdater(host,bootstrap);await host.run();return {handled:true,exitCode:terminalWorkerExitCode(host.controller.worker.terminalReason)};}
 finally{for(const signal of ['SIGTERM','SIGINT'])process.off(signal,stop);await host.close();}
}
