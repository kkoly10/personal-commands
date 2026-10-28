import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {windowsDesktop} from '../src/platform/windows.mjs';
import {ownedWindowsUI} from './fixtures/windows-ui.mjs';
import {matchesEnforcedCodeIntegrityBlock,recentEnforcedCodeIntegrityEvents} from './fixtures/windows-code-integrity.mjs';

const win=process.platform==='win32';
const hash=value=>createHash('sha256').update(value).digest('hex');
const secret=()=> 'synthetic acknowledgment caf\u00e9 \ud83e\uddea '+randomUUID();
async function until(fn,label){
 for(let i=0;i<60;i++){const value=await fn();if(value)return value;await delay(50);}
 throw Error('Owned password fixture did not settle: '+label);
}
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-password-ack-')),effect=path.join(dir,'password-hash.txt');let ui;
 t.after(async()=>{try{await ui?.close();}finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}});
 ui=await ownedWindowsUI(effect,{mode:'credential_echo_title'});
 const target={expectedApp:ui.app,expectedPid:ui.child.pid,expectedWindowNumber:ui.windowNumber};
 await windowsDesktop({action:'focus_app',app:ui.app,...target});
 const snapshot=()=>windowsDesktop({action:'snapshot',...target,includeValues:true,maxElements:100});
 const first=await snapshot();assert.equal(first.window,'Personal Commands Acceptance Fixture');
 const field=first.elements.find(e=>e.password&&e.role==='Edit');assert(field);
 const record=async()=>{await windowsDesktop({action:'press',...target,name:'Record fixture'});return fs.readFile(effect,'utf8');};
 return {dir,effect,ui,target,field,snapshot,record};
}
function assertSafeAcknowledgement(value,target,excluded){
 assert.equal(value.secureInput,true);assert.equal(value.secretReturned,false);assert.equal(value.submissionRequested,false);
 assert.equal(value.target.pid,target.expectedPid);assert.equal(value.target.windowNumber,target.expectedWindowNumber);
 assert.equal(Object.hasOwn(value.target,'window'),false);
 const serialized=JSON.stringify(value);
 for(const text of excluded)assert.equal(serialized.includes(text),false,'password input acknowledgement contains fixture content');
 assert.equal(serialized.includes('Personal Commands Password Echo:'),false);
}
async function compiledHelper(t,needle,replacement){
 // Reuse the exact disposable-helper path contract of the established Code
 // Integrity matcher. No installed native component is replaced or signed.
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-snapshot-recovery-password-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const source=await fs.readFile(fileURLToPath(new URL('../native/windows/DesktopAgent.cs',import.meta.url)),'utf8');
 assert.equal(source.split(needle).length-1,1,'fault injection must match exactly one candidate source location');
 const helper=path.join(dir,'DesktopAgent.exe'),sourceFile=path.join(dir,'DesktopAgent.cs');
 await fs.writeFile(sourceFile,source.replace(needle,replacement));
 const framework=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319');
 const refs=['System.dll','System.Core.dll','System.Web.Extensions.dll','System.Windows.Forms.dll','System.Drawing.dll',...['UIAutomationClient.dll','UIAutomationTypes.dll','WindowsBase.dll'].map(name=>path.join(framework,'WPF',name))];
 execFileSync(path.join(framework,'csc.exe'),['/nologo','/target:exe','/platform:x64','/out:'+helper,...refs.map(ref=>'/reference:'+ref),sourceFile],{windowsHide:true,stdio:'pipe'});
 const attemptedAt=new Date().toISOString(),check=spawnSync(helper,[],{input:JSON.stringify({action:'contract'}),encoding:'utf8',windowsHide:true,timeout:15000});
 if(check.error){
  if(check.error.code==='UNKNOWN'&&check.error.path===helper&&recentEnforcedCodeIntegrityEvents(attemptedAt).some(event=>matchesEnforcedCodeIntegrityBlock(event,helper,attemptedAt))){
   t.skip('A fresh exact-path Windows Code Integrity event 3077 blocked the disposable password helper; native fault behavior remains unqualified on this host');return null;
  }
  throw check.error;
 }
 assert.equal(check.status,0,'disposable candidate helper failed its contract check');
 assert.equal(JSON.parse(check.stdout.trim().replace(/^\uFEFF/,'')).protocolVersion,1);
 return request=>{
  const result=spawnSync(helper,[],{input:JSON.stringify(request),encoding:'utf8',windowsHide:true,timeout:15000});
  if(result.error)throw result.error;
  return {status:result.status,raw:result.stdout+result.stderr,value:JSON.parse(result.stdout.trim().replace(/^\uFEFF/,''))};
 };
}

test('secure Windows write acknowledgements exclude password-reflecting window titles', {skip:!win,timeout:60000},async t=>{
 const f=await fixture(t),text=secret(),suffix=' appended \u03a9',initial=await f.record();
 const written=await windowsDesktop({action:'set_text',...f.target,name:f.field.name,role:f.field.role,elementId:f.field.elementId,text,allowPasswordInput:true});
 assert.equal(written.written,true);assert.equal(written.verified,false);
 assertSafeAcknowledgement(written,f.target,[text,'fixture-secret-never-return']);
 await until(async()=>(await windowsDesktop({action:'frontmost',...f.target})).window==='Personal Commands Password Echo: '+text,'set-text reflected title');
 assert.equal(await fs.readFile(f.effect,'utf8'),initial,'set_text must not submit the fixture');
 assert.equal(await f.record(),hash(text));
 await windowsDesktop({action:'focus',...f.target,name:f.field.name,role:f.field.role,elementId:f.field.elementId});
 await windowsDesktop({action:'key',...f.target,key:'End'});
 const typed=await windowsDesktop({action:'type',...f.target,text:suffix,allowPasswordInput:true});
 assert.equal(typed.typed,true);assert.equal(typed.executionVerified,false);
 assertSafeAcknowledgement(typed,f.target,[text,suffix,text+suffix]);
 await until(async()=>(await windowsDesktop({action:'frontmost',...f.target})).window==='Personal Commands Password Echo: '+text+suffix,'typed reflected title');
 assert.equal(await fs.readFile(f.effect,'utf8'),hash(text),'type must not submit the fixture');
 assert.equal(await f.record(),hash(text+suffix));
});

test('a password provider throwing after SetValue reports only a fixed uncertain code without retry', {skip:!win,timeout:60000},async t=>{
 const needle='value.SetValue(S(a,"text"));';
 const invoke=await compiledHelper(t,needle,needle+'throw new InvalidOperationException(S(a,"text"));');if(!invoke)return;
 const f=await fixture(t),text=secret(),initial=await f.record();
 const result=invoke({action:'set_text',...f.target,name:f.field.name,role:f.field.role,elementId:f.field.elementId,text,allowPasswordInput:true});
 assert.equal(result.status,1);assert.equal(result.value.error.code,'PASSWORD_WRITE_OUTCOME_UNCERTAIN');
 assert.equal(result.raw.includes(text),false,'provider exception must not echo the password');
 assert.equal(Object.hasOwn(result.value,'target'),false);
 assert.equal(await fs.readFile(f.effect,'utf8'),initial,'an uncertain write must not submit');
 await until(async()=>(await fs.readFile(f.effect+'.password-changes','utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;}))==='1','single SetValue effect');
 assert.equal(await f.record(),hash(text));
 assert.equal(await fs.readFile(f.effect+'.password-changes','utf8'),'1','a provider exception must not trigger another write');
});

test('same-window focus replacement immediately before type recheck prevents password input', {skip:!win,timeout:60000},async t=>{
 const needle='SameFocus(target,a,identity);if(secure)';
 const replacement='var replacement=Find(target,new Dictionary<string,object>{{"name","Acceptance text"}});string replacementIdentity=String.Join(".",replacement.GetRuntimeId());replacement.SetFocus();bool replacementReady=false;for(int i=0;i<20;i++){var replacementFocus=AutomationElement.FocusedElement;if(replacementFocus!=null&&String.Join(".",replacementFocus.GetRuntimeId())==replacementIdentity){replacementReady=true;break;}System.Threading.Thread.Sleep(25);}if(!replacementReady)throw Fail("OWNED_TEST_REPLACEMENT_FOCUS_UNAVAILABLE");'+needle;
 const invoke=await compiledHelper(t,needle,replacement);if(!invoke)return;
 const f=await fixture(t),text=secret(),initial=await f.record();
 await windowsDesktop({action:'focus',...f.target,name:f.field.name,role:f.field.role,elementId:f.field.elementId});
 const result=invoke({action:'type',...f.target,text,allowPasswordInput:true});
 assert.equal(result.status,1);assert.equal(result.value.error.code,'FOCUS_TARGET_MISMATCH');
 assert.equal(result.raw.includes(text),false);
 assert.equal(await f.record(),initial);
 assert.equal(await fs.readFile(f.effect+'.password-changes','utf8').catch(error=>{if(error.code==='ENOENT')return '0';throw error;}),'0');
 const after=await f.snapshot(),plain=after.elements.find(e=>e.name==='Acceptance text'&&e.role==='Edit');assert(plain);
 assert.equal(plain.value,'','focus replacement must not receive the password');
});
