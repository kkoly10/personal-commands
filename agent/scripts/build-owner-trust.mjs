import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.platform !== 'darwin') {
  console.log('Owner trust helper requires macOS.');
  process.exit(0);
}
const source = path.join(root, 'native/OwnerTrust.swift');
const output = path.join(root, 'bin/komlan-owner-trust');
const temporary = output + '.build-' + process.pid;
await fs.mkdir(path.dirname(output), {recursive: true});
try {
  execFileSync('/usr/bin/xcrun', ['swiftc', '-parse-as-library', '-O', source, '-o', temporary], { stdio: 'inherit', timeout: 120000 });
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', temporary], { stdio: 'inherit', timeout: 15000 });
  await fs.rename(temporary, output);
  const sha = async p => crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
  const manifest = {sourceSha256: await sha(source), binarySha256: await sha(output), version: 1};
  await fs.writeFile(path.join(root, 'bin/owner-trust-build.json'), JSON.stringify(manifest), {mode: 0o600});
  console.log('Built device-local owner trust helper; no owner trust state was changed.');
} finally {
  await fs.rm(temporary, {force:true}).catch(()=>{});
}
