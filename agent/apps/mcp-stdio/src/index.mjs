import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { getRuntime } from '../../../src/factory.mjs';
import { buildMcpServer } from '../../../src/mcp-server.mjs';
import {loadDotEnv} from '../../../src/env.mjs';
import {loadConfig} from '../../../src/config.mjs';
import {loadInstalledHostConfig} from '../../../src/companion/bootstrap-config.mjs';

loadDotEnv();const config=await loadConfig(),bootstrap=await loadInstalledHostConfig(config);
const monitor=bootstrap?await (await import('../../../src/companion/supervisor-bootstrap.mjs')).runSupervisorBootstrap({config,bootstrap,kind:'stdio'}):{handled:false};
if(monitor.handled)process.exitCode=monitor.exitCode;
else{
const runtime = await getRuntime();
serveStdio(() => buildMcpServer(runtime));
if(runtime.installedHost){
 let closing=false;const close=async()=>{if(closing)return;closing=true;for(;;){const result=await runtime.close();if(result?.closed!==false)break;await new Promise(resolve=>setTimeout(resolve,1000));}};
 process.stdin.once('end',()=>{void close();});
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{void close();});
}
}
