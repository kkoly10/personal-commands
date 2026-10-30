import http from 'node:http';
import { localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import { getRuntime } from '../../../src/factory.mjs';
import {createClientHttpHandler} from '../../../src/client-http.mjs';
import { rejectUnavailableOAuthMetadata } from '../../../src/http-oauth-discovery.mjs';
import {createHttpShutdown,httpShutdownTimeoutMs} from './shutdown.mjs';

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

const server = http.createServer(async (req, res) => {
  if (!validateHost(req, res) || !validateOrigin(req, res)) return;
  if (rejectUnavailableOAuthMetadata(req,res)) return;
  try{await clientHandler(req,res);}catch{if(!res.headersSent)res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'mcp_error'}));}
});

server.listen(config.mcpPort, config.mcpHost, () => {
  console.log(`[komlan-agent] MCP HTTP listening on http://${config.mcpHost}:${config.mcpPort}/mcp`);
  console.log(`[komlan-agent] mode=${config.mode}; roots=${config.allowedRoots.join(', ')}`);
});

const shutdown=createHttpShutdown({runtime,server,timeoutMs:httpShutdownTimeoutMs(config)});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
