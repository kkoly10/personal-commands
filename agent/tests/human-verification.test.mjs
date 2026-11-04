import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {recordVerification,resolveVerification as resolveObserved,readVerificationRecords,sameVerificationDocument} from '../src/human-verification.mjs';
import {authorize} from '../src/policy.mjs';

async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-human-guards-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {stateDir:root,humanVerificationGuardFile:path.join(root,'guards.json'),killSwitchFile:path.join(root,'STOP'),mode:'full',enableBrowserControl:true};}
const native=tabId=>({browser:'Google Chrome',provider:'APPLE_EVENTS',processId:process.pid,processStart:'fixture-owner-lifetime',windowId:'window',tabId});
const meta={toolName:'browser.navigate',capability:'browser',sideEffect:true,risk:'full'};
const resolveVerification=async(file,current,options={})=>resolveObserved(file,current,{observedRecords:await readVerificationRecords(file),...options});
const withoutRevision=records=>records.map(({guardRevision,...record})=>record);

test('guard storage retains every unresolved native document and resolves only an exact identity',async t=>{
 const c=await fixture(t),file=c.humanVerificationGuardFile,a=native('a'),b=native('b');
 await recordVerification(file,a);await recordVerification(file,b);
 assert.deepEqual(withoutRevision(await readVerificationRecords(file)),[a,b]);
 const target=record=>({expectedPid:record.processId,expectedProcessStart:record.processStart,windowId:record.windowId,tabId:record.tabId});
 await assert.rejects(authorize(c,meta,target(a)),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(c,meta,target(b)),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await authorize(c,meta,target(native('ordinary-document')));
 const resolved=await resolveVerification(file,a);assert.equal(resolved.resolved,true);assert.deepEqual(withoutRevision(resolved.activeRecords),[b]);
 await authorize(c,meta,target(a));await assert.rejects(authorize(c,meta,target(b)),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await resolveVerification(file,b);await assert.rejects(fs.stat(file),{code:'ENOENT'});
});
test('concurrent producer updates preserve distinct records and repeated exact documents remain one record',async t=>{
 const file=(await fixture(t)).humanVerificationGuardFile,records=Array.from({length:12},(_,i)=>native(String(i)));
 await Promise.all(records.map(record=>recordVerification(file,record)));assert.deepEqual(withoutRevision(await readVerificationRecords(file)),records);
 await Promise.all(records.map(record=>recordVerification(file,{...record,title:'refreshed'})));assert.equal((await readVerificationRecords(file)).length,12);
 await Promise.all(records.filter((_,i)=>i%2===0).map(record=>resolveVerification(file,record)));
 assert.deepEqual((await readVerificationRecords(file)).map(record=>record.tabId),['1','3','5','7','9','11']);
});
test('observation-only positions and legacy URL metadata cannot resolve a live guard',async t=>{
 const file=(await fixture(t)).humanVerificationGuardFile;
 for(const record of [{...native(null),provider:'ACCESSIBILITY',windowId:null,windowNumber:8,accessibilityTabIndex:1,url:'https://example.invalid/'},{...native(null),browser:'Safari',tabIndex:1,url:'https://example.invalid/'},{browser:'Safari',url:'https://example.invalid/',title:'Visible fixture'}]){
  await fs.writeFile(file,JSON.stringify(record));const before=await fs.readFile(file);
  assert.equal(sameVerificationDocument(record,record),false);
  const result=await resolveVerification(file,record,{processExists:()=>true});assert.equal(result.resolved,false);assert.equal(result.activeRecords.length,1);assert.deepEqual(await fs.readFile(file),before);
 }
});
test('CDP guard resolution binds the browser connection lifetime and stable target ID',async t=>{
 const file=(await fixture(t)).humanVerificationGuardFile,record={browser:'chrome',provider:'CDP',processId:process.pid,browserSessionId:'session-one',tabId:'a'};
 await recordVerification(file,record);assert.equal((await resolveVerification(file,{...record,browserSessionId:'session-two'})).resolved,false);
 assert.equal((await resolveVerification(file,{...record,tabId:'b'})).resolved,false);
 assert.equal((await resolveVerification(file,record)).resolved,true);
});
test('invalid and unreadable state remains a blocking hold and is never replaced by a new observation',async t=>{
 const c=await fixture(t),file=c.humanVerificationGuardFile;
 for(const raw of ['null','false','0','""','[]','{','{"version":2,"guards":[]}']){
  await fs.writeFile(file,raw);await assert.rejects(authorize(c,meta,{expectedPid:process.pid+1,expectedProcessStart:'other'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
  await assert.rejects(recordVerification(file,native('a')),{code:'HUMAN_VERIFICATION_STATE_UNAVAILABLE'});assert.equal(await fs.readFile(file,'utf8'),raw);
 }
});
test('bounded capacity preserves existing guards and adds a conservative hold',async t=>{
 const c=await fixture(t),file=c.humanVerificationGuardFile;
 for(let i=0;i<65;i++)await recordVerification(file,native(String(i)));
 const records=await readVerificationRecords(file);assert.equal(records.length,65);assert.equal(records[64].capacityHold,true);
 await assert.rejects(authorize(c,meta,{expectedPid:process.pid+1,expectedProcessStart:'other'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await recordVerification(file,native('another'));assert.deepEqual(await readVerificationRecords(file),records);
});
test('oversized observation details become a bounded unresolved process hold',async t=>{
 const file=(await fixture(t)).humanVerificationGuardFile;
 await recordVerification(file,{...native('a'),title:'x'.repeat(20000)});
 const [record]=await readVerificationRecords(file);assert.equal(record.processId,process.pid);assert.equal(record.tabId,undefined);assert((await fs.stat(file)).size<1024);
 assert.equal((await resolveVerification(file,native('a'))).activeRecords.length,1);
});
test('a negative observation cannot remove a guard revised after that observation began',async t=>{
 const file=(await fixture(t)).humanVerificationGuardFile,record=native('a');await recordVerification(file,record);
 const observedRecords=await readVerificationRecords(file);await recordVerification(file,record);const revised=await fs.readFile(file);
 const result=await resolveObserved(file,record,{observedRecords});assert.equal(result.resolved,false);assert.equal(result.activeRecords.length,1);assert.deepEqual(await fs.readFile(file),revised);
});
