// Product integration: only isolated browser profiles and purpose-built local
// fixture pages are controlled. Existing user browser sessions are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';
import {windowsHelper} from '../src/platform/windows.mjs';
import {recoverOwnedBrowserRead} from './fixtures/windows-browser-read-recovery.mjs';

for(const browserName of ['Google Chrome','Microsoft Edge'])test(`Windows ${browserName}: native tab navigation, stable targets and recovery`,{skip:process.platform!=='win32',timeout:60000},async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-'));
  const config={stateDir:directory,humanVerificationGuardFile:path.join(directory,'guard.json')};
  const processIdentity=async pid=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'process_identity',pid})));
  const browser=new WindowsBrowser(config,{processIdentity});
  let slowCommitted=false;const pageRequests=new Map(),mutations=[],recoveries=[],originalSelectionErrors=[];
  const connect=browser.connect.bind(browser);
  browser.connect=async(...args)=>{const connected=await connect(...args),send=connected.connection.send.bind(connected.connection);
    connected.connection.send=async(method,...params)=>{if(['Target.createTarget','Page.navigate','Target.activateTarget','Target.closeTarget','Browser.close','Browser.setWindowBounds'].includes(method))mutations.push(method);return send(method,...params);};return connected;};
  const server=http.createServer((req,res)=>{
    pageRequests.set(req.url,(pageRequests.get(req.url)??0)+1);
    res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    const page=req.url==='/two'?'Fixture Two':'Fixture One café';
    const content=`<!doctype html><title>${page}</title><h1>${page}</h1><input aria-label="Fixture input"><input type="password" value="fixture-password-not-returned"><script>document.hasFocus=()=>true;Object.defineProperty(document,'visibilityState',{value:'visible'});</script>`;
    if(req.url==='/slow')setTimeout(()=>{slowCommitted=true;res.end(content);},350);else res.end(content);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{
    try{const {connection}=await browser.connect(browserName==='Google Chrome'?'chrome':'edge');try{await connection.send('Browser.close');}finally{connection.close();}}catch{}
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    const resolved=await fs.realpath(directory),prefix=path.resolve(os.tmpdir())+path.sep+'pc-browser-';
    assert(resolved.startsWith(prefix));
    for(let i=0;i<30;i++){try{await fs.rm(resolved,{recursive:true,force:true});break;}catch(e){if(i===29)throw e;await delay(200);}}
  });
  let phase='initial unopened checks',knownTargets=[];
  const effectSnapshot=()=>({requests:{one:pageRequests.get('/one')??0,two:pageRequests.get('/two')??0,slow:pageRequests.get('/slow')??0},mutations:[...mutations]});
  async function recover(error,stage,target){
    const original={phase,name:error.name,code:error.code,details:error.details};originalSelectionErrors.push(original);
    console.log(JSON.stringify({ownedBrowserSelectionLimitation:{browserName,...original}}));
    const result=await recoverOwnedBrowserRead({browser,browserName,error,stage,expectedTarget:target,knownTargets,effectSnapshot});
    recoveries.push(result.evidence);console.log(JSON.stringify({ownedBrowserNamedReadRecovery:{browserName,...result.evidence}}));return result.read;
  }
  async function taskRead(method,target,{explicit=false}={}){
    try{
      const value=await browser.call(method,{browser:browserName,...(explicit?{tabId:target.tabId,windowIndex:target.windowIndex}:{})});
      assert.equal(value.tabId,target.tabId);assert.equal(value.windowIndex,target.windowIndex);
      if(explicit){assert.equal(value.verified,undefined);assert.equal(value.foregroundVerified,undefined);}
      if(method==='frontUrl')assert.equal(value.url,target.url);else assert.equal(value.title,target.title);
      return value;
    }catch(error){
      if(explicit||error.code!=='BROWSER_WINDOW_AMBIGUOUS')throw error;
      const read=await recover(error,method,target);
      if(method==='frontUrl')return read;
      const before=effectSnapshot(),title=await browser.call('frontTitle',{browser:browserName,tabId:target.tabId,windowIndex:target.windowIndex});
      assert.equal(title.tabId,target.tabId);assert.equal(title.windowIndex,target.windowIndex);assert.equal(title.title,target.title);
      assert.equal(title.verified,undefined);assert.equal(title.foregroundVerified,undefined);assert.deepEqual(effectSnapshot(),before);return title;
    }
  }
  try{
  await assert.rejects(browser.call('listTabs',{browser:browserName}),{code:'BROWSER_NOT_OPEN'});
  await assert.rejects(browser.call('openUrl',{browser:browserName,url:'file:///C:/Windows/win.ini'}),{code:'URL_SCHEME_DENIED'});
  phase='first launch and navigation';
  const one=await browser.call('openUrl',{browser:browserName,url:origin+'/one'});
  assert.equal(one.url,origin+'/one');assert.equal(one.verified,true);
  await assert.rejects(browser.call('navigate',{browser:browserName,url:origin+'/two'}),{code:'BROWSER_TAB_ID_REQUIRED'});
  phase='second tab and foreground readback';
  const two=await browser.call('openUrl',{browser:browserName,url:origin+'/two'});
  const listed=await browser.call('listTabs',{browser:browserName});assert(listed.tabs.some(t=>t.tabId===one.tabId));assert(listed.tabs.some(t=>t.tabId===two.tabId));
  knownTargets=listed.tabs;
  assert.equal((await taskRead('frontUrl',two)).tabId,two.tabId);
  phase='explicit nonforeground read without duplicate navigation';
  const countsBefore={one:pageRequests.get('/one'),two:pageRequests.get('/two')};
  const {connection:readConnection}=await browser.connect(browserName==='Google Chrome'?'chrome':'edge');
  try{
    const observation=await browser.attached(readConnection,one,session=>browser.observe(readConnection,session,'({focused:document.hasFocus()})'));
    assert.equal(observation.result.value.focused,false,'The explicit read fixture must actually be a nonfocused document.');
  }finally{readConnection.close();}
  const explicit=await browser.call('frontUrl',{browser:browserName,tabId:one.tabId,windowIndex:one.windowIndex});
  assert.equal(explicit.tabId,one.tabId);assert.equal(explicit.url,origin+'/one');
  assert.equal(explicit.verified,undefined);assert.equal(explicit.foregroundVerified,undefined);
  assert.equal((await taskRead('frontUrl',two)).tabId,two.tabId,'Reading the background tab must preserve the exact intended document.');
  assert.deepEqual({one:pageRequests.get('/one'),two:pageRequests.get('/two')},countsBefore,'Explicit read must not recreate/reload either page.');
  phase='switch and title readback';
  let switchVerified=false;
  try{
    const switched=await browser.call('switchTab',{browser:browserName,tabIndex:one.tabIndex,windowIndex:one.windowIndex,tabId:one.tabId});
    assert.equal(switched.activeUrl,origin+'/one');assert.equal(switched.verified,true);switchVerified=true;
  }catch(error){if(!['BROWSER_WINDOW_AMBIGUOUS','BROWSER_SWITCH_UNVERIFIED'].includes(error.code))throw error;await recover(error,'switchTab',one);}
  // Target metadata can retain the transitional URL as its initial title.
  // The served fixture text, not that creation-time echo, is this oracle.
  assert.equal((await taskRead('frontTitle',{...one,title:'Fixture One café'},{explicit:!switchVerified})).title,'Fixture One café');
  await assert.rejects(browser.call('switchTab',{browser:browserName,tabIndex:one.tabIndex,windowIndex:one.windowIndex,tabId:two.tabId}),{code:'BROWSER_TAB_STALE'});
  phase='slow document navigation';
  const start=Date.now(),navigated=await browser.call('navigate',{browser:browserName,tabId:one.tabId,url:origin+'/slow'});
  assert.equal(navigated.url,origin+'/slow');assert(Date.now()-start>=300,'Navigation claimed completion from the previous document');
  assert(slowCommitted,'Navigation returned before the fixture served its new document');
  phase='provider reconnect and stale endpoint';
  const recovered=new WindowsBrowser(config,{processIdentity});
  assert((await recovered.call('listTabs',{browser:browserName})).tabs.some(t=>t.tabId===one.tabId),'A new provider failed to reconnect to its existing browser');
  const recordFile=path.join(directory,'browsers',browserName==='Google Chrome'?'chrome':'edge','connection.json');
  const original=await fs.readFile(recordFile,'utf8'),wrongEndpoint={...JSON.parse(original),endpoint:'ws://127.0.0.1:1/devtools/browser/fixture'};
  try{await fs.writeFile(recordFile,JSON.stringify(wrongEndpoint));await assert.rejects(recovered.call('listTabs',{browser:browserName}),{code:'BROWSER_CONNECTION_STATE_INVALID'});}finally{await fs.writeFile(recordFile,original);}
  phase='closed target and verification readback';
  const {connection}=await browser.connect(browserName==='Google Chrome'?'chrome':'edge');
  try{await connection.send('Target.closeTarget',{targetId:one.tabId});}finally{connection.close();}
  await assert.rejects(browser.call('navigate',{browser:browserName,tabId:one.tabId,url:origin+'/two'}),{code:'BROWSER_TAB_STALE'});
  const status=await browser.call('verificationStatus',{browser:browserName,tabId:two.tabId});assert.equal(status.detected,false);assert(!JSON.stringify(status).includes('fixture-password'));
  assert.equal(mutations.filter(m=>m==='Target.createTarget').length,2);assert.equal(mutations.filter(m=>m==='Page.navigate').length,3);assert.equal(mutations.filter(m=>m==='Target.activateTarget').length,3);
  const acceptance={browserName,workflowVerified:true,originalSelectionErrors,recoveries,switchVerified,verificationScope:'EXACT_OWNED_DOCUMENT_WORKFLOW',effects:effectSnapshot()};
  console.log(JSON.stringify({ownedBrowserWorkflowAcceptance:acceptance}));
  if(process.env.PC_WINDOWS_BROWSER_EVIDENCE){await fs.mkdir(process.env.PC_WINDOWS_BROWSER_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.PC_WINDOWS_BROWSER_EVIDENCE,path.basename(directory)+'-workflow.json'),JSON.stringify(acceptance)+'\n',{flag:'wx'});}
  }catch(error){
   // Emit the actual stage/code before later files or an agent retirement can
   // lose the runner's end-of-suite failure summary. No private page data.
   const failure={browserName,phase,code:error.code??'ASSERTION_FAILURE',at:new Date().toISOString(),originalSelectionErrors,recoveries,
    ...(['BROWSER_WINDOW_AMBIGUOUS','BROWSER_SWITCH_UNVERIFIED'].includes(error.code)&&error.details?{readback:error.details,pageRequests:{one:pageRequests.get('/one')??0,two:pageRequests.get('/two')??0}}:{})};
   console.log(JSON.stringify({ownedBrowserFailure:failure}));
   if(process.env.PC_WINDOWS_BROWSER_EVIDENCE){await fs.mkdir(process.env.PC_WINDOWS_BROWSER_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.PC_WINDOWS_BROWSER_EVIDENCE,path.basename(directory)+'.json'),JSON.stringify(failure)+'\n',{flag:'wx'});}
   throw error;
  }
});
