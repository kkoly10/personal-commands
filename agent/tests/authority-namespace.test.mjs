import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import net from 'node:net';import {createHash,randomUUID} from 'node:crypto';import {spawn} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';import {DeviceAuthority} from '../src/device-authority.mjs';import {directoryAlias} from './helpers.mjs';
const native=['darwin','win32','linux'].includes(process.platform),oldPort=key=>20000+createHash('sha256').update(key).digest().readUInt32BE(0)%40000;
async function fixture(t){const stateDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-kernel-authority-')));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));return stateDir;}
test('unrelated TCP occupancy cannot block an isolated browser/helper authority',{skip:!native},async t=>{
 let stateDir,server;
 for(let i=0;i<50;i++){stateDir=await fixture(t);server=net.createServer(s=>s.destroy());try{await new Promise((r,j)=>{server.once('error',j);server.listen(oldPort(stateDir),'127.0.0.1',r);});break;}catch{server=null;}}
 assert(server,'fixture needs one owned legacy port');t.after(()=>new Promise(r=>server.close(r)));const a=new DeviceAuthority({stateDir});t.after(()=>a.release());await a.acquire();a.assertHeld();
});
test('two Linux helper states in one legacy TCP bucket retain independent authorities',{skip:process.platform!=='linux'},async t=>{
 const root=await fixture(t),ports=new Map();let pair;
 for(let i=0;i<2000;i++){
  const state=path.join(root,'state-'+i),port=oldPort(state),prior=ports.get(port);
  if(prior){pair=[prior,state];break;}ports.set(port,state);
 }
 assert(pair,'fixture requires two distinct states in one legacy TCP bucket');
 await Promise.all(pair.map(state=>fs.mkdir(state)));
 const authorities=pair.map(stateDir=>new DeviceAuthority({stateDir}));
 t.after(async()=>{for(const authority of authorities)await authority.release();});
 for(const authority of authorities){await authority.acquire();authority.assertHeld();}
});
test('a stale regular lock artifact is never mistaken for a held lock or removed',{skip:process.platform!=='darwin'},async t=>{
 const stateDir=await fixture(t),file=path.join(stateDir,'.personal-commands-authority.lock');await fs.writeFile(file,'owned preserved artifact');
 const a=new DeviceAuthority({stateDir}),b=new DeviceAuthority({stateDir});t.after(async()=>{await a.release();await b.release();});await a.acquire();await assert.rejects(b.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});await a.release();await b.acquire();b.assertHeld();assert.equal(await fs.readFile(file,'utf8'),'owned preserved artifact');
});
test('canonical state aliases share exactly one kernel authority',{skip:!native},async t=>{
 const root=await fixture(t),real=path.join(root,'state'),alias=path.join(root,'alias');await fs.mkdir(real);await directoryAlias(real,alias);const a=new DeviceAuthority({stateDir:real}),b=new DeviceAuthority({stateDir:alias});t.after(async()=>{await a.release();await b.release();});await a.acquire();await assert.rejects(b.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
});
test('abrupt owner-process death releases isolated authority without deleting stale state',{skip:!native,timeout:15000},async t=>{
 const stateDir=await fixture(t),url=new URL('../src/device-authority.mjs',import.meta.url).href;
 const code=`import {DeviceAuthority} from ${JSON.stringify(url)};const a=await new DeviceAuthority({stateDir:${JSON.stringify(stateDir)}}).acquire();process.stdout.write('held');setInterval(()=>{},1000);`;
 const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});let err='';child.stderr.on('data',b=>err+=b);t.after(()=>child.kill('SIGKILL'));
 await new Promise((r,j)=>{child.once('error',j);child.once('exit',()=>j(Error('owned authority exited: '+err)));child.stdout.once('data',r);});
 const a=new DeviceAuthority({stateDir});t.after(()=>a.release());await assert.rejects(a.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
 const ended=new Promise(r=>child.once('close',r));child.kill('SIGKILL');await ended;await a.acquire();a.assertHeld();
});
test('explicit owner-service keys preserve the installed legacy guard instead of bypassing it',async t=>{
 const stateDir=await fixture(t),key='owned-legacy:'+randomUUID(),old=net.createServer(s=>s.destroy());await new Promise((r,j)=>{old.once('error',j);old.listen(oldPort(key),'127.0.0.1',r);});t.after(()=>old.listening?new Promise(r=>old.close(r)):undefined);
 const a=new DeviceAuthority({stateDir,deviceAuthorityKey:key});t.after(()=>a.release());await assert.rejects(a.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});await new Promise(r=>old.close(r));await a.acquire();a.assertHeld();
});
test('abnormal Mac lock artifacts fail explicitly and remain untouched',{skip:process.platform!=='darwin'},async t=>{
 const stateDir=await fixture(t),file=path.join(stateDir,'.personal-commands-authority.lock');await fs.mkdir(file);const a=new DeviceAuthority({stateDir});await assert.rejects(a.acquire(),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});assert((await fs.stat(file)).isDirectory());
});
test('release during initialization cannot leave a hidden held authority',{skip:!native},async t=>{
 const stateDir=await fixture(t),a=new DeviceAuthority({stateDir}),b=new DeviceAuthority({stateDir});t.after(async()=>{await a.release();await b.release();});
 const starting=a.acquire(),closing=a.release();await starting;await closing;assert.throws(()=>a.assertHeld(),{code:'DEVICE_AUTHORITY_UNAVAILABLE'});await b.acquire();b.assertHeld();
});
