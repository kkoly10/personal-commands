// Actual isolated Edge state: no page-script focus spoof or human browser is
// used to manufacture a selected target. Minimize only this fixture's window.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';
import {windowsHelper} from '../src/platform/windows.mjs';

test('actual minimized Edge ambiguity recovers an exact named read without repeating a browser mutation',{skip:process.platform!=='win32',timeout:60000},async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-recovery-'));
 const processIdentity=async pid=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'process_identity',pid})));
 const browser=new WindowsBrowser({stateDir:directory},{processIdentity}),mutations=[],requests=new Map(),connect=browser.connect.bind(browser);
 browser.connect=async(...args)=>{const connected=await connect(...args),send=connected.connection.send.bind(connected.connection);
  connected.connection.send=async(method,...params)=>{if(['Target.createTarget','Page.navigate','Target.activateTarget'].includes(method))mutations.push(method);return send(method,...params);};return connected;};
 const server=http.createServer((req,res)=>{requests.set(req.url,(requests.get(req.url)??0)+1);res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end('<!doctype html><title>Owned recovery fixture</title><p>Owned recovery fixture</p>');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{
  try{const {connection}=await browser.connect('edge');try{await connection.send('Browser.close');}finally{connection.close();}}catch{}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  const resolved=await fs.realpath(directory);assert(resolved.startsWith(path.resolve(os.tmpdir())+path.sep+'pc-browser-recovery-'));
  await fs.rm(resolved,{recursive:true,force:true,maxRetries:30,retryDelay:200});
 });
 const one=await browser.call('openUrl',{browser:'Microsoft Edge',url:origin+'/one'}),two=await browser.call('openUrl',{browser:'Microsoft Edge',url:origin+'/two'});
 const {connection}=await browser.connect('edge');
 try{
  const w1=await connection.send('Browser.getWindowForTarget',{targetId:one.tabId}),w2=await connection.send('Browser.getWindowForTarget',{targetId:two.tabId});assert.equal(w1.windowId,w2.windowId);
  await connection.send('Browser.setWindowBounds',{windowId:w2.windowId,bounds:{windowState:'minimized'}});
  let minimized=false;for(let i=0;i<20;i++){const read=await connection.send('Browser.getWindowBounds',{windowId:w2.windowId});if(read.bounds.windowState==='minimized'){minimized=true;break;}await delay(50);}assert(minimized,'Owned browser window must actually report minimized.');
  for(const target of [one,two]){const observed=await browser.attached(connection,target,session=>browser.observe(connection,session,'({focused:document.hasFocus(),visible:document.visibilityState==="visible"})'));assert.equal(observed.result.value.focused,false);assert.equal(observed.result.value.visible,false);}
  const before={mutations:[...mutations],one:requests.get('/one')??0,two:requests.get('/two')??0};let ambiguity;
  await assert.rejects(browser.call('frontUrl',{browser:'Microsoft Edge'}),error=>{assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');ambiguity=error.details;assert.equal(ambiguity.stage,'frontUrl');assert.equal(ambiguity.foregroundVerified,false);return true;});
  const fresh=await browser.call('listTabs',{browser:'Microsoft Edge'}),target=fresh.tabs.find(t=>t.tabId===two.tabId&&t.windowIndex===two.windowIndex&&t.url===origin+'/two');assert(target);
  const result=await browser.call('frontUrl',{browser:'Microsoft Edge',tabId:target.tabId,windowIndex:target.windowIndex});
  assert.equal(result.tabId,two.tabId);assert.equal(result.url,origin+'/two');assert.equal(result.verified,undefined);assert.equal(result.foregroundVerified,undefined);
  const after={mutations:[...mutations],one:requests.get('/one')??0,two:requests.get('/two')??0};assert.deepEqual(after,before);
  assert.equal((await connection.send('Browser.getWindowBounds',{windowId:w2.windowId})).bounds.windowState,'minimized','Named read must not restore or activate the window.');
  console.log(JSON.stringify({ownedAmbiguityRecovery:{windowId:w2.windowId,tabId:two.tabId,ambiguity,foregroundVerified:false,before,after,verified:true}}));
 }finally{connection.close();}
});
