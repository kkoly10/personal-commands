import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn,execFileSync} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';
import {windowsDesktop} from '../src/platform/windows.mjs';
test('native snapshot retains controls after optional geometry failure, excludes passwords, and rejects changed targets',{skip:process.platform!=='win32',timeout:45000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-snapshot-recovery-')),framework=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319'),compiler=path.join(framework,'csc.exe');let child;
 t.after(async()=>{if(child){child.kill();if(child.exitCode===null&&child.signalCode===null)await new Promise(r=>child.once('exit',r));}await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 const fixture=path.join(dir,'Fixture.exe'),fixtureSource=path.join(dir,'Fixture.cs');
 await fs.writeFile(fixtureSource,'using System;using System.Windows.Forms;class Fixture{[STAThread]static void Main(){var f=new Form{Text="Personal Commands owned snapshot fixture",Width=500,Height=300};f.Controls.Add(new Button{Name="geometry",Text="PC_QA_THROW_BOUNDS",Top=10,Width=220});f.Controls.Add(new TextBox{Name="ordinary",Text="owned public value",Top=60,Width=200});f.Controls.Add(new TextBox{Name="password",Text="PC_QA_SECRET_NEVER_RETURN",UseSystemPasswordChar=true,Top=100,Width=200});Application.Run(f);}}');
 execFileSync(compiler,['/nologo','/target:exe','/out:'+fixture,'/reference:System.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',fixtureSource]);
 let source=await fs.readFile(fileURLToPath(new URL('../native/windows/DesktopAgent.cs',import.meta.url)),'utf8');
 const needle='item["bounds"]=Bounds(c.BoundingRectangle);';assert(source.includes(needle));
 source=source.replace(needle,'item["bounds"]=TestBounds(c.Name,c.BoundingRectangle);').replace(' static bool ProviderReadFailure',' static object TestBounds(string name,System.Windows.Rect bounds){if(name=="PC_QA_THROW_BOUNDS")throw new InvalidOperationException("owned provider geometry failure");return Bounds(bounds);}\n static bool ProviderReadFailure');
 const helper=path.join(dir,'DesktopAgent.exe'),helperSource=path.join(dir,'DesktopAgent.cs');await fs.writeFile(helperSource,source);
 const refs=['System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(n=>path.join(framework,'WPF',n))];
 execFileSync(compiler,['/nologo','/target:exe','/platform:x64','/out:'+helper,...refs.map(r=>'/reference:'+r),helperSource]);
 child=spawn(fixture,[],{windowsHide:false,stdio:'ignore'});let window;
 for(let i=0;i<100;i++){const v=await windowsDesktop({action:'app_list'});window=v.apps?.find(x=>x.pid===child.pid);if(window)break;await delay(100);}
 assert(window,'owned UI fixture must be visible');
 const args={action:'snapshot',expectedApp:window.app,expectedPid:child.pid,expectedWindowNumber:window.windowNumber,maxElements:100,includeValues:true};
 const raw=execFileSync(helper,[],{input:JSON.stringify(args),encoding:'utf8'}),r=JSON.parse(raw);
 assert.equal(r.partial,true);assert(r.providerIssueCount>=1);assert(r.providerIssues.some(i=>i.field==='bounds'));
 const affected=r.elements.find(e=>e.name==='PC_QA_THROW_BOUNDS');assert(affected);assert.equal(affected.bounds,null);
 assert(r.elements.some(e=>e.value==='owned public value'));assert(r.elements.some(e=>e.password===true));assert(!raw.includes('PC_QA_SECRET_NEVER_RETURN'));
 const protectedControl=r.elements.find(e=>e.password);assert.equal(protectedControl.name,'[password control]');assert.equal(protectedControl.automationId,'');assert.equal(protectedControl.value,undefined);
 const withoutValues=execFileSync(helper,[],{input:JSON.stringify({...args,includeValues:false}),encoding:'utf8'});assert(!withoutValues.includes('PC_QA_SECRET_NEVER_RETURN'));assert(!JSON.parse(withoutValues).elements.some(e=>'value' in e));
 const {includeValues,maxElements,...target}=args;
 const focused=JSON.parse(execFileSync(helper,[],{input:JSON.stringify({...target,action:'focus',name:protectedControl.name,role:protectedControl.role,elementId:protectedControl.elementId}),encoding:'utf8'}));assert.equal(focused.focused,true);
 let refused;try{execFileSync(helper,[],{input:JSON.stringify({...target,action:'set_text',name:protectedControl.name,role:protectedControl.role,elementId:protectedControl.elementId,text:'must not write'}),encoding:'utf8',stdio:['pipe','pipe','pipe']});}catch(e){refused=JSON.parse(e.stdout);}assert.equal(refused?.error?.code,'PASSWORD_CONTROL_UNAVAILABLE');
 let failed;try{execFileSync(helper,[],{input:JSON.stringify({...args,expectedPid:child.pid+1}),encoding:'utf8',stdio:['pipe','pipe','pipe']});}catch(e){failed=JSON.parse(e.stdout);}
 assert.equal(failed?.error?.code,'TARGET_REPLACED');
});
