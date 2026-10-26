import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {windowsDesktop} from '../src/platform/windows.mjs';
const win=process.platform==='win32',root=fileURLToPath(new URL('../',import.meta.url));
const ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const fixture=path.join(root,'tests/fixtures/windows-authorized-local-control.ps1');
async function until(fn,label){for(let i=0;i<100;i++){const v=await fn();if(v)return v;await delay(100);}throw Error('Owned UI not observed: '+label);}
async function effects(receipt){return (await fs.readFile(receipt,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;})).trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}
async function stop(child){if(child.exitCode!==null)return;const done=new Promise(resolve=>child.once('close',resolve));child.kill();await Promise.race([done,delay(2000)]);}
async function panel(title,modal,inspect){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-local-control-native-')),receipt=path.join(dir,'effect.jsonl');
 const child=spawn(ps,['-NoProfile','-STA','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',fixture,'-ReceiptPath',receipt,'-Title',title,...(modal?['-Modal']:[])],{windowsHide:false,stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',d=>{stderr+=d;});child.stdout.resume();
 try{
  const window=await until(async()=>{const r=await windowsDesktop({action:'app_list'});return r.apps.find(w=>w.pid===child.pid&&w.window===(modal?'PC owned confirmation':title));},title);
  // Omit expectedWindow intentionally: exact HWND/PID/app binding must allow
  // authorized input even when the actual title or modal owner is Control.
  const binding={expectedApp:'powershell',expectedPid:child.pid,expectedWindowNumber:window.windowNumber};
  const snapshot=await windowsDesktop({action:'snapshot',...binding});assert.equal(snapshot.window,window.window);
  await inspect({receipt,window,binding,snapshot,pid:child.pid});
 }catch(error){await delay(150);console.log(JSON.stringify({ownedNativeProbe:{title,modal,exitCode:child.exitCode,stderr:stderr.slice(-3000),effects:await effects(receipt)}}));throw error;}
 finally{await stop(child);await fs.rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:100});}
}

test('native authorized local-control contract permits input with exact target verification',{skip:!win,timeout:10000},async()=>{
 const contract=await windowsDesktop({action:'contract'});
 assert.equal(contract.targetChecks,true);
 assert(contract.features.includes('exact-window-v2'));
 assert(contract.features.includes('authorized-local-control-input-v1'));
 assert(!contract.features.includes('owner-control-ui-guard'));
});

test('native Reconnect semantic, keyboard, coordinates and text work while wrong targets have no effect',{skip:!win,timeout:60000},async()=>{
 await panel('Personal Commands - Control - Owned QA',false,async({receipt,binding,snapshot,pid})=>{
  const button=snapshot.elements.find(e=>e.name==='Reconnect'&&e.role==='Button');assert(button);
  const input=snapshot.elements.find(e=>e.name==='Fixture input'&&e.role==='Edit');assert(input);
  // Every rejection must leave the independently recorded fixture unchanged.
  for(const [changes,code] of [
   [{expectedApp:'PC-wrong-application'},'TARGET_MISMATCH'],
   [{expectedPid:pid+100000},'TARGET_REPLACED'],
   [{expectedWindow:'PC-wrong-title'},'TARGET_MISMATCH'],
   [{expectedWindowNumber:1},'TARGET_REPLACED']
  ]){
   await assert.rejects(windowsDesktop({action:'key',...binding,...changes,key:'Return'}),{code});
   assert.deepEqual(await effects(receipt),[]);
  }
  await assert.rejects(windowsDesktop({action:'press',...binding,name:button.name,elementId:'PC-wrong-element'}),{code:'ELEMENT_NOT_FOUND'});
  assert.deepEqual(await effects(receipt),[]);
  await windowsDesktop({action:'press',...binding,name:button.name,elementId:button.elementId});
  await until(async()=>(await effects(receipt)).length===1,'semantic Reconnect');
  await windowsDesktop({action:'key',...binding,key:'Return'});
  await until(async()=>(await effects(receipt)).length===2,'keyboard Reconnect');
  assert(button.bounds&&button.bounds.width>0&&button.bounds.height>0);
  await windowsDesktop({action:'click_coordinates',...binding,x:Math.round(button.bounds.x+button.bounds.width/2),y:Math.round(button.bounds.y+button.bounds.height/2)});
  await until(async()=>(await effects(receipt)).length===3,'coordinate Reconnect');
  await windowsDesktop({action:'focus',...binding,name:input.name,elementId:input.elementId});
  await windowsDesktop({action:'type',...binding,text:'owned native input'});
  await windowsDesktop({action:'key',...binding,key:'Return'});
  await until(async()=>(await effects(receipt)).length===4,'typed Reconnect payload');
  assert.deepEqual(await effects(receipt),[
   {action:'reconnect',text:''},{action:'reconnect',text:''},{action:'reconnect',text:''},
   {action:'reconnect',text:'owned native input'}
  ]);
 });
});

test('native modal owned by local Control accepts semantic and keyboard confirmation with exact binding',{skip:!win,timeout:60000},async()=>{
 for(const action of ['press','key'])await panel('Personal Commands - Control - Owned QA',true,async({receipt,binding,snapshot,pid,window})=>{
  const owner=await windowsDesktop({action:'app_list'}).then(r=>r.apps.find(w=>w.pid===pid&&w.window==='Personal Commands - Control - Owned QA'));
  assert(owner);assert.equal(window.ownerWindowNumber,owner.windowNumber);
  // The disabled owner is still a different input target. Its modal is the
  // explicitly selected, enabled HWND, rather than an implicit redirection.
  await assert.rejects(windowsDesktop({action:'key',...binding,expectedWindowNumber:owner.windowNumber,key:'Return'}),{code:'WINDOW_BLOCKED_BY_MODAL'});
  assert.deepEqual(await effects(receipt),[]);
  if(action==='press'){
   const button=snapshot.elements.find(e=>e.name==='OK'&&e.role==='Button');assert(button);
   await windowsDesktop({action:'press',...binding,name:button.name,elementId:button.elementId});
  }else await windowsDesktop({action:'key',...binding,key:'Return'});
  await until(async()=>(await effects(receipt)).length===1,'owned modal confirmation');
  assert.deepEqual(await effects(receipt),[{action:'modal',result:'OK'}]);
 });
});

test('actual Windows panel renders its two mode choices with no selection on mere launch',{skip:!win,timeout:30000},async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-local-panel-owned-')),script=path.join(root,'scripts/device-control.ps1');
 const child=spawn(ps,['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',script,'-StateDir',state,'-TaskName','PC Owned Absent Control QA'],{windowsHide:false,stdio:['ignore','pipe','pipe']});child.stderr.resume();child.stdout.resume();
 try{
  const window=await until(async()=>{const r=await windowsDesktop({action:'app_list'});return r.apps.find(w=>w.pid===child.pid&&w.window==='Personal Commands - Control - This Windows PC');},'actual local panel');
  const s=await windowsDesktop({action:'snapshot',expectedApp:'powershell',expectedPid:child.pid,expectedWindowNumber:window.windowNumber});
  for(const label of ['Enable Full Control','Use Restricted Mode','Private mode','Reconnect','Disconnect'])assert(s.elements.some(e=>e.name===label),label);
  await assert.rejects(fs.access(path.join(state,'runtime/full-control.json')));
 }finally{await stop(child);await fs.rm(state,{recursive:true,force:true,maxRetries:15,retryDelay:100});}
});
