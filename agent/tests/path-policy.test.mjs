import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { assertAllowedPath } from '../src/path-policy.mjs';
import { tempConfig } from './helpers.mjs';

test('allowed path stays in configured root', async () => {
  const config = await tempConfig();
  const p = path.join(config.__root, 'a.txt');
  assert.equal(await assertAllowedPath(p, config), p);
});

test('parent traversal is rejected', async () => {
  const config = await tempConfig();
  const outside = path.join(config.__root, '..', 'outside.txt');
  await assert.rejects(() => assertAllowedPath(outside, config), /outside ALLOWED_ROOTS/);
});

test('symlink escape is rejected', async (t) => {
  if (process.platform === 'win32') return t.skip('symlink permissions vary on Windows');
  const config = await tempConfig();
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'komlan-outside-'));
  const link = path.join(config.__root, 'escape');
  await fs.symlink(outside, link, 'dir');
  await assert.rejects(() => assertAllowedPath(link, config, { mustExist: true }), /Symlink escapes/);
});
