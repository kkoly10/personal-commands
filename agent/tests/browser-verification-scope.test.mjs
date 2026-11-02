import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {authorize,verificationGuard} from '../src/policy.mjs';
import {BrowserSessions} from '../src/browser/sessions.mjs';

async function fixture(t){const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-guard-scope-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));return {stateDir,humanVerificationGuardFile:path.join(stateDir,'guard.json'),killSwitchFile:path.join(stateDir,'STOP'),mode:'full',enableBrowserControl:true};}
const meta={toolName:'browser.navigate',sideEffect:true,capability:'browser',risk:'full'};
test('an unrelated exact browser process is permitted while the live challenged process stays blocked',async t=>{
 const config=await fixture(t),guard={processId:process.pid,processStart:'1793448103.932256',browser:'Google Chrome',windowId:'7',tabId:'9'};await fs.writeFile(config.humanVerificationGuardFile,JSON.stringify(guard));
 await assert.rejects(authorize(config,meta,{expectedPid:process.pid,expectedProcessStart:guard.processStart}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await authorize(config,meta,{expectedPid:process.pid+1,expectedProcessStart:'1793448104.932256'});
 await authorize(config,meta,{expectedPid:process.pid,expectedProcessStart:guard.processStart,windowId:'7',tabId:'other-confirmed-tab'});
 await assert.rejects(authorize(config,meta,{expectedPid:process.pid,expectedProcessStart:guard.processStart,windowId:'7',tabId:'9'}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 await assert.rejects(authorize(config,meta,{expectedPid:process.pid+1}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 assert.deepEqual(JSON.parse(await fs.readFile(config.humanVerificationGuardFile,'utf8')),guard);
});
test('an actually exited guarded process cannot impose a live CAPTCHA; its evidence is retained',async t=>{
 const config=await fixture(t),child=spawn(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
 const guard={processId:child.pid,processStart:'1793448103.932256',reason:'human verification'};await fs.writeFile(config.humanVerificationGuardFile,JSON.stringify(guard));
 assert.equal(await verificationGuard(config),null);await authorize(config,meta,{});assert.deepEqual(JSON.parse(await fs.readFile(config.humanVerificationGuardFile,'utf8')),guard);
});
test('unknown or malformed guard state remains conservative',async t=>{
 const config=await fixture(t);for(const data of ['not json',JSON.stringify({reason:'unbound challenge'})]){await fs.writeFile(config.humanVerificationGuardFile,data);await assert.rejects(authorize(config,meta,{}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});}
});
test('another owner cannot retire a stale session and its profile remains untouched',async t=>{
 const config=await fixture(t),manager=new BrowserSessions(config);await manager.init();t.after(()=>manager.shutdown());
 const id='a36d5b24-0240-42d1-a1f7-c71004f0d943';manager.sessions.set(id,{id,owner:'actual-owner',state:'recovery_required'});
 await assert.rejects(manager.close({sessionId:id},{ownerClientId:'other-owner'}),{code:'BROWSER_OWNER_MISMATCH'});assert.equal(manager.sessions.get(id).state,'recovery_required');manager.sessions.clear();
});
