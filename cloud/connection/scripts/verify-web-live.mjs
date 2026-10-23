// Explicit opt-in acceptance against the owner's existing hub and two owned
// fixture files. No tokens, cookies, profiles or entered secrets are evidence.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {randomUUID, createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {BrowserSessions} from '../../../agent/src/browser/sessions.mjs';
import {windowsHelper} from '../../../agent/src/platform/windows.mjs';
import {BrowserConnection} from '../../../agent/src/platform/windows-browser.mjs';

const sendProtocol = BrowserConnection.prototype.send;
BrowserConnection.prototype.send = async function(method, ...args) {
  try { return await sendProtocol.call(this, method, ...args); }
  catch (error) { error.browserCommand ??= method; throw error; }
};

if (!process.argv.includes('--live')) throw Error('Use --live for the explicitly owned acceptance fixture.');
const root=fileURLToPath(new URL('../../../',import.meta.url));
// Chromium CacheStorage on this Windows installation fails on long nested
// profile paths. Keep the owned test profile below MAX_PATH; do not alter the
// user's browser, registry, permissions or installed Personal Commands agent.
const runtimeParent=process.platform==='win32'?path.join(path.parse(os.tmpdir()).root,'PCWebQA'):os.tmpdir();
await fs.mkdir(runtimeParent,{recursive:true});
const runtime=await fs.mkdtemp(path.join(runtimeParent,'run-'));
const manager=new BrowserSessions({stateDir:runtime,headless:true});
const owner={ownerClientId:'owned-web-acceptance',actorKind:'ai'};
const origin=process.env.PC_WEB_TEST_ORIGIN??'http://127.0.0.1:4319';
if(!['http://127.0.0.1:4319','https://'+new URL(origin).hostname].includes(origin))throw Error('Use the owned loopback preview or an explicit HTTPS preview origin.');
const evidence=process.env.PC_WEB_TEST_EVIDENCE?path.resolve(root,process.env.PC_WEB_TEST_EVIDENCE):path.join(root,'docs/evidence/2026-10-23/webapp',origin.startsWith('https:')?'vercel-preview':'');
if(!evidence.startsWith(path.join(root,'docs/evidence')+path.sep))throw Error('Live evidence must stay inside this repository evidence directory.');
const vault=JSON.parse(await windowsHelper('secret',await fs.readFile(path.join(os.homedir(),'.personal-commands-device/cloud-service.dpapi'),'utf8'),['-Action','unprotect']));
let key=vault.owner;
if(typeof key!=='string'||key.length<24)throw Error('Existing owner connection is unavailable.');
const report={at:new Date().toISOString(),origin,source:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),boundaries:[],screenshots:[],limitations:['Headless Chromium responsive test, not physical iPhone/cellular qualification.','Existing hub execution identity; no human-actor override or live desktop stream.'],cleanup:{}};
let binding,session;
const progress=stage=>process.stdout.write(JSON.stringify({stage})+'\n');
const read=()=>manager.evaluate(session,'({text:document.body.innerText.slice(0,30000),response:document.querySelector(".result-body")?.textContent??null,selected:document.querySelector("#device-picker")?.value??null,overflow:document.documentElement.scrollWidth>innerWidth,width:innerWidth,height:innerHeight})');
async function until(predicate,label,timeout=65000){const end=Date.now()+timeout;while(Date.now()<end){try{const value=await read();if(predicate(value))return value;}catch(error){if(!['BROWSER_PROTOCOL_FAILED','BROWSER_OBSERVATION_STALE'].includes(error.code))throw error;}await delay(150);}throw Error('Timed out: '+label);}
async function act(action){const o=await manager.observe(binding,owner);return manager.act({...binding,operationId:randomUUID(),observationId:o.observationId,action},owner);}
async function control(role,name,kind='click',text){
 const observation=await manager.observe(binding,owner);const node=observation.nodes.find(n=>n.role===role&&(typeof name==='string'?n.name===name:name.test(n.name)));
 if(!node)throw Error('Missing owned control: '+String(name));
 return manager.act({...binding,operationId:randomUUID(),observationId:observation.observationId,action:{kind,ref:node.ref,...(kind==='type'?{text}:{}),...(kind==='select'?{value:text}:{})}},owner);
}
async function navigate(suffix){await act({kind:'navigate',url:origin+'/app/'+suffix});await until(v=>v.text.includes('Connected to your hub'),'authenticated workspace');}
async function screenshot(name){const frame=await manager.capture(binding,owner);await fs.writeFile(path.join(evidence,name),frame.bytes);report.screenshots.push({file:name,width:frame.width,height:frame.height,sha256:createHash('sha256').update(frame.bytes).digest('hex')});}
async function chooseDevice(id){await control('combobox','Selected computer','select',id);await until(v=>v.selected===id&&v.text.includes('Run on ')&&!v.text.includes('Reading current abilities'),'selected native catalog');}
async function runTool(name,id,fields){
 await navigate('#action/'+name);await until(v=>v.text.includes('Run on '),'action form');if((await read()).selected!==id)await chooseDevice(id);
 for(const [name,text]of Object.entries(fields))await control('textbox',name,'type',text);
 const before=await manager.observe(binding,owner),button=before.nodes.find(n=>n.role==='button'&&n.name.startsWith('Run on '));if(!button)throw Error('Action is unavailable.');
 await manager.act({...binding,operationId:randomUUID(),observationId:before.observationId,action:{kind:'click',ref:button.ref}},owner);
 const result=await until(v=>v.response!==null&&!v.text.includes('Working on this computer'),'native result');let parsed;try{parsed=JSON.parse(result.response);}catch{throw Error('Native response was not structured.');}
 if(parsed.error)throw Error('Native refusal: '+parsed.error.code);return parsed;
}
try{
 await fs.mkdir(evidence,{recursive:true});progress('launch owned browser');
 const opened=await manager.open({profileId:'web-acceptance',operationId:randomUUID(),url:origin+'/app/',width:1440,height:1000},owner);binding={sessionId:opened.sessionId};session=manager.session(binding,owner);
 let dispatchCount=0;session.connection.on('Network.requestWillBeSent',(p,id)=>{if(id===session.cdpSession&&p.request.method==='POST'&&new URL(p.request.url).pathname==='/app/api/call')dispatchCount++;});await session.send('Network.enable');
 await until(v=>v.text.includes('Connect your workspace'),'workspace entry');
 await control('textbox','Connection key','type',key);
 const guarded=await manager.observe(binding,owner);assert(!JSON.stringify(guarded).includes(key),'Protected key must not appear in observation');key=null;
 await control('button','Open workspace');await until(v=>v.text.includes('Komlan’s Windows PC')&&v.text.includes('Komlan’s Mac'),'actual device inventory');
 report.boundaries.push({name:'browser login -> app API -> existing live hub inventory',passed:true});progress('live device inventory loaded');
 await screenshot('06-desktop-overview.jpg');
 const win='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf',mac='944ba56a-aa36-4e55-90d5-e3c143c5f5d5',nonce=randomUUID();
 const directory=path.join(root,'output/webapp-live');await fs.mkdir(directory,{recursive:true});
 const winFile=path.join(directory,'browser-owned-'+nonce+'.txt'),text='Web workspace — café 日本語 '+nonce;
 const written=await runTool('filesystem.write',win,{Path:winFile,Content:text});assert.equal(await fs.readFile(winFile,'utf8'),text);
 report.boundaries.push({name:'browser form -> web API -> live Windows worker -> independently read file',passed:true,requestId:written.requestId,path:winFile,sha256:createHash('sha256').update(text).digest('hex')});progress('Windows Unicode write verified');
 await screenshot('07-windows-action.jpg');
 const macDirectory='/Users/komlankouhikocrecyolympe/Documents/PC-WebApp-Acceptance-20261023';
 await runTool('filesystem.mkdir',mac,{Path:macDirectory});
 const macFile=macDirectory+'/browser-owned-'+nonce+'.txt';
 const macWrite=await runTool('filesystem.write',mac,{Path:macFile,Content:text});
 const macRead=await runTool('filesystem.read',mac,{Path:macFile});assert.equal(macRead.text??macRead.content,text);
 report.boundaries.push({name:'same browser -> selected Mac -> Unicode write -> independent native read',passed:true,requestId:macWrite.requestId,path:macFile,sha256:createHash('sha256').update(text).digest('hex')});progress('Mac selection and Unicode readback verified');
 await screenshot('08-mac-action.jpg');
 await navigate('#overview');await until(v=>v.text.includes('Your computers. One workspace.'),'overview');
 await act({kind:'resize',width:390,height:844});await delay(100);const mobile=await read();assert.equal(mobile.width,390);assert.equal(mobile.overflow,false);
 await screenshot('09-mobile-overview.jpg');report.boundaries.push({name:'390 x 844 responsive layout without horizontal overflow',passed:true});
 const beforeReconnect=dispatchCount,winModifiedAt=(await fs.stat(winFile)).mtimeMs;
 progress('inspect actual worker and offline cache');
 const cacheReply=await session.send('Runtime.evaluate',{expression:'Promise.race([(async()=>{await navigator.serviceWorker.ready;const names=await caches.keys();const paths=[];for(const name of names){const cache=await caches.open(name);for(const r of await cache.keys())paths.push(new URL(r.url).pathname);}return {controlled:!!navigator.serviceWorker.controller,paths};})(),new Promise((_,reject)=>setTimeout(()=>reject(Error("Offline shell did not become ready")),8000))])',awaitPromise:true,returnByValue:true});
 if(cacheReply.exceptionDetails)throw Error('Could not inspect the service worker cache.');const cached=cacheReply.result.value;
 assert(cached.paths.length>10);assert(!cached.paths.some(p=>p.startsWith('/app/api/')));report.cache={controlled:cached.controlled,assetCount:cached.paths.length,privateResponsesCached:false};
 await session.send('Network.enable');await session.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
 await session.send('Page.reload',{ignoreCache:false});await until(v=>v.text.includes("You're offline."),'actual offline shell');
 const offline=await read();assert(!offline.text.includes(text));assert(offline.text.includes('Reconnect before running actions'));
 await screenshot('10-offline-shell.jpg');report.boundaries.push({name:'actual Chromium offline reload serves generic shell without private results or queued actions',passed:true});progress('offline shell and cache exclusions verified');
 await session.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await until(v=>v.text.includes('Connected to your hub')&&v.text.includes('Komlan’s Mac'),'reconnect without action replay');
 assert.equal(dispatchCount,beforeReconnect,'Offline/reconnect must not repeat an action POST');assert.equal((await fs.stat(winFile)).mtimeMs,winModifiedAt);report.reconnect={nativeActionPostsBefore:beforeReconnect,nativeActionPostsAfter:dispatchCount,ownedFileModifiedAgain:false};
 await act({kind:'resize',width:1440,height:1000});
 await control('button','Switch color theme');assert.equal(await manager.evaluate(session,'document.documentElement.dataset.theme'),'dark');await screenshot('11-dark-overview.jpg');await control('button','Switch color theme');
 await navigate('#connections');assert((await read()).text.includes('/mcp/hub'));await screenshot('12-connections.jpg');
 await navigate('#overview');await control('button','Add computer');assert((await read()).text.includes('Create setup link'));await screenshot('13-add-computer.jpg');await control('button','Close');
 const manifest=await session.send('Page.getAppManifest');assert(manifest.url.endsWith('/app/manifest.webmanifest'));assert.equal(manifest.errors.filter(x=>x.critical).length,0);report.manifest={criticalErrors:0};
 await control('button','Disconnect this browser');await until(v=>v.text.includes('Connect your workspace'),'sign out');report.boundaries.push({name:'browser disconnect clears private UI and native controls',passed:true});
 report.cleanup.sessionDisconnected=true;
}catch(error){report.failure={code:error.code??null,message:error.message,browserCommand:error.browserCommand??null};throw error;}
finally{
 key=null;try{await manager.shutdown();report.cleanup.ownedBrowserClosed=true;}catch(error){report.cleanup.browserError=error.code??'UNCONFIRMED';}
 // Only remove the exact newly created test runtime inside the OS temp root.
 const resolved=path.resolve(runtime),temp=path.resolve(runtimeParent);if(resolved.startsWith(temp+path.sep)&&path.basename(resolved).startsWith('run-')){await fs.rm(resolved,{recursive:true,force:true});report.cleanup.testProfileRemoved=true;}
 await fs.writeFile(path.join(evidence,'live-acceptance.json'),JSON.stringify(report,null,2)+'\n');
 process.stdout.write(JSON.stringify({ok:!report.failure,boundaries:report.boundaries.length,screenshots:report.screenshots.map(s=>s.file),cleanup:report.cleanup})+'\n');
}
