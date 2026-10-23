// Installed-product acceptance. Operates only locally served fixture pages in
// Personal Commands browser profiles, via the actual cloud MCP device route.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {cloudMcp} from './cloud-owner-client.mjs';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';
import {windowsHelper,windowsDesktop} from '../src/platform/windows.mjs';

if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
const deviceId=process.env.PC_ACCEPTANCE_DEVICE_ID??'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf';
let submitted=null;
const server=http.createServer(async(req,res)=>{
  if(req.method==='POST'&&req.url==='/record'){const chunks=[];for await(const c of req)chunks.push(c);submitted=new URLSearchParams(Buffer.concat(chunks).toString('utf8')).get('value');}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
  res.end(`<!doctype html><title>Personal Commands Browser Fixture ${req.url}</title><h1>Owned browser acceptance ${req.url}</h1><form method="post" action="/record"><label for="fixture">Browser fixture text</label><input id="fixture" name="value"><button>Record browser fixture</button></form>`);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const localDesktop=process.argv.includes('--local-desktop'),nativeActions={'ui.focus_app':'focus_app','ui.snapshot':'snapshot','ui.set_text':'set_text','ui.click_element':'press','ui.focus_element':'focus','ui.key':'key','ui.type':'type'};
const call=async(tool,args={})=>{try{return await(localDesktop&&nativeActions[tool]?windowsDesktop({...args,action:nativeActions[tool]}):cloudMcp('devices.call',{deviceId,tool,args,requestId:randomUUID()}));}catch(e){e.fixturePhase=tool;throw e;}};
const profiles=new Map(),ownedTabs=new Map();
const evidence={at:new Date().toISOString(),deviceId,nativeDesktopRoute:localDesktop?'source_local':'installed_cloud',browsers:[]};
try{
  const catalog=await cloudMcp('devices.capabilities',{deviceId});
  for(const name of ['browser.open_url','browser.front_url','browser.front_title','browser.list_tabs','browser.navigate','browser.switch_tab','browser.verification_status'])assert(catalog.tools.some(t=>t.name===name));
  evidence.supportedCapabilities=catalog.tools.length;
  for(const [app,key]of [['Google Chrome','chrome'],['Microsoft Edge','edge']]){
    const tabs=[];ownedTabs.set(key,tabs);
    const one=await call('browser.open_url',{app,url:origin+'/one'});tabs.push(one.tabId);
    const two=await call('browser.open_url',{app,url:origin+'/two'});tabs.push(two.tabId);profiles.set(key,two.browserPid);
    assert.equal(one.url,origin+'/one');assert.equal(two.url,origin+'/two');
    assert.equal((await call('browser.front_url',{browser:app})).tabId,two.tabId);
    assert.match((await call('browser.front_title',{browser:app})).title,/Fixture \/two/);
    const listed=await call('browser.list_tabs',{browser:app});assert(listed.tabs.some(t=>t.tabId===one.tabId));
    const switched=await call('browser.switch_tab',{browser:app,tabId:one.tabId,tabIndex:one.tabIndex,windowIndex:one.windowIndex});assert.equal(switched.verified,true);
    await assert.rejects(call('browser.switch_tab',{browser:app,tabId:two.tabId,tabIndex:one.tabIndex,windowIndex:one.windowIndex}),{code:'BROWSER_TAB_STALE'});
    const navigated=await call('browser.navigate',{browser:app,tabId:one.tabId,url:origin+'/three'});assert.equal(navigated.url,origin+'/three');
    await call('ui.focus_app',{app:two.nativeApp,expectedWindow:'Personal Commands Browser Fixture /three',expectedPid:two.browserPid});
    const target={expectedApp:two.nativeApp,expectedPid:two.browserPid,expectedWindow:'Personal Commands Browser Fixture /three'};
    let snapshot;
    for(let i=0;i<12;i++){snapshot=await call('ui.snapshot',{...target,maxElements:700});if(snapshot.elements.some(e=>e.name==='Browser fixture text'))break;await new Promise(resolve=>setTimeout(resolve,100));}
    assert(snapshot.elements.some(e=>e.name==='Browser fixture text'),'Fixture field missing from native tree: '+JSON.stringify(snapshot.elements.map(e=>({name:e.name,role:e.role})).slice(-35)));
    if(process.argv.includes('--debug-fixture'))console.log(JSON.stringify({app,fixtureElements:snapshot.elements.filter(e=>['Browser fixture text','Record browser fixture'].includes(e.name))}));
    const field=snapshot.elements.find(e=>e.name==='Browser fixture text'&&e.role==='Edit'),button=snapshot.elements.find(e=>e.name==='Record browser fixture'&&e.role==='Button');
    assert(field?.elementId&&button?.elementId);
    submitted=null;const formValue='Windows browser form café ✓';
    const written=await call('ui.set_text',{...target,name:'Browser fixture text',role:'Edit',elementId:field.elementId,text:formValue});assert.equal(written.verified,true);
    await call('ui.focus_element',{...target,name:'Browser fixture text',role:'Edit',elementId:field.elementId});
    await call('ui.key',{...target,key:'End'});await call('ui.type',{...target,text:' + keyboard'});
    await call('ui.click_element',{...target,name:'Record browser fixture',role:'Button',elementId:button.elementId});
    for(let i=0;i<30&&submitted===null;i++)await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(submitted,formValue+' + keyboard','Native browser form did not submit the independently observed value');
    const verification=await call('browser.verification_status',{browser:app,tabId:one.tabId});assert.equal(verification.detected,false);
    evidence.browsers.push({app,opened:true,listed:true,frontUrlAndTitle:true,switchVerified:true,staleTargetRejected:true,navigationVerified:true,nativeFormSubmissionVerified:true,browserPid:two.browserPid,nativeApp:two.nativeApp});
  }
  const health=await call('system.health');evidence.fullMode=health.mode==='full';
  await fs.writeFile(new URL('../../docs/evidence/2026-10-18/windows-browser-cloud.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
}finally{
  const controller=new WindowsBrowser({stateDir:path.join(os.homedir(),'.personal-commands-device/runtime')},{processIdentity:async pid=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'process_identity',pid})))});
  for(const [key,ids]of ownedTabs){
    try{
      const {connection,state}=await controller.connect(key);
      try{
        for(const targetId of ids)await connection.send('Target.closeTarget',{targetId}).catch(()=>{});
        const remaining=await controller.tabs(connection,state);
        // Only close a whole fixture browser when no non-fixture page exists.
        if(remaining.every(t=>t.url==='about:blank'||t.url.startsWith(origin+'/')))await connection.send('Browser.close').catch(()=>{});
      }finally{connection.close();}
    }catch{}
  }
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
}
