import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler, localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node';
import { getRuntime } from '../../../src/factory.mjs';
import { buildMcpServer } from '../../../src/mcp-server.mjs';

const runtime = await getRuntime();
const config = runtime.config;
if (!['127.0.0.1', 'localhost', '::1'].includes(config.mcpHost)) {
  console.error('Personal edition refuses to bind MCP HTTP to a non-loopback address. Use Secure MCP Tunnel instead of exposing this port.');
  process.exit(1);
}

const handler = createMcpHandler(() => buildMcpServer(runtime));
const nodeHandler = toNodeHandler(handler);
const validateHost = localhostHostValidation();
const validateOrigin = localhostOriginValidation();

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith('/mcp')) {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(await runtime.call('system.health', {})));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }

  if (!validateHost(req, res) || !validateOrigin(req, res)) return;
  if (config.localMcpToken) {
    const auth = req.headers.authorization ?? '';
    if (auth !== `Bearer ${config.localMcpToken}`) {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
  }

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
  process.on(signal, () => server.close(() => process.exit(0)));
}
