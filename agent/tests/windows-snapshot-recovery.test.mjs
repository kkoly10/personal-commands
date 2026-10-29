import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn,execFileSync} from 'node:child_process';import {setTimeout as delay} from 'node:timers/promises';
import {ownedWindowsUI} from './fixtures/windows-ui.mjs';
import {matchesEnforcedCodeIntegrityBlock,recentEnforcedCodeIntegrityEvents} from './fixtures/windows-code-integrity.mjs';
test('native snapshot retains controls after optional geometry failure, excludes passwords, and rejects changed targets',{skip:process.platform!=='win32',timeout:45000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-snapshot-recovery-')),framework=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319'),compiler=path.join(framework,'csc.exe');let ui;
 t.after(async()=>{await ui?.close();await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 let source=await fs.readFile(fileURLToPath(new URL('../native/windows/DesktopAgent.cs',import.meta.url)),'utf8');
 const needle='item["bounds"]=Bounds(c.BoundingRectangle);';assert(source.includes(needle));
 source=source.replace(needle,'item["bounds"]=TestBounds(c.Name,c.BoundingRectangle);').replace(' static bool ProviderReadFailure',' static object TestBounds(string name,System.Windows.Rect bounds){if(name=="Record fixture")throw new InvalidOperationException("owned provider geometry failure");return Bounds(bounds);}\n static bool ProviderReadFailure');
 const helper=path.join(dir,'DesktopAgent.exe'),helperSource=path.join(dir,'DesktopAgent.cs');await fs.writeFile(helperSource,source);
 const refs=['System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(n=>path.join(framework,'WPF',n))];
 execFileSync(compiler,['/nologo','/target:exe','/platform:x64','/out:'+helper,...refs.map(r=>'/reference:'+r),helperSource]);
 ui=await ownedWindowsUI(path.join(dir,'effect.txt'),{mode:'unlabelled_password'});
 const args={action:'snapshot',expectedApp:ui.app,expectedPid:ui.child.pid,expectedWindowNumber:ui.windowNumber,maxElements:100,includeValues:true};
 const attemptedAt=new Date().toISOString();let raw;
 try{raw=execFileSync(helper,[],{input:JSON.stringify(args),encoding:'utf8'});}
 catch(error){
  if(error.code==='UNKNOWN'&&error.path===helper){
   const events=recentEnforcedCodeIntegrityEvents(attemptedAt);
   if(events.some(event=>matchesEnforcedCodeIntegrityBlock(event,helper,attemptedAt))){
    t.skip('Windows Code Integrity event 3077 blocked this newly compiled disposable DesktopAgent.exe; native snapshot behavior remains unqualified on this host');return;
   }
  }
  throw error;
 }
 const r=JSON.parse(raw);
 assert.equal(r.partial,true);assert(r.providerIssueCount>=1);assert(r.providerIssues.some(i=>i.field==='bounds'));
 const affected=r.elements.find(e=>e.name==='Record fixture');assert(affected);assert.equal(affected.bounds,null);
 assert(r.elements.some(e=>e.value==='owned public value'));assert(r.elements.some(e=>e.password===true));assert(!raw.includes('fixture-secret-never-return'));
 const protectedControl=r.elements.find(e=>e.password);assert.equal(protectedControl.name,'[password control]');assert.equal(protectedControl.automationId,'');assert.equal(protectedControl.value,undefined);
 const withoutValues=execFileSync(helper,[],{input:JSON.stringify({...args,includeValues:false}),encoding:'utf8'});assert(!withoutValues.includes('fixture-secret-never-return'));assert(!JSON.parse(withoutValues).elements.some(e=>'value' in e));
 const {includeValues,maxElements,...target}=args;
 const focused=JSON.parse(execFileSync(helper,[],{input:JSON.stringify({...target,action:'focus',name:protectedControl.name,role:protectedControl.role,elementId:protectedControl.elementId}),encoding:'utf8'}));assert.equal(focused.focused,true);
 let refused;try{execFileSync(helper,[],{input:JSON.stringify({...target,action:'set_text',name:protectedControl.name,role:protectedControl.role,elementId:protectedControl.elementId,text:'must not write'}),encoding:'utf8',stdio:['pipe','pipe','pipe']});}catch(e){refused=JSON.parse(e.stdout);}assert.equal(refused?.error?.code,'PASSWORD_INPUT_REQUIRES_FULL_CONTROL');
 let failed;try{execFileSync(helper,[],{input:JSON.stringify({...args,expectedPid:ui.child.pid+1}),encoding:'utf8',stdio:['pipe','pipe','pipe']});}catch(e){failed=JSON.parse(e.stdout);}
 assert.equal(failed?.error?.code,'TARGET_REPLACED');
});
