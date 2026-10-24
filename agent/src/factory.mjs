import {loadDotEnv} from './env.mjs';
import {loadConfig} from './config.mjs';
import {AgentRuntime} from './runtime.mjs';
import {ClientRegistry} from './client-registry.mjs';
import {startRuntimeCloudWorker} from './devices/runtime-worker.mjs';
import {attachBrowserMedia,relayHumanConnector} from './browser/media-client.mjs';
let singleton;
export async function getRuntime(){
 if(!singleton)singleton=(async()=>{loadDotEnv();const config=await loadConfig();const clients=config.localMcpToken?new ClientRegistry(config).init():null,proofs=new WeakMap();const runtime=await new AgentRuntime(config,{authenticateClient:clients?token=>proofs.has(token)?clients.restoreSavedOwner(proofs.get(token)):clients.authenticate(token):null}).init();runtime.clientRegistry=clients;if(clients)attachBrowserMedia(runtime,{connectHuman:relayHumanConnector(runtime,clients,proofs)});void startRuntimeCloudWorker(runtime);return runtime;})().catch(error=>{singleton=undefined;throw error;});
 return singleton;
}
