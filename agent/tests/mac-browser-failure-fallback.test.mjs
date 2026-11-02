import test from 'node:test';
import assert from 'node:assert/strict';
import {createMacBrowserRouter} from '../src/tools/mac-browser-routing.mjs';
import {createMacInstanceBridge} from '../src/tools/mac-app-instances.mjs';

const identities={'Google Chrome':'com.google.Chrome',Safari:'com.apple.Safari',Chromium:'org.chromium.Chromium','Microsoft Edge':'com.microsoft.edgemac','Brave Browser':'com.brave.Browser'};
const root=(pid=42,browser='Google Chrome')=>({app:browser,processId:pid,processStart:'1793448103.932256',bundleId:identities[browser],bundlePath:'/Applications/'+browser+'.app',executablePath:'/Applications/'+browser+'.app/Contents/MacOS/'+browser,terminated:false});
const row=(patch={})=>({windowIndex:2,tabIndex:1,windowNumber:711,windowId:null,tabId:null,title:'Authenticated page',url:'https://example.test/account',selected:true,readOnly:true,...patch});
function fixture({browser='Google Chrome',code='BROWSER_AUTOMATION_PERMISSION_DENIED',restart=false}={}){
 const instance=root(42,browser),calls=[],effects=[],fallbackCalls=[];let catalogs=0;
 const query=async request=>{calls.push(request);if(request.action==='instances'){catalogs++;return {frontmostPid:42,instances:[{...instance,...(restart&&catalogs>1?{processStart:'1793448104.932256'}:{})}]};}if(['navigate','open','switch'].includes(request.action))effects.push(request);throw Object.assign(Error('native failed'),{code,details:{nativeError:{code:-1743,domain:'NSOSStatusErrorDomain',stage:'windows'}}});};
 const accessibilityQuery=async request=>{fallbackCalls.push(request);const tabs=[row(),row({tabIndex:2,title:'Other tab',selected:false,url:''})];return {pid:42,...instance,provider:'ACCESSIBILITY',readOnly:true,complete:false,tabs,active:tabs[0]};};
 return {instance,calls,effects,fallbackCalls,router:createMacBrowserRouter({query,accessibilityQuery}),query,accessibilityQuery};
}
test('failed enumeration is unknown, while genuinely empty native enumeration is verified zero',async()=>{
 const f=fixture(),failed=await createMacBrowserRouter({query:f.query}).listTabs({browser:'Google Chrome'});
 assert.equal(failed.totalTabs,null);assert.equal(failed.complete,false);assert.equal(failed.snapshotContinuityVerified,false);assert.equal(failed.instances[0].nativeFailure.nativeError.code,-1743);
 const empty=createMacBrowserRouter({query:async q=>q.action==='instances'?{frontmostPid:42,instances:[root()]}:{instance:root(),tabs:[],total:0,complete:true,identity:[]}});
 const value=await empty.listTabs({browser:'Google Chrome'});assert.equal(value.totalTabs,0);assert.equal(value.complete,true);assert.equal(value.totalBasis,'VERIFIED_ENUMERATION');
});
test('all supported native browsers retain exact process identity in read-only partial fallback',async()=>{
 for(const browser of Object.keys(identities)){
  const f=fixture({browser}),value=await f.router.listTabs({browser});
  assert.equal(value.totalTabs,null);assert.equal(value.complete,false);assert.equal(value.observedTabs,2);assert.equal(value.tabs[1].url,'');assert.equal(value.tabs[0].tabId,null);assert.equal(value.snapshotContinuityVerified,false);
  assert.equal(value.tabs[0].windowIndex,null);assert.equal(value.tabs[0].tabIndex,null);assert.equal(value.tabs[0].accessibilityWindowIndex,2);assert.equal(value.tabs[0].accessibilityTabIndex,1);
  assert.equal(value.instances[0].provider,'ACCESSIBILITY');assert.equal(value.instances[0].nativeFailure.code,'BROWSER_AUTOMATION_PERMISSION_DENIED');
  assert.deepEqual(f.fallbackCalls,[{browser,processId:42,processStart:root().processStart}]);assert.equal(f.effects.length,0);
 }
});
test('active read fallback returns a verified window number and never resolves native selectors',async()=>{
 const f=fixture(),value=await f.router.read({browser:'Google Chrome',expectedPid:42,expectedProcessStart:root().processStart});
 assert.equal(value.url,'https://example.test/account');assert.equal(value.windowNumber,711);assert.equal(value.provider,'ACCESSIBILITY');assert.equal(value.readOnly,true);
 const calls=f.fallbackCalls.length;
 await assert.rejects(f.router.read({browser:'Google Chrome',expectedPid:42,windowId:'native-7',tabId:'native-9'}),{code:'BROWSER_AUTOMATION_PERMISSION_DENIED'});
 await assert.rejects(f.router.navigate({browser:'Google Chrome',expectedPid:42,expectedProcessStart:root().processStart,windowId:'native-7',tabId:'native-9',url:'https://example.test/new'}),{code:'BROWSER_AUTOMATION_PERMISSION_DENIED'});
 assert.equal(f.fallbackCalls.length,calls);assert.equal(f.effects.length,1);assert.equal(f.effects[0].processId,42);
});
test('process exit/restart, invalid AX identities and absent native IDs cannot be concealed by fallback',async()=>{
 const f=fixture({restart:true}),value=await f.router.listTabs({browser:'Google Chrome'});
 assert.equal(value.complete,false);assert.equal(value.totalTabs,null);assert.equal(value.tabs.length,0);assert.equal(value.instances[0].error,'APP_INSTANCE_CHANGED');assert.equal(f.effects.length,0);
 for(const patch of [{pid:99},{bundleId:'com.fake.Chrome'},{tabs:[row({tabId:'guessed-id'})]}]){
  const g=fixture(),router=createMacBrowserRouter({query:g.query,accessibilityQuery:async q=>({...await g.accessibilityQuery(q),...patch})});
  const result=await router.listTabs({browser:'Google Chrome'});assert.equal(result.totalTabs,null);assert.equal(result.tabs.length,0);assert.equal(result.instances[0].error,'BROWSER_RESPONSE_INVALID');assert.equal(g.effects.length,0);
 }
});
test('stale native IDs never fall back to another profile or an accessibility tab index',async()=>{
 const f=fixture({code:'BROWSER_TAB_STALE'});await assert.rejects(f.router.read({browser:'Google Chrome',expectedPid:42,windowId:'old',tabId:'old'}),{code:'BROWSER_TAB_STALE'});assert.equal(f.fallbackCalls.length,0);assert.equal(f.effects.length,0);
});
test('permission, timeout and Apple Event error diagnostics survive the transport boundary',async()=>{
 for(const [code,native] of [['BROWSER_AUTOMATION_PERMISSION_DENIED',-1743],['BROWSER_AUTOMATION_PERMISSION_REQUIRED',-1744],['BROWSER_COMMAND_TIMEOUT',-1712],['BROWSER_APPLE_EVENT_FAILED',-1708]]){
  const query=createMacInstanceBridge(async()=>({stdout:JSON.stringify({error:code,effectOutcome:'not_started',nativeError:{code:native,domain:'NSOSStatusErrorDomain',stage:'windows'}})}));
  await assert.rejects(query({action:'list',processId:42}),e=>e.code===code&&e.details.nativeError.code===native&&e.details.effectOutcome==='not_started');
 }
});

test('helper timeout, bounded output failure and missing helper retain different transport failures',async()=>{
 for(const [native,code] of [['MAC_COMMAND_TIMEOUT','BROWSER_COMMAND_TIMEOUT'],['MAC_COMMAND_OUTPUT_LIMIT','BROWSER_RESPONSE_TOO_LARGE'],['MAC_COMMAND_LAUNCH_FAILED','BROWSER_HELPER_UNAVAILABLE']]){
  const query=createMacInstanceBridge(async()=>{throw Object.assign(Error('private helper details'),{code:native,details:{code:1,signal:'SIGTERM'}});});
  await assert.rejects(query({action:'navigate',processId:42}),e=>e.code===code&&e.details.effectOutcome==='unknown'&&e.details.transportFailure.code===native&&e.details.transportFailure.exitCode===1&&!JSON.stringify(e).includes('private helper details'));
 }
});
