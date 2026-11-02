import http from 'node:http';
import { localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import { getRuntime } from '../../../src/factory.mjs';
import {createClientHttpHandler} from '../../../src/client-http.mjs';
import { rejectUnavailableOAuthMetadata } from '../../../src/http-oauth-discovery.mjs';
import {createHttpShutdown,httpShutdownTimeoutMs} from './shutdown.mjs';
import {loadDotEnv} from '../../../src/env.mjs';
import {loadConfig} from '../../../src/config.mjs';
import {loadInstalledHostConfig} from '../../../src/companion/bootstrap-config.mjs';
import {createHttpIngressGate} from './ingress.mjs';
import {setSupervisorIngressHooks} from '../../../src/companion/supervisor-handoff.mjs';

loadDotEnv();const startupConfig=await loadConfig(),bootstrap=await loadInstalledHostConfig(startupConfig);
const monitor=bootstrap?await (await import('../../../src/companion/supervisor-bootstrap.mjs')).runSupervisorBootstrap({config:startupConfig,bootstrap,kind:'http'}):{handled:false};
if(monitor.handled)process.exitCode=monitor.exitCode;
else{

const runtime = await getRuntime();
const config = runtime.config;
if (!['127.0.0.1', 'localhost', '::1'].includes(config.mcpHost)) {
  console.error('Personal edition refuses to bind MCP HTTP to a non-loopback address. Use Secure MCP Tunnel instead of exposing this port.');
  process.exit(1);
}

if(!config.localMcpToken){console.error('MCP HTTP authentication is required. Run scripts/provision-mcp-auth.mjs and configure LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE.');process.exit(1);}

const clientHandler=createClientHttpHandler(runtime);
const validateHost = localhostHostValidation();
const validateOrigin = localhostOriginValidation();

const ingress=createHttpIngressGate();
const server = http.createServer(async (req, res) => {
  if(!ingress.enter(req,res))return;
  if (!validateHost(req, res) || !validateOrigin(req, res)) return;
  if (rejectUnavailableOAuthMetadata(req,res)) return;
  try{await clientHandler(req,res);}catch{if(!res.headersSent)res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'mcp_error'}));}
});

if(runtime.installedHost)setSupervisorIngressHooks(runtime.installedHost,{prepare:()=>ingress.prepare(),close:async()=>{await clientHandler.close?.();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}});
server.listen(config.mcpPort, config.mcpHost, () => {
  console.log(`[komlan-agent] MCP HTTP listening on http://${config.mcpHost}:${config.mcpPort}/mcp`);
  console.log(`[komlan-agent] mode=${config.mode}; roots=${config.allowedRoots.join(', ')}`);
});

const shutdown=createHttpShutdown({runtime,server,timeoutMs:httpShutdownTimeoutMs(config)});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
}
