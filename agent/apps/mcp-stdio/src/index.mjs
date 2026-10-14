import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { getRuntime } from '../../../src/factory.mjs';
import { buildMcpServer } from '../../../src/mcp-server.mjs';

const runtime = await getRuntime();
serveStdio(() => buildMcpServer(runtime));
