import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tempConfig} from './helpers.mjs';
import {cloudResult,DeviceWorker} from '../src/devices/worker.mjs';
import {createMailTools} from '../src/tools/mail.mjs';
import {createMailReadTools} from '../src/tools/mail-read.mjs';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {DownloadManager} from '../src/download-manager.mjs';
import {ConnectionStore} from '../../cloud/connection/src/store.mjs';

test('cloud input UTF-8 budget rejects before any queue mutation and distinguishes invalid arguments',async()=>{
 const store=new ConnectionStore({});let submitted=0;store.rpc=async()=>{submitted++;return {state:'completed',result:{ok:true}};};
 const base={deviceId:'11111111-1111-4111-8111-111111111111',tool:'filesystem.write',principal:'c'.repeat(64)};
 await assert.rejects(store.call({...base,args:{body:'🧪'.repeat(18000)}}),e=>e.code==='DEVICE_INPUT_TOO_LARGE'&&e.effectOutcome==='not_started'&&e.actualArgumentsBytes>e.maximumArgumentsBytes);assert.equal(submitted,0);
 await assert.rejects(store.call({...base,args:[]}),{code:'DEVICE_INPUT_INVALID'});
 assert.equal((await store.call({...base,args:{body:'x'.repeat(65525)}})).ok,true);assert.equal(submitted,2);
});
test('oversized committed result retains recovery identity without a retry invitation',async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));let calls=0,posted;
 const result={sessionId:'owned-session',lines:['🧪'.repeat(600000)],exitCode:0};
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:c.stateDir,runtime:{call:async()=>{calls++;return result;}},request:async(_c,_p,r)=>{posted=r.body.result;}});
 await worker.execute({id:'owned-job',deadline:Date.now()+30000,principal:'c'.repeat(64),tool:'process.exec',args:{}});
 assert.equal(calls,1);assert(Buffer.byteLength(JSON.stringify(posted))<2000);assert.equal(posted.error.code,'DEVICE_OUTPUT_TOO_LARGE');assert.equal(posted.retrySafe,false);assert.equal(posted.sessionId,result.sessionId);assert.equal(posted.recoveryTool,'process.read');assert.equal(cloudResult({small:true}).small,true);
});
test('corrupt download records are reported rather than silently omitted',async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const dir=path.join(c.stateDir,'downloads');await fs.mkdir(dir);await fs.writeFile(path.join(dir,'12345678-1234-4234-8234-123456789abc.json'),'{broken');
 const r=await new DownloadManager(c).list();assert.equal(r.historyComplete,false);assert.equal(r.skipped[0].reasonCode,'DOWNLOAD_STATE_CORRUPT');
});
test('file cursors reject split code points and report lossy UTF-8 instead of pretending exact text',async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const p=path.join(c.__root,'owned');const f=createFilesystemTools(c);await fs.writeFile(p,'a🧪b\r\nx');await assert.rejects(f.read({path:p,characterOffset:2}),{code:'FILESYSTEM_CURSOR_INVALID'});const valid=await f.read({path:p});assert.equal(valid.decodingLossy,false);assert.equal(valid.content,'a🧪b\nx');await fs.writeFile(p,Buffer.from([255,254,97]));assert.equal((await f.read({path:p})).decodingLossy,true);
});
test('draft reconciliation rejects another handle and changing payload versions',async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));let draft={messageId:42,sender:'owned@example.invalid',subject:'Owned',body:'Cotonou 🧪',to:['recipient@example.invalid'],cc:[],bcc:[]};const tools=createMailReadTools(c,{query:async()=>({draft})});const first=await tools.draftStatus({messageId:42});assert.equal(first.sendOrDeliveryState,'NOT_OBSERVED');await assert.rejects(tools.draftStatus({messageId:41}),{code:'MAIL_RESULT_INVALID'});draft={...draft,body:'changed'};await assert.rejects(tools.draftStatus({messageId:42,expectedSha256:first.sourceSha256}),{code:'MAIL_SOURCE_CHANGED'});
});
test('draft creation independently checks exact recipients, body and handle; it never sends', {skip:process.platform!=='darwin'},async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));let actual={messageId:42,subject:'Owned',body:'Cotonou 🧪\r\r',sender:'owned@example.invalid',to:['recipient@example.invalid'],cc:[],bcc:[],sourceSha256:'c'.repeat(64)};
 const tool=createMailTools(c,{runScript:async script=>{assert.doesNotMatch(script,/send m/);return '42';},readDraft:async()=>actual});const args={to:actual.to,subject:'Owned',body:'Cotonou 🧪',from:actual.sender};const positive=await tool.composeDraft(args);assert.equal(positive.draftPayloadVerified,true);assert.equal(positive.nativeDraftId,42);assert.equal(positive.deliveryVerified,false);
 for(const change of [{messageId:43},{to:['wrong@example.invalid']},{body:'changed'},{subject:'Other'}]){const old=actual;actual={...old,...change};assert.equal((await tool.composeDraft(args)).draftPayloadVerified,false);actual=old;}
});
