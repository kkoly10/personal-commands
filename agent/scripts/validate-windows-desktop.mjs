// Product integration test: operates only the purpose-built fixture, never a
// user application. Assertions inspect the fixture's independent saved output.
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {windowsDesktop} from '../src/platform/windows.mjs';import {setTimeout as delay} from 'node:timers/promises';
if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const root=fileURLToPath(new URL('../',import.meta.url)),dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-desktop-acceptance-')),exe=path.join(dir,'PCAcceptanceFixture.exe'),saved=path.join(dir,'effect.txt');
execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:winexe','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/out:'+exe,path.join(root,'native/windows/AcceptanceFixture.cs')]);
const fixture=spawn(exe,[saved],{windowsHide:false,stdio:['ignore','pipe','pipe']});let fixtureError='';fixture.stderr.on('data',d=>fixtureError+=d);const target={expectedApp:'PCAcceptanceFixture.exe',expectedWindow:'Personal Commands Acceptance Fixture'};
try{
 for(let i=0;i<30;i++){if(fixture.exitCode!==null)throw Error('Fixture exited: '+fixture.exitCode+' '+fixtureError);if((await windowsDesktop({action:'app_list'})).apps.some(w=>w.pid===fixture.pid))break;await delay(100);}
 const focus=await windowsDesktop({action:'focus_app',app:target.expectedApp,expectedWindow:target.expectedWindow});assert.equal(focus.pid,fixture.pid);
 const snap=await windowsDesktop({action:'snapshot',...target,includeValues:true});assert(snap.elements.some(e=>e.name==='Acceptance text'));assert(!JSON.stringify(snap).includes('fixture-secret-never-return'));
 await assert.rejects(windowsDesktop({action:'press',...target,name:'Duplicate'}),{code:'ELEMENT_AMBIGUOUS'});
 await assert.rejects(windowsDesktop({action:'set_text',...target,expectedWindow:'wrong-window',name:'Acceptance text',text:'wrong'}),{code:'TARGET_MISMATCH'});
 await assert.rejects(windowsDesktop({action:'set_text',...target,name:'Protected fixture',text:'wrong'}),{code:'PASSWORD_CONTROL_UNAVAILABLE'});
 const value='Windows native acceptance — café 🧪';const written=await windowsDesktop({action:'set_text',...target,name:'Acceptance text',text:value});assert.equal(written.verified,true);
 await windowsDesktop({action:'press',...target,name:'Record fixture'});assert.equal(await fs.readFile(saved,'utf8'),value);
 await windowsDesktop({action:'focus',...target,name:'Acceptance text'});await windowsDesktop({action:'key',...target,key:'End'});await windowsDesktop({action:'type',...target,text:' + keyboard ✓'});await windowsDesktop({action:'press',...target,name:'Record fixture'});assert.equal(await fs.readFile(saved,'utf8'),value+' + keyboard ✓');
 console.log(JSON.stringify({nativeUi:true,semanticActionVerified:true,unicodeKeyboardVerified:true,ambiguousTargetsRejected:true,wrongWindowRejected:true,passwordValueOmitted:true,fixturePid:fixture.pid}));
}finally{fixture.kill();await delay(200);await fs.rm(dir,{recursive:true,force:true});}
