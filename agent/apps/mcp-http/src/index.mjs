import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import { getRuntime } from '../../../src/factory.mjs';
import { buildMcpServer } from '../../../src/mcp-server.mjs';
import { rejectUnavailableOAuthMetadata } from '../../../src/http-oauth-discovery.mjs';
import { sendAgentHealth } from '../../../src/http-health.mjs';

const runtime = await getRuntime();
const config = runtime.config;
if (!['127.0.0.1', 'localhost', '::1'].includes(config.mcpHost)) {
  console.error('Personal edition refuses to bind MCP HTTP to a non-loopback address. Use Secure MCP Tunnel instead of exposing this port.');
  process.exit(1);
}

if(!config.localMcpToken){console.error('MCP HTTP authentication is required. Run scripts/provision-mcp-auth.mjs and configure LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE.');process.exit(1);}

const handler = createMcpHandler(() => buildMcpServer(runtime));
const nodeHandler = toNodeHandler(handler);
const validateHost = localhostHostValidation();
const validateOrigin = localhostOriginValidation();

const server = http.createServer(async (req, res) => {
  if (!validateHost(req, res) || !validateOrigin(req, res)) return;
  if (rejectUnavailableOAuthMetadata(req,res)) return;
  if (config.localMcpToken && req.headers.authorization !== `Bearer ${config.localMcpToken}`) {
    res.writeHead(401, {'content-type':'application/json'});res.end(JSON.stringify({error:'unauthorized'}));return;
  }
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/health' && req.method==='GET') {
    await sendAgentHealth(runtime,res);return;
  }
  if(pathname!=='/mcp') {res.writeHead(404);res.end();return;}

  try { await nodeHandler(req, res); }
  catch (error) {
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'mcp_error', message: error.message }));
  }
});

server.listen(config.mcpPort, config.mcpHost, () => {
  console.log(`[komlan-agent] MCP HTTP listening on http://${config.mcpHost}:${config.mcpPort}/mcp`);
  console.log(`[komlan-agent] mode=${config.mode}; roots=${config.allowedRoots.join(', ')}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { runtime.close(); server.close(() => process.exit(0)); setTimeout(()=>process.exit(0),2000).unref(); });
}
