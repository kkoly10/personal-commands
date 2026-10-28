import {createBrowserTools} from '../../src/tools/browser.mjs';
export const processStart='1792994003.000001';
export const instance={app:'Google Chrome',processId:10,processStart,processIdentityBasis:'PROC_PIDTBSDINFO_START_TIME',bundleId:'com.google.Chrome',bundlePath:'/Applications/Google Chrome.app',executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',active:true,hidden:false,terminated:false};
export function browserHarness(input,{wrongUrl=false,ignoreSwitch=false,extraTabs=[],queryFailure}={}){
 const tabs=input.map(row=>({...row,windowId:row.windowId??String(row.windowIndex),tabId:row.tabId??String(row.windowIndex*1000+row.tabIndex)}));
 const extra=extraTabs.map(row=>({...row,windowId:row.windowId??String(row.windowIndex),tabId:row.tabId??String(row.windowIndex*1000+row.tabIndex)}));
 const active=new Map([[1,1],[2,1]]),commands=[],state={mutations:0};
 const query=async request=>{
  commands.push({...request});if(request.action==='instances')return {instances:[instance],frontmostPid:10};
  if(queryFailure)throw queryFailure;
  if(request.action==='list')return {instance,tabs,total:tabs.length,complete:true,identity:tabs.map(row=>[row.windowId,row.tabId])};
  const windowIndex=request.windowId?Number(request.windowId):request.windowIndex??1;
  const target=[...tabs,...extra].find(row=>row.windowIndex===windowIndex&&(request.tabId?row.tabId===request.tabId:row.tabIndex===(request.tabIndex??active.get(windowIndex))));
  if(!target)throw Object.assign(Error('missing tab'),{code:'BROWSER_TAB_STALE',details:{effectOutcome:'not_started'}});
  if(request.expectedUrl&&request.expectedUrl!==target.url)throw Object.assign(Error('changed URL'),{code:'BROWSER_TAB_STALE',details:{effectOutcome:'not_started'}});
  if(request.action==='switch'){state.mutations++;if(!ignoreSwitch)active.set(windowIndex,target.tabIndex);}
  if(request.action==='navigate'){state.mutations++;target.url=request.url;}
  const selected=[...tabs,...extra].find(row=>row.windowIndex===windowIndex&&row.tabIndex===active.get(windowIndex));
  return {instance,...target,url:wrongUrl?'https://example.invalid/sudden-navigation':target.url,activeUrl:selected.url,activeTabId:selected.tabId};
 };
 return {tools:createBrowserTools({}, {platform:'darwin',instanceQuery:query}),commands,active,tabs,extra,state};
}
