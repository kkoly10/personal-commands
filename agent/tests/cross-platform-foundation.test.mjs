import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {executableIdentity,pathIsWithin,capabilityAvailability,shellInvocation} from '../src/platform/contracts.mjs';
import {createActionManifest} from '../src/authorization/action-manifest.mjs';
import {evaluateAction} from '../src/authorization/decision-engine.mjs';
import {classifySensitiveSurface} from '../src/sensitive-surface.mjs';
import {RemoteSessionManager} from '../src/remote/session-manager.mjs';
import {validateWireSession} from '../src/remote/session-protocol.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {ApprovalStore} from '../src/approval-store.mjs';
import {createHmac} from 'node:crypto';

const owner={profile:'personal_trusted_owner',ownerAuthenticated:true};
const action=(args)=>createActionManifest({tool:'process.exec',meta:{sideEffect:true,capability:'process'},args});

test('POSIX/Windows CLI aliases have identical policy identities',()=>{
 for(const name of ['vercel','/opt/homebrew/bin/vercel','C:\\Tools\\vercel.exe','C:\\Tools\\vercel.cmd'])assert.equal(executableIdentity(name),'vercel');
 for(const name of ['vercel','/opt/homebrew/bin/vercel','C:\\Tools\\vercel.cmd'])assert.equal(evaluateAction(action({executable:name,args:['project','rm','fixture']}),owner).reasonCode,'CLOUD_DESTRUCTIVE_ACTION');
 assert.equal(executableIdentity('node\nother'),'');
});

test('Windows drive, case and sibling boundaries are handled explicitly',()=>{
 const root='C:\\Users\\Owner\\Code';
 assert.equal(pathIsWithin('c:\\users\\owner\\code\\app\\main.js',root,'win32'),true);
 for(const p of ['C:\\Users\\Owner\\CodeSibling\\x','C:\\Users\\Owner\\Code\\..\\other','D:\\Users\\Owner\\Code\\x','C:relative'])assert.equal(pathIsWithin(p,root,'win32'),false,p);
});

test('Windows device paths, ADS, reserved devices and ambiguous names are rejected',()=>{
 for(const p of ['C:\\Code\\a:secret','C:\\Code\\NUL.txt','C:\\Code\\trailing.','C:\\Code\\trailing ','\\\\?\\C:\\Code\\x','\\\\.\\C:\\Code\\x'])assert.equal(pathIsWithin(p,'C:\\Code','win32'),false,p);
 assert.equal(pathIsWithin('\\\\server\\share\\work\\x','\\\\server\\share\\work','win32'),true);
 assert.equal(pathIsWithin('\\\\server\\other\\work\\x','\\\\server\\share\\work','win32'),false);
});

test('shell provider selects platform command without pretending Mac tools work on Windows',()=>{
 const windows=shellInvocation('Write-Output fixture','win32',{SystemRoot:'C:\\Windows'});
 assert.equal(windows.executable,'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
 assert.deepEqual(windows.args,['-NoLogo','-NoProfile','-NonInteractive','-Command','Write-Output fixture']);
 assert.equal(shellInvocation('printf fixture','darwin').executable,'/bin/zsh');
 assert.equal(capabilityAvailability('ui.click_element','win32').supported,false);
 assert.equal(capabilityAvailability('credential.fill_keychain','win32').supported,false);
 assert.equal(capabilityAvailability('facetime.start_call','win32').reasonCode,'PLATFORM_FEATURE_UNAVAILABLE');
 assert.equal(capabilityAvailability('filesystem.read','win32').verification,'REQUIRES_NATIVE_PLATFORM_ACCEPTANCE');
});

for(const platform of ['darwin','win32','linux'])test(`local HTTP probe reaches its portable runtime handler on ${platform}`,async t=>{
 const server=http.createServer((req,res)=>{
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({path:req.url,method:req.method,cookie:req.headers.cookie??null,authorization:req.headers.authorization??null}));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const c=await tempConfig({platform});
 const r=await new AgentRuntime(c).init();
 t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});
 assert.equal(capabilityAvailability('dev.http_probe',platform).supported,true);
 if(platform!=='darwin'){
  assert.equal(capabilityAvailability('dev.http_probe',platform).provider,'shared');
  for(const tool of ['dev.install','dev.unknown','ui.snapshot','filesystem.trash'])assert.equal(capabilityAvailability(tool,platform).supported,false,tool);
 }
 const base='http://127.0.0.1:'+server.address().port;
 const result=await r.call('dev.http_probe',{url:base+'/api/fixture'});
 assert.equal(result.status,200);
 assert.deepEqual(JSON.parse(result.text),{path:'/api/fixture',method:'GET',cookie:null,authorization:null});
 for(const url of ['https://example.invalid/',base+'/?token=fixture',base.replace('127.0.0.1','user:fixture@127.0.0.1')]){
  await assert.rejects(r.call('dev.http_probe',{url}),e=>e.code==='LOCAL_HTTP_TARGET_DENIED');
 }
});

test('all outbound recipients count and explicit standing block precedes read allow',()=>{
 const m=createActionManifest({tool:'mail.send',meta:{sideEffect:true},args:{to:['a@example.invalid'],cc:Array(10).fill('c@example.invalid'),bcc:Array(10).fill('b@example.invalid')}});
 assert.equal(m.operation.recipients,21);assert.equal(evaluateAction(m,owner).reasonCode,'LARGE_OUTBOUND_BATCH');
 const read=createActionManifest({tool:'filesystem.read',meta:{sideEffect:false},args:{}});
 assert.equal(evaluateAction(read,{...owner,standingPermission:'block'}).reasonCode,'STANDING_BLOCK');
});

test('ordinary Proton inbox is available while the password vault remains blocked',()=>{
 assert.equal(classifySensitiveSurface({}, {app:'Google Chrome',document:'https://mail.proton.me/u/0/inbox',elements:[]}).blocked,false);
 assert.equal(classifySensitiveSurface({}, {app:'Google Chrome',document:'https://pass.proton.me/',elements:[]}).blocked,true);
});

test('session wire adapter conforms without returning internal credentials',async()=>{
 const m=new RemoteSessionManager();const p=m.createPairing({mode:'HUMAN_WITH_AI'});const s=await m.redeemPairing({pairingToken:p.pairingToken});
 const wire=m.getWireSession({sessionId:s.sessionId,sessionCredential:s.sessionCredential});
 assert.equal(wire.protocol_version,1);assert.equal(wire.session_id,s.sessionId);assert.doesNotThrow(()=>validateWireSession(wire));
 assert.equal(JSON.stringify(wire).includes(s.sessionCredential),false);
 assert.throws(()=>validateWireSession({...wire,protocol_version:900}),e=>e.code==='REMOTE_PROTOCOL_INVALID');
 assert.deepEqual(JSON.parse(await fs.readFile(new URL('../protocol/session.schema.json',import.meta.url),'utf8')),JSON.parse(await fs.readFile(new URL('../../shared/protocol/session.schema.json',import.meta.url),'utf8')));
});

test('synthetic process output and errors cross the shared redaction boundary',async()=>{
 const c=await tempConfig();const r=await new AgentRuntime(c).init();const marker='sk_live_SYNTHETIC_TEST_ONLY_NO_REAL_SECRET_123456';
 try{
  const output=await r.call('process.exec',{executable:process.execPath,args:['-e','console.log('+JSON.stringify(marker)+')'],cwd:c.__root});
  assert.equal(JSON.stringify(output).includes(marker),false);assert.match(output.rendered,/REDACTED/);
  r.registry.get('process.exec').handler=async()=>{throw Error(marker);};
  await assert.rejects(r.call('process.exec',{executable:process.execPath,cwd:c.__root}),e=>!e.message.includes(marker)&&e.message.includes('REDACTED'));
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('restoring only an approved file cannot restore consumed authority',async()=>{
 const c=await tempConfig();try{
  const sign=x=>createHmac('sha256','synthetic-fixture-key').update(JSON.stringify(x)).digest('hex');
  const auth={authenticateExact:async q=>({signature:sign(q)}),verifyExact:async(q,r)=>r?.signature===sign(q)};
  const s=await new ApprovalStore(c,{ownerAuthenticator:auth}).init();const args={to:['fixture@example.invalid'],body:'fixture'};
  const q=await s.request({tool:'mail.send',args});await s.approve(q.approvalId);const saved=await fs.readFile(s.file(q.approvalId));
  await s.consume({approvalId:q.approvalId,tool:'mail.send',args});await fs.writeFile(s.file(q.approvalId),saved);
  await assert.rejects(s.consume({approvalId:q.approvalId,tool:'mail.send',args}),e=>e.code==='APPROVAL_NOT_APPROVED');
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('a trusted Windows provider uses the common validation and privacy boundary',async()=>{
 const c=await tempConfig({platform:'win32',enableUiAutomation:true});let calls=0;
 const r=await new AgentRuntime(c,{capabilityProviders:[{tool:'ui.snapshot',platform:'win32',execute:async()=>{calls++;return {app:'Fixture Windows App',elements:[]};}}]}).init();
 try{const result=await r.call('ui.snapshot',{expectedApp:'Fixture Windows App'});assert.equal(result.app,'Fixture Windows App');
 await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'private');await assert.rejects(r.call('ui.snapshot',{expectedApp:'Fixture Windows App'}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');assert.equal(calls,1);
 }finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('unimplemented Windows UI reports a missing provider without invoking Mac automation',async()=>{
 const c=await tempConfig({platform:'win32',enableUiAutomation:true});const r=await new AgentRuntime(c).init();let calls=0;r.registry.get('ui.snapshot').handler=async()=>{calls++;return {};};
 try{await assert.rejects(r.call('ui.snapshot',{expectedApp:'Fixture'}),e=>e.code==='PLATFORM_PROVIDER_NOT_IMPLEMENTED');assert.equal(calls,0);}
 finally{await r.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('native browser arguments require a stable target before an action reaches its provider',async()=>{
 const c=await tempConfig({platform:'win32',enableBrowserControl:true});let calls=0;
 const runtime=await new AgentRuntime(c,{capabilityProviders:[{tool:'browser.navigate',platform:'win32',inputProperties:{tabId:{type:'string',minLength:1}},inputRequired:['tabId'],execute:async()=>{calls++;return {verified:true};}}]}).init();
 try{
  await assert.rejects(runtime.call('browser.navigate',{url:'https://fixture.invalid/'}),{code:'INVALID_ARGUMENT'});assert.equal(calls,0);
  assert.equal((await runtime.call('browser.navigate',{url:'https://fixture.invalid/',tabId:'fixture-tab'})).verified,true);assert.equal(calls,1);
 }finally{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
