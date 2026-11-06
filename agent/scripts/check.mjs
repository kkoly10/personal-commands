import fs from 'node:fs/promises';
import {assertNativeBuild} from '../src/native-build-state.mjs';
import {assertPtyBuild} from '../src/pty-build-state.mjs';
import {verifyDialogBuild} from '../src/tools/system-dialogs.mjs';
import {verifyOcrBuild} from '../src/documents/ocr-build.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
for (const [name, version] of Object.entries(packageJson.dependencies ?? {})) {
  if (/latest|\*|workspace|github|file:/i.test(version)) throw new Error(`Dependency must be exactly pinned for personal privileged software: ${name}=${version}`);
}

const files = [];
async function walk(dir) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full);
    else if (entry.isFile() && full.endsWith('.mjs')) files.push(full);
  }
}
await walk(root);
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Syntax check failed: ${file}\n${result.stderr}`);
}

const envExample = await fs.readFile(path.join(root, '.env.example'), 'utf8');
if (!/^ACCESS_SCOPE=(home|custom|full_disk)$/m.test(envExample)) throw new Error('.env.example must explicitly set ACCESS_SCOPE.');
if (!/^ALLOWED_ROOTS=/m.test(envExample)) throw new Error('.env.example must document optional ALLOWED_ROOTS.');
if (!/^ALLOW_CATASTROPHIC=false$/m.test(envExample)) throw new Error('.env.example must keep catastrophic commands disabled by default.');

if(process.platform==='darwin')await assertNativeBuild(root);
if(process.platform==='darwin')await assertPtyBuild(root);
if(process.platform==='darwin')await verifyDialogBuild(root);
if(process.platform==='darwin')await verifyOcrBuild(root);
console.log(`check ok: ${files.length} JavaScript modules; dependencies exactly pinned`);
