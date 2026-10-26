import assert from 'node:assert/strict';

// Acceptance oracle only: recovery verifies the intended existing document,
// never converts an ambiguous selection into foreground/activation success.
export async function recoverOwnedBrowserRead({browser,browserName,error,stage,expectedTarget,knownTargets,effectSnapshot}){
 const activated=stage==='switchTab',details=error?.details;
 assert(['frontUrl','frontTitle','switchTab'].includes(stage),'Known selection/readback stage required.');
 assert(activated?['BROWSER_WINDOW_AMBIGUOUS','BROWSER_SWITCH_UNVERIFIED'].includes(error?.code):error?.code==='BROWSER_WINDOW_AMBIGUOUS','Only observed selection ambiguity is recoverable here.');
 assert(details&&details.stage===stage,'Original operation stage must match.');
 assert.equal(details.activationAcknowledged,activated);assert.equal(details.effectOutcome,activated?'unknown':'not_started');
 assert.equal(details.foregroundVerified,false);assert.equal(details.observationsAreHistorical,true);
 assert.equal(details.recoveryTool,'browser.list_tabs');assert.equal(details.repeatMutation,false);
 if(activated)assert.equal(details.expectedTabId,expectedTarget.tabId);else assert.equal(details.expectedTabId,undefined);
 assert(Array.isArray(details.observedTargets)&&details.observedTargets.length>0&&details.observedTargets.length<=50);
 assert.equal(details.targetsTruncated,false);assert.equal(details.totalObservedTargets,details.observedTargets.length);
 const known=new Map(knownTargets.map(t=>[t.tabId,t])),original=known.get(expectedTarget.tabId);
 assert(original&&original.windowIndex===expectedTarget.windowIndex&&original.url===expectedTarget.url,'Intended identity must come from the already-created owned tabs.');
 const seen=new Set();
 for(const observed of details.observedTargets){
  const target=known.get(observed.tabId);assert(target&&!seen.has(observed.tabId),'Observed identities must be unique and already owned.');seen.add(observed.tabId);
  assert.equal(observed.windowIndex,target.windowIndex);assert.equal(observed.tabIndex,target.tabIndex);
  for(const field of ['visible','focused'])assert(observed[field]===null||typeof observed[field]==='boolean');
 }
 assert(seen.has(expectedTarget.tabId),'Ambiguity metadata must include the intended tab.');
 const historicalTargets=activated?knownTargets.filter(t=>t.windowIndex===expectedTarget.windowIndex):knownTargets;
 assert.deepEqual(details.observedTargets.map(t=>[t.tabId,t.windowIndex,t.tabIndex]).sort(),historicalTargets.map(t=>[t.tabId,t.windowIndex,t.tabIndex]).sort(),'Historical observations must match the original owned operation scope.');
 const before=effectSnapshot();
 const fresh=await browser.call('listTabs',{browser:browserName});
 assert.equal(fresh.moreAvailable,false,'The owned fixture must have a complete fresh inventory.');
 assert.deepEqual(fresh.tabs.map(t=>[t.tabId,t.windowIndex,t.tabIndex,t.url]).sort(),knownTargets.map(t=>[t.tabId,t.windowIndex,t.tabIndex,t.url]).sort(),'Recovery must not invent, navigate or substitute a target.');
 const target=fresh.tabs.find(t=>t.tabId===expectedTarget.tabId&&t.windowIndex===expectedTarget.windowIndex&&t.url===expectedTarget.url);assert(target,'The exact intended tab and URL must still exist.');
 const read=await browser.call('frontUrl',{browser:browserName,tabId:target.tabId,windowIndex:target.windowIndex});
 assert.equal(read.tabId,expectedTarget.tabId);assert.equal(read.windowIndex,expectedTarget.windowIndex);assert.equal(read.tabIndex,target.tabIndex);assert.equal(read.url,expectedTarget.url);
 assert.equal(read.verified,undefined);assert.equal(read.foregroundVerified,undefined);
 const after=effectSnapshot();assert.deepEqual(after,before,'Recovery must not create, navigate, activate or reload a page.');
 return {read,evidence:{originalError:{name:error.name,code:error.code,details},verificationScope:'EXPLICIT_EXISTING_DOCUMENT_READ_ONLY',foregroundVerified:false,activationVerified:false,tabId:read.tabId,windowIndex:read.windowIndex,urlVerified:true,before,after}};
}
