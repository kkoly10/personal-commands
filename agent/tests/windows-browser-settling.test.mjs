import test from 'node:test';
import assert from 'node:assert/strict';
import {WindowsBrowser} from '../src/platform/windows-browser.mjs';

function harness(frames){
 const browser=new WindowsBrowser({}),tabs=[{tabId:'one',windowIndex:1},{tabId:'two',windowIndex:1}];let frame=-1,reads=0;
 browser.tabs=async()=>{frame++;return tabs;};browser.attached=async(_c,t,fn)=>fn(t.tabId);
 browser.observe=async(_c,id)=>{reads++;const value=(frames[Math.min(frame,frames.length-1)]??{})[id]??{};return {result:{value}};};
 return {browser,reads:()=>reads};
}
test('browser readback waits through transient ambiguity and confirms two matching exact-target observations',async()=>{
 const visible={visible:true,focused:false},active={visible:true,focused:true},h=harness([{one:visible,two:visible},{one:visible,two:active},{two:active}]);
 assert.equal((await h.browser.active({}, {}, {},'two')).tabId,'two');assert.equal(h.reads(),6);
});
test('permanent ambiguity and a stable wrong selection never become verified activation',async()=>{
 const h=harness([{one:{visible:true},two:{visible:true}}]);await assert.rejects(h.browser.active({}, {}, {}),{code:'BROWSER_WINDOW_AMBIGUOUS'});
 const wrong=harness([{one:{visible:true,focused:true}}]);await assert.rejects(wrong.browser.active({}, {}, {},'two'),{code:'BROWSER_SWITCH_UNVERIFIED'});
});
test('a stable explicitly scoped tab does not need a fabricated foreground claim and stale IDs are refused',async()=>{
 const h=harness([{}]);assert.equal((await h.browser.active({}, {}, {tabId:'one'})).tabId,'one');assert.equal(h.reads(),0);
 await assert.rejects(h.browser.active({}, {}, {tabId:'missing'}),{code:'BROWSER_TAB_STALE'});
});

function recoveryHarness({tabs=[{tabId:'one',windowIndex:1,tabIndex:1,url:'https://fixture.invalid/one',title:'One'},{tabId:'two',windowIndex:1,tabIndex:2,url:'https://fixture.invalid/two',title:'Two'}]}={}){
 const b=new WindowsBrowser({}),commands=[];
 b.connect=async()=>({connection:{close(){},async send(method,args){commands.push({method,args});return {};}},state:{pid:123}});
 b.tabs=async()=>tabs;b.attached=async(_c,t,fn)=>fn(t.tabId);
 // Both targets are visible but neither has observed document focus. This is
 // a permanent ambiguity, not a prompt to pretend an activation succeeded.
 b.observe=async()=>({result:{value:{visible:true,focused:false}}});
 return {browser:b,commands,tabs};
}

test('ambiguous read provides bounded historical identities and supports a fresh explicit nonforeground read',async()=>{
 const h=recoveryHarness();
 await assert.rejects(h.browser.call('frontUrl',{browser:'Microsoft Edge'}),error=>{
  assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');
  assert.equal(error.details.stage,'frontUrl');assert.equal(error.details.effectOutcome,'not_started');
  assert.equal(error.details.foregroundVerified,false);assert.equal(error.details.observationsAreHistorical,true);
  assert.equal(error.details.recoveryTool,'browser.list_tabs');assert.equal(error.details.repeatMutation,false);
  assert.deepEqual(error.details.observedTargets.map(t=>[t.tabId,t.windowIndex,t.focused,t.visible]),[['one',1,false,true],['two',1,false,true]]);
  assert(!JSON.stringify(error.details).includes('fixture.invalid'));return true;
 });
 const fresh=await h.browser.call('listTabs',{browser:'Microsoft Edge'});assert.equal(fresh.tabs[1].tabId,'two');
 h.browser.observe=async()=>{throw Error('Explicit target read must not fabricate focus evidence.');};
 const result=await h.browser.call('frontUrl',{browser:'Microsoft Edge',windowIndex:1,tabId:fresh.tabs[1].tabId});
 assert.equal(result.tabId,'two');assert.equal(result.url,'https://fixture.invalid/two');
 assert.equal(result.verified,undefined);assert.equal(result.foregroundVerified,undefined);
 assert.deepEqual(h.commands,[],'Read recovery must not recreate a target, navigate, or activate it.');
 await assert.rejects(h.browser.call('frontUrl',{browser:'Microsoft Edge',tabId:'closed'}),{code:'BROWSER_TAB_STALE'});
});

test('unverified switch reports acknowledged activation once without replaying it during explicit read recovery',async()=>{
 const h=recoveryHarness();
 await assert.rejects(h.browser.call('switchTab',{browser:'Microsoft Edge',tabId:'two',windowIndex:1}),error=>{
  assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');assert.equal(error.details.stage,'switchTab');
  assert.equal(error.details.expectedTabId,'two');assert.equal(error.details.activationAcknowledged,true);
  assert.equal(error.details.effectOutcome,'unknown');assert.equal(error.details.repeatMutation,false);return true;
 });
 assert.deepEqual(h.commands,[{method:'Target.activateTarget',args:{targetId:'two'}}]);
 const fresh=await h.browser.call('listTabs',{browser:'Microsoft Edge'});
 const result=await h.browser.call('frontUrl',{browser:'Microsoft Edge',tabId:fresh.tabs.find(t=>t.tabId==='two').tabId});
 assert.equal(result.tabId,'two');assert.equal(result.verified,undefined);
 assert.equal(h.commands.length,1,'Recovery reads must not dispatch a second activation.');
});

test('recovery details cap target metadata without leaking titles/URLs or selecting a candidate',async()=>{
 const tabs=Array.from({length:63},(_,i)=>({tabId:'tab-'+i,windowIndex:i+1,tabIndex:1,title:'untrusted-title',url:'https://fixture.invalid/private?token=never-copy'}));
 const h=recoveryHarness({tabs});
 await assert.rejects(h.browser.call('frontTitle',{browser:'Google Chrome'}),error=>{
  assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');assert.equal(error.details.totalObservedTargets,63);
  assert.equal(error.details.observedTargets.length,50);assert.equal(error.details.targetsTruncated,true);
  const serialized=JSON.stringify(error.details);for(const text of ['untrusted-title','fixture.invalid','never-copy'])assert(!serialized.includes(text));
  assert.equal(error.details.stage,'frontTitle');return true;
 });
 assert.deepEqual(h.commands,[]);
});

test('failed observations remain unknown and a stable wrong selection remains an uncertain switch',async()=>{
 const unavailable=recoveryHarness();unavailable.browser.observe=async()=>{throw Error('Owned observation unavailable.');};
 await assert.rejects(unavailable.browser.call('frontUrl',{browser:'Microsoft Edge'}),error=>{
  assert.equal(error.code,'BROWSER_WINDOW_AMBIGUOUS');
  assert(error.details.observedTargets.every(t=>t.focused===null&&t.visible===null));return true;
 });
 assert.deepEqual(unavailable.commands,[]);
 const wrong=recoveryHarness();wrong.browser.observe=async(_c,id)=>({result:{value:{visible:true,focused:id==='one'}}});
 await assert.rejects(wrong.browser.call('switchTab',{browser:'Microsoft Edge',tabId:'two'}),error=>{
  assert.equal(error.code,'BROWSER_SWITCH_UNVERIFIED');assert.equal(error.details.expectedTabId,'two');
  assert.equal(error.details.effectOutcome,'unknown');assert.equal(error.details.activationAcknowledged,true);return true;
 });
 assert.deepEqual(wrong.commands,[{method:'Target.activateTarget',args:{targetId:'two'}}]);
});
