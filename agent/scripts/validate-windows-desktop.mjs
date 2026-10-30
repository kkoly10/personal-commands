// Product integration test: operates only the purpose-built fixture, never a
// user application. Assertions inspect the fixture's independent saved output.
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {windowsDesktop,windowsHelper} from '../src/platform/windows.mjs';import {setTimeout as delay} from 'node:timers/promises';import {randomUUID} from 'node:crypto';
if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const root=fileURLToPath(new URL('../',import.meta.url));const acceptance=path.join(os.homedir(),'PersonalCommands/acceptance');await fs.mkdir(acceptance,{recursive:true});const dir=await fs.mkdtemp(path.join(acceptance,'desktop-')),exe=path.join(dir,'PCAcceptanceFixture.exe'),saved=path.join(dir,'effect.txt');
const cloud=process.argv.includes('--cloud');let owner;
if(cloud)owner=JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(os.homedir(),'.personal-commands-device/cloud-service.dpapi'),'utf8'),['-Action','unprotect']));
const mapping={app_list:'app.list',focus_app:'ui.focus_app',snapshot:'ui.snapshot',press:'ui.click_element',set_text:'ui.set_text',focus:'ui.focus_element',key:'ui.key',type:'ui.type'};
async function desktop(input){
 if(!cloud)return windowsDesktop(input);const {action,...args}=input;
 const response=await fetch('https://personal-commands-connection.vercel.app/mcp',{method:'POST',headers:{authorization:'Bearer '+owner.owner,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'devices.call',arguments:{deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',tool:mapping[action],args,requestId:randomUUID()}}})});
 const raw=await response.text(),payload=JSON.parse(raw.includes('data:')?raw.split('\n').findLast(l=>l.startsWith('data:')).slice(5):raw);if(payload.error)throw Error(payload.error.message);const result=JSON.parse(payload.result.content.filter(c=>c.type==='text').at(-1).text);if(result.error)throw Object.assign(Error(result.error.message),{code:result.error.code});return result;
}
execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:winexe','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/out:'+exe,path.join(root,'native/windows/AcceptanceFixture.cs')]);
const fixture=spawn(exe,[saved],{windowsHide:false,stdio:['ignore','pipe','pipe']});let fixtureError='';fixture.stderr.on('data',d=>fixtureError+=d);const target={expectedApp:'PCAcceptanceFixture.exe',expectedWindow:'Personal Commands Acceptance Fixture'};
try{
 for(let i=0;i<30;i++){if(fixture.exitCode!==null)throw Error('Fixture exited: '+fixture.exitCode+' '+fixtureError);if((await desktop({action:'app_list'})).apps.some(w=>w.pid===fixture.pid))break;await delay(100);}
 const focus=await desktop({action:'focus_app',app:target.expectedApp,expectedWindow:target.expectedWindow});assert.equal(focus.pid,fixture.pid);
 await assert.rejects(desktop({action:'focus_app',app:target.expectedApp,expectedPid:fixture.pid+1000000}),{code:'TARGET_REPLACED'});
 const snap=await desktop({action:'snapshot',...target,includeValues:true});assert(snap.elements.some(e=>e.name==='Acceptance text'));assert(!JSON.stringify(snap).includes('fixture-secret-never-return'));
 await assert.rejects(desktop({action:'press',...target,name:'Duplicate'}),{code:'ELEMENT_AMBIGUOUS'});
 const duplicate=snap.elements.find(e=>e.automationId==='duplicateSecond');assert(duplicate?.elementId);
 await desktop({action:'press',...target,name:'Duplicate',role:'Button',elementId:duplicate.elementId});assert.equal(await fs.readFile(saved,'utf8'),'duplicate-second');
 await assert.rejects(desktop({action:'set_text',...target,expectedWindow:'wrong-window',name:'Acceptance text',text:'wrong'}),{code:'TARGET_MISMATCH'});
 const protectedField=snap.elements.find(e=>e.password===true||e.secureInput===true);assert(protectedField);assert.equal(protectedField.name,'[password control]');assert.equal(protectedField.value,undefined);
 const value='Windows native acceptance — café 🧪';const written=await desktop({action:'set_text',...target,name:'Acceptance text',text:value});assert.equal(written.verified,true);
 await desktop({action:'press',...target,name:'Record fixture'});assert.equal(await fs.readFile(saved,'utf8'),value);
 await desktop({action:'focus',...target,name:'Acceptance text'});await desktop({action:'key',...target,key:'End'});await desktop({action:'type',...target,text:' + keyboard ✓'});await desktop({action:'press',...target,name:'Record fixture'});assert.equal(await fs.readFile(saved,'utf8'),value+' + keyboard ✓');
 console.log(JSON.stringify({cloud,nativeUi:true,semanticActionVerified:true,unicodeKeyboardVerified:true,ambiguousTargetsRejected:true,wrongWindowRejected:true,passwordValueOmitted:true,fixturePid:fixture.pid}));
}finally{fixture.kill();await delay(200);await fs.rm(dir,{recursive:true,force:true});}
