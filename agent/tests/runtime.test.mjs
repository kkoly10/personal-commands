import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AgentRuntime } from '../src/runtime.mjs';
import { tempConfig } from './helpers.mjs';

test('filesystem write/read/edit/search work end-to-end', async () => {
  const config = await tempConfig();
  const runtime = await new AgentRuntime(config).init();
  const file = path.join(config.__root, 'src', 'hello.txt');
  await runtime.call('filesystem.write', { path: file, content: 'alpha\nbeta\nalpha', operationId: 'write-0001' });
  const read = await runtime.call('filesystem.read', { path: file });
  assert.match(read.content, /beta/);
  await runtime.call('filesystem.replace_exact', { path: file, oldText: 'beta', newText: 'gamma', expectedOccurrences: 1, operationId: 'edit-0001' });
  const found = await runtime.call('filesystem.search', { path: config.__root, pattern: 'gamma', mode: 'content' });
  assert.equal(found.resultCount, 1);
});

test('idempotent replay does not execute a write twice', async () => {
  const config = await tempConfig();
  const runtime = await new AgentRuntime(config).init();
  const file = path.join(config.__root, 'idempotent.txt');
  const args = { path: file, content: 'first', overwrite: true, operationId: 'write-0002' };
  await runtime.call('filesystem.write', args);
  await fs.writeFile(file, 'manually changed');
  const replay = await runtime.call('filesystem.write', args);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(await fs.readFile(file, 'utf8'), 'manually changed');
});

test('process exec runs allowed executable and blocks non-allowlisted executable', async () => {
  const config = await tempConfig();
  const runtime = await new AgentRuntime(config).init();
  const result = await runtime.call('process.exec', { executable: 'node', args: ['-e', 'console.log("ok")'], cwd: config.__root, operationId: 'proc-0001' });
  assert.match(result.rendered, /ok/);
  await assert.rejects(() => runtime.call('process.exec', { executable: 'python3', args: ['-c', 'print(1)'], cwd: config.__root }), /not in ALLOWED_EXECUTABLES/);
});

test('kill switch stops runtime writes', async () => {
  const config = await tempConfig();
  const runtime = await new AgentRuntime(config).init();
  await fs.writeFile(config.killSwitchFile, 'stop');
  await assert.rejects(() => runtime.call('filesystem.write', { path: path.join(config.__root, 'blocked.txt'), content: 'x' }), /Kill switch active/);
  const info = await runtime.call('system.health', {});
  assert.equal(info.killSwitchActive, true);
});

test('registry carries MCP risk annotations', async () => {
  const config = await tempConfig();
  const runtime = await new AgentRuntime(config).init();
  const tools = new Map(runtime.listTools().map((t) => [t.name, t]));
  assert.equal(tools.get('filesystem.read').annotations.readOnlyHint, true);
  assert.equal(tools.get('filesystem.move').annotations.destructiveHint, true);
  assert.equal(tools.get('git.push').annotations.openWorldHint, true);
  assert.ok(tools.size >= 35);
});
