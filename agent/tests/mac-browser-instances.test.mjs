import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMacBrowserRouter,focusMacAppInstance} from '../src/tools/mac-browser-routing.mjs';
import {createBrowserTools as makeBrowserTools} from '../src/tools/browser.mjs';
const createBrowserTools=(config,options)=>makeBrowserTools(config,{processExists:()=>true,...options});
import {refineDescriptor} from '../src/capability-contracts.mjs';

const instance=(pid,patch={})=>({app:'Google Chrome',processId:pid,processStart:'1792994003.000001',processIdentityBasis:'PROC_PIDTBSDINFO_START_TIME',bundleId:'com.google.Chrome',bundlePath:'/Applications/Google Chrome.app',executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',active:false,hidden:false,terminated:false,...patch});
const tab=(url='https://example.invalid/one',patch={})=>({windowIndex:1,tabIndex:1,windowId:'77',tabId:'101',title:'Owned fixture',url,...patch});
function fixture({roots=[instance(10),instance(20)],frontmostPid=20}={}){
 const state={roots,frontmostPid,rows:new Map(roots.map(root=>[root.processId,[tab('https://example.invalid/'+root.processId)]])),failures:new Map(),calls:[],malformed:null,wrongActive:false,ignoreNavigate:false};
 state.query=async request=>{
  state.calls.push({...request});
  if(request.action==='instances')return {instances:structuredClone(state.roots),frontmostPid:state.frontmostPid};
  const root=state.roots.find(root=>root.processId===request.processId),rows=state.rows.get(request.processId)??[];
  if(state.failures.has(request.processId))throw Object.assign(Error('owned failure'),{code:state.failures.get(request.processId),details:{effectOutcome:'unknown'}});
  if(request.action==='focus')return {instance:root,focused:true,foregroundVerified:true,windowId:request.windowId??null,windowOrderVerified:request.windowId?true:null,windowFocusVerification:request.windowId?'SCRIPTING_WINDOW_ORDER_ONLY':'NOT_REQUESTED'};
  if(request.action==='list')return {instance:structuredClone(root),tabs:structuredClone(rows),total:rows.length,identity:rows.map(row=>[row.windowId,row.tabId]),complete:true};
  let chosen=rows.find(row=>request.tabId?row.tabId===request.tabId:row.tabIndex===(request.tabIndex??1));
  if(request.action==='open'){chosen=tab(request.url,{tabId:'new-'+request.processId,tabIndex:rows.length+1});rows.push(chosen);}
  if(!chosen)throw Object.assign(Error('missing'),{code:'BROWSER_TAB_STALE'});
  if(request.action==='navigate'&&!state.ignoreNavigate)chosen.url=request.url;
  if(state.malformed)return {instance:root,...state.malformed};
  return {instance:structuredClone(root),...chosen,activeUrl:chosen.url,activeTabId:state.wrongActive?'other-tab':chosen.tabId,effectOutcome:['open','navigate','switch'].includes(request.action)?'observed':'not_started'};
 };
 state.router=createMacBrowserRouter({query:state.query,wait:async()=>{}});
 return state;
}
const writes=state=>state.calls.filter(call=>['open','navigate','switch','focus'].includes(call.action));
const bound={browser:'Google Chrome',expectedPid:10,expectedProcessStart:'1792994003.000001',windowId:'77',tabId:'101'};

test('all Chrome roots remain discoverable when native IDs collide and one root is empty or unavailable',async()=>{
 const f=fixture({roots:[instance(10),instance(20),instance(30),instance(40)]});f.rows.set(30,[]);f.failures.set(40,'BROWSER_COMMAND_TIMEOUT');
 const result=await f.router.listTabs({browser:'Google Chrome',limit:200});
 assert.deepEqual(result.tabs.map(row=>[row.processId,row.windowId,row.tabId]),[[10,'77','101'],[20,'77','101']]);
 assert.deepEqual(result.instances.map(row=>[row.processId,row.status,row.totalTabs]),[[10,'observed',1],[20,'observed',1],[30,'observed',0],[40,'unavailable',null]]);
 assert.equal(result.complete,false);assert.equal(result.totalTabs,null);assert.equal(result.observedTabs,2);assert.equal(result.totalBasis,'UNKNOWN_INCOMPLETE_ENUMERATION');assert.equal(writes(f).length,0);
});

test('pagination binds lifetime and failure membership while focus-only changes preserve the snapshot',async()=>{
 const f=fixture(),first=await f.router.listTabs({browser:'Google Chrome',limit:1});f.roots[0].active=true;f.roots[1].hidden=true;
 const second=await f.router.listTabs({browser:'Google Chrome',limit:1,offset:first.nextOffset,expectedSnapshot:first.snapshotSha256});assert.equal(second.tabs[0].processId,20);
 f.roots[0].processStart='1792994999.000001';await assert.rejects(f.router.listTabs({browser:'Google Chrome',expectedSnapshot:first.snapshotSha256}),{code:'BROWSER_TAB_STALE'});
 const fresh=await f.router.listTabs({browser:'Google Chrome'});f.failures.set(20,'BROWSER_COMMAND_TIMEOUT');await assert.rejects(f.router.listTabs({browser:'Google Chrome',expectedSnapshot:fresh.snapshotSha256}),{code:'BROWSER_TAB_STALE'});
});

test('explicit read and navigation reach the selected nonforeground process and leave the other profile intact',async()=>{
 const f=fixture();assert.equal((await f.router.read(bound)).url,'https://example.invalid/10');
 const result=await f.router.navigate({...bound,url:'https://example.invalid/updated'});
 assert.equal(result.verified,true);assert.equal(result.processId,10);assert.equal(f.rows.get(10)[0].url,'https://example.invalid/updated');assert.equal(f.rows.get(20)[0].url,'https://example.invalid/20');
 assert.deepEqual(writes(f).map(call=>[call.action,call.processId]),[['navigate',10]]);
});

test('missing process lifetimes remain observational and cannot verify an old pagination snapshot',async()=>{
 const f=fixture({roots:[instance(10,{processStart:null,processIdentityBasis:'UNAVAILABLE'}),instance(20)]});
 const first=await f.router.listTabs({browser:'Google Chrome',limit:1});
 assert.equal(first.snapshotContinuityVerified,false);assert.equal(first.identityBasis,'PROCESS_AND_NATIVE_WINDOW_TAB_IDS_LIFETIME_UNAVAILABLE');
 const read=await f.router.read({browser:'Google Chrome',expectedPid:10});
 assert.equal(read.targetIdentityBound,false);assert.equal(read.identityBasis,'PROCESS_AND_NATIVE_WINDOW_TAB_IDS_LIFETIME_UNAVAILABLE');
 const calls=f.calls.length;
 // A recycled PID with an unavailable start token has identical metadata.
 f.roots[0]=instance(10,{processStart:null,processIdentityBasis:'UNAVAILABLE'});
 await assert.rejects(f.router.listTabs({browser:'Google Chrome',offset:first.nextOffset,expectedSnapshot:first.snapshotSha256}),error=>error.code==='APP_PROCESS_IDENTITY_UNAVAILABLE'&&error.details.snapshotContinuityVerified===false);
 assert.deepEqual(f.calls.slice(calls).map(call=>call.action),['instances']);
 await assert.rejects(f.router.navigate({browser:'Google Chrome',expectedPid:10,expectedProcessStart:'1792994003.000001',url:'https://example.invalid/new'}));assert.equal(writes(f).length,0);
 const scoped=await f.router.listTabs({browser:'Google Chrome',expectedPid:20});
 assert.equal(scoped.snapshotContinuityVerified,true);assert.equal(scoped.identityBasis,'PROCESS_LIFETIME_AND_NATIVE_WINDOW_TAB_IDS');
});

test('Safari preserves index and URL operations without claiming native tab IDs or stable snapshot continuity',async()=>{
 const f=fixture({roots:[instance(10,{app:'Safari',bundleId:'com.apple.Safari',bundlePath:'/Applications/Safari.app',executablePath:'/Applications/Safari.app/Contents/MacOS/Safari'})]});
 f.rows.set(10,[tab('https://example.invalid/same',{tabId:null}),tab('https://example.invalid/same',{tabId:null,tabIndex:2})]);
 const args={browser:'Safari',expectedPid:10,expectedProcessStart:bound.expectedProcessStart},basis='PROCESS_LIFETIME_AND_NATIVE_WINDOW_INDEX_EXPECTED_URL';
 const first=await f.router.listTabs({...args,limit:1});
 assert.equal(first.processIdentityComplete,true);assert.equal(first.snapshotContinuityVerified,false);assert.equal(first.identityBasis,basis);
 const second=await f.router.listTabs({...args,offset:first.nextOffset,limit:1});assert.equal(second.tabs[0].tabIndex,2);
 const calls=f.calls.length;
 await assert.rejects(f.router.listTabs({...args,offset:first.nextOffset,expectedSnapshot:first.snapshotSha256}),error=>error.code==='BROWSER_TAB_IDENTITY_UNAVAILABLE'&&error.details.snapshotContinuityVerified===false);
 assert.equal(f.calls.slice(calls).some(call=>call.action==='list'),false,'unprovable snapshot continuity must be refused before tab queries');
 const target={...args,windowId:'77',tabIndex:2,expectedUrl:'https://example.invalid/same'};
 assert.equal((await f.router.read(target)).identityBasis,basis);
 const switched=await f.router.switchTab(target);assert.equal(switched.verified,true);assert.equal(switched.identityBasis,basis);
 const navigated=await f.router.navigate({...target,url:'https://example.invalid/updated'});assert.equal(navigated.verified,true);assert.equal(navigated.identityBasis,basis);
 assert.deepEqual(writes(f).map(call=>call.action),['switch','navigate']);
 f.roots[0].processStart=null;f.roots[0].processIdentityBasis='UNAVAILABLE';
 const unboundArgs={browser:'Safari',expectedPid:10},observed=await f.router.listTabs(unboundArgs);
 assert.equal(observed.processIdentityComplete,false);assert.equal(observed.snapshotContinuityVerified,false);assert.equal(observed.identityBasis,'PROCESS_AND_NATIVE_WINDOW_INDEX_EXPECTED_URL_LIFETIME_UNAVAILABLE');
 assert.equal((await f.router.read(unboundArgs)).identityBasis,observed.identityBasis);
 await assert.rejects(f.router.listTabs({...unboundArgs,expectedSnapshot:observed.snapshotSha256}),{code:'APP_PROCESS_IDENTITY_UNAVAILABLE'});
});

test('stale PID lifetimes, incomplete selectors and wrong application identities emit no browser mutation',async()=>{
 const incomplete=fixture();await assert.rejects(incomplete.router.listTabs({browser:'Google Chrome',expectedProcessStart:bound.expectedProcessStart}),{code:'INVALID_ARGUMENT'});assert.equal(incomplete.calls.length,0);
 for(const args of [{...bound,expectedProcessStart:'1792994999.000001'},{...bound,expectedPid:99},{...bound,expectedProcessStart:undefined},{...bound,expectedPid:undefined,expectedProcessStart:undefined},{...bound,windowId:undefined}]){
  const f=fixture({roots:[instance(10)]});await assert.rejects(f.router.navigate({...args,url:'https://example.invalid/new'}));assert.equal(writes(f).length,0);
 }
 for(const patch of [{bundleId:'com.example.FakeChrome'},{executablePath:'/tmp/fake-chrome'},{processId:1}]){
  const f=fixture({roots:[instance(10,patch)]});await assert.rejects(f.router.listTabs({browser:'Google Chrome'}),{code:'BROWSER_RESPONSE_INVALID'});assert.equal(writes(f).length,0);
 }
 const f=fixture({roots:[instance(10),instance(10)]});await assert.rejects(f.router.listTabs({browser:'Google Chrome'}),{code:'BROWSER_RESPONSE_INVALID'});
});

test('unscoped commands select the real foreground browser or a unique root without first-name fallback',async()=>{
 const f=fixture();await f.router.navigate({browser:'Google Chrome',url:'https://example.invalid/current'});assert.equal(writes(f)[0].processId,20);
 const ambiguous=fixture({frontmostPid:99});await assert.rejects(ambiguous.router.navigate({browser:'Google Chrome',url:'https://example.invalid/new'}),{code:'BROWSER_PROCESS_AMBIGUOUS'});assert.equal(writes(ambiguous).length,0);
 const one=fixture({roots:[instance(10)],frontmostPid:99});await one.router.navigate({browser:'Google Chrome',url:'https://example.invalid/only'});assert.equal(writes(one)[0].processId,10);
});

test('duplicate URL tabs require actual active native-ID readback and malformed responses never verify a switch',async()=>{
 const wrong=fixture();wrong.wrongActive=true;await assert.rejects(wrong.router.switchTab(bound),error=>error.code==='BROWSER_SWITCH_UNVERIFIED'&&error.details.effectOutcome==='unknown');assert.equal(writes(wrong).length,1);
 for(const malformed of [{},{windowId:'77',tabId:'101'},{...tab(),activeTabId:undefined,activeUrl:'https://example.invalid/one'},{...tab(),windowId:'other',activeTabId:'101',activeUrl:'https://example.invalid/one'}]){
  const f=fixture();f.malformed=malformed;await assert.rejects(f.router.switchTab(bound),error=>error.code==='BROWSER_RESPONSE_INVALID'&&error.details.effectOutcome==='unknown');assert.equal(writes(f).length,1);
 }
});

test('navigation reconciles the same existing tab with read-only retries and never repeats an uncertain mutation',async()=>{
 const f=fixture();f.ignoreNavigate=true;const result=await f.router.navigate({...bound,url:'https://example.invalid/new'});
 assert.equal(result.verified,false);assert.equal(result.effectOutcome,'unknown');assert.equal(writes(f).length,1);assert.equal(f.calls.filter(call=>call.action==='read').length,5);
 const failed=fixture();const query=failed.query;failed.router=createMacBrowserRouter({query:request=>request.action==='navigate'?Promise.reject(Object.assign(Error('lost ACK'),{code:'BROWSER_COMMAND_TIMEOUT',details:{effectOutcome:'unknown'}})):query(request)});
 await assert.rejects(failed.router.navigate({...bound,url:'https://example.invalid/new'}),{code:'BROWSER_COMMAND_TIMEOUT'});assert.equal(failed.calls.some(call=>call.action==='read'),false);
});

test('bounded unavailable metadata does not produce an impossible pagination continuation',async()=>{
 const f=fixture({roots:[instance(10)]}),base=f.query;f.router=createMacBrowserRouter({query:async request=>{const value=await base(request);return request.action==='list'?{...value,total:3000,complete:false}:value;}});
 const result=await f.router.listTabs({browser:'Google Chrome',offset:20});assert.equal(result.complete,false);assert.equal(result.totalTabs,null);assert.equal(result.availableTabs,1);assert.equal(result.nextOffset,null);assert.equal(result.moreAvailable,false);
});

test('exact process focus and named Chrome open use only the selected native bridge target',async()=>{
 const f=fixture();const focused=await focusMacAppInstance({app:'Google Chrome',expectedPid:10,expectedProcessStart:bound.expectedProcessStart},{query:f.query});assert.equal(focused.pid,10);assert.equal(focused.foregroundVerified,true);
 const tools=createBrowserTools({}, {platform:'darwin',instanceQuery:f.query,commandRunner:async()=>{throw Error('name-based OS launch must not run');}});
 const opened=await tools.openUrl({app:'Google Chrome',expectedPid:10,expectedProcessStart:bound.expectedProcessStart,url:'https://example.invalid/open'});assert.equal(opened.opened,true);assert.equal(opened.processId,10);assert.equal(f.rows.get(20).length,1);assert.equal(f.rows.get(10).length,2);
 const ambiguous=fixture({frontmostPid:99});await assert.rejects(focusMacAppInstance({app:'Google Chrome'},{query:ambiguous.query}),{code:'APP_TARGET_AMBIGUOUS'});assert.equal(writes(ambiguous).length,0);
 const malformed=fixture(),base=malformed.query;
 await assert.rejects(focusMacAppInstance({app:'Google Chrome',expectedPid:10,expectedProcessStart:bound.expectedProcessStart,windowId:'77'},{query:async request=>request.action==='focus'?{instance:instance(10),focused:true,foregroundVerified:true,windowId:'different',windowOrderVerified:true,windowFocusVerification:'SCRIPTING_WINDOW_ORDER_ONLY'}:base(request)}),{code:'APP_FOCUS_UNVERIFIED'});
 await assert.rejects(focusMacAppInstance({app:'Google Chrome',expectedPid:10,expectedProcessStart:bound.expectedProcessStart,windowId:'77'},{query:async request=>request.action==='focus'?{instance:instance(10),focused:true,foregroundVerified:true,windowId:'77',windowOrderVerified:false,windowFocusVerification:'SCRIPTING_WINDOW_ORDER_ONLY'}:base(request)}),error=>error.code==='APP_FOCUS_UNVERIFIED'&&error.details.foregroundObserved===true&&error.details.windowOrderVerified===false&&error.details.effectOutcome==='unknown');
 const invalid=fixture({roots:[instance(10,{bundleId:'com.example.FakeChrome'})]});await assert.rejects(focusMacAppInstance({app:'Google Chrome'},{query:invalid.query}),{code:'BROWSER_RESPONSE_INVALID'});assert.equal(writes(invalid).length,0);
});

test('ordinary browser launch compatibility never becomes fallback after an explicit or uncertain target',async()=>{
 const calls=[],f=fixture({roots:[],frontmostPid:99});
 const tools=createBrowserTools({}, {platform:'darwin',instanceQuery:f.query,commandRunner:async(executable,args)=>calls.push({executable,args})});
 const opened=await tools.openUrl({app:'Google Chrome',url:'https://example.invalid/first'});
 assert.equal(opened.targetIdentityBound,false);assert.deepEqual(calls,[{executable:'/usr/bin/open',args:['-a','Google Chrome','https://example.invalid/first']}]);assert.equal(writes(f).length,0);
 await tools.openUrl({app:'Safari',url:'https://example.invalid/safari'});assert.equal(calls.length,2);
 await assert.rejects(tools.openUrl({app:'Google Chrome',expectedPid:10,expectedProcessStart:bound.expectedProcessStart,url:'https://example.invalid/explicit'}),{code:'APP_INSTANCE_CHANGED'});assert.equal(calls.length,2);
 await assert.rejects(tools.openUrl({app:'Google Chrome',expectedProcessStart:bound.expectedProcessStart,url:'https://example.invalid/incomplete'}),{code:'INVALID_ARGUMENT'});assert.equal(calls.length,2);
 const uncertain=fixture({roots:[instance(10)]}),base=uncertain.query;
 const uncertainTools=createBrowserTools({}, {platform:'darwin',instanceQuery:request=>request.action==='open'?Promise.reject(Object.assign(Error('lost ACK'),{code:'BROWSER_COMMAND_TIMEOUT',details:{effectOutcome:'unknown'}})):base(request),commandRunner:async()=>assert.fail('uncertain mutation cannot launch again')});
 await assert.rejects(uncertainTools.openUrl({app:'Google Chrome',url:'https://example.invalid/uncertain'}),{code:'BROWSER_COMMAND_TIMEOUT'});
});

test('visible verification never clears a guard using another process or background document',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-mac-verification-'));
 try{
  const guard=path.join(directory,'guard.json'),record={browser:'Google Chrome',processId:10,processStart:bound.expectedProcessStart,windowId:'77',tabId:'101',url:'https://example.invalid/10'};
  await fs.writeFile(guard,JSON.stringify(record));
  const f=fixture(),nativeCalls=[],nativeUi=async request=>{nativeCalls.push(request.action);return request.action==='frontmost'?{pid:10}:{pid:10,elements:[]};};
  const tools=createBrowserTools({humanVerificationGuardFile:guard},{platform:'darwin',instanceQuery:f.query,nativeUi});
  f.rows.get(10).push(tab('https://example.invalid/background',{tabIndex:2,tabId:'102'}));
  const background=await tools.verificationStatus({...bound,tabId:'102',tabIndex:2});assert.equal(background.complete,false);assert.equal(background.detected,null);assert.deepEqual(nativeCalls,['frontmost']);assert.deepEqual(JSON.parse(await fs.readFile(guard,'utf8')),record);
  const ready=await tools.verificationStatus(bound);assert.equal(ready.complete,true);assert.equal(ready.automationPaused,false);await assert.rejects(fs.stat(guard),{code:'ENOENT'});
  await fs.writeFile(guard,JSON.stringify(record));
  const changed=createBrowserTools({humanVerificationGuardFile:guard},{platform:'darwin',instanceQuery:f.query,nativeUi:async request=>{
   if(request.action==='snapshot'){f.rows.get(10)[0].url='https://example.invalid/changed';return {pid:10,elements:[]};}
   return {pid:10};
  }});
  await assert.rejects(changed.verificationStatus(bound),{code:'BROWSER_TAB_STALE'});assert.deepEqual(JSON.parse(await fs.readFile(guard,'utf8')),record);
  const other=createBrowserTools({humanVerificationGuardFile:guard},{platform:'darwin',instanceQuery:f.query,nativeUi:async()=>({pid:20})});
  assert.equal((await other.verificationStatus(bound)).complete,false);assert.deepEqual(JSON.parse(await fs.readFile(guard,'utf8')),record);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('Safari null native tab IDs do not clear another tab and legacy migration requires the exact visible document',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-safari-verification-'));
 try{
  const guard=path.join(directory,'guard.json'),root=instance(10,{app:'Safari',bundleId:'com.apple.Safari',bundlePath:'/Applications/Safari.app',executablePath:'/Applications/Safari.app/Contents/MacOS/Safari'});
  let active=1,challenge=true;
  const rows=[tab('https://example.invalid/challenge',{tabId:null}),tab('https://example.invalid/other',{tabIndex:2,tabId:null})];
  const query=async request=>request.action==='instances'?{instances:[root],frontmostPid:10}:{instance:root,...rows[(request.tabIndex??active)-1],activeUrl:rows[active-1].url,activeTabId:null};
  const tools=createBrowserTools({humanVerificationGuardFile:guard},{platform:'darwin',instanceQuery:query,nativeUi:async request=>request.action==='frontmost'?{pid:10}:{pid:10,elements:challenge?[{role:'AXGroup',name:'CAPTCHA',description:''}]:[]}});
  const args={browser:'Safari',expectedPid:10,expectedProcessStart:bound.expectedProcessStart};
  assert.equal((await tools.verificationStatus(args)).detected,true);assert.equal(JSON.parse(await fs.readFile(guard,'utf8')).tabIndex,1);
  challenge=false;active=2;assert.equal((await tools.verificationStatus(args)).automationPaused,true);assert.equal(JSON.parse(await fs.readFile(guard,'utf8')).tabIndex,1);
  active=1;assert.equal((await tools.verificationStatus(args)).automationPaused,false);
  const legacy={browser:'Safari',url:rows[0].url,title:rows[0].title};await fs.writeFile(guard,JSON.stringify(legacy));
  active=2;assert.equal((await tools.verificationStatus(args)).automationPaused,true);assert.deepEqual(JSON.parse(await fs.readFile(guard,'utf8')),legacy);
  active=1;assert.equal((await tools.verificationStatus(args)).guardResolution,'LEGACY_VISIBLE_DOCUMENT_RECHECK');await assert.rejects(fs.stat(guard),{code:'ENOENT'});
  await fs.writeFile(guard,JSON.stringify({browser:'Safari'}));assert.equal((await tools.verificationStatus(args)).automationPaused,true);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('Mac process selectors are declared without claiming PID support on ordinary AX input or Windows',()=>{
 const descriptor=name=>({name,description:'owned',inputSchema:{type:'object',properties:{},additionalProperties:false},meta:{}});
 for(const name of ['browser.list_tabs','browser.front_url','browser.navigate','browser.open_url','ui.focus_app']){
  const result=refineDescriptor(descriptor(name),{platform:'darwin'});assert(result.inputSchema.properties.expectedPid);assert(result.inputSchema.properties.expectedProcessStart);
 }
 for(const name of ['ui.key','ui.click_element','browser.session.open','browser.session.status','browser.session.act','browser.session.recover']){
  const result=refineDescriptor(descriptor(name),{platform:'darwin'});assert.equal(result.inputSchema.properties.expectedPid,undefined);assert.equal(result.inputSchema.properties.expectedProcessStart,undefined);assert.equal(result.description.includes('Mutations with explicit expectedPid'),false);
 }
 assert.equal(refineDescriptor(descriptor('browser.list_tabs'),{platform:'win32'}).inputSchema.properties.expectedPid,undefined);
});
