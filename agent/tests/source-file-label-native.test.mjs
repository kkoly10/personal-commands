import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {createHash} from 'node:crypto';import {spawn,execFileSync} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';
import {authorize} from '../src/policy.mjs';import {tempConfig} from './helpers.mjs';
const file='playwright-captcha.test.mjs';

const nativePrerequisite=process.platform!=='win32'?'Windows UIA fixture requires Windows':process.env.PC_RUN_SOURCE_FILE_LABEL_NATIVE!=='1'?'Extra compiled-editor fixture requires explicit PC_RUN_SOURCE_FILE_LABEL_NATIVE=1 and existing OS signing/App Control eligibility; prior exact Code Integrity rejection is retained':false;
test('actual Windows semantic file selection binds the native role and runtime identity without pressing the same-name button',{skip:nativePrerequisite,timeout:45000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-file-label-role-')),c=await tempConfig({mode:'full',enableUiAutomation:true,platform:'win32'});let child;
 t.after(async()=>{if(child&&child.exitCode===null){const closed=new Promise(resolve=>child.once('close',resolve));child.kill();await Promise.race([closed,delay(2000)]);}await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});await fs.rm(c.__root,{recursive:true,force:true});});
 const framework=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319'),compiler=path.join(framework,'csc.exe'),helper=path.join(dir,'DesktopAgent.exe'),nativeFile=path.join(dir,'DesktopAgent.cs');
 const nativeSource=await fs.readFile(new URL('../native/windows/DesktopAgent.cs',import.meta.url),'utf8');await fs.writeFile(nativeFile,nativeSource);
 const refs=['System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(n=>path.join(framework,'WPF',n))];
 execFileSync(compiler,['/nologo','/target:exe','/platform:x64','/out:'+helper,...refs.map(r=>'/reference:'+r),nativeFile]);
 const source=path.join(dir,'Code.cs'),exe=path.join(dir,'Code.exe'),ready=path.join(dir,'ready.txt'),effect=path.join(dir,'effect.txt');
 await fs.writeFile(source,`using System;using System.IO;using System.Windows.Forms;class Fixture{[STAThread]static void Main(string[] a){var f=new Form{Text="Owned filename role fixture",Width=640,Height=400};var tabs=new TabControl{Dock=DockStyle.Top,Height=220};tabs.TabPages.Add(new TabPage("Introduction"));tabs.TabPages.Add(new TabPage("${file}"));var button=new Button{Text="${file}",Dock=DockStyle.Bottom,Height=70};f.Controls.Add(tabs);f.Controls.Add(button);tabs.SelectedIndexChanged+=(s,e)=>{if(tabs.SelectedIndex==1)File.AppendAllText(a[1],"tab\\n");};button.Click+=(s,e)=>File.AppendAllText(a[1],"button\\n");f.Shown+=(s,e)=>File.WriteAllText(a[0],f.Handle.ToInt64().ToString());Application.Run(f);}}`);
 execFileSync(compiler,['/nologo','/target:winexe','/out:'+exe,'/reference:System.dll','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',source]);
 // The fixture intentionally presents a real visible window for native UIA.
 child=spawn(exe,[ready,effect],{stdio:'ignore',windowsHide:false});let launchError;child.on('error',error=>{launchError=error;});
 let windowNumber;for(let i=0;i<60;i++){if(launchError)throw launchError;if(child.exitCode!==null)throw Error('OWNED_FILE_ROLE_FIXTURE_EXITED');try{windowNumber=Number(await fs.readFile(ready,'utf8'));break;}catch(error){if(error.code!=='ENOENT')throw error;}await delay(100);}assert(windowNumber>0,'owned exact HWND ready');
 function native(args){let raw;try{raw=execFileSync(helper,[],{input:JSON.stringify(args),encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000});}catch(error){if(!error.stdout)throw error;raw=error.stdout.toString();}return JSON.parse(raw);}
 const target={expectedApp:'Code.exe',expectedPid:child.pid,expectedWindowNumber:windowNumber},snapshot=native({...target,action:'snapshot',maxElements:200});assert(!snapshot.error,JSON.stringify(snapshot));
 const tab=snapshot.elements.find(e=>e.role==='TabItem'&&e.name===file),button=snapshot.elements.find(e=>e.role==='Button'&&e.name===file);assert(tab,'native actual filename TabItem');assert(button,'native actual duplicate-name Button');assert.notEqual(tab.elementId,button.elementId);
 const meta={toolName:'ui.click_element',capability:'ui',sideEffect:true,roleBoundSemanticTarget:true},args={...target,name:file,role:'TabItem',elementId:tab.elementId};
 await assert.doesNotReject(authorize(c,meta,args));await assert.rejects(authorize(c,meta,{...args,role:'Button',elementId:button.elementId}),{code:'HUMAN_VERIFICATION_REQUIRES_HUMAN'});
 const wrongRole=native({...args,action:'press',role:'Button'});assert.equal(wrongRole.error?.code,'ELEMENT_NOT_FOUND');
 const wrongIdentity=native({...args,action:'press',elementId:button.elementId});assert.equal(wrongIdentity.error?.code,'ELEMENT_NOT_FOUND');
 await assert.rejects(fs.readFile(effect,'utf8'),{code:'ENOENT'});
 const selected=native({...args,action:'press'});assert.equal(selected.selected,true);assert.equal(selected.method,'SelectionItemPattern');
 let receipt;for(let i=0;i<20;i++){try{receipt=await fs.readFile(effect,'utf8');if(receipt==='tab\n')break;}catch(error){if(error.code!=='ENOENT')throw error;}await delay(50);}assert.equal(receipt,'tab\n');
 t.diagnostic(JSON.stringify({nativeSourceSha256:createHash('sha256').update(nativeSource).digest('hex'),nativeBinarySha256:createHash('sha256').update(await fs.readFile(helper)).digest('hex'),sameNameRoles:['TabItem','Button'],wrongRole:wrongRole.error.code,wrongRuntimeIdentity:wrongIdentity.error.code,independentEffects:{tab:1,button:0}}));
});
