import {loadDotEnv} from './env.mjs';
import {loadConfig} from './config.mjs';
import {AgentRuntime} from './runtime.mjs';
import {ClientRegistry} from './client-registry.mjs';
import {startRuntimeCloudWorker} from './devices/runtime-worker.mjs';
let singleton;
export async function getRuntime(){
 if(!singleton)singleton=(async()=>{loadDotEnv();const config=await loadConfig();const clients=config.localMcpToken?new ClientRegistry(config).init():null;const runtime=await new AgentRuntime(config,{authenticateClient:clients?token=>clients.authenticate(token):null}).init();runtime.clientRegistry=clients;void startRuntimeCloudWorker(runtime);return runtime;})().catch(error=>{singleton=undefined;throw error;});
 return singleton;
}
