// Read-only first-party integration probe. Never activates, creates, navigates
// or closes a browser. Do not use its metadata as a persistent target receipt.
import {createMacInstanceBridge} from '../../src/tools/mac-app-instances.mjs';
import {macExecFile} from '../../src/tools/mac-exec.mjs';
if(process.platform!=='darwin')throw Error('MACOS_REQUIRED');
const query=createMacInstanceBridge(macExecFile),catalog=await query({action:'instances',browser:'Google Chrome',probe:true});
const results=[];
for(const instance of catalog.instances){
 try{
  const value=await query({action:'list',browser:'Google Chrome',processId:instance.processId,processStart:instance.processStart,probe:true});
  results.push({...instance,status:'observed',totalTabs:value.total,complete:value.complete,tabs:value.tabs.map(tab=>({windowId:tab.windowId,tabId:tab.tabId,title:tab.title,url:(()=>{try{const u=new URL(tab.url);return u.origin+u.pathname;}catch{return 'NON_HTTP_OR_UNAVAILABLE';}})()}))});
 }catch(error){results.push({...instance,status:'unavailable',code:error.code,...(error.details?.nativeProbe?{nativeProbe:error.details.nativeProbe}:{})});}
}
console.log(JSON.stringify({readOnly:true,frontmostPid:catalog.frontmostPid,instances:results}));
