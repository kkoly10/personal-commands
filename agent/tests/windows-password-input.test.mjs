import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {tempConfig} from './helpers.mjs';
import {windowsDesktop} from '../src/platform/windows.mjs';
import {ownedWindowsUI} from './fixtures/windows-ui.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');

test('native Full password replacement and Unicode typing preserve redaction and exact targets',{
 skip:process.platform!=='win32',timeout:60000,
},async()=>{
 const cfg=await tempConfig(),effect=path.join(cfg.__root,'password-hash.txt');let ui;
 try{
  ui=await ownedWindowsUI(effect,{mode:'credential'});
  const target={expectedApp:ui.app,expectedPid:ui.child.pid,expectedWindowNumber:ui.windowNumber};
  await windowsDesktop({action:'focus_app',app:ui.app,...target});
  const snapshot=()=>windowsDesktop({action:'snapshot',...target,includeValues:true,maxElements:100});
  const first=await snapshot(),field=first.elements.find(e=>e.password&&e.role==='Edit');assert(field);
  assert.equal(field.name,'[password control]');assert.equal(field.value,undefined);
  const write={action:'set_text',...target,name:field.name,role:field.role,elementId:field.elementId};
  const record=async()=>{
   await windowsDesktop({action:'press',...target,name:'Record fixture'});
   return fs.readFile(effect,'utf8');
  };
  const initialHash=await record();
  for(const allowPasswordInput of [undefined,false,'true']){
   await assert.rejects(windowsDesktop({...write,text:'synthetic-refused',...(allowPasswordInput===undefined?{}:{allowPasswordInput})}),{code:'PASSWORD_INPUT_REQUIRES_FULL_CONTROL'});
   assert.equal(await record(),initialHash);
  }
  const secret='synthetic café 🧪 password',suffix=' appended Ω';
  const request={...write,allowPasswordInput:true,text:secret};
  await assert.rejects(windowsDesktop({...request,expectedPid:ui.child.pid+1000000}),e=>/TARGET/.test(e.code));
  await assert.rejects(windowsDesktop({...request,expectedWindowNumber:ui.windowNumber+1}),e=>/TARGET/.test(e.code));
  await assert.rejects(windowsDesktop({...request,elementId:field.elementId+'.missing'}),{code:'ELEMENT_NOT_FOUND'});
  assert.equal(await record(),initialHash);
  const clipboardBefore=hash(JSON.stringify(await windowsDesktop({action:'clipboard_read'})));
  const written=await windowsDesktop(request);
  assert.equal(written.written,true);assert.equal(written.verified,false);
  assert.equal(written.secureInput,true);assert.equal(written.secretReturned,false);
  assert.equal(written.submissionRequested,false);assert(!JSON.stringify(written).includes(secret));
  assert.equal(await fs.readFile(effect,'utf8'),initialHash,'writing must not submit the form');
  assert.equal(await record(),hash(secret));
  await windowsDesktop({action:'focus',...target,name:field.name,role:field.role,elementId:field.elementId});
  await windowsDesktop({action:'key',...target,key:'End'});
  await assert.rejects(windowsDesktop({action:'type',...target,text:suffix}),{code:'PASSWORD_INPUT_REQUIRES_FULL_CONTROL'});
  const typed=await windowsDesktop({action:'type',...target,text:suffix,allowPasswordInput:true});
  assert.equal(typed.typed,true);assert.equal(typed.executionVerified,false);
  assert.equal(typed.secureInput,true);assert.equal(typed.secretReturned,false);
  assert.equal(typed.submissionRequested,false);assert.equal(typed.chars,undefined);
  assert(!JSON.stringify(typed).includes(suffix));
  await delay(100);
  assert.equal(await fs.readFile(effect,'utf8'),hash(secret),'typing must not submit the form');
  assert.equal(await record(),hash(secret+suffix));
  const final=await snapshot(),protectedField=final.elements.find(e=>e.password);
  assert.equal(protectedField.name,'[password control]');assert.equal(protectedField.automationId,'');
  assert.equal(protectedField.value,undefined);
  for(const text of [secret,suffix,'fixture-secret-never-return'])assert(!JSON.stringify(final).includes(text));
  assert.equal(hash(JSON.stringify(await windowsDesktop({action:'clipboard_read'}))),clipboardBefore);
  const plain=await windowsDesktop({action:'set_text',...target,name:'Acceptance text',text:'ordinary text'});
  assert.equal(plain.verified,true,'ordinary editing keeps its existing policy/verification');
 }finally{
  await ui?.close();
  await fs.rm(cfg.__root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});
