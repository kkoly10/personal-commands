import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { AgentRuntime } from '../src/runtime.mjs';
import { tempConfig } from './helpers.mjs';

test('semantic git status/diff/commit work locally while push remains denied', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git unavailable');
  const config = await tempConfig();
  const repo = path.join(config.__root, 'repo');
  await fs.mkdir(repo);
  for (const args of [['init'], ['config','user.email','test@example.com'], ['config','user.name','Test User']]) {
    assert.equal(spawnSync('git', args, { cwd: repo }).status, 0);
  }
  await fs.writeFile(path.join(repo, 'a.txt'), 'one\n');
  const runtime = await new AgentRuntime(config).init();
  await runtime.call('git.add', { cwd: repo, paths: ['a.txt'], operationId: 'gitadd-01' });
  await runtime.call('git.commit', { cwd: repo, message: 'initial', operationId: 'gitcommit-01' });
  const status = await runtime.call('git.status', { cwd: repo });
  assert.match(status.output, /##/);
  await assert.rejects(() => runtime.call('git.push', { cwd: repo, operationId: 'gitpush-01' }), /Remote write is disabled/);
});

test('semantic git refuses a repository whose top-level escapes ALLOWED_ROOTS', async (t) => {
  if (spawnSync('git', ['--version']).status !== 0) return t.skip('git unavailable');
  const base = await fs.mkdtemp(path.join((await import('node:os')).tmpdir(), 'komlan-git-boundary-'));
  const repo = path.join(base, 'repo');
  const allowedSubdir = path.join(repo, 'allowed');
  await fs.mkdir(allowedSubdir, { recursive: true });
  assert.equal(spawnSync('git', ['init'], { cwd: repo }).status, 0);
  const config = await tempConfig();
  config.allowedRoots = [await fs.realpath(allowedSubdir)];
  config.__root = allowedSubdir;
  const runtime = await new AgentRuntime(config).init();
  await assert.rejects(() => runtime.call('git.status', { cwd: allowedSubdir }), /outside ALLOWED_ROOTS/);
});
