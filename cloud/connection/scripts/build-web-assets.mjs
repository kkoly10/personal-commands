import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

// Immutable module groups let an online entry use the current complete client
// even while an older worker waits for its existing app windows to close.
const check = process.argv.includes('--check'), normalize = value => value.replaceAll('\r\n', '\n');
const indexFile = new URL('../public/app/index.html', import.meta.url), indexSource = normalize(await fs.readFile(indexFile, 'utf8'));
const template = indexSource.replace(/\/app\/releases\/[a-f0-9]{20}\/(app\.mjs|styles\.css)/g, '/app/$1');
const tags = name => [...template.matchAll(new RegExp('<' + name + '\\b(?:[^>"\']|"[^"]*"|\'[^\']*\')*>', 'gi'))].map(match => {
  const attributes = new Map(); let duplicate = false;
  for (const [, name, double, single] of match[0].matchAll(/\s([a-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) { const key = name.toLowerCase(); if (attributes.has(key)) duplicate = true; attributes.set(key, double ?? single); }
  return duplicate ? null : attributes;
});
if (tags('script').filter(tag => tag?.get('type') === 'module' && tag.get('src') === '/app/app.mjs').length !== 1) throw Error('Expected one app module entry in the workspace HTML.');
if (tags('link').filter(tag => tag?.get('rel') === 'stylesheet' && tag.get('href') === '/app/styles.css').length !== 1) throw Error('Expected one app stylesheet entry in the workspace HTML.');
const names = ['app.mjs', 'model.mjs', 'flows.mjs', 'styles.css'], contents = new Map();
const releaseHash = createHash('sha256').update(template);
for (const name of names) { const content = normalize(await fs.readFile(new URL('../public/app/' + name, import.meta.url), 'utf8')); contents.set(name, content); releaseHash.update(name).update('\0').update(content); }
const release = releaseHash.digest('hex').slice(0, 20), directory = new URL('../public/app/releases/' + release + '/', import.meta.url);
if (!check) await fs.mkdir(directory, {recursive: true});
for (const [name, content] of contents) {
  const file = new URL(name, directory); let existing;
  try { existing = normalize(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (existing !== undefined && existing !== content) throw Error('Immutable app release content differs: ' + name);
  if (existing === undefined) { if (check) throw Error('App release assets missing. Run npm run build.'); await fs.writeFile(file, content, {flag: 'wx'}); }
}
const index = template.replace('/app/app.mjs', '/app/releases/' + release + '/app.mjs').replace('/app/styles.css', '/app/releases/' + release + '/styles.css');
if (check && index !== indexSource) throw Error('App entry has stale module URLs. Run npm run build.');
if (!check && index !== indexSource) await fs.writeFile(indexFile, index);
// Content-version the complete generic shell, including worker logic. No
// forced worker activation, private-data cache or deferred command is added.
const worker = new URL('../public/app/sw.js', import.meta.url);
const source = normalize(await fs.readFile(worker, 'utf8')), versionedSource = source.replace(/^const RELEASE = .*;$/m, `const RELEASE = '${release}';`);
const assets = vm.runInNewContext(versionedSource + '\nASSETS', {self: {addEventListener() {}}});
const hash = createHash('sha256').update(versionedSource.replace(/^const CACHE = .*;$/m, 'const CACHE = COHORT;'));
for (const pathname of [...assets].sort()) {
  const local = pathname === '/app/' ? 'app/index.html' : pathname.slice(1);
  const bytes = await fs.readFile(new URL('../public/' + local, import.meta.url));
  const content = /\.(html|css|svg|mjs|js|webmanifest)$/.test(local) ? bytes.toString('utf8').replaceAll('\r\n', '\n') : bytes;
  hash.update(pathname).update('\0').update(content);
}
const cohort = 'pc-workspace-shell-' + hash.digest('hex').slice(0, 20);
const updated = versionedSource.replace(/^const CACHE = .*;$/m, `const CACHE = '${cohort}';`);
if (check) {
  if (source !== updated) throw Error('App assets changed. Run npm run build to version the offline shell.');
} else if (updated !== source) await fs.writeFile(worker, updated);
process.stdout.write(JSON.stringify({cohort, release, assetCount: assets.length, checked: check}) + '\n');
