import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';
import {readVerificationRecords} from '../src/human-verification.mjs';

test('Windows verification keeps other challenged tabs blocked until each exact tab is clear',async t=>{
 const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-win-verification-'));
 t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const humanVerificationGuardFile=path.join(stateDir,'guard.json');
 const pages=new Map([
  ['challenge-a',{title:'Verify you are human',url:'https://example.invalid/a'}],
  ['challenge-b',{title:'Verify you are human',url:'https://example.invalid/b'}],
  ['ordinary',{title:'Ordinary page',url:'https://example.invalid/ordinary'}]
 ]);
 const browser=new WindowsBrowser({stateDir,humanVerificationGuardFile});
 const name='chrome',session={pid:process.pid,endpoint:'ws://127.0.0.1:1/devtools/browser/fixture'};
 browser.sessions.set(name,session);
 const connection={close(){},send:async method=>{
  assert.equal(method,'Accessibility.getFullAXTree');
  return {nodes:[{name:{value:'Fixture page'}}]};
 }};
 browser.connect=async()=>({connection,state:session});
 browser.active=async(_connection,_state,args)=>({tabId:args.tabId,...pages.get(args.tabId)});
 browser.attached=async(_connection,target,fn)=>fn(target.tabId);
 const check=tabId=>browser.call('verificationStatus',{browser:name,tabId});

 assert.equal((await check('challenge-a')).detected,true);
 assert.equal((await check('challenge-b')).detected,true);
 assert.deepEqual((await readVerificationRecords(humanVerificationGuardFile)).map(row=>row.tabId),['challenge-a','challenge-b']);
 const ordinary=await check('ordinary');
 assert.equal(ordinary.detected,false);
 assert.equal(ordinary.automationPaused,true);
 assert.deepEqual((await readVerificationRecords(humanVerificationGuardFile)).map(row=>row.tabId),['challenge-a','challenge-b']);

 pages.get('challenge-a').title='Ordinary page';
 const firstClear=await check('challenge-a');
 assert.equal(firstClear.detected,false);
 assert.equal(firstClear.automationPaused,true);
 assert.deepEqual((await readVerificationRecords(humanVerificationGuardFile)).map(row=>row.tabId),['challenge-b']);

 pages.get('challenge-b').title='Ordinary page';
 const secondClear=await check('challenge-b');
 assert.equal(secondClear.detected,false);
 assert.equal(secondClear.automationPaused,false);
 await assert.rejects(fs.stat(humanVerificationGuardFile),{code:'ENOENT'});
});
