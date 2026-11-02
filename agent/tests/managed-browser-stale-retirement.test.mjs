import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {retireInactiveChromium} from '../src/browser/chromium.mjs';

async function fixture(t){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-retire-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));await fs.mkdir(path.join(directory,'profile'));await fs.writeFile(path.join(directory,'profile','preserve.txt'),'cookies/passwords/bookmarks fixture');const record={pid:4242,endpoint:'ws://127.0.0.1:4321/devtools/browser/owned-fixture'};await fs.writeFile(path.join(directory,'process.json'),JSON.stringify(record));return {directory,record};}
test('a dead owned process is retired without launch or profile deletion',async t=>{
 const f=await fixture(t);const result=await retireInactiveChromium({...f,alive:()=>false,openConnection:()=>assert.fail('dead browsers must never reconnect or launch')});
 assert.equal(result.retired,true);assert.equal(result.livePages,0);assert.equal(result.replacementLaunched,false);assert.equal(result.verificationBasis,'RECORDED_PROCESS_EXITED');assert.equal(await fs.readFile(path.join(f.directory,'profile','preserve.txt'),'utf8'),'cookies/passwords/bookmarks fixture');await assert.rejects(fs.stat(path.join(f.directory,'process.json')),{code:'ENOENT'});
});
test('live tabs, wrong profiles and replaced process IDs prevent retirement without any close or input',async t=>{
 for(const kind of ['live','wrong-profile','wrong-pid']){
  const f=await fixture(t),sent=[];const connection={close(){},async send(method){sent.push(method);if(method==='Browser.getBrowserCommandLine')return {arguments:['--user-data-dir='+path.join(f.directory,kind==='wrong-profile'?'other':'profile')]};if(method==='SystemInfo.getProcessInfo')return {processInfo:[{type:'browser',id:kind==='wrong-pid'?99:4242}]};if(method==='Target.getTargets')return {targetInfos:[{type:'page',targetId:'live'}]};assert.fail(method);}};
  await assert.rejects(retireInactiveChromium({...f,alive:()=>true,openConnection:async()=>connection}),{code:kind==='live'?'BROWSER_LIVE_PAGES_PRESENT':'BROWSER_PROCESS_REPLACED'});
  assert.equal(sent.includes('Browser.close'),false);assert.equal(sent.some(m=>m.startsWith('Input.')||m==='Target.createTarget'),false);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'),'utf8')),f.record);
 }
});
test('only a verified live owned browser without pages receives one Browser.close',async t=>{
 const f=await fixture(t),sent=[];let alive=true;const connection={close(){},async send(method){sent.push(method);if(method==='Browser.getBrowserCommandLine')return {arguments:['--user-data-dir='+path.join(f.directory,'profile')]};if(method==='SystemInfo.getProcessInfo')return {processInfo:[{type:'browser',id:4242}]};if(method==='Target.getTargets')return {targetInfos:[]};if(method==='Browser.close'){alive=false;return {};}assert.fail(method);}};
 const result=await retireInactiveChromium({...f,alive:()=>alive,openConnection:async()=>connection});assert.equal(result.verificationBasis,'VERIFIED_OWNED_BROWSER_WITHOUT_PAGES');assert.equal(sent.filter(m=>m==='Browser.close').length,1);assert.equal(sent.filter(m=>m==='Target.getTargets').length,2);assert.equal(sent.some(m=>/Input|createTarget|Runtime/.test(m)),false);assert.equal(await fs.readFile(path.join(f.directory,'profile','preserve.txt'),'utf8'),'cookies/passwords/bookmarks fixture');
});
test('a superseded lifecycle receipt cannot close a newer browser sharing its profile',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.directory,'session.json'),JSON.stringify({sessionId:'newer',owner:'owner',profileId:'profile',state:'ready'}));
 await assert.rejects(retireInactiveChromium({...f,expectedSession:{sessionId:'older',owner:'owner',profileId:'profile'},alive:()=>false}),{code:'BROWSER_SESSION_SUPERSEDED'});assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'),'utf8')),f.record);
});
