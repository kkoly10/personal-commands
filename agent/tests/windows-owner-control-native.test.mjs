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
const quote=s=>"'"+s.replaceAll("'","''")+"'";
async function until(fn,label){for(let i=0;i<100;i++){const v=await fn();if(v)return v;await delay(100);}throw Error('Owned UI not observed: '+label);}
async function panel(title,modal,inspect){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-local-control-native-')),receipt=path.join(dir,'effect.txt'),script=path.join(dir,'owned.ps1');
 const source=["$ErrorActionPreference='Stop'","Add-Type -AssemblyName System.Windows.Forms","$receipt="+quote(receipt),"$f=New-Object Windows.Forms.Form","$f.Text="+quote(title),"$f.Width=480;$f.Height=220","$b=New-Object Windows.Forms.Button","$b.Text='Record owned fixture';$b.Width=220;$b.Height=40","$b.Add_Click({[IO.File]::WriteAllText($receipt,'owned button invoked')})","$f.Controls.Add($b);$f.AcceptButton=$b",
 ...(modal?["$f.Add_Shown({[void][Windows.Forms.MessageBox]::Show($f,'Owned modal input probe','PC owned confirmation',[Windows.Forms.MessageBoxButtons]::OKCancel);[IO.File]::WriteAllText($receipt,'owned modal dismissed')})"]:[]),
 "[void]$f.ShowDialog()"].join('\r\n');
 await fs.writeFile(script,source);const child=spawn(ps,['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',script],{windowsHide:false,stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',d=>{stderr+=d;});child.stdout.resume();
 try{
  const window=await until(async()=>{const r=await windowsDesktop({action:'app_list'});return r.apps.find(w=>w.pid===child.pid&&w.window===(modal?'PC owned confirmation':title));},title);
  const binding={expectedApp:'powershell',expectedPid:child.pid,expectedWindowNumber:window.windowNumber};
  const snapshot=await windowsDesktop({action:'snapshot',...binding});assert.equal(snapshot.window,window.window);
  await inspect({receipt,window,binding,snapshot});
 }catch(error){await delay(150);console.log(JSON.stringify({ownedNativeProbe:{title,modal,exitCode:child.exitCode,stderr:stderr.slice(-3000),effect:await fs.readFile(receipt,'utf8').catch(()=>null)}}));throw error;}finally{const done=new Promise(resolve=>child.once('close',resolve));if(child.exitCode===null)child.kill();await Promise.race([done,delay(2000)]);await fs.rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:100});}
}

test('native actual-window guard rejects omitted title, keyboard, semantic and modal input to local controls',{skip:!win,timeout:60000},async()=>{
 for(const modal of [false,true])await panel('Personal Commands - Control - Owned QA',modal,async({receipt,binding,snapshot})=>{
  assert(snapshot.elements.length>0,'read-only control inspection remains supported');
  await assert.rejects(windowsDesktop({action:'key',...binding,key:'Return'}),{code:'LOCAL_OWNER_CONSENT_REQUIRED'});
  if(!modal){const button=snapshot.elements.find(e=>e.name==='Record owned fixture');assert(button);await assert.rejects(windowsDesktop({action:'press',...binding,name:button.name,elementId:button.elementId}),{code:'LOCAL_OWNER_CONSENT_REQUIRED'});}
  await assert.rejects(fs.access(receipt));
 });
 await panel('PC ordinary owned editor',false,async({receipt,binding,snapshot})=>{
  const button=snapshot.elements.find(e=>e.name==='Record owned fixture');assert(button);
  await windowsDesktop({action:'press',...binding,name:button.name,elementId:button.elementId});
  await until(async()=>fs.readFile(receipt,'utf8').catch(()=>null),'benign effect');
  assert.equal(await fs.readFile(receipt,'utf8'),'owned button invoked');
 });
});

test('actual Windows panel renders its two mode choices with no selection on mere launch',{skip:!win,timeout:30000},async()=>{
 const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-local-panel-owned-')),script=path.join(root,'scripts/device-control.ps1');
 const child=spawn(ps,['-NoProfile','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File',script,'-StateDir',state,'-TaskName','PC Owned Absent Control QA'],{windowsHide:false,stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',d=>{stderr+=d;});child.stdout.resume();
 try{
  const window=await until(async()=>{const r=await windowsDesktop({action:'app_list'});return r.apps.find(w=>w.pid===child.pid&&w.window==='Personal Commands - Control - This Windows PC');},'actual local panel');
  const s=await windowsDesktop({action:'snapshot',expectedApp:'powershell',expectedPid:child.pid,expectedWindowNumber:window.windowNumber});
  for(const label of ['Enable Full Control','Use Restricted Mode','Private mode','Reconnect','Disconnect'])assert(s.elements.some(e=>e.name===label),label);
  await assert.rejects(fs.access(path.join(state,'runtime/full-control.json')));
 }finally{const done=new Promise(resolve=>child.once('close',resolve));if(child.exitCode===null)child.kill();await Promise.race([done,delay(2000)]);await fs.rm(state,{recursive:true,force:true,maxRetries:15,retryDelay:100});}
});
