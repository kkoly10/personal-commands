import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {windowsDesktop} from '../src/platform/windows.mjs';
import {ownedWindowsUI} from './fixtures/windows-ui.mjs';

test('Windows generic credential reaches only the focused fixture password field without entering results or clipboard',{skip:process.platform!=='win32',timeout:45000},async()=>{
 const cfg=await tempConfig(),effect=path.join(cfg.__root,'hash.txt');
 const service='PersonalCommands.Acceptance.'+randomUUID(),secret='synthetic café 🧪 '+randomUUID();
 const cmdkey=path.join(process.env.SystemRoot,'System32/cmdkey.exe');let ui,created=false;
 try{
  // Only a nonce-owned synthetic entry is written/deleted. cmdkey is the
  // installed Microsoft utility; no compiler, unsigned helper or policy change.
  // This is test data, never a user password or production credential.
  // cmdkey parses its own command line; quote only the synthetic password
  // value instead of Node quoting the complete /pass: switch as one token.
  execFileSync(cmdkey,['/generic:'+service,'/user:synthetic-test-user','/pass:"'+secret+'"'],{stdio:'pipe',windowsVerbatimArguments:true});created=true;
  ui=await ownedWindowsUI(effect,{mode:'credential'});
  const target={expectedApp:ui.app,expectedPid:ui.child.pid};
  const focusedWindow=await windowsDesktop({action:'focus_app',app:target.expectedApp,expectedPid:ui.child.pid,expectedWindowNumber:ui.windowNumber});
  target.expectedWindowNumber=focusedWindow.windowNumber;
  const clipboard=await windowsDesktop({action:'clipboard_read'}),request={...target,action:'fill_credential',kind:'generic',service,account:'synthetic-test-user'};
  await windowsDesktop({...target,action:'focus',name:'Acceptance text'});
  await assert.rejects(windowsDesktop(request),{code:'PASSWORD_FOCUS_REQUIRED'});
  const observed=await windowsDesktop({...target,action:'snapshot',includeValues:true,maxElements:100});
  const protectedField=observed.elements.find(e=>e.password&&e.role==='Edit');assert(protectedField);
  await windowsDesktop({...target,action:'focus',name:protectedField.name,role:protectedField.role,elementId:protectedField.elementId});
  await assert.rejects(windowsDesktop({...request,account:'other'}),{code:'CREDENTIAL_ACCOUNT_MISMATCH'});
  await assert.rejects(windowsDesktop({...request,expectedPid:ui.child.pid+1000000}),e=>/TARGET/.test(e.code));
  const result=await windowsDesktop(request);assert.equal(result.filled,true);assert(!JSON.stringify(result).includes(secret));
  assert.deepEqual(await windowsDesktop({action:'clipboard_read'}),clipboard);
  await windowsDesktop({...target,action:'press',name:'Record fixture'});
  assert.equal(await fs.readFile(effect,'utf8'),createHash('sha256').update(secret).digest('hex'));
 }finally{
  await ui?.close();
  if(created)execFileSync(cmdkey,['/delete:'+service],{stdio:'pipe'});
  await fs.rm(cfg.__root,{recursive:true,force:true});
 }
});
