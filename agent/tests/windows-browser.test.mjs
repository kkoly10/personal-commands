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

for(const browserName of ['Google Chrome','Microsoft Edge'])test(`Windows ${browserName}: native tab navigation, stable targets and recovery`,{skip:process.platform!=='win32',timeout:60000},async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-'));
  const config={stateDir:directory,humanVerificationGuardFile:path.join(directory,'guard.json')};
  const processIdentity=async pid=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'process_identity',pid})));
  const browser=new WindowsBrowser(config,{processIdentity});
  let slowCommitted=false;const pageRequests=new Map();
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
  let phase='initial unopened checks',intendedReadTarget=null;
  try{
  await assert.rejects(browser.call('listTabs',{browser:browserName}),{code:'BROWSER_NOT_OPEN'});
  await assert.rejects(browser.call('openUrl',{browser:browserName,url:'file:///C:/Windows/win.ini'}),{code:'URL_SCHEME_DENIED'});
  phase='first launch and navigation';
  const one=await browser.call('openUrl',{browser:browserName,url:origin+'/one'});
  assert.equal(one.url,origin+'/one');assert.equal(one.verified,true);
  await assert.rejects(browser.call('navigate',{browser:browserName,url:origin+'/two'}),{code:'BROWSER_TAB_ID_REQUIRED'});
  phase='second tab and foreground readback';
  const two=await browser.call('openUrl',{browser:browserName,url:origin+'/two'});
  intendedReadTarget=two;
  const listed=await browser.call('listTabs',{browser:browserName});assert(listed.tabs.some(t=>t.tabId===one.tabId));assert(listed.tabs.some(t=>t.tabId===two.tabId));
  assert.equal((await browser.call('frontUrl',{browser:browserName})).tabId,two.tabId);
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
  assert.equal((await browser.call('frontUrl',{browser:browserName})).tabId,two.tabId,'Reading the background tab must not activate it.');
  assert.deepEqual({one:pageRequests.get('/one'),two:pageRequests.get('/two')},countsBefore,'Explicit read must not recreate/reload either page.');
  phase='switch and title readback';
  const switched=await browser.call('switchTab',{browser:browserName,tabIndex:one.tabIndex,windowIndex:one.windowIndex,tabId:one.tabId});
  assert.equal(switched.activeUrl,origin+'/one');assert.equal(switched.verified,true);
  assert.equal((await browser.call('frontTitle',{browser:browserName})).title,'Fixture One café');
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
  }catch(error){
   // Emit the actual stage/code before later files or an agent retirement can
   // lose the runner's end-of-suite failure summary. No private page data.
   const failure={browserName,phase,code:error.code??'ASSERTION_FAILURE',at:new Date().toISOString(),
    ...(['BROWSER_WINDOW_AMBIGUOUS','BROWSER_SWITCH_UNVERIFIED'].includes(error.code)&&error.details?{readback:error.details,pageRequests:{one:pageRequests.get('/one')??0,two:pageRequests.get('/two')??0}}:{})};
   // Preserve the foreground-verification failure. Separately establish
   // whether its actionable recovery can read the exact already-created tab
   // without repeating its creation, navigation or activation.
   if(error.code==='BROWSER_WINDOW_AMBIGUOUS'&&phase==='second tab and foreground readback'&&intendedReadTarget){
    try{
     const countsBefore={one:pageRequests.get('/one')??0,two:pageRequests.get('/two')??0};
     const fresh=await browser.call('listTabs',{browser:browserName});
     const target=fresh.tabs.find(t=>t.tabId===intendedReadTarget.tabId&&t.windowIndex===intendedReadTarget.windowIndex&&t.url===origin+'/two');
     assert(target,'The already-created intended tab must still have the expected identity and URL.');
     const read=await browser.call('frontUrl',{browser:browserName,tabId:target.tabId,windowIndex:target.windowIndex});
     assert.equal(read.tabId,intendedReadTarget.tabId);assert.equal(read.url,origin+'/two');
     assert.equal(read.verified,undefined);assert.equal(read.foregroundVerified,undefined);
     const countsAfter={one:pageRequests.get('/one')??0,two:pageRequests.get('/two')??0};assert.deepEqual(countsAfter,countsBefore);
     failure.explicitReadRecovery={verified:true,tabId:target.tabId,windowIndex:target.windowIndex,foregroundVerified:false,countsBefore,countsAfter};
    }catch(recoveryError){failure.explicitReadRecovery={verified:false,code:recoveryError.code??'ASSERTION_FAILURE'};}
   }
   console.log(JSON.stringify({ownedBrowserFailure:failure}));
   if(process.env.PC_WINDOWS_BROWSER_EVIDENCE){await fs.mkdir(process.env.PC_WINDOWS_BROWSER_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.PC_WINDOWS_BROWSER_EVIDENCE,path.basename(directory)+'.json'),JSON.stringify(failure)+'\n',{flag:'wx'});}
   throw error;
  }
});
