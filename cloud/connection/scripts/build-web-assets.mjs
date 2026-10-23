import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

// Content-version the complete generic shell, including worker logic. Running
// this twice has no effect. An update waits for old app windows to close.
const worker = new URL('../public/app/sw.js', import.meta.url);
const source = await fs.readFile(worker, 'utf8');
const assets = vm.runInNewContext(source + '\nASSETS', {self: {addEventListener() {}}});
const hash = createHash('sha256').update(source.replace(/^const CACHE = .*;$/m, 'const CACHE = COHORT;'));
for (const pathname of [...assets].sort()) {
  const local = pathname === '/app/' ? 'app/index.html' : pathname.slice(1);
  hash.update(pathname).update('\0').update(await fs.readFile(new URL('../public/' + local, import.meta.url)));
}
const cohort = 'pc-workspace-shell-' + hash.digest('hex').slice(0, 20);
const updated = source.replace(/^const CACHE = .*;$/m, `const CACHE = '${cohort}';`);
if (process.argv.includes('--check')) {
  if (source !== updated) throw Error('App assets changed. Run npm run build to version the offline shell.');
} else if (updated !== source) await fs.writeFile(worker, updated);
process.stdout.write(JSON.stringify({cohort, assetCount: assets.length, checked: process.argv.includes('--check')}) + '\n');
