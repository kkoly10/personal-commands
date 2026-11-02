import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {retireInactiveChromium} from '../src/browser/chromium.mjs';
import {BrowserSessions} from '../src/browser/sessions.mjs';

async function fixture(t){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-retire-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));await fs.mkdir(path.join(directory,'profile'));await fs.writeFile(path.join(directory,'profile','preserve.txt'),'cookies/passwords/bookmarks fixture');const record={pid:4242,endpoint:'ws://127.0.0.1:4321/devtools/browser/owned-fixture'};await fs.writeFile(path.join(directory,'process.json'),JSON.stringify(record));return {directory,record};}
test('an exited recorded PID alone cannot prove the managed profile is idle',async t=>{
 const f=await fixture(t);await assert.rejects(retireInactiveChromium({...f,alive:()=>false,openConnection:()=>assert.fail('unproven profiles must never reconnect or launch')}),{code:'BROWSER_PROFILE_ABSENCE_UNVERIFIED'});
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'))),f.record);assert.equal(await fs.readFile(path.join(f.directory,'profile','preserve.txt'),'utf8'),'cookies/passwords/bookmarks fixture');
});
test('stale retirement invokes fresh runtime authorization before inspecting a surviving browser',async t=>{
 const f=await fixture(t),manager=new BrowserSessions({stateDir:f.directory});await manager.init();t.after(()=>manager.shutdown());
 const id=randomUUID(),session={id,owner:'owner',state:'recovery_required',profileKey:'owned-profile',directory:f.directory,epoch:4,controller:'agent',humanOwner:null,downloads:new Map(),tail:Promise.resolve()};
 manager.sessions.set(id,session);let checks=0;
 await assert.rejects(manager.close({sessionId:id},{ownerClientId:'owner',actorKind:'ai',recheckAuthorization:async()=>{checks++;throw Object.assign(Error('Full Control is no longer granted'),{code:'FULL_MODE_REQUIRED'});}}),{code:'FULL_MODE_REQUIRED'});
 assert.equal(checks,1);assert.equal(session.state,'recovery_required');assert.equal(session.epoch,4);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'),'utf8')),f.record);manager.sessions.clear();
});
test('live tabs, wrong profiles and replaced process IDs prevent retirement without any close or input',async t=>{
 for(const kind of ['live','wrong-profile','wrong-pid']){
  const f=await fixture(t),sent=[];const connection={close(){},async send(method){sent.push(method);if(method==='Browser.getBrowserCommandLine')return {arguments:['--user-data-dir='+path.join(f.directory,kind==='wrong-profile'?'other':'profile')]};if(method==='SystemInfo.getProcessInfo')return {processInfo:[{type:'browser',id:kind==='wrong-pid'?99:4242}]};if(method==='Target.getTargets')return {targetInfos:[{type:'page',targetId:'live'}]};assert.fail(method);}};
  await assert.rejects(retireInactiveChromium({...f,alive:()=>true,openConnection:async()=>connection}),{code:kind==='live'?'BROWSER_LIVE_PAGES_PRESENT':'BROWSER_PROCESS_REPLACED'});
  assert.equal(sent.includes('Browser.close'),false);assert.equal(sent.some(m=>m.startsWith('Input.')||m==='Target.createTarget'),false);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'),'utf8')),f.record);
 }
});
test('only a verified live owned browser without pages receives one Browser.close',async t=>{
 const f=await fixture(t),sent=[];let alive=true;const connection={close(){},async send(method){sent.push(method);if(method==='Browser.getBrowserCommandLine')return {arguments:['--user-data-dir='+path.join(f.directory,'profile')]};if(method==='SystemInfo.getProcessInfo')return {processInfo:[{type:'browser',id:4242}]};if(method==='Target.getTargets')return {targetInfos:[{type:'browser_ui',url:'chrome://tab-search.top-chrome/'},{type:'browser_ui',url:'chrome://omnibox-popup.top-chrome/'}]};if(method==='Browser.close'){alive=false;return {};}assert.fail(method);}};
 const result=await retireInactiveChromium({...f,alive:()=>alive,openConnection:async()=>connection});assert.equal(result.verificationBasis,'VERIFIED_OWNED_BROWSER_WITHOUT_PAGES');assert.equal(sent.filter(m=>m==='Browser.close').length,1);assert.equal(sent.filter(m=>m==='Target.getTargets').length,2);assert.equal(sent.some(m=>/Input|createTarget|Runtime/.test(m)),false);assert.equal(await fs.readFile(path.join(f.directory,'profile','preserve.txt'),'utf8'),'cookies/passwords/bookmarks fixture');
});
test('a superseded lifecycle receipt cannot close a newer browser sharing its profile',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.directory,'session.json'),JSON.stringify({sessionId:'newer',owner:'owner',profileId:'profile',state:'ready'}));
 await assert.rejects(retireInactiveChromium({...f,expectedSession:{sessionId:'older',owner:'owner',profileId:'profile'},alive:()=>false}),{code:'BROWSER_SESSION_SUPERSEDED'});assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'),'utf8')),f.record);
});

test('a real surviving profile process keeps stale human custody and uncertain history intact',async t=>{
 const stateDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-retire-human-'))),root=path.join(stateDir,'managed-browser'),id=randomUUID(),owner='original-owner',profileId='human-work',key=createHash('sha256').update(owner+'\0'+profileId).digest('hex'),directory=path.join(root,key);
 let manager,live;const exited=[];t.after(async()=>{if(live){live.stdin.end();await exited[0];}await manager?.shutdown();assert.equal(path.dirname(stateDir),await fs.realpath(os.tmpdir()));assert(path.basename(stateDir).startsWith('pc-retire-human-'));await fs.rm(stateDir,{recursive:true,force:true});});
 await fs.mkdir(path.join(root,'receipts'),{recursive:true});await fs.mkdir(path.join(directory,'profile'),{recursive:true});
 const old=spawn(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});await new Promise((resolve,reject)=>{old.once('error',reject);old.once('exit',resolve);});
 live=spawn(process.execPath,['-e','process.stdout.write("ready");process.stdin.resume()','--','--user-data-dir='+path.join(directory,'profile')],{stdio:['pipe','pipe','pipe']});exited.push(new Promise((resolve,reject)=>{live.once('error',reject);live.once('exit',resolve);}));await new Promise((resolve,reject)=>{live.stdout.once('data',resolve);live.once('error',reject);});assert.notEqual(live.pid,old.pid);
 const lifecycle={sessionId:id,owner,profileId,state:'ready',controller:'human',humanOwner:'original-viewer',epoch:14,openOperationId:'original-open',operations:[{operationId:'original-uncertain-effect',state:'unknown'}],held:[],downloads:[]},receipt=Buffer.from(JSON.stringify(lifecycle)),processRecord=Buffer.from(JSON.stringify({pid:old.pid,endpoint:'ws://127.0.0.1:4321/devtools/browser/unavailable-stale-record'}));
 await fs.writeFile(path.join(root,'receipts',id+'.json'),receipt);await fs.writeFile(path.join(directory,'session.json'),receipt);await fs.writeFile(path.join(directory,'process.json'),processRecord);await fs.writeFile(path.join(directory,'profile','human-work.txt'),'preserve');
 manager=new BrowserSessions({stateDir});await manager.init();const s=manager.sessions.get(id),epoch=s.epoch;
 for(const state of ['inProgress','unknown','unexpected']){s.downloads.set('retained-download',{artifactId:'retained-download',state});await assert.rejects(manager.close({sessionId:id},{ownerClientId:owner,actorKind:'ai'}),{code:'BROWSER_DOWNLOADS_UNCONFIRMED'});assert.equal(s.controller,'human');assert.equal(s.state,'recovery_required');assert.equal(s.epoch,epoch);}s.downloads.clear();
 await assert.rejects(manager.close({sessionId:id},{ownerClientId:owner,actorKind:'ai'}),{code:'BROWSER_PROFILE_ABSENCE_UNVERIFIED'});
 assert.equal(s.state,'recovery_required');assert.equal(s.controller,'human');assert.equal(s.humanOwner,'original-viewer');assert.equal(s.epoch,epoch);assert.equal(s.operations.get('original-uncertain-effect').state,'unknown');assert.equal(manager.activeCount,1);assert.equal(live.exitCode,null);assert.equal(live.signalCode,null);
 assert.deepEqual(await fs.readFile(path.join(root,'receipts',id+'.json')),receipt);assert.deepEqual(await fs.readFile(path.join(directory,'session.json')),receipt);assert.deepEqual(await fs.readFile(path.join(directory,'process.json')),processRecord);assert.equal(await fs.readFile(path.join(directory,'profile','human-work.txt'),'utf8'),'preserve');
});

test('a worker target or a Stop/privacy fence raised during observation prevents browser closure',async t=>{
 for(const reason of ['worker','stop','private']){
  const f=await fixture(t),sent=[];let targets=0,blocked=false;const connection={close(){},async send(method){sent.push(method);if(method==='Browser.getBrowserCommandLine')return {arguments:['--user-data-dir='+path.join(f.directory,'profile')]};if(method==='SystemInfo.getProcessInfo')return {processInfo:[{type:'browser',id:4242}]};if(method==='Target.getTargets'){targets++;if(targets===2&&reason!=='worker')blocked=true;return {targetInfos:reason==='worker'?[{type:'service_worker',url:'https://example.invalid/background'}]:[]};}if(method==='Browser.close')return {};assert.fail(method);}};
  await assert.rejects(retireInactiveChromium({...f,alive:()=>true,openConnection:async()=>connection,assertActive:async()=>{if(blocked)throw Object.assign(Error('barrier'),{code:reason==='stop'?'KILL_SWITCH_ACTIVE':'PRIVATE_HUMAN_ACTIVE'});}}),{code:reason==='worker'?'BROWSER_BACKGROUND_TARGETS_PRESENT':reason==='stop'?'KILL_SWITCH_ACTIVE':'PRIVATE_HUMAN_ACTIVE'});
  assert.equal(sent.includes('Browser.close'),false);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.directory,'process.json'))),f.record);
 }
});
