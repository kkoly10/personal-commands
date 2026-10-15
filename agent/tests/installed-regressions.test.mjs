import {validationExitCode} from '../scripts/validation-result.mjs';
import {validationKeychainItem} from '../scripts/validation-keychain.mjs';
import {createExtendedSystemTools} from '../src/tools/system-extended.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {tempConfig} from './helpers.mjs';import {DownloadManager} from '../src/download-manager.mjs';import {authorize} from '../src/policy.mjs';import {IdempotencyStore} from '../src/idempotency.mjs';import {assertNativeBuild,recordNativeBuild} from '../src/native-build-state.mjs';
import {loadConfig} from '../src/config.mjs';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {parseTabs} from '../src/tools/browser.mjs';
import {nativeUI,assertNativeSnapshotSafe} from '../src/native-ui.mjs';import {recipientMatches,createFaceTimeTools} from '../src/tools/facetime.mjs';import {sanitizeAuditArgs} from '../src/audit.mjs';
async function settle(m,id){for(let i=0;i<100;i++){const s=await m.status({id});if(s.status!=='running')return s;await new Promise(r=>setTimeout(r,10));}throw Error('Download did not settle');}
test('download publication cannot overwrite a destination created while streaming',async()=>{
 const c=await tempConfig();let resume;const body=new ReadableStream({start(controller){resume=()=>{controller.enqueue(new TextEncoder().encode('download'));controller.close();};}});const m=new DownloadManager(c,{fetchImpl:async()=>new Response(body)}),dest=path.join(c.allowedRoots[0],'race.txt');const d=await m.start({url:'https://example.invalid/test',destination:dest});await fs.writeFile(dest,'existing-user-file');resume();const s=await settle(m,d.id);assert.equal(s.status,'failed');assert.equal(await fs.readFile(dest,'utf8'),'existing-user-file');
});
test('interrupted download cancellation removes only its validated partial file',async()=>{
 const c=await tempConfig(),m=new DownloadManager(c),id='00000000-0000-0000-0000-000000000123',dest=path.join(c.allowedRoots[0],'old.txt'),partial=dest+'.part-'+id;await fs.mkdir(m.downloadStateDir,{recursive:true});await fs.writeFile(dest,'original');await fs.writeFile(partial,'partial');await fs.writeFile(path.join(m.downloadStateDir,id+'.json'),JSON.stringify({id,status:'running',sessionId:'old',url:'https://example.invalid/file',destination:dest,tempPath:partial,bytesReceived:7}));const before=await m.status({id});assert.equal(before.status,'interrupted');assert.equal(before.tempPath,undefined);await m.cancel({id});assert.equal(await fs.readFile(dest,'utf8'),'original');assert.equal(await fs.stat(partial).catch(()=>null),null);assert.equal((await m.status({id})).status,'cancelled');
});
test('credential insertion is paused by the browser human-verification guard',async()=>{const c=await tempConfig({mode:'full',enableCredentialBroker:true});await fs.writeFile(c.humanVerificationGuardFile,JSON.stringify({browser:'Safari'}));await assert.rejects(authorize(c,{capability:'credential',sideEffect:true},{expectedApp:'Safari',expectedOrigin:'https://example.invalid'}),e=>e.code==='HUMAN_VERIFICATION_REQUIRES_HUMAN');});
test('expired idempotency entries do not replay stale actions',async()=>{const c=await tempConfig();const s=new IdempotencyStore(c);await s.init();const args={operationId:'expired-test'};await s.reserve('test',args);await s.complete('test',args,{done:true},{storeResult:true});s.ttlMs=-1;assert.equal((await s.reserve('test',args)).reserved,true);});
test('interpreter payload and replacement content stay out of audit',()=>{for(const [tool,args] of [['process.exec',{args:['-e','private-dummy-payload']}],['filesystem.replace_exact',{oldText:'private-dummy-payload',newText:'other-private-value'}]]){const out=JSON.stringify(sanitizeAuditArgs(tool,args));assert.ok(!out.includes('private-dummy-payload'));assert.ok(!out.includes('other-private-value'));}});
test('formatted full phone recipient can be confirmed; suffix alone cannot',async()=>{const rows=[{role:'AXPopUpButton',description:'(202) 555-0130'}];assert.equal(recipientMatches({elements:rows},'202-555-0130'),true);assert.equal(recipientMatches({elements:rows},'555-555-0130'),false);let ui=[{role:'AXTextField'}],pressed=[];const t=createFaceTimeTools({}, {adapter:{focus:async()=>{},inspect:async()=>({elements:ui}),set:async()=>{},commit:async()=>{ui=[...rows,{role:'AXButton',description:'FaceTime',enabled:true}]},press:async n=>pressed.push(n)}});await t.prepareCall({target:'202-555-0130'});await t.confirmCall({target:'2025550130'});assert.deepEqual(pressed,['FaceTime']);});
const nativeAvailable=process.platform==='darwin'&&Boolean(await fs.stat(new URL('../bin/komlan-ax',import.meta.url)).catch(()=>null));
test('installed native keyboard and credential actions refuse the wrong foreground app',{skip:!nativeAvailable},async()=>{for(const action of ['type','key','fill_credential'])await assert.rejects(nativeUI({action,app:'Komlan nonexistent application',text:'never-type',key:'return',service:'never-retrieve'}),e=>['TARGET_MISMATCH','ACCESSIBILITY_REQUIRED'].includes(e.code));});

test('malformed human verification state fails closed for browser side effects',async()=>{const c=await tempConfig({enableBrowserControl:true});await fs.writeFile(c.humanVerificationGuardFile,'{truncated');await assert.rejects(authorize(c,{capability:'browser',sideEffect:true},{app:'Safari'}),e=>e.code==='HUMAN_VERIFICATION_REQUIRES_HUMAN');});

test('browser tab metadata uses structured JSON and preserves tabs/newlines in titles',()=>{const rows=[{windowIndex:2,tabIndex:3,title:'title\twith\nseparators',url:'https://example.invalid/?q=tab'}];assert.deepEqual(parseTabs(JSON.stringify(rows)),rows);assert.throws(()=>parseTabs(JSON.stringify([{title:'bad',url:'https://example.invalid'}])),e=>e.code==='BROWSER_RESPONSE_INVALID');});

test('concurrent filesystem writes without overwrite publish exactly one complete file',async()=>{const c=await tempConfig(),f=createFilesystemTools(c),target=path.join(c.allowedRoots[0],'concurrent.txt');const results=await Promise.allSettled(Array.from({length:12},(_,i)=>f.write({path:target,content:'complete-'+i})));assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const value=await fs.readFile(target,'utf8');assert.match(value,/^complete-[0-9]+$/);assert.equal((await fs.readdir(c.allowedRoots[0])).filter(n=>n.endsWith('.tmp')).length,0);});

test('config rejects a symlinked state directory and canonicalizes its parent',async()=>{const c=await tempConfig(),link=path.join(c.__root,'state-link'),parentLink=path.join(c.__root,'parent-link');await fs.symlink(c.stateDir,link);await fs.symlink(c.__root,parentLink);const saved={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE};try{process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE='';process.env.AGENT_STATE_DIR=link;await assert.rejects(loadConfig(),e=>e.code==='CONFIG_INVALID');process.env.AGENT_STATE_DIR=path.join(parentLink,'.state');const config=await loadConfig();assert.equal(config.stateDir,c.stateDir);assert.deepEqual(config.protectedRoots,[c.stateDir]);}finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}});

test('live validation reports failures through a nonzero command exit code',()=>{assert.equal(validationExitCode([{status:'pass'}]),0);assert.equal(validationExitCode([{status:'pass'},{status:'fail'}]),1);assert.equal(validationExitCode([]),0);});

test('filtered live validators remove only the Keychain item they created',()=>{const calls=[],item=validationKeychainItem('disposable','owner',(...args)=>calls.push(args));item.dispose();assert.equal(calls.length,0);item.create('test-only');item.dispose();item.dispose();assert.equal(calls.length,2);assert.equal(calls[0][1][0],'add-generic-password');assert.equal(calls[1][1][0],'delete-generic-password');});

test('a failed validation Keychain creation does not authorize deletion',()=>{const calls=[],item=validationKeychainItem('disposable','owner',(...args)=>{calls.push(args);throw Error('creation failed');});assert.throws(()=>item.create('test-only'));item.dispose();assert.equal(calls.length,1);});

test('notification acceptance does not claim visible delivery',{skip:process.platform!=='darwin'},async()=>{const calls=[],tools=createExtendedSystemTools({}, {notificationRunner:async(...args)=>calls.push(args)});const result=await tools.notify({title:'Local validation',message:'A test message'});assert.deepEqual(result,{requested:true,deliveryVerified:false});assert.equal(calls[0][0],'/usr/bin/osascript');assert.match(calls[0][1][1],/^display notification/);});

test('native source and binary drift are rejected instead of testing a stale helper',async()=>{const c=await tempConfig(),root=c.__root;await fs.mkdir(path.join(root,'native'));await fs.mkdir(path.join(root,'bin'));await fs.writeFile(path.join(root,'native/Accessibility.swift'),'mock source');await fs.writeFile(path.join(root,'bin/komlan-ax'),'mock binary');await assert.rejects(assertNativeBuild(root),e=>e.code==='NATIVE_BUILD_STALE');await recordNativeBuild(root);await assertNativeBuild(root);await fs.appendFile(path.join(root,'native/Accessibility.swift'),' changed');await assert.rejects(assertNativeBuild(root),e=>e.code==='NATIVE_BUILD_STALE');await recordNativeBuild(root);await fs.appendFile(path.join(root,'bin/komlan-ax'),' changed');await assert.rejects(assertNativeBuild(root),e=>e.code==='NATIVE_BUILD_STALE');});


test('independent idempotency stores synchronize through the shared on-disk lock',async()=>{
 const c=await tempConfig();
 const first=new IdempotencyStore(c),second=new IdempotencyStore(c);
 await first.init();await second.init();
 const args={operationId:'cross-process-reservation'};
 assert.equal((await first.reserve('test.side_effect',args)).reserved,true);
 await assert.rejects(second.reserve('test.side_effect',args),e=>e.code==='IDEMPOTENCY_UNCERTAIN');
 await first.complete('test.side_effect',args,{ok:true},{storeResult:true});
 const replay=await second.reserve('test.side_effect',args);
 assert.equal(replay.reserved,false);
 assert.deepEqual(replay.replay,{ok:true});
});


test('password-manager accessibility snapshots fail closed before secret text can reach the model',()=>{
 const result={window:'Saved passwords for this site',elements:[
  {role:'AXButton',name:'Show password'},
  {role:'AXStaticText',name:'sensitive-placeholder'}
 ]};
 assert.throws(()=>assertNativeSnapshotSafe({action:'snapshot'},result),e=>e.code==='SENSITIVE_UI_BLOCKED');
 assert.throws(()=>assertNativeSnapshotSafe({action:'inspect'},result),e=>e.code==='SENSITIVE_UI_BLOCKED');
 assert.doesNotThrow(()=>assertNativeSnapshotSafe({action:'snapshot'},{window:'Upwork Login',elements:[{role:'AXButton',name:'Manage your passwords'}]}));
});
