import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { authorize, classifyCommand } from '../src/policy.mjs';
import { tempConfig } from './helpers.mjs';

test('command classifier catches catastrophic, privileged, network and remote write patterns', () => {
  assert.equal(classifyCommand('rm -rf /').level, 'catastrophic');
  assert.equal(classifyCommand('sudo launchctl list').level, 'privileged');
  assert.equal(classifyCommand('curl https://example.com').level, 'network');
  assert.equal(classifyCommand('git push origin main').level, 'external');
  assert.equal(classifyCommand('npm test').level, 'normal');
});

test('developer mode denies raw host shell', async () => {
  const config = await tempConfig({ enableHostShell: true });
  await assert.rejects(() => authorize(config, { sideEffect: true, capability: 'shell', annotations: {} }, { command: 'echo hi' }), /AGENT_MODE=full/);
});

test('full shell still blocks network commands and catastrophic commands by default', async () => {
  const config = await tempConfig({ mode: 'full', enableHostShell: true });
  await assert.rejects(() => authorize(config, { sideEffect: true, capability: 'shell' }, { command: 'curl https://example.com' }), /network-capable/);
  await assert.rejects(() => authorize(config, { sideEffect: true, capability: 'shell' }, { command: 'rm -rf /' }), {code:'CATASTROPHIC_DISABLED'});
});

test('developer UI requires expected app and rejects dangerous semantic labels', async () => {
  const config = await tempConfig({ enableUiAutomation: true });
  const meta = { sideEffect: true, capability: 'ui' };
  await assert.rejects(() => authorize(config, meta, { name: 'Save' }), /expectedApp/);
  await assert.rejects(() => authorize(config, meta, { expectedApp: 'Safari', name: 'Send' }), /requires AGENT_MODE=full/);
  await authorize(config, meta, { expectedApp: 'Visual Studio Code', name: 'Save' });
});

test('kill switch blocks reads and writes except narrow health', async () => {
  const config = await tempConfig();
  await fs.writeFile(config.killSwitchFile, 'stop');
  await assert.rejects(() => authorize(config, { sideEffect: true, capability: 'filesystem' }, {}), /Kill switch active/);
  await assert.rejects(authorize(config,{sideEffect:false,capability:'filesystem'},{}),e=>e.code==='KILL_SWITCH_ACTIVE');
  await authorize(config,{sideEffect:false,capability:'system',toolName:'system.health'},{});
});

test('Private Human blocks reads and writes until the marker is removed locally', async () => {
  const config = await tempConfig();
  const marker = path.join(config.stateDir, 'PRIVATE_HUMAN');
  await fs.writeFile(marker, 'private');
  for (const sideEffect of [false, true]) {
    await assert.rejects(() => authorize(config, {sideEffect, capability:'filesystem'}, {}), {code:'PRIVATE_HUMAN_ACTIVE'});
  }
  await fs.unlink(marker);
  await authorize(config, {sideEffect:false,capability:'filesystem'}, {});
});
