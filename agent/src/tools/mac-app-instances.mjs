import {AgentError} from '../errors.mjs';

export const MAC_BROWSER_IDENTITIES=Object.freeze({Safari:'com.apple.Safari','Google Chrome':'com.google.Chrome',Chromium:'org.chromium.Chromium','Brave Browser':'com.brave.Browser','Microsoft Edge':'com.microsoft.edgemac'});

// Serialized into the signed system osascript host. No name-based Apple Event
// address is used: every event and readback stays on this process lifetime.
export function macInstanceQuery(q){
 try{
  ObjC.import('AppKit');
  var bundles={Safari:'com.apple.Safari','Google Chrome':'com.google.Chrome',Chromium:'org.chromium.Chromium','Brave Browser':'com.brave.Browser','Microsoft Edge':'com.microsoft.edgemac'};
  function string(v){var x=ObjC.unwrap(v);return typeof x==='string'?x:'';}
  function birth(pid){
   // launchDate can be absent for directly spawned browsers. Current XNU's
   // proc_bsdinfo fallback is qualified by size, PID and sane time fields.
   // A future incompatible ABI stays unavailable rather than inventing a token.
   try{
    ObjC.bindFunction('proc_pidinfo',['int',['int','int','unsigned long long','void *','int']]);
    var data=$.NSMutableData.dataWithLength(136);
    if(Number($.proc_pidinfo(pid,3,0,data.mutableBytes,136))!==136)return null;
    var encoded=string(data.base64EncodedStringWithOptions(0)),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',bytes=[],bits=0,value=0;
    for(var n=0;n<encoded.length;n++){var digit=alphabet.indexOf(encoded[n]);if(digit<0)continue;value=(value<<6)|digit;bits+=6;if(bits>=8){bits-=8;bytes.push((value>>>bits)&255);}}
    function uint(offset,length){var answer=0;for(var i=length-1;i>=0;i--)answer=answer*256+bytes[offset+i];return answer;}
    var observed=uint(12,4),seconds=uint(120,8),micros=uint(128,8);
    if(bytes.length!==136||observed!==pid||!Number.isSafeInteger(seconds)||seconds<=0||seconds>Date.now()/1000+60||!Number.isSafeInteger(micros)||micros>=1000000)return null;
    return {token:String(seconds)+'.'+('000000'+micros).slice(-6),basis:'PROC_PIDTBSDINFO_START_TIME'};
   }catch(_){return null;}
  }
  function record(app){
   var pid=Number(app.processIdentifier),date=app.launchDate,start=null;
   if(date){var seconds=Number(date.timeIntervalSince1970);if(Number.isFinite(seconds)&&seconds>0)start={token:seconds.toFixed(6),basis:'NSRUNNINGAPPLICATION_LAUNCH_DATE'};}
   if(!start)start=birth(pid);
   var executable=string(app.executableURL.path),bundle=string(app.bundleURL.path),name=string(app.localizedName),bundleId=string(app.bundleIdentifier);
   return {app:name,processId:pid,processStart:start?start.token:null,processIdentityBasis:start?start.basis:'UNAVAILABLE',bundleId:bundleId,bundlePath:bundle,executablePath:executable,active:Boolean(app.active),hidden:Boolean(app.hidden),terminated:Boolean(app.terminated)};
  }
  function validBrowser(row,name){return row.app===name&&row.bundleId===bundles[name]&&row.executablePath.indexOf(row.bundlePath+'/Contents/MacOS/')===0;}
  function same(a,b){return a.processId===b.processId&&a.processStart===b.processStart&&a.bundleId===b.bundleId&&a.bundlePath===b.bundlePath&&a.executablePath===b.executablePath&&!b.terminated;}
  var workspace=$.NSWorkspace.sharedWorkspace;
  if(q.action==='instances'){
   var applications=workspace.runningApplications,rows=[];
   for(var n=0;n<Number(applications.count);n++){
    var application=applications.objectAtIndex(n);
    if(Number(application.activationPolicy)!==0||application.terminated)continue;
    var row=record(application);
    if(q.browser?validBrowser(row,q.browser):row.app===q.app)rows.push(row);
   }
   rows.sort(function(a,b){return a.processId-b.processId;});
   return JSON.stringify({instances:rows,frontmostPid:Number(workspace.frontmostApplication.processIdentifier)});
  }
  var selected=$.NSRunningApplication.runningApplicationWithProcessIdentifier(q.processId);
  if(!selected)return JSON.stringify({error:'APP_INSTANCE_CHANGED',effectOutcome:'not_started'});
  var original=record(selected);
  if(original.terminated||original.processId!==q.processId||(q.browser?!validBrowser(original,q.browser):original.app!==q.app))return JSON.stringify({error:'APP_INSTANCE_CHANGED',effectOutcome:'not_started'});
  if(q.processStart&&original.processStart!==q.processStart)return JSON.stringify({error:'APP_INSTANCE_CHANGED',effectOutcome:'not_started'});
  function check(){var now=$.NSRunningApplication.runningApplicationWithProcessIdentifier(q.processId);if(!now||!selected.isEqual(now)||!same(original,record(now)))throw Error('APP_INSTANCE_CHANGED');}
  var started=false,operationStage=null;
  function scripting(){
   check();ObjC.import('ScriptingBridge');var target=$.SBApplication.applicationWithProcessIdentifier(q.processId);
   if(!target)throw Error('BROWSER_SCRIPTING_UNAVAILABLE');target.setTimeout(90);return target;
  }
   var lastErrorProbe=null,nativeError=null;
   function eventFailure(code,stage,domain){
    nativeError={code:code,stage:stage||'apple_event',domain:domain||'NSOSStatusErrorDomain'};try{nativeError.helperProcessId=Number($.NSProcessInfo.processInfo.processIdentifier);}catch(_){}
    throw Error(code===-1743?'BROWSER_AUTOMATION_PERMISSION_DENIED':code===-1744?'BROWSER_AUTOMATION_PERMISSION_REQUIRED':code===-1712?'BROWSER_COMMAND_TIMEOUT':code===-600||code===-609?'BROWSER_PROCESS_UNAVAILABLE':code===-1728?'BROWSER_TAB_STALE':'BROWSER_APPLE_EVENT_FAILED');
   }
  function scriptingError(value,stage){
   if(!value)return;var error=value.lastError,unwrapped=ObjC.unwrap(error),nil=unwrapped===null||typeof unwrapped==='undefined',code=nil?null:Number(error.code),finite=code!==null&&Number.isFinite(code);
   lastErrorProbe={stage:stage||'lastError',nativeType:typeof error,unwrappedType:typeof unwrapped,nativeNullish:error===null||typeof error==='undefined',unwrappedNullish:nil,finiteCode:finite,codeZero:finite&&code===0,errorCode:finite&&Number.isSafeInteger(code)?code:null};
   if(nil)return;if(!finite)throw Error('BROWSER_RESPONSE_INVALID');if(code!==0)eventFailure(code,stage,string(error.domain));
  }
   function collectionCount(value){if(!value)throw Error('BROWSER_RESPONSE_INVALID');var n=Number(value.count);scriptingError(target,'collection:count');if(!Number.isInteger(n)||n<0)throw Error('BROWSER_RESPONSE_INVALID');return n;}
   function array(value){collectionCount(value);return value;}
  function get(value,key){var result=value.valueForKey(key);scriptingError(value,'get:'+key);return result;}
  function identifier(value){var native=get(value,'id'),scalar=ObjC.unwrap(native);if((typeof scalar!=='number'&&typeof scalar!=='string')||String(scalar)==='')throw Error('BROWSER_RESPONSE_INVALID');return {native:native,text:String(scalar)};}
  // An indexed SBObject is a live specifier. Preserve the native ID value and
  // rebind through SBElementArray so a reorder cannot retarget its mutation.
  function byId(values,id){var value=values.objectWithID(id.native);if(identifier(value).text!==id.text)throw Error('BROWSER_TAB_STALE');return value;}
  function indexOfId(values,id){var found=0;for(var i=0;i<collectionCount(values);i++)if(identifier(values.objectAtIndex(i)).text===id.text){if(found)throw Error('BROWSER_TAB_STALE');found=i+1;}if(!found)throw Error('BROWSER_TAB_STALE');return found;}
  var target=null,windows=null;
  if(q.action!=='focus'||q.windowId){target=scripting();windows=array(get(target,'windows'));}
  if(q.action==='list'){
   var tabs=[],identity=[],total=0,truncated=false;
   if(collectionCount(windows)>500)throw Error('BROWSER_RESPONSE_TOO_LARGE');
   for(var wi=0;wi<collectionCount(windows);wi++){
    check();var windowIdentity=identifier(windows.objectAtIndex(wi)),w=byId(windows,windowIdentity),windowId=windowIdentity.text,items=array(get(w,'tabs')),count=collectionCount(items);
    total+=count;
    for(var ti=0;ti<count;ti++){
     if(tabs.length>=2000){truncated=true;break;}
     var tab=items.objectAtIndex(ti),tabIdentity=q.browser==='Safari'?null:identifier(tab),tabId=tabIdentity?tabIdentity.text:null;if(tabIdentity)tab=byId(items,tabIdentity);
     identity.push([windowId,tabId===null?ti+1:tabId]);
     tabs.push({windowIndex:wi+1,tabIndex:ti+1,windowId:windowId,tabId:tabId,title:string(get(tab,q.browser==='Safari'?'name':'title')),url:string(get(tab,'URL'))});
    }
   }
    scriptingError(target,'list:complete');check();return JSON.stringify({instance:original,tabs:tabs,total:total,identity:identity,complete:!truncated,...(q.probe===true?{nativeProbe:{lastError:lastErrorProbe}}:{})});
  }
  var window=null,windowIdentity=null,windowIndex=0,tab=null,tabIdentity=null,tabIndex=0;
  if(windows){
   for(var wi=0;wi<collectionCount(windows);wi++){var w=windows.objectAtIndex(wi),id=identifier(w);if(q.windowId?id.text===String(q.windowId):wi===(q.windowIndex||1)-1){windowIdentity=id;windowIndex=wi+1;break;}}
   if(!windowIdentity)throw Error('BROWSER_TAB_STALE');window=byId(windows,windowIdentity);
  }
  if(q.action==='focus'){
   if(!original.processStart)throw Error('APP_PROCESS_IDENTITY_UNAVAILABLE');
   check();if(window){window=byId(array(get(target,'windows')),windowIdentity);check();started=true;window.setValueForKey(1,'index');scriptingError(window);}
   check();started=true;selected.activateWithOptions(2);
   for(var i=0;i<60;i++){if(Number(workspace.frontmostApplication.processIdentifier)===q.processId)break;$.NSThread.sleepForTimeInterval(0.05);}
   check();var focused=Number(workspace.frontmostApplication.processIdentifier)===q.processId,windowOrdered=null;
   if(window){var currentWindows=array(get(target,'windows'));windowOrdered=collectionCount(currentWindows)>0&&identifier(currentWindows.objectAtIndex(0)).text===windowIdentity.text;}
   return JSON.stringify({instance:original,focused:focused,foregroundVerified:focused,windowId:windowIdentity?windowIdentity.text:null,windowOrderVerified:windowOrdered,windowFocusVerification:window?'SCRIPTING_WINDOW_ORDER_ONLY':'NOT_REQUESTED',effectOutcome:focused?'observed':'unknown'});
  }
  var items=array(get(window,'tabs'));
  if(q.action==='open'){
   if(!original.processStart)throw Error('APP_PROCESS_IDENTITY_UNAVAILABLE');
   if(typeof q.url!=='string'||!q.url||q.browser==='Safari')throw Error('BROWSER_OPERATION_INVALID');
   var priorIds=Object.create(null);for(var ti=0;ti<collectionCount(items);ti++){var priorId=identifier(items.objectAtIndex(ti)).text;if(priorIds[priorId])throw Error('BROWSER_RESPONSE_INVALID');priorIds[priorId]=true;}
   // Foundation's explicit process descriptor avoids both JXA Application(pid)
   // misaddressing observed with concurrent Chrome roots and SBObject's unsafe
   // constructor proxy. Only this fixed create-tab event is exposed.
   function four(code){return ((code.charCodeAt(0)*0x1000000)+(code.charCodeAt(1)<<16)+(code.charCodeAt(2)<<8)+code.charCodeAt(3))>>>0;}
   var Descriptor=$.NSAppleEventDescriptor;
   function nonnil(value){return value&&ObjC.unwrap(value)!==null&&typeof ObjC.unwrap(value)!=='undefined';}
   function recordDescriptor(type,entries){var value=Descriptor.recordDescriptor;for(var i=0;i<entries.length;i++)value.setDescriptorForKeyword(entries[i][1],four(entries[i][0]));var result=value.coerceToDescriptorType(four(type));if(!nonnil(result))throw Error('BROWSER_RESPONSE_INVALID');return result;}
   function typeDescriptor(code){return Descriptor.descriptorWithTypeCode(four(code));}
   function enumDescriptor(code){return Descriptor.descriptorWithEnumCode(four(code));}
   function objectDescriptor(want,container,form,key){return recordDescriptor('obj ',[['want',typeDescriptor(want)],['from',container],['form',enumDescriptor(form)],['seld',key]]);}
   function kind(value,type){return nonnil(value)&&Number(value.descriptorType)===four(type);}
   function member(value,key){var result=value.descriptorForKeyword(four(key));if(!nonnil(result))throw Error('BROWSER_RESPONSE_INVALID');return result;}
   function textDescriptor(value){if(!kind(value,'utxt')&&!kind(value,'TEXT')&&!kind(value,'utf8'))throw Error('BROWSER_RESPONSE_INVALID');var result=string(value.stringValue);if(!result)throw Error('BROWSER_RESPONSE_INVALID');return result;}
   function isObject(value,want){return kind(value,'obj ')&&kind(member(value,'want'),'type')&&Number(member(value,'want').typeCodeValue)===four(want)&&kind(member(value,'form'),'enum')&&Number(member(value,'form').enumCodeValue)===four('ID  ');}
   var address=Descriptor.descriptorWithProcessIdentifier(q.processId);
   if(!kind(address,'kpid'))throw Error('BROWSER_RESPONSE_INVALID');
   var rootDescriptor=Descriptor.nullDescriptor,windowDescriptor=objectDescriptor('cwin',rootDescriptor,'ID  ',Descriptor.descriptorWithString(windowIdentity.text));
   function sendFixed(eventId,parameters,mutating){
    var event=Descriptor.appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(four('core'),four(eventId),address,-1,0);
    for(var i=0;i<parameters.length;i++)event.setParamDescriptorForKeyword(parameters[i][1],four(parameters[i][0]));
    check();if(mutating)started=true;
    // A failed native send returns nil. Do not dereference JXA's NSError out
    // wrapper: actual timeout qualification crashed in JSOCRef's object getter.
    // The documented boxed-nil placeholder is deliberately never inspected.
    var reply=event.sendEventWithOptionsTimeoutError($.NSAppleEventSendWaitForReply|$.NSAppleEventSendNeverInteract,1.5,$());
    if(!nonnil(reply))throw Error('BROWSER_COMMAND_FAILED');
    var replyError=reply.paramDescriptorForKeyword(four('errn'));
     if(nonnil(replyError)){if(!kind(replyError,'long'))throw Error('BROWSER_RESPONSE_INVALID');if(Number(replyError.int32Value)!==0)eventFailure(Number(replyError.int32Value),operationStage);}
    check();var result=reply.paramDescriptorForKeyword(four('----'));if(!nonnil(result))throw Error('BROWSER_RESPONSE_INVALID');return result;
   }
   // An exact-window read validates the process address before any create. A
   // mismatching/failed read cannot fall back to another application address.
   operationStage='process_address_read';
   var windowIdProperty=objectDescriptor('prop',windowDescriptor,'prop',typeDescriptor('ID  '));
   if(textDescriptor(sendFixed('getd',[['----',windowIdProperty]],false))!==windowIdentity.text)throw Error('BROWSER_TAB_STALE');
   operationStage='create_parameters';
   var properties=recordDescriptor('reco',[['URL ',Descriptor.descriptorWithString(q.url)]]);
   var insertion=recordDescriptor('insl',[['kobj',windowDescriptor],['kpos',enumDescriptor('end ')]]);
   window=byId(array(get(target,'windows')),windowIdentity);check();
   operationStage='create_send';
   var acknowledgement=sendFixed('crel',[['kocl',typeDescriptor('CrTb')],['prdt',properties],['insh',insertion]],true);
   operationStage='create_acknowledgement';
   if(!isObject(acknowledgement,'CrTb'))throw Error('BROWSER_RESPONSE_INVALID');
   var acknowledgedId=textDescriptor(member(acknowledgement,'seld')),container=member(acknowledgement,'from');
   if(!isObject(container,'cwin')||textDescriptor(member(container,'seld'))!==windowIdentity.text||!kind(member(container,'from'),'null'))throw Error('BROWSER_RESPONSE_INVALID');
   if(priorIds[acknowledgedId])throw Error('BROWSER_TAB_STALE');
   operationStage='readback';check();
   window=byId(array(get(target,'windows')),windowIdentity);items=array(get(window,'tabs'));
   for(var ti=0;ti<collectionCount(items);ti++){var candidate=identifier(items.objectAtIndex(ti));if(candidate.text===acknowledgedId){if(tabIdentity)throw Error('BROWSER_TAB_STALE');tabIdentity=candidate;}}
   if(!tabIdentity)throw Error('BROWSER_TAB_STALE');tab=byId(items,tabIdentity);tabIndex=indexOfId(items,tabIdentity);
  }
  else if(q.tabId){for(var ti=0;ti<collectionCount(items);ti++){var item=items.objectAtIndex(ti),id=identifier(item);if(id.text===String(q.tabId)){tabIdentity=id;tabIndex=ti+1;break;}}if(tabIdentity)tab=byId(items,tabIdentity);}
  else if(q.tabIndex){tabIndex=q.tabIndex;if(tabIndex>=1&&tabIndex<=collectionCount(items))tab=items.objectAtIndex(tabIndex-1);}
  else if(q.browser==='Safari'){tab=get(window,'currentTab');tabIndex=Number(ObjC.unwrap(get(tab,'index')))||1;}
  else{tabIndex=Number(ObjC.unwrap(get(window,'activeTabIndex')));if(tabIndex>=1&&tabIndex<=collectionCount(items))tab=items.objectAtIndex(tabIndex-1);}
  if(!tab)throw Error('BROWSER_TAB_STALE');
  if(q.browser!=='Safari'){if(!tabIdentity)tabIdentity=identifier(tab);tab=byId(items,tabIdentity);}
  var before=string(get(tab,'URL'));
  if(q.expectedUrl&&q.expectedUrl!==before)throw Error('BROWSER_TAB_STALE');
  if(q.action==='navigate'||q.action==='switch'){
   if(!original.processStart)throw Error('APP_PROCESS_IDENTITY_UNAVAILABLE');
   window=byId(array(get(target,'windows')),windowIdentity);items=array(get(window,'tabs'));
   if(tabIdentity){tab=byId(items,tabIdentity);tabIndex=indexOfId(items,tabIdentity);if(identifier(items.objectAtIndex(tabIndex-1)).text!==tabIdentity.text)throw Error('BROWSER_TAB_STALE');}
   else{tab=items.objectAtIndex(tabIndex-1);}
   if(string(get(tab,'URL'))!==before)throw Error('BROWSER_TAB_STALE');check();scriptingError(target);started=true;
   if(q.action==='navigate')tab.setValueForKey(q.url,'URL');
   else if(q.browser==='Safari')window.setValueForKey(tab,'currentTab');else window.setValueForKey(tabIndex,'activeTabIndex');
   scriptingError(tab);scriptingError(window);scriptingError(target);
  }else if(q.action!=='read'&&q.action!=='open')throw Error('BROWSER_OPERATION_INVALID');
  check();windows=array(get(target,'windows'));window=byId(windows,windowIdentity);windowIndex=indexOfId(windows,windowIdentity);items=array(get(window,'tabs'));
  if(tabIdentity){tab=byId(items,tabIdentity);tabIndex=indexOfId(items,tabIdentity);}
  var active=q.browser==='Safari'?get(window,'currentTab'):items.objectAtIndex(Number(ObjC.unwrap(get(window,'activeTabIndex')))-1),activeIdentity=q.browser==='Safari'?null:identifier(active);
  if(activeIdentity)active=byId(items,activeIdentity);
  var result={instance:original,windowId:windowIdentity.text,windowIndex:windowIndex,tabId:tabIdentity?tabIdentity.text:null,tabIndex:tabIndex,url:string(get(tab,'URL')),title:string(get(tab,q.browser==='Safari'?'name':'title')),activeUrl:string(get(active,'URL')),activeTabId:activeIdentity?activeIdentity.text:null,effectOutcome:started?'observed':'not_started'};
  if(q.action==='navigate'&&result.url!==q.url)result.effectOutcome='unknown';
  if(q.action==='switch'&&(tabIdentity?result.activeTabId!==tabIdentity.text:result.activeUrl!==result.url))result.effectOutcome='unknown';
  if(q.action==='open'){result.opened=true;result.created=true;}
  check();return JSON.stringify(result);
 }catch(error){var code=String(error&&error.message||''),failure={error:/^(APP_INSTANCE_CHANGED|APP_PROCESS_IDENTITY_UNAVAILABLE|BROWSER_TAB_STALE|BROWSER_OPERATION_INVALID|BROWSER_RESPONSE_INVALID|BROWSER_RESPONSE_TOO_LARGE|BROWSER_SCRIPTING_UNAVAILABLE|BROWSER_AUTOMATION_PERMISSION_DENIED|BROWSER_AUTOMATION_PERMISSION_REQUIRED|BROWSER_COMMAND_TIMEOUT|BROWSER_PROCESS_UNAVAILABLE|BROWSER_APPLE_EVENT_FAILED)$/.test(code)?code:'BROWSER_COMMAND_FAILED',effectOutcome:typeof started!=='undefined'&&started?'unknown':'not_started'};if(nativeError)failure.nativeError=nativeError;if(q.probe===true)failure.nativeProbe={name:String(error&&error.name||'Error').slice(0,40),message:code.replace(/\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>]+/g,'[URL]').slice(0,160),operationStage:operationStage,lastError:lastErrorProbe};return JSON.stringify(failure);}
}

export function createMacInstanceBridge(commandRunner){
 return async(query,{timeoutMs=3500}={})=>{
  let output;const mutation=['navigate','switch','focus','open'].includes(query.action);
  try{output=(await commandRunner('/usr/bin/osascript',['-l','JavaScript','-e','('+macInstanceQuery.toString()+')('+JSON.stringify(query)+')'],{timeoutMs})).stdout;}
  catch(error){
   const safeCode=value=>Number.isSafeInteger(value)?value:typeof value==='string'&&/^[A-Z0-9_+-]{1,80}$/.test(value)?value:null;
   const nativeProbe=query.probe===true?{operationStage:'transport',name:String(error?.name??'Error').slice(0,40),message:String(error?.message??'').replace(/\b[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s"'<>]+/g,'[URL]').slice(0,160),code:safeCode(error?.code),details:{code:safeCode(error?.details?.code),signal:safeCode(error?.details?.signal)}}:null;
    const code=['BROWSER_COMMAND_TIMEOUT','MAC_COMMAND_TIMEOUT'].includes(error.code)?'BROWSER_COMMAND_TIMEOUT':['BROWSER_RESPONSE_TOO_LARGE','MAC_COMMAND_OUTPUT_LIMIT'].includes(error.code)?'BROWSER_RESPONSE_TOO_LARGE':error.code==='MAC_COMMAND_LAUNCH_FAILED'?'BROWSER_HELPER_UNAVAILABLE':'BROWSER_COMMAND_FAILED';
    throw new AgentError('The selected application instance could not be queried.',code,{effectOutcome:mutation?'unknown':'not_started',processId:query.processId??null,transportFailure:{helper:'/usr/bin/osascript',code:safeCode(error.code),exitCode:safeCode(error.details?.code),signal:safeCode(error.details?.signal)},...(nativeProbe?{nativeProbe}:{})});
  }
  let result;try{result=JSON.parse(output);}catch{throw new AgentError('Application instance query returned invalid data.','BROWSER_RESPONSE_INVALID',{effectOutcome:mutation?'unknown':'not_started',processId:query.processId??null});}
   if(result?.error)throw new AgentError('The selected application instance could not be verified.',result.error,{effectOutcome:result.effectOutcome??'unknown',processId:query.processId??null,...(result.nativeError?{nativeError:result.nativeError}:{}),...(query.probe===true&&result.nativeProbe?{nativeProbe:result.nativeProbe}:{})});
  return result;
 };
}
