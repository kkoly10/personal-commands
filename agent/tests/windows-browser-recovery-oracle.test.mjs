import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverOwnedBrowserRead} from './fixtures/windows-browser-read-recovery.mjs';

function fixture(stage='frontUrl'){
 const knownTargets=[{tabId:'one',windowIndex:1,tabIndex:1,url:'https://fixture.invalid/one'},{tabId:'two',windowIndex:1,tabIndex:2,url:'https://fixture.invalid/two'}],calls=[],effects={requests:{one:1,two:1},mutations:[]};
 const activated=stage==='switchTab',error={name:'AgentError',code:'BROWSER_WINDOW_AMBIGUOUS',details:{stage,effectOutcome:activated?'unknown':'not_started',activationAcknowledged:activated,foregroundVerified:false,observationsAreHistorical:true,...(activated?{expectedTabId:'one'}:{}),totalObservedTargets:2,observedTargets:knownTargets.map(t=>({tabId:t.tabId,windowIndex:t.windowIndex,tabIndex:t.tabIndex,visible:true,focused:false})),targetsTruncated:false,recoveryTool:'browser.list_tabs',repeatMutation:false}};
 const fresh={moreAvailable:false,tabs:structuredClone(knownTargets)},read={tabId:'one',windowIndex:1,tabIndex:1,url:knownTargets[0].url};
 const browser={async call(method,args){calls.push({method,args});assert.deepEqual(args,method==='listTabs'?{browser:'Microsoft Edge'}:{browser:'Microsoft Edge',tabId:'one',windowIndex:1});if(method==='listTabs')return fresh;assert.equal(method,'frontUrl');return read;}};
 const input={browser,browserName:'Microsoft Edge',error,stage,expectedTarget:knownTargets[0],knownTargets,effectSnapshot:()=>structuredClone(effects)};
 return {input,calls,effects,fresh,read,error};
}

test('acceptance oracle continues the exact existing read and retains original limitation separately',async()=>{
 for(const stage of ['frontUrl','frontTitle','switchTab']){
  const f=fixture(stage);const result=await recoverOwnedBrowserRead(f.input);
  assert.equal(result.read.tabId,'one');assert.deepEqual(result.evidence.originalError,f.error);
  assert.equal(result.evidence.foregroundVerified,false);assert.equal(result.evidence.activationVerified,false);
  assert.equal(result.evidence.verificationScope,'EXPLICIT_EXISTING_DOCUMENT_READ_ONLY');assert.deepEqual(result.evidence.after,result.evidence.before);
  assert.deepEqual(f.calls.map(c=>c.method),['listTabs','frontUrl']);
 }
 const scoped=fixture('switchTab'),other={tabId:'other-window',windowIndex:2,tabIndex:3,url:'https://fixture.invalid/other'};
 scoped.input.knownTargets.push(other);scoped.fresh.tabs.push({...other});
 assert.equal((await recoverOwnedBrowserRead(scoped.input)).read.tabId,'one','Postactivation historical observations retain their original explicit window scope.');
});

test('acceptance oracle refuses every mismatched recovery discriminant before reading anything',async()=>{
 const cases=[
  f=>{f.error.code='KILL_SWITCH_ACTIVE';},f=>{f.error.code='BROWSER_SWITCH_UNVERIFIED';},
  f=>{f.error.details=undefined;},f=>{f.input.stage='unknownOperation';},
  f=>{f.error.details.stage='switchTab';},f=>{f.error.details.effectOutcome='unknown';},f=>{f.error.details.activationAcknowledged=true;},
  f=>{f.error.details.foregroundVerified=true;},f=>{f.error.details.observationsAreHistorical=false;},
  f=>{f.error.details.recoveryTool='browser.open_url';},f=>{f.error.details.repeatMutation=true;},f=>{f.error.details.expectedTabId='one';},
  f=>{f.error.details.targetsTruncated=true;},f=>{f.error.details.totalObservedTargets=3;},
  f=>{f.error.details.observedTargets=null;},f=>{f.error.details.observedTargets=[];f.error.details.totalObservedTargets=0;},
  f=>{f.error.details.observedTargets=Array.from({length:51},()=>({tabId:'one',windowIndex:1,tabIndex:1,visible:true,focused:false}));f.error.details.totalObservedTargets=51;},
  f=>{f.error.details.observedTargets[0].tabId='unknown';},f=>{f.error.details.observedTargets[0].windowIndex=2;},f=>{f.error.details.observedTargets[0].tabIndex=99;},
  f=>{f.error.details.observedTargets[1].tabId='one';},f=>{f.error.details.observedTargets[0].focused='true';},
  f=>{f.error.details.observedTargets[0].visible='true';},
  f=>{f.error.details.observedTargets.pop();f.error.details.totalObservedTargets=1;},
  f=>{f.input.expectedTarget={...f.input.expectedTarget,tabId:'unowned'};},f=>{f.input.expectedTarget={...f.input.expectedTarget,windowIndex:2};},f=>{f.input.expectedTarget={...f.input.expectedTarget,url:'https://fixture.invalid/changed'};},
 ];
 for(const change of cases){const f=fixture();change(f);await assert.rejects(recoverOwnedBrowserRead(f.input));assert.deepEqual(f.calls,[]);}
 for(const change of [f=>{f.error.details.expectedTabId='two';},f=>{f.error.details.effectOutcome='not_started';},f=>{f.error.details.activationAcknowledged=false;}]){
  const f=fixture('switchTab');change(f);await assert.rejects(recoverOwnedBrowserRead(f.input));assert.deepEqual(f.calls,[]);
 }
});

test('acceptance oracle refuses changed topology, substituted documents and false verification claims',async()=>{
 const cases=[
  f=>{f.fresh.moreAvailable=true;},f=>{f.fresh.tabs[0].tabId='replaced';},f=>{f.fresh.tabs[0].windowIndex=2;},f=>{f.fresh.tabs[0].tabIndex=2;},
  f=>{f.fresh.tabs[0].url='https://fixture.invalid/changed';},f=>{f.fresh.tabs.push({tabId:'new',windowIndex:2,tabIndex:3,url:'https://fixture.invalid/new'});},
  f=>{f.read.tabId='two';},f=>{f.read.windowIndex=2;},f=>{f.read.tabIndex=2;},f=>{f.read.url='https://fixture.invalid/wrong';},f=>{f.read.verified=true;},f=>{f.read.foregroundVerified=true;},
 ];
 for(const change of cases){const f=fixture();change(f);await assert.rejects(recoverOwnedBrowserRead(f.input));}
});

test('acceptance oracle refuses duplicated navigation, activation or independent HTTP effects',async()=>{
 for(const change of [f=>f.effects.mutations.push('Target.createTarget'),f=>f.effects.mutations.push('Page.navigate'),f=>f.effects.mutations.push('Target.activateTarget'),f=>{f.effects.requests.one++;},f=>{f.effects.requests.two++;}]){
  const f=fixture(),base=f.input.browser.call;
  f.input.browser.call=async(method,args)=>{const result=await base(method,args);if(method==='frontUrl')change(f);return result;};
  await assert.rejects(recoverOwnedBrowserRead(f.input));
 }
});
