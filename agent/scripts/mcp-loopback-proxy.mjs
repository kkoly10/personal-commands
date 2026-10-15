import readline from 'node:readline';
import os from 'node:os';
import { keychainToken } from '../src/mcp-auth.mjs';

const endpoint = process.env.PERSONAL_COMMANDS_MCP_URL ?? 'http://127.0.0.1:8790/mcp';
const token = keychainToken('komlan-computer-agent-mcp', os.userInfo().username);

function emit(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function errorResponse(id, code, message) {
  return { jsonrpc: '2.0', ...(id !== undefined ? { id } : {}), error: { code, message } };
}

async function forward(raw) {
  let request;
  try {
    request = JSON.parse(raw);
  } catch {
    emit(errorResponse(undefined, -32700, 'Invalid JSON received by loopback MCP proxy.'));
    return;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream'
      },
      body: raw,
      signal: AbortSignal.timeout(180_000)
    });

    const body = await response.text();
    if (!response.ok) {
      emit(errorResponse(request?.id, -32000, `Loopback MCP HTTP ${response.status}`));
      return;
    }
    if (!body.trim()) return;

    const payloads = [];
    if ((response.headers.get('content-type') ?? '').includes('text/event-stream') || /^data:/m.test(body)) {
      for (const line of body.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        payloads.push(data);
      }
    } else {
      payloads.push(body.trim());
    }

    for (const payload of payloads) {
      try { emit(JSON.parse(payload)); }
      catch { emit(errorResponse(request?.id, -32603, 'Loopback MCP returned invalid JSON.')); }
    }
  } catch (error) {
    emit(errorResponse(request?.id, -32001, error?.name === 'TimeoutError' ? 'Loopback MCP request timed out.' : 'Loopback MCP transport failed.'));
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const pending = new Set();

rl.on('line', (line) => {
  if (!line.trim()) return;
  const p = forward(line).finally(() => pending.delete(p));
  pending.add(p);
});

rl.on('close', async () => {
  await Promise.allSettled([...pending]);
});
