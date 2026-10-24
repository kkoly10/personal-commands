// Actual WebKit mobile viewport/touch, actual device media. Emulated chat host.
// Pass the already installed Playwright module path; no download or paid service.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const [modulePath,url='http://127.0.0.1:4320',output='output/playwright/agent-first-phone',mode='full']=process.argv.slice(2);
assert(['full','reconcile-enter-only'].includes(mode),'Declare the actual operator flow');
const {webkit,devices}=createRequire(import.meta.url)(modulePath),root=path.resolve(output);await fs.mkdir(root,{recursive:true});
const browser=await webkit.launch({headless:true}),context=await browser.newContext({...devices['iPhone 13'],viewport:{width:390,height:844}}),page=await context.newPage(),errors=[],wire=[];
page.on('websocket',socket=>{socket.on('framereceived',event=>{try{const v=JSON.parse(event.payload);wire.push({at:Date.now(),direction:'received',type:v.type,...(v.id?{id:v.id}:{}),...(v.error?{error:v.error.code}:{}),...(v.value?{controller:v.value.controller,leaseEpoch:v.value.leaseEpoch,delivered:v.value.delivered}:{}),...(v.frame?{pageId:v.frame.pageId,documentGeneration:v.frame.documentGeneration}: {})})}catch{}});socket.on('framesent',event=>{try{const v=JSON.parse(event.payload);if(v.type!=='authenticate')wire.push({at:Date.now(),direction:'sent',type:v.type,id:v.id,action:v.action,eventKind:v.args?.event?.kind,sequence:v.args?.sequence})}catch{}});socket.on('close',()=>wire.push({at:Date.now(),type:'socket_closed'}))});
page.on('pageerror',e=>errors.push(e.message));let phase='starting';
const write=async(value)=>{phase=value.phase;await fs.writeFile(path.join(root,'phase.json'),JSON.stringify({at:new Date().toISOString(),...value},null,2)+'\n');console.log(JSON.stringify(value));};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const waitSignal=async name=>{const until=Date.now()+180000;while(Date.now()<until){try{await fs.access(path.join(root,name));return;}catch{}await delay(250);}throw Error('Acceptance signal timeout: '+name);};
const bounds=async frame=>{const result={};for(const id of ['url','expand','take','type','return','text','send']){const el=frame.locator('#'+id);if(await el.isVisible())result[id]=await el.boundingBox();}return result;};
try{
 const baseline=await (await page.request.get(url+'/api/events')).json(),priorContinuations=baseline.events.filter(e=>e.kind==='continuation').length;
 await page.goto(url,{waitUntil:'domcontentloaded'});const frame=page.frameLocator('#app');
 await frame.locator('#screen').waitFor({state:'visible',timeout:30000});
 await frame.locator('#expand').tap();if(await frame.locator('#take').isVisible())await frame.locator('#take').tap();await frame.locator('#type').waitFor({state:'visible'});
 await page.screenshot({path:path.join(root,'connected-takeover.png')});await write({phase:'human_control_ready',geometry:await bounds(frame),userAgent:devices['iPhone 13'].userAgent,viewport:{width:390,height:844},realNativeBrowser:true,realChatHost:false,physicalPhone:false});
 if(mode==='full'){
 await waitSignal('check-human-control.done');
 await context.setOffline(true);await page.goto('about:blank');await delay(1500);await page.screenshot({path:path.join(root,'offline.png')});await write({phase:'offline',state:'Operator page closed while network offline; real viewer socket disposed.'});
 await waitSignal('check-offline-control.done');
 await context.setOffline(false);await page.goto(url,{waitUntil:'domcontentloaded'});await frame.locator('#screen').waitFor({state:'visible',timeout:30000});
 await frame.locator('#type').waitFor({state:'visible',timeout:30000});await frame.locator('#expand').tap();
 }await frame.locator('#type').tap();if(mode==='full')await frame.locator('#text').fill('584213');
 const g=await bounds(frame);assert(g.url&&g.text&&g.send&&g.return,'Address, draft, Send and Done remain visible');
 for(const name of ['url','text','send','return']){assert(g[name].y>=59-1,name+' below phone top area');assert(g[name].y+g[name].height<=844-112+1,name+' above composer area');}
 if(mode==='full'){await frame.locator('#send').tap();await frame.locator('#text').waitFor({state:'visible'});const until=Date.now()+15000;while(Date.now()<until){wire.push({at:Date.now(),type:'ui_after_send',message:await frame.locator('#message').textContent(),state:await frame.locator('#state').textContent(),draftLength:(await frame.locator('#text').inputValue()).length,enterDisabled:!(await frame.locator('#enter').isEnabled())});if(await frame.locator('#enter').isEnabled())break;await delay(250);}}
 await frame.locator('#keys').locator('summary').tap();await frame.locator('#enter').tap();
 await page.screenshot({path:path.join(root,'verification-submitted.png')});await write({phase:'verification_submitted',geometry:g});
 await waitSignal('check-verification.done');
 await frame.locator('#return').tap();await delay(1200);await page.screenshot({path:path.join(root,'handed-back.png')});
 const events=await (await page.request.get(url+'/api/events')).json();assert.equal(events.events.filter(e=>e.kind==='continuation').length-priorContinuations,1,'One host-accepted continuation only');
 const result={phase:'done',mode,closedAndReopenedViewer:mode==='full',reconciledExistingText:mode==='reconcile-enter-only',realNativeBrowser:true,realChatHost:false,physicalPhone:false,webkitVersion:browser.version(),viewport:{width:390,height:844},touch:true,geometry:g,continuations:1,pageErrors:errors};assert.deepEqual(errors,[]);await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(result,null,2)+'\n');await write(result);
}catch(error){await page.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});let ui;try{const f=page.frameLocator('#app');ui={message:await f.locator('#message').textContent(),state:await f.locator('#state').textContent(),owner:await f.locator('#owner').textContent(),geometry:await bounds(f),controls:await f.locator('button').evaluateAll(xs=>xs.map(x=>({id:x.id,disabled:x.disabled,hidden:x.hidden,text:x.textContent})))}}catch{}await write({phase:'failed',previousPhase:phase,error:error.message,pageErrors:errors,ui});process.exitCode=1;}finally{await fs.writeFile(path.join(root,'wire.json'),JSON.stringify(wire,null,2)+'\n');await context.close();await browser.close();}
