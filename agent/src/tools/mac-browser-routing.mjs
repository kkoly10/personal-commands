import {createHash} from 'node:crypto';
import {AgentError} from '../errors.mjs';
import {MAC_BROWSER_IDENTITIES,createMacInstanceBridge} from './mac-app-instances.mjs';

const failure=(code,details={})=>new AgentError('Refresh browser.list_tabs and select the exact application instance.',code,details);
export function validateMacInstances(value,browser){
 if(!Array.isArray(value?.instances)||value.instances.length>128||!Number.isInteger(value.frontmostPid))throw failure('BROWSER_RESPONSE_INVALID');
 const seen=new Set();
 for(const item of value.instances){
  if(!item||item.app!==browser||item.bundleId!==MAC_BROWSER_IDENTITIES[browser]||!Number.isInteger(item.processId)||item.processId<=1||seen.has(item.processId)||!(item.processStart===null||typeof item.processStart==='string'&&/^\d{1,12}\.\d{6}$/.test(item.processStart))||typeof item.executablePath!=='string'||typeof item.bundlePath!=='string'||!item.bundlePath||!item.executablePath.startsWith(item.bundlePath+'/Contents/MacOS/')||item.terminated!==false)throw failure('BROWSER_RESPONSE_INVALID');
  seen.add(item.processId);
 }
 return value;
}
const identityMatches=(a,b)=>a?.processId===b?.processId&&a?.processStart===b?.processStart&&a?.bundleId===b?.bundleId&&a?.bundlePath===b?.bundlePath&&a?.executablePath===b?.executablePath;
const targetFields=instance=>({processId:instance.processId,processStart:instance.processStart});
const identityBasis=(bound,browser)=>browser==='Safari'?(bound?'PROCESS_LIFETIME_AND_NATIVE_WINDOW_INDEX_EXPECTED_URL':'PROCESS_AND_NATIVE_WINDOW_INDEX_EXPECTED_URL_LIFETIME_UNAVAILABLE'):(bound?'PROCESS_LIFETIME_AND_NATIVE_WINDOW_TAB_IDS':'PROCESS_AND_NATIVE_WINDOW_TAB_IDS_LIFETIME_UNAVAILABLE');
const stableIdentity=instance=>({app:instance.app,...targetFields(instance),bundleId:instance.bundleId,bundlePath:instance.bundlePath,executablePath:instance.executablePath,processIdentityBasis:instance.processIdentityBasis});
export function validateMacBrowserTarget(instance,result,request){
 const effectOutcome=request.action==='read'?'not_started':'unknown';
 if(!identityMatches(instance,result?.instance))throw failure('APP_INSTANCE_CHANGED',{effectOutcome,processId:instance.processId});
 const nativeId=value=>typeof value==='string'&&value.length>0&&value.length<=200;
 if(!nativeId(result.windowId)||!Number.isInteger(result.windowIndex)||result.windowIndex<1||!Number.isInteger(result.tabIndex)||result.tabIndex<1||typeof result.url!=='string'||!result.url||typeof result.title!=='string'||typeof result.activeUrl!=='string'||!result.activeUrl||(request.browser==='Safari'?(result.tabId!==null||result.activeTabId!==null):(!nativeId(result.tabId)||!nativeId(result.activeTabId)))||request.windowId&&result.windowId!==request.windowId||request.tabId&&result.tabId!==request.tabId)throw failure('BROWSER_RESPONSE_INVALID',{effectOutcome,processId:instance.processId});
 return result;
}

export function createMacBrowserRouter({query,accessibilityQuery,now=Date.now,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const browserName=args=>{const browser=String(args.browser??'Safari');if(!Object.hasOwn(MAC_BROWSER_IDENTITIES,browser))throw failure('BROWSER_UNSUPPORTED');return browser;};
 const catalog=async browser=>validateMacInstances(await query({action:'instances',browser}),browser);
 const fallbackErrors=new Set(['BROWSER_AUTOMATION_PERMISSION_DENIED','BROWSER_AUTOMATION_PERMISSION_REQUIRED','BROWSER_APPLE_EVENT_FAILED','BROWSER_COMMAND_FAILED','BROWSER_COMMAND_TIMEOUT','BROWSER_SCRIPTING_UNAVAILABLE']);
 const diagnostics=error=>({code:error.code??'BROWSER_COMMAND_FAILED',...(error.details?.nativeError?{nativeError:error.details.nativeError}:{})});
 async function accessibility(instance,browser,error){
  if(!accessibilityQuery||!fallbackErrors.has(error.code)||!instance.processStart)throw error;
  const value=await accessibilityQuery({browser,...targetFields(instance)});
  const after=(await catalog(browser)).instances.find(row=>row.processId===instance.processId);
  if(!identityMatches(instance,after))throw failure('APP_INSTANCE_CHANGED',{effectOutcome:'not_started',processId:instance.processId});
  if(value?.provider!=='ACCESSIBILITY'||value.readOnly!==true||value.complete!==false||value.pid!==instance.processId||value.bundleId!==instance.bundleId||value.bundlePath!==instance.bundlePath||value.executablePath!==instance.executablePath||!Array.isArray(value.tabs)||value.tabs.length>2000)throw failure('BROWSER_RESPONSE_INVALID');
  for(const row of value.tabs)if(row.windowId!==null||row.tabId!==null||row.readOnly!==true||!Number.isInteger(row.windowIndex)||row.windowIndex<1||!Number.isInteger(row.tabIndex)||row.tabIndex<1||!(row.windowNumber===null||Number.isSafeInteger(row.windowNumber)&&row.windowNumber>0)||typeof row.title!=='string'||typeof row.url!=='string'||typeof row.selected!=='boolean')throw failure('BROWSER_RESPONSE_INVALID');
  let active=null;
  if(value.active!==null){active=value.tabs.find(row=>['windowIndex','tabIndex','windowNumber','windowId','tabId','title','url','selected','readOnly'].every(key=>row[key]===value.active?.[key])&&row.selected&&row.url&&row.windowNumber!==null);if(!active)throw failure('BROWSER_RESPONSE_INVALID');}
  const observation=row=>({...row,accessibilityWindowIndex:row.windowIndex,accessibilityTabIndex:row.tabIndex,windowIndex:null,tabIndex:null});
  return {...value,tabs:value.tabs.map(observation),active:active?observation(active):null,windows:value.windows?.map(({windowIndex,...window})=>({...window,accessibilityWindowIndex:windowIndex})),nativeFailure:diagnostics(error)};
 }
 async function selected(args,{mutation=false}={}){
  const browser=browserName(args),all=await catalog(browser),instances=all.instances;
  let instance;
  if(args.expectedPid!==undefined){
   if(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<=1)throw failure('INVALID_ARGUMENT');
   instance=instances.find(item=>item.processId===args.expectedPid);
   if(!instance)throw failure('APP_INSTANCE_CHANGED',{effectOutcome:'not_started'});
   if(mutation&&typeof args.expectedProcessStart!=='string')throw failure('APP_PROCESS_IDENTITY_REQUIRED',{effectOutcome:'not_started',processId:instance.processId});
  }else{
   if(args.expectedProcessStart!==undefined)throw failure('INVALID_ARGUMENT');
   if(mutation&&(args.windowId||args.tabId))throw failure('BROWSER_PROCESS_TARGET_REQUIRED',{effectOutcome:'not_started',instances:instances.map(targetFields)});
   instance=instances.find(item=>item.processId===all.frontmostPid)??(instances.length===1?instances[0]:null);
   if(!instance)throw failure(instances.length?'BROWSER_PROCESS_AMBIGUOUS':'APP_NOT_RUNNING',{effectOutcome:'not_started',instances:instances.map(targetFields)});
  }
  if(args.expectedProcessStart!==undefined&&args.expectedProcessStart!==instance.processStart)throw failure('APP_INSTANCE_CHANGED',{effectOutcome:'not_started',processId:instance.processId});
  if(mutation&&!instance.processStart)throw failure('APP_PROCESS_IDENTITY_UNAVAILABLE',{effectOutcome:'not_started',processId:instance.processId});
  return {browser,instance};
 }
 async function boundQuery(args,action){
  if(['windowIndex','tabIndex'].some(key=>args[key]!==undefined&&(!Number.isInteger(args[key])||args[key]<1))||['windowId','tabId'].some(key=>args[key]!==undefined&&(typeof args[key]!=='string'||!args[key])))throw failure('INVALID_ARGUMENT',{effectOutcome:'not_started'});
  if(args.tabId&&!args.windowId)throw failure('BROWSER_TARGET_REQUIRED',{effectOutcome:'not_started'});
  if(!['read','open'].includes(action)&&args.windowId&&!args.tabId&&(!args.tabIndex||!args.expectedUrl))throw failure('BROWSER_TARGET_REQUIRED',{effectOutcome:'not_started'});
  const {browser,instance}=await selected(args,{mutation:action!=='read'});
  const request={action,browser,...targetFields(instance),windowId:args.windowId,tabId:args.tabId,windowIndex:args.windowIndex,tabIndex:args.tabIndex,expectedUrl:args.expectedUrl,url:args.url};
  const result=await query(request);
  validateMacBrowserTarget(instance,result,request);
  return {browser,instance,request,result};
 }
 async function listTabs(args={}){
  if(args.expectedProcessStart!==undefined&&args.expectedPid===undefined)throw failure('INVALID_ARGUMENT',{effectOutcome:'not_started'});
  const browser=browserName(args),all=await catalog(browser),offset=Number(args.offset??0),limit=Number(args.limit??50);
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>200)throw failure('INVALID_ARGUMENT');
  let instances=all.instances;
  if(args.expectedPid!==undefined){
   const bound=await selected(args);instances=[bound.instance];
  }
  const processIdentityComplete=instances.every(instance=>typeof instance.processStart==='string');
  // Safari has no stable native tab ID. Equal indices/URLs cannot establish
  // continuity when tabs with the same URL are reordered or replaced.
   let snapshotContinuityVerified=processIdentityComplete&&browser!=='Safari';
  if(args.expectedSnapshot&&!processIdentityComplete)throw failure('APP_PROCESS_IDENTITY_UNAVAILABLE',{effectOutcome:'not_started',snapshotContinuityVerified:false,recoveryTool:'browser.list_tabs'});
  if(args.expectedSnapshot&&!snapshotContinuityVerified)throw failure('BROWSER_TAB_IDENTITY_UNAVAILABLE',{effectOutcome:'not_started',snapshotContinuityVerified:false,recoveryTool:'browser.list_tabs'});
  const results=new Array(instances.length),deadline=now()+20000;let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,instances.length)},async()=>{
   for(;;){
    const index=cursor++;if(index>=instances.length)return;const instance=instances[index];
    if(now()>deadline){results[index]={instance,error:'BROWSER_ENUMERATION_BUDGET_EXCEEDED'};continue;}
    try{
     const value=await query({action:'list',browser,...targetFields(instance)});
     if(!identityMatches(instance,value.instance)||!Array.isArray(value.tabs)||value.tabs.length>2000||!Number.isInteger(value.total)||value.total<value.tabs.length||typeof value.complete!=='boolean'||!Array.isArray(value.identity))throw failure('BROWSER_RESPONSE_INVALID');
     const keys=new Set();
     for(const tab of value.tabs){
      const key=JSON.stringify([tab.windowId,tab.tabId??tab.tabIndex]);
      if(!Number.isInteger(tab.windowIndex)||tab.windowIndex<1||!Number.isInteger(tab.tabIndex)||tab.tabIndex<1||typeof tab.windowId!=='string'||!tab.windowId||!(tab.tabId===null||typeof tab.tabId==='string'&&tab.tabId)||typeof tab.url!=='string'||typeof tab.title!=='string'||keys.has(key))throw failure('BROWSER_RESPONSE_INVALID');keys.add(key);
     }
     if(value.complete&&value.total!==value.tabs.length)throw failure('BROWSER_RESPONSE_INVALID');
     results[index]={instance,...value};
     }catch(error){
      try{const fallback=await accessibility(instance,browser,error);results[index]={instance,tabs:fallback.tabs,identity:null,total:null,complete:false,provider:'ACCESSIBILITY',nativeFailure:fallback.nativeFailure,windows:fallback.windows,windowCount:fallback.windowCount};}
      catch(fallbackError){results[index]={instance,error:fallbackError.code??'BROWSER_COMMAND_FAILED',nativeFailure:diagnostics(error),...(fallbackError!==error?{fallbackFailure:diagnostics(fallbackError)}:{})};}
     }
   }
  }));
  const available=results.flatMap(result=>result.error?[]:result.tabs.map(tab=>({...tab,...targetFields(result.instance),processIdentityBasis:result.instance.processIdentityBasis})));
  const snapshot=results.map(result=>({instance:stableIdentity(result.instance),error:result.error??null,complete:result.complete??false,total:result.total??null,identity:result.identity??null}));
  const snapshotSha256=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
   snapshotContinuityVerified=snapshotContinuityVerified&&results.every(result=>!result.error&&result.complete&&result.provider!=='ACCESSIBILITY');
  if(args.expectedSnapshot&&args.expectedSnapshot!==snapshotSha256)throw failure('BROWSER_TAB_STALE');
   if(args.expectedSnapshot&&!snapshotContinuityVerified)throw failure('BROWSER_TAB_IDENTITY_UNAVAILABLE',{snapshotContinuityVerified:false,effectOutcome:'not_started'});
  const tabs=available.slice(offset,offset+limit),complete=results.every(result=>!result.error&&result.complete),moreAvailable=offset+tabs.length<available.length;
   return {browser,offset,count:tabs.length,totalTabs:complete?results.reduce((total,result)=>total+result.total,0):null,totalBasis:complete?'VERIFIED_ENUMERATION':'UNKNOWN_INCOMPLETE_ENUMERATION',observedTabs:available.length,availableTabs:available.length,complete,moreAvailable,nextOffset:moreAvailable?offset+tabs.length:null,truncated:moreAvailable||!complete,snapshotSha256,processIdentityComplete,snapshotContinuityVerified,identityBasis:results.some(result=>result.provider==='ACCESSIBILITY')?'MIXED_PROVIDERS_READ_ONLY_ACCESSIBILITY':identityBasis(processIdentityComplete,browser),instances:results.map(result=>({...result.instance,status:result.error?'unavailable':result.provider==='ACCESSIBILITY'?'partial':'observed',provider:result.provider??'APPLE_EVENTS',complete:!result.error&&result.complete,totalTabs:result.complete?result.total:null,observedTabs:result.tabs?.length??0,...(result.error?{error:result.error}:{}),...(result.provider==='ACCESSIBILITY'?{windows:result.windows,windowCount:result.windowCount,readOnly:true}:{}),...(result.nativeFailure?{nativeFailure:result.nativeFailure}:{}),...(result.fallbackFailure?{fallbackFailure:result.fallbackFailure}:{})})),tabs};
 }
 async function read(args={}){
   const bound=await selected(args),boundArgs={...args,browser:bound.browser,expectedPid:bound.instance.processId,...(bound.instance.processStart?{expectedProcessStart:bound.instance.processStart}:{})};
   try{
    const {browser,result}=await boundQuery(boundArgs,'read');
    return {...result,browser,provider:'APPLE_EVENTS',...targetFields(result.instance),targetIdentityBound:Boolean(result.instance.processStart),identityBasis:identityBasis(Boolean(result.instance.processStart),browser)};
   }catch(error){
    // An AX row never resolves a native tab/window selector or enables an action.
    if(args.windowId||args.tabId||args.tabIndex||args.windowIndex||!fallbackErrors.has(error.code))throw error;
    const {browser,instance}=bound;let value;
    try{value=await accessibility(instance,browser,error);}catch(fallbackError){if(fallbackError.code==='APP_INSTANCE_CHANGED')throw fallbackError;throw failure(error.code,{nativeFailure:diagnostics(error),fallbackFailure:diagnostics(fallbackError),effectOutcome:'not_started',processId:instance.processId});}
    const active=value.active;
    if(!active)throw failure('BROWSER_ACTIVE_DOCUMENT_UNAVAILABLE',{nativeFailure:diagnostics(error),effectOutcome:'not_started',processId:instance.processId});
    if(args.expectedUrl&&args.expectedUrl!==active.url)throw failure('BROWSER_TAB_STALE',{effectOutcome:'not_started'});
    return {...active,browser,...targetFields(instance),provider:'ACCESSIBILITY',complete:false,readOnly:true,nativeFailure:value.nativeFailure,targetIdentityBound:true,identityBasis:'PROCESS_LIFETIME_AND_ACCESSIBILITY_WINDOW_ACTIVE_DOCUMENT',effectOutcome:'not_started'};
   }
 }
 async function action(args,kind){
  const bound=await boundQuery(args,kind);let result=bound.result;
  if(kind==='navigate'||kind==='open'){
   for(let attempt=0;attempt<5&&result.url!==args.url;attempt++){
    await wait(100);
    const readRequest={...bound.request,action:'read',windowId:result.windowId,tabId:result.tabId,tabIndex:result.tabIndex,expectedUrl:undefined};
    try{result=await query(readRequest);}
    catch(error){throw failure('BROWSER_NAVIGATION_UNVERIFIED',{effectOutcome:'unknown',mutationAcknowledged:true,processId:bound.instance.processId,cause:error.code,recoveryTool:'browser.front_url',repeatMutation:false});}
    validateMacBrowserTarget(bound.instance,result,{...readRequest,action:kind});
   }
  }
  const verified=kind==='navigate'||kind==='open'?result.url===args.url:result.tabId!==null?result.activeTabId===result.tabId:result.activeUrl===result.url;
  if(kind==='switch'&&args.expectedUrl&&result.url!==args.expectedUrl)throw failure('BROWSER_TAB_STALE',{effectOutcome:'unknown',processId:bound.instance.processId,repeatMutation:false});
  if(kind==='switch'&&!verified)throw failure('BROWSER_SWITCH_UNVERIFIED',{effectOutcome:'unknown',processId:bound.instance.processId,windowId:result.windowId,tabId:result.tabId,repeatMutation:false,recoveryTool:'browser.front_url'});
  return {...result,browser:bound.browser,...targetFields(bound.instance),[kind==='open'?'opened':kind==='navigate'?'navigated':'switched']:true,verified,targetIdentityBound:true,identityBasis:identityBasis(true,bound.browser),pageReadiness:'NOT_PROBED',effectOutcome:verified?'observed':'unknown'};
 }
 return {listTabs,read,openUrl:args=>action(args,'open'),navigate:args=>action(args,'navigate'),switchTab:args=>action(args,'switch')};
}

export async function focusMacAppInstance(args,{commandRunner,query=createMacInstanceBridge(commandRunner)}={}){
 const browser=Object.hasOwn(MAC_BROWSER_IDENTITIES,args.app)?args.app:null;
 const catalog=await query({action:'instances',...(browser?{browser}:{app:args.app})});
 if(browser)validateMacInstances(catalog,browser);
 else{
  if(!Array.isArray(catalog?.instances)||catalog.instances.length>128||!Number.isInteger(catalog.frontmostPid))throw failure('BROWSER_RESPONSE_INVALID');
  const seen=new Set();
  for(const row of catalog.instances){
   if(row?.app!==args.app||!Number.isSafeInteger(row.processId)||row.processId<=1||seen.has(row.processId)||!(row.processStart===null||typeof row.processStart==='string'&&/^\d{1,12}\.\d{6}$/.test(row.processStart))||typeof row.bundleId!=='string'||typeof row.bundlePath!=='string'||typeof row.executablePath!=='string'||!row.executablePath||row.terminated!==false)throw failure('BROWSER_RESPONSE_INVALID');
   seen.add(row.processId);
  }
 }
 if(args.expectedPid!==undefined&&(!Number.isSafeInteger(args.expectedPid)||args.expectedPid<=1)||args.windowId!==undefined&&(typeof args.windowId!=='string'||!args.windowId))throw failure('INVALID_ARGUMENT',{effectOutcome:'not_started'});
 const instances=catalog.instances??[];let instance;
 if(args.expectedPid!==undefined){
  instance=instances.find(item=>item.processId===args.expectedPid);
  if(!instance||typeof args.expectedProcessStart!=='string'||args.expectedProcessStart!==instance.processStart)throw failure('APP_INSTANCE_CHANGED',{effectOutcome:'not_started'});
 }else{
  if(args.expectedProcessStart!==undefined||args.windowId!==undefined)throw failure('APP_PROCESS_IDENTITY_REQUIRED',{effectOutcome:'not_started'});
  instance=instances.find(item=>item.processId===catalog.frontmostPid)??(instances.length===1?instances[0]:null);
  if(!instance)throw failure(instances.length?'APP_TARGET_AMBIGUOUS':'APP_NOT_RUNNING',{effectOutcome:'not_started',instances:instances.map(targetFields)});
 }
 if(!instance.processStart)throw failure('APP_PROCESS_IDENTITY_UNAVAILABLE',{effectOutcome:'not_started'});
 if(args.windowId&&!browser)throw failure('BROWSER_UNSUPPORTED',{effectOutcome:'not_started'});
 const result=await query({action:'focus',...(browser?{browser}:{app:args.app}),...targetFields(instance),windowId:args.windowId});
 if(!identityMatches(instance,result.instance)||result.foregroundVerified!==true||result.focused!==true||(args.windowId?(result.windowId!==args.windowId||result.windowOrderVerified!==true||result.windowFocusVerification!=='SCRIPTING_WINDOW_ORDER_ONLY'):(result.windowId!==null||result.windowOrderVerified!==null||result.windowFocusVerification!=='NOT_REQUESTED')))throw failure('APP_FOCUS_UNVERIFIED',{effectOutcome:'unknown',processId:instance.processId,foregroundObserved:result.foregroundVerified===true,windowOrderVerified:result.windowOrderVerified??null,windowFocusVerification:result.windowFocusVerification??null});
 return {app:args.app,pid:instance.processId,processStart:instance.processStart,foregroundVerified:true,targetIdentityBound:true,windowId:result.windowId,windowOrderVerified:result.windowOrderVerified,windowFocusVerification:result.windowFocusVerification};
}
