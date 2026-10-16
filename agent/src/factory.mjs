import {loadDotEnv} from './env.mjs';
import {loadConfig} from './config.mjs';
import {AgentRuntime} from './runtime.mjs';
let singleton;
export async function getRuntime(){
 if(!singleton)singleton=(async()=>{loadDotEnv();return new AgentRuntime(await loadConfig()).init();})().catch(error=>{singleton=undefined;throw error;});
 return singleton;
}
