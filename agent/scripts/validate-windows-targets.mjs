// Product acceptance against a purpose-built app, with saved-file observations.
// No user apps, authentication dialogs, global settings or credentials touched.
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import assert from 'node:assert/strict';import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';import {windowsDesktop} from '../src/platform/windows.mjs';
import {cloudMcp} from './cloud-owner-client.mjs';
if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const root=fileURLToPath(new URL('../',import.meta.url)),cloud=process.argv.includes('--cloud');
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-window-acceptance-'));
const exe=path.join(directory,'PCWindowFixture.exe'),effect=path.join(directory,'effect.txt'),calls=[];
const mapping={app_list:'app.list',frontmost:'ui.frontmost',focus_app:'ui.focus_app',snapshot:'ui.snapshot',press:'ui.click_element',set_text:'ui.set_text',focus:'ui.focus_element',key:'ui.key',type:'ui.type',click_coordinates:'ui.click_coordinates'};
async function call(action,args={}){const requestId=randomUUID();try{const value=cloud?await cloudMcp('devices.call',{deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',tool:mapping[action],args,requestId}):await windowsDesktop({action,...args});calls.push({action,args,requestId,result:action==='app_list'?{...value,apps:value.apps.filter(w=>w.pid===fixture.pid)}:value});return value;}catch(e){calls.push({action,args,requestId,error:e.code});throw e;}}
execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:winexe','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/out:'+exe,path.join(root,'native/windows/WindowTargetFixture.cs')]);
const fixture=spawn(exe,[effect],{windowsHide:false,stdio:'ignore'});
let results;
try{
 const windows=async()=> (await call('app_list')).apps.filter(w=>w.pid===fixture.pid);
 async function find(suffix){for(let i=0;i<30;i++){const matches=(await windows()).filter(w=>w.window==='PC Window acceptance '+suffix);if(matches.length===1)return matches[0];await delay(100);}throw Error('Fixture window missing: '+suffix);}
 const target=w=>({expectedApp:w.app,expectedPid:w.pid,expectedWindowNumber:w.windowNumber});
 const main=await find('main');await call('press',{...target(main),name:'Open small fixture'});
 const small=await find('small');assert(small.bounds.width<500);assert.equal(small.coordinateSpace,'physical_screen_pixels');
 const mainSnapshot=await call('snapshot',{...target(main),maxElements:100});
 assert(!mainSnapshot.elements.some(e=>e.name==='Record fixture'),'A different owned window leaked into the selected main window');
 await assert.rejects(call('press',{...target(main),name:'Record fixture'}),{code:'ELEMENT_NOT_FOUND'});
 await call('focus_app',{app:main.app,expectedPid:main.pid,expectedWindowNumber:main.windowNumber});
 const snapshot=await call('snapshot',{...target(small),includeValues:true,maxElements:100});assert.equal(snapshot.windowNumber,small.windowNumber);
 assert.equal((await call('frontmost')).windowNumber,main.windowNumber,'A background snapshot stole foreground focus');
 assert(snapshot.elements.some(e=>e.name==='Fixture title'&&e.bounds?.width>0));
 await call('set_text',{...target(small),name:'Fixture title',text:'café 🧪'});
 await call('press',{...target(small),name:'Record fixture'});assert.equal(await fs.readFile(effect,'utf8'),'small:café 🧪');
 await assert.rejects(call('press',{...target(small),name:'Duplicate'}),{code:'ELEMENT_AMBIGUOUS'});
 const fresh=await call('snapshot',{...target(small),maxElements:100});const b=fresh.elements.find(e=>e.automationId==='duplicateB');assert(b?.elementId);
 await call('press',{...target(small),name:'Duplicate',elementId:b.elementId});assert.equal(await fs.readFile(effect,'utf8'),'small:B');
 await assert.rejects(call('press',{...target(small),expectedPid:small.pid+1000000,name:'Record fixture'}),{code:'TARGET_REPLACED'});assert.equal(await fs.readFile(effect,'utf8'),'small:B');
 await assert.rejects(call('press',{...target(small),expectedApp:'not-the-fixture.exe',name:'Record fixture'}),{code:'TARGET_MISMATCH'});
 await assert.rejects(call('press',{...target(small),expectedWindow:'wrong title',name:'Record fixture'}),{code:'TARGET_MISMATCH'});
 await assert.rejects(call('press',{...target(small),name:'Duplicate',elementId:'stale-element'}),{code:'ELEMENT_NOT_FOUND'});
 await assert.rejects(call('click_coordinates',{...target(small),x:-100000,y:-100000}),{code:'COORDINATES_OUTSIDE_DESKTOP'});
 assert.equal(await fs.readFile(effect,'utf8'),'small:B');
 await call('press',{...target(main),name:'Open large fixture'});const large=await find('large');assert(large.bounds.width>900);
 await call('set_text',{...target(large),name:'Fixture title',text:'large exact target'});await call('press',{...target(large),name:'Record fixture'});assert.equal(await fs.readFile(effect,'utf8'),'large:large exact target');
 await call('press',{...target(large),name:'Maximize fixture'});const maximized=await call('snapshot',{...target(large),maxElements:30});
 await call('focus_app',{app:small.app,expectedPid:small.pid,expectedWindowNumber:small.windowNumber});
 const restored=await call('focus_app',{app:large.app,expectedPid:large.pid,expectedWindowNumber:large.windowNumber});assert.equal(restored.maximized,true);assert.deepEqual(restored.bounds,maximized.bounds);
 await call('press',{...target(main),name:'Open modal fixture'});const modal=await find('modal');assert.equal(modal.ownerWindowNumber,main.windowNumber);
 await assert.rejects(call('press',{...target(main),name:'Open large fixture'}),{code:'WINDOW_BLOCKED_BY_MODAL'});
 await call('press',{...target(modal),name:'Cancel fixture'});assert.equal(await fs.readFile(effect,'utf8'),'modal:cancelled');assert(!(await windows()).some(w=>w.windowNumber===modal.windowNumber));
 await assert.rejects(call('press',{...target(modal),name:'Cancel fixture'}),{code:'TARGET_REPLACED'});
 results={ok:true,cloud,smallAndLarge:true,backgroundInspection:true,activateWithinAction:true,duplicateIdVerified:true,wrongPidRejected:true,maximizedGeometryPreserved:true,modalOwnerBlocked:true,modalCancelVerified:true,staleWindowRejected:true,calls};
 console.log(JSON.stringify(results));
}finally{
 fixture.kill();await new Promise(resolve=>{if(fixture.exitCode!==null)return resolve();fixture.once('close',resolve);setTimeout(resolve,3000).unref();});
 await fs.rm(directory,{recursive:true,force:true});
}
