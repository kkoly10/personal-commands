// Explicit live canary: ordinary disposable Chrome roots and loopback pages.
// Never target, activate, navigate or close a preexisting owner browser.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createBrowserTools} from '../../src/tools/browser.mjs';
import {createMacInstanceBridge} from '../../src/tools/mac-app-instances.mjs';
import {createMacTools} from '../../src/tools/mac.mjs';
import {macExecFile} from '../../src/tools/mac-exec.mjs';

if(process.platform!=='darwin')throw Error('MACOS_REQUIRED');
const browser='Google Chrome',chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const timeoutTest=process.env.PC_MAC_INSTANCE_TIMEOUT==='1';let timeoutInjectionCount=0;
const query=createMacInstanceBridge(async(executable,args,options)=>{
 if(timeoutTest&&args[3]?.includes('"action":"open"')){
  assert.equal(executable,'/usr/bin/osascript');assert.equal(timeoutInjectionCount++,0);
  assert(args[3].includes('"processId":'+owned[0].instance.processId));assert(args[3].includes(owned[0].instance.processStart));
  const marker="operationStage='process_address_read';";assert.equal(args[3].split(marker).length,2);
  // Test-only instrumentation stops only the lifetime-checked owned target,
  // after real SB preflight and immediately before the unchanged raw send.
  const stopSignal=os.constants.signals.SIGSTOP;assert(Number.isSafeInteger(stopSignal)&&stopSignal>0);
  args=[...args];args[3]=args[3].replace(marker,marker+"ObjC.bindFunction('kill',['int',['int','int']]);check();if(Number($.kill(q.processId,"+stopSignal+"))!==0)throw Error('OWNED_FIXTURE_PAUSE_FAILED');");
 }
 return macExecFile(executable,args,options);
}),single=timeoutTest||process.env.PC_MAC_INSTANCE_SINGLE==='1',diagnostics=timeoutTest||process.env.PC_MAC_INSTANCE_DIAGNOSTICS==='1';
const dispatches=[];
const tools=createBrowserTools({}, {commandRunner:macExecFile,instanceQuery:request=>{if(['open','navigate','switch'].includes(request.action))dispatches.push({action:request.action,processId:request.processId,processStart:request.processStart});return query({...request,...(diagnostics&&request.action==='open'?{probe:true}:{})});}}),mac=createMacTools({});
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-instance-acceptance-'));
const owned=[],counts={},effects=[],report={fixture:'MAC_DUAL_CHROME_PUBLIC_TOOL_ACCEPTANCE',startedAt:new Date().toISOString(),ownedRendererProcessLimit:2,source:{},passed:false,cleanup:[]};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const code=error=>({code:error?.code??'ASSERTION_OR_FIXTURE_FAILURE',message:String(error?.message??error).slice(0,300),...(error?.details?{details:error.details}:{})});
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,'http://127.0.0.1');
 if(url.pathname==='/favicon.ico'){response.writeHead(204);response.end();return;}
 const owner=url.searchParams.get('owner'),key=owner+':'+url.pathname;counts[key]=(counts[key]??0)+1;
 response.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store'});
 response.end('<!doctype html><title>Personal Commands '+owner+' '+url.pathname+'</title><h1>Owned '+owner+' '+url.pathname+'</h1>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const url=(owner,route)=>base+route+'?owner='+owner;
const selectors=instance=>({browser,expectedPid:instance.processId,expectedProcessStart:instance.processStart});
const tabSelectors=(instance,tab)=>({...selectors(instance),windowId:tab.windowId,tabId:tab.tabId,expectedUrl:tab.url});
async function inventory({serialFor}={}){
 if(!serialFor){const value=await tools.listTabs({browser,limit:200});assert.equal(value.moreAvailable,false);return value;}
 // Keep the two ordinary Chrome trees within the unchanged managed RSS budget:
 // qualify public scoped reads serially while those owned processes are alive.
 const catalog=await query({action:'instances',browser}),instances=[...catalog.instances],tabs=[];
 for(const root of serialFor){
  const value=await tools.listTabs({...selectors(root),limit:200});assert.equal(value.moreAvailable,false);
  const observed=value.instances[0],index=instances.findIndex(row=>row.processId===root.processId);
  if(index>=0)instances[index]=observed;tabs.push(...value.tabs);
 }
 return {instances,tabs};
}
function preserved(inventory,original){return original.instances.map(instance=>{
 const current=inventory.instances.find(row=>row.processId===instance.processId&&row.processStart===instance.processStart);
 assert(current,'Preexisting root lifetime changed');
 const rows=inventory.tabs.filter(tab=>tab.processId===instance.processId).map(tab=>[tab.windowId,tab.tabId,tab.url]);
 return {processId:instance.processId,processStart:instance.processStart,tabMetadataStatus:current.status,...(current.error?{tabMetadataError:current.error}:{}),totalTabs:current.status==='observed'?rows.length:null,sha256:current.status==='observed'?digest(rows):null};
});}
function preservation(before,after){
 const compared=[],unverified=[];
 for(const original of before){
  const current=after.find(row=>row.processId===original.processId&&row.processStart===original.processStart);assert(current,'Preexisting process lifetime changed');
  if(original.tabMetadataStatus==='observed'&&current.tabMetadataStatus==='observed'){assert.equal(current.sha256,original.sha256,'Preexisting readable tab content changed');compared.push(original.processId);}
  else unverified.push(original.processId);
 }
 return {allProcessLifetimesVerified:true,comparedTabInstances:compared,unverifiedTabInstances:unverified,allTabMetadataVerified:unverified.length===0};
}
async function waitForRoot(child,initial,entry){
 const deadline=Date.now()+20000;
 while(Date.now()<deadline){
  if(child.spawnError)throw child.spawnError;
  if(child.exitCode!==null||child.signalCode!==null)throw Error('Owned Chrome exited before discovery');
  const catalog=await query({action:'instances',browser}),instance=catalog.instances.find(row=>row.processId===child.pid);
  if(instance?.processStart){
   entry.instance=instance;
   try{const listed=await tools.listTabs({...selectors(instance),limit:200});if(listed.complete&&listed.tabs.some(tab=>tab.url===initial))return {instance,tab:listed.tabs.find(tab=>tab.url===initial)};}catch(error){if(!['BROWSER_TAB_STALE','BROWSER_COMMAND_FAILED','BROWSER_COMMAND_TIMEOUT'].includes(error.code))throw error;}
  }
  await sleep(200);
 }
 throw Error('Owned Chrome was not ready within the bounded discovery period');
}
let original;
try{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
 for(const relative of ['src/tools/browser.mjs','src/tools/mac-app-instances.mjs','src/tools/mac-browser-routing.mjs','src/tools/mac-exec.mjs','src/tools/mac.mjs','tests/fixtures/mac-browser-instance-acceptance.mjs'])report.source[relative]=createHash('sha256').update(await fs.readFile(path.join(root,relative))).digest('hex');
 original=await inventory();report.preexisting=preserved(original,original);
 for(const owner of single?['A']:['A','B']){
  const profile=path.join(directory,'profile-'+owner),initial=url(owner,'/initial');
  const child=spawn(chrome,['--no-first-run','--no-default-browser-check','--renderer-process-limit=2','--user-data-dir='+profile,'--new-window',initial],{stdio:'ignore'});
  child.unref();
  child.on('error',error=>{child.spawnError=error;});
  const entry={owner,child,profile,instance:null};owned.push(entry);
  const found=await waitForRoot(child,initial,entry);Object.assign(entry,found);
  // The browser exposes the committed URL before its HTTP request necessarily
  // reaches this server. Establish the independent initial-load observation
  // before recording the no-effect negative-control baseline.
  const initialDeadline=Date.now()+5000;while(!counts[owner+':/initial']&&Date.now()<initialDeadline)await sleep(50);
  assert.equal(counts[owner+':/initial'],1,'Owned initial page must reach the fixture once before the effect baseline');
 }
 const [a,b]=owned,all=await query({action:'instances',browser});
 assert(all.instances.some(row=>row.processId===a.instance.processId));if(b){assert(all.instances.some(row=>row.processId===b.instance.processId));assert.notEqual(a.instance.processId,b.instance.processId);}
 const beforeNegative={...counts};
 await assert.rejects(tools.navigate({...tabSelectors(a.instance,a.tab),expectedProcessStart:'1.000001',url:url('A','/must-not-run')}),{code:'APP_INSTANCE_CHANGED'});
 await assert.rejects(tools.navigate({...tabSelectors(a.instance,a.tab),tabId:'missing-owned-tab',url:url('A','/must-not-run')}),{code:'BROWSER_TAB_STALE'});
 assert.deepEqual(counts,beforeNegative);effects.push({negativeControls:'STALE_LIFETIME_AND_WRONG_NATIVE_TAB',noHTTPRequests:true});
 const navigated=await tools.navigate({...tabSelectors(a.instance,a.tab),url:url('A','/changed')});assert.equal(navigated.verified,true);effects.push({navigate:navigated});
 const openTarget={app:browser,expectedPid:a.instance.processId,expectedProcessStart:a.instance.processStart,windowId:a.tab.windowId};
 if(timeoutTest){
  try{await assert.rejects(tools.openUrl({...openTarget,url:url('A','/must-not-create')}),error=>{effects.push({ownedPausedRawReadFailure:code(error)});return error.code==='BROWSER_COMMAND_FAILED'&&error.details?.effectOutcome==='not_started'&&error.details?.nativeProbe?.operationStage==='process_address_read';});}
  finally{a.child.kill('SIGCONT');}
  assert.equal(timeoutInjectionCount,1);assert.deepEqual(counts,{'A:/initial':1,'A:/changed':1});effects.push({ownedTargetResumed:true,rawCreateNotSent:true,stopSignal:os.constants.signals.SIGSTOP});
 }else{
 const first=await tools.openUrl({...openTarget,url:url('A','/duplicate')});assert.equal(first.verified,true);effects.push({firstOpen:first});
 if(!single){
 const second=await tools.openUrl({...openTarget,url:url('A','/duplicate')});assert.equal(second.verified,true);assert.notEqual(first.tabId,second.tabId);effects.push({secondOpen:second});
 const switched=await tools.switchTab({...selectors(a.instance),windowId:first.windowId,tabId:first.tabId,expectedUrl:first.url});assert.equal(switched.verified,true);assert.equal(switched.activeTabId,first.tabId);effects.push({sameUrlExactIdSwitch:switched});
 const focused=await mac.focusApp({app:browser,expectedPid:a.instance.processId,expectedProcessStart:a.instance.processStart,windowId:first.windowId});assert.equal(focused.pid,a.instance.processId);assert.equal(focused.foregroundVerified,true);assert.equal(focused.windowOrderVerified,true);assert.equal(focused.windowFocusVerification,'SCRIPTING_WINDOW_ORDER_ONLY');effects.push({focus:focused});
 const unaffected=await tools.frontUrl(tabSelectors(b.instance,b.tab));assert.equal(unaffected.url,url('B','/initial'));effects.push({otherProfile:unaffected});
 assert.deepEqual(counts,{'A:/initial':1,'B:/initial':1,'A:/changed':1,'A:/duplicate':2});
 }else assert.deepEqual(counts,{'A:/initial':1,'A:/changed':1,'A:/duplicate':1});
 }
 const final=await inventory({serialFor:original.instances});report.preexistingAfter=preserved(final,original);report.preexistingPreservation=preservation(report.preexisting,report.preexistingAfter);
 assert(dispatches.every(request=>request.processId===a.instance.processId&&request.processStart===a.instance.processStart),'A mutation was dispatched outside the owned selected root');
 report.owned=owned.map(entry=>({owner:entry.owner,processId:entry.instance.processId,processStart:entry.instance.processStart}));
 report.effects=effects;report.httpRequests={...counts};report.passed=true;
}catch(error){report.failure=code(error);report.effects=effects;report.httpRequests={...counts};}
finally{
 // Verify each exact spawned lifetime immediately before ordinary child cleanup.
 // An exited/replaced/unidentified process is never signalled or guessed.
 for(const entry of owned){
  try{
   if(entry.child.exitCode!==null||entry.child.signalCode!==null){report.cleanup.push({owner:entry.owner,status:'ALREADY_EXITED'});continue;}
   const catalog=await query({action:'instances',browser}),current=catalog.instances.find(row=>row.processId===entry.child.pid);
   if(!entry.instance||!current||current.processStart!==entry.instance.processStart||current.executablePath!==chrome){report.cleanup.push({owner:entry.owner,status:'IDENTITY_UNAVAILABLE_RETAINED'});report.passed=false;continue;}
   entry.child.kill('SIGTERM');
   const deadline=Date.now()+5000;while(entry.child.exitCode===null&&entry.child.signalCode===null&&Date.now()<deadline)await sleep(100);
   report.cleanup.push({owner:entry.owner,status:entry.child.exitCode!==null||entry.child.signalCode!==null?'OWNED_PROCESS_EXITED':'EXIT_NOT_OBSERVED_RETAINED'});
   if(entry.child.exitCode===null&&entry.child.signalCode===null)report.passed=false;
  }catch(error){report.cleanup.push({owner:entry.owner,status:'CLEANUP_ERROR_RETAINED',...code(error)});report.passed=false;}
 }
 if(owned.every(entry=>entry.child.exitCode!==null||entry.child.signalCode!==null)){
  try{await fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
  catch(error){report.retainedOwnedDirectory=directory;report.directoryCleanup={status:'RETAINED',...code(error)};}
 }else report.retainedOwnedDirectory=directory;
 if(original){try{report.preexistingAfterCleanup=preserved(await inventory(),original);report.preexistingCleanupPreservation=preservation(report.preexisting,report.preexistingAfterCleanup);}catch(error){report.cleanupFailure=code(error);report.passed=false;}}
 report.dispatchedBrowserMutations=dispatches;
 await new Promise(resolve=>server.close(resolve));report.finishedAt=new Date().toISOString();console.log(JSON.stringify(report,null,2));
}
if(!report.passed)process.exitCode=1;
