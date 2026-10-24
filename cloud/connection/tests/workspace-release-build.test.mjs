import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
const execute=promisify(execFile),sha=value=>createHash('sha256').update(value).digest('hex');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-web-release-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,'scripts'));await fs.mkdir(path.join(root,'public'));
 await fs.cp(new URL('../public/app/',import.meta.url),path.join(root,'public/app'),{recursive:true});await fs.copyFile(new URL('../scripts/build-web-assets.mjs',import.meta.url),path.join(root,'scripts/build-web-assets.mjs'));
 const run=async(...args)=>JSON.parse((await execute(process.execPath,[path.join(root,'scripts/build-web-assets.mjs'),...args],{cwd:root,timeout:20000})).stdout);return {root,run};
}
test('release checks are deterministic, tolerate CRLF and refuse to overwrite contradictory immutable content',async t=>{
 const f=await fixture(t),before=await f.run('--check');assert.equal((await f.run('--check')).release,before.release);
 for(const name of ['app.mjs','model.mjs','flows.mjs','styles.css','index.html','sw.js']){const file=path.join(f.root,'public/app',name),value=(await fs.readFile(file,'utf8')).replaceAll('\r\n','\n');await fs.writeFile(file,value.replaceAll('\n','\r\n'));}
 assert.equal((await f.run('--check')).release,before.release);
 const immutable=path.join(f.root,'public/app/releases',before.release,'app.mjs'),bytes=await fs.readFile(immutable);await fs.appendFile(immutable,'\n/* contradictory fixture content */\n');const tampered=sha(await fs.readFile(immutable));assert.notEqual(tampered,sha(bytes));
 await assert.rejects(f.run(),error=>error.stderr.includes('Immutable app release content differs'));assert.equal(sha(await fs.readFile(immutable)),tampered);
});
test('a new app build publishes a new complete module group and retains the previous immutable group',async t=>{
 const f=await fixture(t),before=await f.run('--check'),old=path.join(f.root,'public/app/releases',before.release,'app.mjs'),hash=sha(await fs.readFile(old));
 await fs.appendFile(path.join(f.root,'public/app/app.mjs'),'\n/* owned release change */\n');const after=await f.run();assert.notEqual(after.release,before.release);assert.equal(sha(await fs.readFile(old)),hash);assert.equal((await f.run('--check')).release,after.release);
 for(const name of ['app.mjs','model.mjs','flows.mjs','styles.css'])assert.equal((await fs.readFile(path.join(f.root,'public/app/releases',after.release,name),'utf8')).replaceAll('\r\n','\n'),(await fs.readFile(path.join(f.root,'public/app',name),'utf8')).replaceAll('\r\n','\n'));
});
test('release assembly requires its actual module entry while allowing harmless attribute ordering',async t=>{
 const f=await fixture(t),index=path.join(f.root,'public/app/index.html');let html=await fs.readFile(index,'utf8');
 html=html.replace(/<script type="module" src="([^"]+)"><\/script>/,'<script src="$1" type="module"></script>');await fs.writeFile(index,html);await f.run();await f.run('--check');
 html=await fs.readFile(index,'utf8');await fs.writeFile(index,html.replace(/<script\b[^>]*><\/script>/,''));await assert.rejects(f.run(),e=>e.stderr.includes('Expected one app module entry'));assert.equal((await fs.readFile(index,'utf8')).includes('<script'),false);
 for(const substitute of ["<script data-type=\"module\" src=\"/app/app.mjs\"></script>","<script type=\"module\" data-src=\"/app/app.mjs\"></script>","<script data-memo=' type=\"module\" src=\"/app/app.mjs\"'></script>","<script type=\"classic\" type=\"module\" src=\"/app/app.mjs\"></script>"]){await fs.writeFile(index,html.replace(/<script\b[^>]*><\/script>/,substitute));await assert.rejects(f.run(),e=>e.stderr.includes('Expected one app module entry'));}
});
