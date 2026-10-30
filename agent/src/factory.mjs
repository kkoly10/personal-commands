import {loadDotEnv} from './env.mjs';
import {loadConfig} from './config.mjs';
import {AgentRuntime} from './runtime.mjs';
import {ClientRegistry} from './client-registry.mjs';
import {startRuntimeCloudWorker} from './devices/runtime-worker.mjs';
import {attachBrowserMedia,relayHumanConnector} from './browser/media-client.mjs';
let singleton;
export async function getRuntime(){
 if(!singleton)singleton=(async()=>{
  loadDotEnv();const config=await loadConfig();
  const {loadInstalledHostConfig}=await import('./companion/bootstrap-config.mjs');
  const bootstrap=await loadInstalledHostConfig(config);
  if(bootstrap){
   const {createInstalledHost}=await import('./companion/installed-host.mjs'),{startFleetUpdater}=await import('./companion/fleet-updater.mjs');
   const host=await createInstalledHost({config,...bootstrap});
   const {attachSupervisorHost,supervisorChildContext}=await import('./companion/supervisor-handoff.mjs');attachSupervisorHost(host,{bootstrap});
   if(supervisorChildContext()?.orphaned){await supervisorChildContext().orphanRetirement;throw Object.assign(Error(),{code:'SUPERVISOR_PARENT_UNAVAILABLE'});}
   try{host.fleetUpdater=await startFleetUpdater(host,bootstrap);host.workerCompletion=host.run();host.workerCompletion.catch(()=>{});return host.runtimeFacade;}
   catch(error){await host.close().catch(()=>{});throw error;}
  }
  const clients=config.localMcpToken?new ClientRegistry(config).init():null,proofs=new WeakMap();const runtime=await new AgentRuntime(config,{authenticateClient:clients?token=>proofs.has(token)?clients.restoreSavedOwner(proofs.get(token)):clients.authenticate(token):null}).init();runtime.clientRegistry=clients;if(clients)attachBrowserMedia(runtime,{connectHuman:relayHumanConnector(runtime,clients,proofs)});void startRuntimeCloudWorker(runtime);return runtime;
 })().catch(error=>{singleton=undefined;throw error;});
 return singleton;
}
