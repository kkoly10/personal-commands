import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {macInstanceQuery,createMacInstanceBridge} from '../src/tools/mac-app-instances.mjs';

// Executes the actual serialized JXA function against live-specifier and Apple
// Event descriptor doubles. This cannot qualify macOS bridge interoperability.
function harness(options={}){
 const effects=[],forbiddenCalls=[],nativeIds=new Map(),errorPlaceholders=new WeakSet(),native=id=>{const text=String(id);if(!nativeIds.has(text))nativeIds.set(text,{nativeId:text});return nativeIds.get(text);};
 const state={start:1700000000,frontmost:42,sends:[],coercions:[],windows:options.windows??[{id:101,tabs:[{id:11,url:'https://example.test/same',title:'First'},{id:12,url:'https://example.test/same',title:'Second'}],active:1}]};
 let target;
 function element(resolve,kind,indexed=false){
  return {get lastError(){return target.lastError;},valueForKey(key){
   const value=resolve();if(!value)throw Error('BROWSER_TAB_STALE');
   if(key==='id'){const answer=native(value.id);if(indexed)options.onIndexedId?.(kind,value,state);return answer;}
   if(key==='tabs')return collection(()=>resolve().tabs,'tab',resolve);
   if(key==='activeTabIndex')return value.active;
   if(key==='URL')return value.url;
   if(key==='title'||key==='name')return value.title;
   if(key==='currentTab')return element(()=>value.tabs[value.active-1],'tab',true);
   throw Error('unexpected key '+key);
  },setValueForKey(value,key){
   const item=resolve();effects.push({kind,id:item.id,key,value});
   if(options.failMutation){target.lastError={code:options.nativeErrorCode??-1743,domain:'NSOSStatusErrorDomain'};return;}
   if(key==='URL')item.url=value;
   else if(key==='activeTabIndex'){if(!options.ignoreSwitch)item.active=value;}
   else if(key==='index'){state.windows.splice(state.windows.indexOf(item),1);state.windows.unshift(item);}
   else throw Error('unexpected mutation '+key);
   options.afterMutation?.(state);
  }};
 }
 function collection(resolve,kind){
   return {get count(){if(options.onCount){const injected=options.onCount(kind,state);if(injected){target.lastError={code:injected,domain:'NSOSStatusErrorDomain'};return 0;}}return resolve().length;},get lastError(){throw Error('SBElementArray has no lastError selector');},objectAtIndex(index){return element(()=>resolve()[index],kind,true);},objectWithID(id){
   assert.equal(typeof id,'object','native ID objects must be preserved');
   assert.equal(native(id.nativeId),id);
   if(options.wrongWindowBinding&&kind==='window')return element(()=>({...resolve()[0],id:102}),kind);
   return element(()=>resolve().find(item=>String(item.id)===id.nativeId),kind);
  },addObject(){forbiddenCalls.push('SBElementArray.addObject');throw Error('ScriptingBridge construction is forbidden after its native crash');}};
 }
 target={lastError:options.nativeNilLastError?{nativeNil:true}:options.malformedLastError?{code:'not-a-code'}:options.preexistingError?{code:options.nativeErrorCode??-1743,domain:'NSOSStatusErrorDomain'}:null,setTimeout(value){assert.equal(value,90);},valueForKey(key){if(key==='windows')return collection(()=>state.windows,'window');throw Error('unexpected target key');},classForScriptingClass(){throw Error('Dynamic ScriptingBridge class construction is forbidden');}};
 function Application(){forbiddenCalls.push('Application');throw Error('JXA Application routing is forbidden after its native misrouting counterexample');}
 // A typed descriptor algebra models the protocol independently of the builder.
 // Scalar accessors deliberately allow coercion, as Foundation does, so tests
 // detect an unsafe accessor call before a descriptor-type check.
 const nil=()=>({nativeNil:true,isNil(){return true;}});
 // This opaque marker represents the documented boxed-nil argument, not a
 // claim about a C NULL pointer. Never inspect an NSError bridge wrapper: the
 // actual Ref[0] access crashed the native host after an unresponsive send.
 function errorPlaceholder(){
  const fail=()=>{forbiddenCalls.push('NSError wrapper inspection');throw Error('NSError bridge wrappers must not be read');};
  const value=new Proxy(Object.create(null),{get:fail,set:fail});errorPlaceholders.add(value);state.errorArguments=(state.errorArguments??0)+1;return value;
 }
 const code=value=>{assert.equal(typeof value,'string');assert.equal(value.length,4);return Buffer.from(value,'ascii').readUInt32BE();};
 const label=value=>{const bytes=Buffer.alloc(4);bytes.writeUInt32BE(value);return bytes.toString('ascii');};
 function descriptor(type,value,members=new Map()){
  return {type,value,members,get descriptorType(){return code(this.type);},get stringValue(){state.coercions.push({accessor:'stringValue',type:this.type});return {boxed:String(this.value)};},get typeCodeValue(){state.coercions.push({accessor:'typeCodeValue',type:this.type});return typeof this.value==='string'?code(this.value):this.value;},get enumCodeValue(){state.coercions.push({accessor:'enumCodeValue',type:this.type});return typeof this.value==='string'?code(this.value):this.value;},get int32Value(){state.coercions.push({accessor:'int32Value',type:this.type});return Number(this.value);},setDescriptorForKeyword(item,key){assert.equal(this.type,'reco');assert.ok(item?.type);this.members.set(label(key),item);},coerceToDescriptorType(typeCode){return descriptor(label(typeCode),this.value,new Map(this.members));},descriptorForKeyword(key){return this.members.get(label(key))??nil();},paramDescriptorForKeyword(key){return this.members.get(label(key))??nil();}};
 }
 const text=(value,type='utxt')=>descriptor(type,String(value));
 const object=(want,from,id,form='ID  ')=>descriptor('obj ',undefined,new Map([['want',descriptor('type',want)],['from',from],['form',descriptor('enum',form)],['seld',text(id)]]));
 function objectId(value,want){
  assert.equal(value.type,'obj ');assert.deepEqual(value.members.get('want')?.type,'type');assert.equal(value.members.get('want').value,want);
  assert.equal(value.members.get('form')?.type,'enum');assert.equal(value.members.get('form').value,'ID  ');
  assert.equal(value.members.get('seld')?.type,'utxt','native identifiers are text, not index or number');return value.members.get('seld').value;
 }
 function reply(result,eventId){
  const members=new Map();if(!options.missingAcknowledgement||eventId!=='crel')members.set('----',result);
  const errorCode=eventId==='getd'?options.readErrorCode:options.createErrorCode;
  const errorType=eventId==='getd'?options.readErrorType:options.createErrorType;
  if(errorCode!==undefined||errorType)members.set('errn',descriptor(errorType??'long',errorCode??0));
  return descriptor('aevt',undefined,members);
 }
 const Descriptor={
  get recordDescriptor(){return descriptor('reco');},get nullDescriptor(){return descriptor('null');},
  descriptorWithTypeCode(value){return descriptor('type',label(value));},descriptorWithEnumCode(value){return descriptor('enum',label(value));},descriptorWithString(value){assert.equal(typeof value,'string');return text(value);},
  descriptorWithProcessIdentifier(pid){assert.equal(pid,42);state.addresses=(state.addresses??0)+1;return descriptor(options.addressType??'kpid',pid);},
  appleEventWithEventClassEventIDTargetDescriptorReturnIDTransactionID(eventClass,eventCode,address,returnId,transactionId){
   assert.equal(label(eventClass),'core');assert.ok(['getd','crel'].includes(label(eventCode)));assert.equal(address.type,'kpid');assert.equal(address.value,42);assert.equal(returnId,-1);assert.equal(transactionId,0);
   const eventId=label(eventCode),params=new Map();
   return {setParamDescriptorForKeyword(value,key){assert.ok(value?.type);assert.equal(params.has(label(key)),false);params.set(label(key),value);},sendEventWithOptionsTimeoutError(flags,timeout,errorArgument){
    assert.equal(flags,3|16,'wait for reply and never interact, without layer switching');assert.equal(timeout,1.5,'Foundation timeout is seconds');assert.equal(errorPlaceholders.has(errorArgument),true,'send uses the boxed-nil placeholder without an explicit Ref');
    state.sends.push({eventId,pid:address.value});
    if(eventId==='getd'){
     assert.deepEqual([...params.keys()],['----']);const property=params.get('----');assert.equal(property.type,'obj ');assert.equal(property.members.get('want').value,'prop');assert.equal(property.members.get('form').value,'prop');assert.equal(property.members.get('seld').type,'type');assert.equal(property.members.get('seld').value,'ID  ');
     const windowDescriptor=property.members.get('from'),id=objectId(windowDescriptor,'cwin');assert.equal(windowDescriptor.members.get('from').type,'null');const selected=state.windows.find(window=>String(window.id)===id);assert.ok(selected,'property read must address an existing exact window');
     if(options.failAddressRead)throw Error('synthetic exact PID read failure');
     const result=options.numericReadResult?descriptor('long',selected.id):text(options.readWindowId??selected.id);options.afterAddressRead?.(state);
     return options.nilReadReply?nil():reply(result,eventId);
    }
    assert.deepEqual([...params.keys()].sort(),['insh','kocl','prdt']);assert.equal(params.get('kocl').type,'type');assert.equal(params.get('kocl').value,'CrTb');
    const properties=params.get('prdt');assert.equal(properties.type,'reco');assert.deepEqual([...properties.members.keys()],['URL ']);assert.equal(properties.members.get('URL ').type,'utxt');
    const insertion=params.get('insh');assert.equal(insertion.type,'insl');assert.deepEqual([...insertion.members.keys()].sort(),['kobj','kpos']);assert.equal(insertion.members.get('kpos').type,'enum');assert.equal(insertion.members.get('kpos').value,'end ');
    const windowDescriptor=insertion.members.get('kobj'),id=objectId(windowDescriptor,'cwin');assert.equal(windowDescriptor.members.get('from').type,'null');const selected=state.windows.find(window=>String(window.id)===id);assert.ok(selected,'creation must address the exact selected window');
    effects.push({kind:'create',windowId:selected.id});
    if(options.failCreate)throw Error(typeof options.failCreate==='string'?options.failCreate:'synthetic create send failure');
    const created={id:options.createdId??99,url:properties.members.get('URL ').value,title:'Created'};selected.tabs.push(created);options.afterInsert?.(state,{inserted:created});
    if(options.failAfterInsert)throw Error('synthetic lost acknowledgement');
    let container=object('cwin',descriptor(options.ackRootType??'null'),options.ackContainerId??id);
    let acknowledgement=object(options.ackClass??'CrTb',container,options.acknowledgedId??created.id,options.ackForm??'ID  ');
    if(options.numericAcknowledgement)acknowledgement.members.set('seld',descriptor('long',created.id));
    if(options.ackTextType)acknowledgement.members.set('seld',text(created.id,options.ackTextType));
    if(options.ackWantType)acknowledgement.members.set('want',descriptor(options.ackWantType,'CrTb'));
    if(options.ackFormType)acknowledgement.members.set('form',descriptor(options.ackFormType,'ID  '));
    if(options.missingAckMember)acknowledgement.members.delete(options.missingAckMember);
    if(options.ackType)acknowledgement.type=options.ackType;
    return options.nilCreateReply?nil():reply(acknowledgement,eventId);
   }};
  }
 };
 const app={processIdentifier:options.actualProcessId??42,get launchDate(){return {timeIntervalSince1970:state.start};},executableURL:{path:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'},bundleURL:{path:'/Applications/Google Chrome.app'},localizedName:'Google Chrome',bundleIdentifier:'com.google.Chrome',active:true,hidden:false,terminated:false,isEqual(other){return other===this;},activateWithOptions(){effects.push({kind:'activate',pid:42});state.frontmost=42;}};
 const workspace={get frontmostApplication(){return {processIdentifier:state.frontmost};},runningApplications:{count:1,objectAtIndex(){return app;}}};
 const $=Object.assign(function(value){return value===undefined?errorPlaceholder():{boxed:value};},{NSAppleEventDescriptor:Descriptor,NSAppleEventSendWaitForReply:3,NSAppleEventSendNeverInteract:16,SBObject:{get alloc(){forbiddenCalls.push('SBObject.alloc');throw Error('Concrete SBObject construction is forbidden after its native crash');}},NSWorkspace:{sharedWorkspace:workspace},NSRunningApplication:{runningApplicationWithProcessIdentifier(pid){assert.equal(pid,42);return app;}},SBApplication:{applicationWithProcessIdentifier(pid){assert.equal(pid,42);return target;}},NSThread:{sleepForTimeInterval(){}}});
 const context={ObjC:{import(){},unwrap(value){return value?.nativeNil?undefined:value?.nativeId??value?.boxed??value;}},$,Application,Ref(){forbiddenCalls.push('Ref');throw Error('Explicit NSError Ref construction is forbidden after its native timeout crash');}};
 const run=query=>JSON.parse(vm.runInNewContext('('+macInstanceQuery.toString()+')(q)',{...context,q:{browser:'Google Chrome',processId:42,processStart:'1700000000.000000',windowId:'101',...query}}));
 return {run,state,effects,forbiddenCalls};
}

test('navigation binds a tab by its native ID after an indexed specifier changes',()=>{
 let moved=false;
 const h=harness({onIndexedId(kind,item,state){if(kind==='tab'&&item.id===12&&!moved){moved=true;state.windows[0].tabs.reverse();}}});
 const result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,undefined);
 assert.equal(result.tabId,'12');
 assert.equal(h.state.windows[0].tabs.find(tab=>tab.id===12).url,'https://example.test/selected');
 assert.equal(h.state.windows[0].tabs.find(tab=>tab.id===11).url,'https://example.test/same');
 assert.equal(h.effects.length,1);
});

test('navigation binds the selected window by ID when window order changes',()=>{
 let moved=false;
 const h=harness({windows:[{id:101,tabs:[{id:11,url:'https://example.test/same',title:'Selected'}],active:1},{id:102,tabs:[{id:21,url:'https://example.test/same',title:'Other'}],active:1}],onIndexedId(kind,item,state){if(kind==='window'&&item.id===101&&!moved){moved=true;state.windows.reverse();}}});
 const result=h.run({action:'navigate',tabId:'11',url:'https://example.test/selected'});
 assert.equal(result.error,undefined);
 assert.equal(h.state.windows.find(window=>window.id===101).tabs[0].url,'https://example.test/selected');
 assert.equal(h.state.windows.find(window=>window.id===102).tabs[0].url,'https://example.test/same');
});

test('switch readback distinguishes two tabs with the same URL',()=>{
 const h=harness({ignoreSwitch:true}),result=h.run({action:'switch',tabId:'12'});
 assert.equal(result.activeTabId,'11');
 assert.equal(result.tabId,'12');
 assert.equal(result.effectOutcome,'unknown');
});

test('a failed mutation reported by ScriptingBridge lastError stays unknown',()=>{
 const h=harness({failMutation:true}),result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,'BROWSER_AUTOMATION_PERMISSION_DENIED');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.effects.length,1);
});

test('expired process lifetime fails before any mutation',()=>{
 const h=harness(),result=h.run({action:'navigate',processStart:'1699999999.000000',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.effects.length,0);
});

test('process lifetime is rechecked after target resolution and before mutation',()=>{
 let changed=false;
 const h=harness({onIndexedId(kind,_item,state){if(kind==='tab'&&!changed){changed=true;state.start++;}}}),result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.effects.length,0);
});

test('process lifetime changes after mutation retain an unknown effect',()=>{
 const h=harness({afterMutation(state){state.start++;}}),result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.effects.length,1);
});

test('ScriptingBridge preflight errors fail before a mutation starts',()=>{
 const h=harness({preexistingError:true}),result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,'BROWSER_AUTOMATION_PERMISSION_DENIED');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.effects.length,0);
});

test('a truthy Objective-C nil lastError proxy is not an NSError failure',()=>{
 const h=harness({nativeNilLastError:true}),listed=h.run({action:'list',probe:true});
 assert.equal(listed.error,undefined);
 assert.equal(listed.nativeProbe.lastError.nativeType,'object');
 assert.equal(listed.nativeProbe.lastError.unwrappedNullish,true);
 assert.equal(listed.nativeProbe.lastError.finiteCode,false);
 const result=h.run({action:'navigate',tabId:'12',url:'https://example.test/selected'});
 assert.equal(result.error,undefined);
 assert.equal(result.effectOutcome,'observed');
 assert.equal(h.effects.length,1);
});

test('real NSError codes remain failures and nonnil malformed errors fail closed',()=>{
 const denied=harness({preexistingError:true}).run({action:'read',tabId:'12',probe:true});
 assert.equal(denied.error,'BROWSER_AUTOMATION_PERMISSION_DENIED');
 assert.equal(denied.nativeProbe.lastError.unwrappedNullish,false);
 assert.equal(denied.nativeProbe.lastError.finiteCode,true);
 assert.equal(denied.nativeProbe.lastError.errorCode,-1743);
 const malformed=harness({malformedLastError:true}).run({action:'read',tabId:'12',probe:true});
 assert.equal(malformed.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(malformed.nativeProbe.lastError.unwrappedNullish,false);
 assert.equal(malformed.nativeProbe.lastError.finiteCode,false);
 assert.equal(malformed.nativeProbe.lastError.errorCode,null);
});

test('read-only listing binds ID-qualified metadata when an index moves',()=>{
 let moved=false;
 const h=harness({onIndexedId(kind,item,state){if(kind==='tab'&&item.id===11&&!moved){moved=true;state.windows[0].tabs.reverse();}}}),result=h.run({action:'list'});
 assert.equal(result.error,undefined);
 assert.equal(result.tabs[0].tabId,'11');
 assert.equal(result.tabs[0].title,'First');
 assert.equal(h.effects.length,0);
});

test('open inserts once into the exact window and returns the created native ID',()=>{
 const h=harness(),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,undefined);
 assert.equal(result.opened,true);
 assert.equal(result.windowId,'101');
 assert.equal(result.tabId,'99');
 assert.equal(result.url,'https://example.test/new');
 assert.equal(result.effectOutcome,'observed');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
 assert.deepEqual(h.forbiddenCalls,[]);
 assert.deepEqual(h.state.sends,[{eventId:'getd',pid:42},{eventId:'crel',pid:42}]);
 assert.equal(h.state.addresses,1);
 assert.equal(h.state.errorArguments,2);
});

test('a wrong native PID stops open before addressing or sending Apple events',()=>{
 const h=harness({actualProcessId:43}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');
 assert.equal(result.effectOutcome,'not_started');
 assert.deepEqual(h.forbiddenCalls,[]);
 assert.equal(h.state.addresses??0,0);
 assert.equal(h.state.sends.length,0);
 assert.equal(h.effects.length,0);
});

test('a native window ID mismatch stops open before any raw Apple event',()=>{
 const h=harness({wrongWindowBinding:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.state.sends.length,0);
 assert.equal(h.effects.length,0);
});

test('a process lifetime change after the address read stops before creation',()=>{
 const h=harness({afterAddressRead(state){state.start++;}}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');
 assert.equal(result.effectOutcome,'not_started');
 assert.deepEqual(h.state.sends,[{eventId:'getd',pid:42}]);
 assert.equal(h.effects.length,0);
});

test('the exact native window ID is rebound after the address read and before create',()=>{
 const h=harness({afterAddressRead(state){state.windows[0].id=102;}}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'not_started');
 assert.deepEqual(h.state.sends,[{eventId:'getd',pid:42}]);
 assert.equal(h.effects.length,0);
});

test('an invalid process address descriptor fails before sending',()=>{
 const h=harness({addressType:'bund'}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.state.sends.length,0);
 assert.equal(h.effects.length,0);
});

test('a failed exact PID property read does not send a create event',()=>{
 const h=harness({failAddressRead:true}),result=h.run({action:'open',url:'https://example.test/new',probe:true});
 assert.equal(result.error,'BROWSER_COMMAND_FAILED');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(result.nativeProbe.operationStage,'process_address_read');
 assert.deepEqual(h.state.sends,[{eventId:'getd',pid:42}]);
 assert.equal(h.effects.length,0);
});

test('a different window ID read from the process address never permits creation',()=>{
 const h=harness({readWindowId:'102'}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.effects.length,0);
 assert.equal(h.state.sends.length,1);
});

test('a numeric process address result is rejected before stringValue can coerce it',()=>{
 const h=harness({numericReadResult:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.state.coercions.some(item=>item.accessor==='stringValue'&&item.type==='long'),false);
 assert.equal(h.effects.length,0);
});

test('a nil reply to the address read fails before creation',()=>{
 const h=harness({nilReadReply:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_COMMAND_FAILED');
 assert.equal(result.effectOutcome,'not_started');
 assert.equal(h.effects.length,0);
 assert.equal(h.state.errorArguments,1);
 assert.deepEqual(h.forbiddenCalls,[]);
});

test('reply errors are checked with their native integer descriptor type before coercion',()=>{
 for(const [options,effectOutcome] of [[{readErrorCode:-1728},'not_started'],[{createErrorCode:-1743},'unknown']]){
  const h=harness(options),result=h.run({action:'open',url:'https://example.test/new'});
  assert.equal(result.error,options.readErrorCode?'BROWSER_TAB_STALE':'BROWSER_AUTOMATION_PERMISSION_DENIED');
  assert.equal(result.nativeError.code,options.readErrorCode??options.createErrorCode);
  assert.equal(result.effectOutcome,effectOutcome);
 }
 for(const [options,effectOutcome] of [[{readErrorType:'utxt'},'not_started'],[{createErrorType:'utxt'},'unknown']]){
  const h=harness(options),result=h.run({action:'open',url:'https://example.test/new'});
  assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
  assert.equal(result.effectOutcome,effectOutcome);
  assert.equal(h.state.coercions.some(item=>item.accessor==='int32Value'&&item.type==='utxt'),false);
 }
 const h=harness({readErrorCode:0,createErrorCode:0});assert.equal(h.run({action:'open',url:'https://example.test/new'}).error,undefined);
});

test('native Apple Event errors retain their exact codes and never become verified empty tabs',()=>{
 for(const [nativeErrorCode,code] of [[-1743,'BROWSER_AUTOMATION_PERMISSION_DENIED'],[-1744,'BROWSER_AUTOMATION_PERMISSION_REQUIRED'],[-1712,'BROWSER_COMMAND_TIMEOUT'],[-600,'BROWSER_PROCESS_UNAVAILABLE'],[-609,'BROWSER_PROCESS_UNAVAILABLE'],[-1728,'BROWSER_TAB_STALE'],[-1708,'BROWSER_APPLE_EVENT_FAILED']]){
  const h=harness({preexistingError:true,nativeErrorCode}),result=h.run({action:'list'});
  assert.equal(result.error,code);assert.equal(result.nativeError.code,nativeErrorCode);assert.equal(result.effectOutcome,'not_started');assert.equal(result.tabs,undefined);assert.equal(h.effects.length,0);
 }
});

test('a late collection failure returning zero cannot be reported as a complete empty browser',()=>{
 let reads=0;const h=harness({onCount:()=>++reads>=3?-1743:0}),result=h.run({action:'list'});
 assert.equal(result.error,'BROWSER_AUTOMATION_PERMISSION_DENIED');assert.equal(result.nativeError.code,-1743);assert.equal(result.complete,undefined);assert.equal(result.tabs,undefined);assert.equal(h.effects.length,0);
});

test('failed creation is not retried and reports an uncertain effect',()=>{
 const h=harness({failCreate:true}),result=h.run({action:'open',url:'https://example.test/new',probe:true});
 assert.equal(result.error,'BROWSER_COMMAND_FAILED');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(result.nativeProbe.operationStage,'create_send');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
 assert.deepEqual(h.state.sends,[{eventId:'getd',pid:42},{eventId:'crel',pid:42}]);
});

test('lost acknowledgement after creation returns unknown without another create event',()=>{
 const h=harness({failAfterInsert:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_COMMAND_FAILED');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.state.windows[0].tabs.filter(tab=>tab.id===99).length,1);
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
 assert.equal(h.state.sends.filter(item=>item.eventId==='crel').length,1);
});

test('missing acknowledgement result does not replay creation',()=>{
 const h=harness({missingAcknowledgement:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.state.windows[0].tabs.filter(tab=>tab.id===99).length,1);
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
});

test('a created ID already present before insertion cannot verify a new tab',()=>{
 const h=harness({createdId:12}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'unknown');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
});

test('a nil create reply is uncertain and is never retried',()=>{
 const h=harness({nilCreateReply:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_COMMAND_FAILED');assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.state.sends.filter(item=>item.eventId==='crel').length,1);
 assert.equal(h.state.windows[0].tabs.filter(tab=>tab.id===99).length,1);
 assert.equal(h.state.errorArguments,2);
 assert.deepEqual(h.forbiddenCalls,[]);
});

test('a numeric acknowledgement is rejected because the native ID property is TEXT',()=>{
 const h=harness({numericAcknowledgement:true}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(result.effectOutcome,'unknown');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
 assert.equal(h.state.coercions.some(item=>item.accessor==='stringValue'&&item.type==='long'),false);
});

test('acknowledgement requires the tab class, unique ID form and typed record members',()=>{
 for(const options of [{ackType:'reco'},{ackClass:'cwin'},{ackForm:'indx'},{ackWantType:'utxt'},{ackFormType:'utxt'},{missingAckMember:'seld'},{missingAckMember:'from'}]){
  const h=harness(options),result=h.run({action:'open',url:'https://example.test/new'});
  assert.equal(result.error,'BROWSER_RESPONSE_INVALID',JSON.stringify(options));
  assert.equal(result.effectOutcome,'unknown');
  assert.equal(h.state.sends.filter(item=>item.eventId==='crel').length,1);
  assert.equal(h.state.coercions.some(item=>item.accessor==='typeCodeValue'&&item.type!=='type'),false);
  assert.equal(h.state.coercions.some(item=>item.accessor==='enumCodeValue'&&item.type!=='enum'),false);
 }
});

test('the acknowledged container must be the exact window under the application root',()=>{
 for(const options of [{ackContainerId:'102'},{ackRootType:'obj '}]){
  const h=harness(options),result=h.run({action:'open',url:'https://example.test/new'});
  assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
  assert.equal(result.effectOutcome,'unknown');
  assert.equal(h.state.sends.filter(item=>item.eventId==='crel').length,1);
 }
});

test('only explicit native text descriptor encodings can acknowledge the ID',()=>{
 for(const ackTextType of ['utxt','TEXT','utf8']){
  const h=harness({ackTextType}),result=h.run({action:'open',url:'https://example.test/new'});
  assert.equal(result.error,undefined);assert.equal(result.tabId,'99');
 }
 const h=harness({ackTextType:'doub'}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_RESPONSE_INVALID');
 assert.equal(h.state.coercions.some(item=>item.accessor==='stringValue'&&item.type==='doub'),false);
});

test('matching URL and a new tab do not substitute for the acknowledged native ID',()=>{
 const h=harness({acknowledgedId:'777'}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.state.windows[0].tabs.find(tab=>tab.id===99).url,'https://example.test/new');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
});

test('an acknowledged tab must still be a member of the exact selected window',()=>{
 const windows=[{id:101,tabs:[{id:11,url:'https://example.test/first',title:'First'}],active:1},{id:102,tabs:[{id:21,url:'https://example.test/other',title:'Other'}],active:1}];
 const h=harness({windows,afterInsert(state,created){state.windows[0].tabs.pop();state.windows[1].tabs.push(created.inserted);}}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'BROWSER_TAB_STALE');
 assert.equal(result.effectOutcome,'unknown');
 assert.deepEqual(h.effects,[{kind:'create',windowId:101}]);
});

test('a lifetime change after the create effect stays unknown without replay',()=>{
 const h=harness({afterInsert(state){state.start++;}}),result=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(result.error,'APP_INSTANCE_CHANGED');assert.equal(result.effectOutcome,'unknown');
 assert.equal(h.state.sends.filter(item=>item.eventId==='crel').length,1);
});

test('native diagnostics are opt-in, bounded, and strip URL data',()=>{
 const h=harness({failCreate:'Cannot invoke https://fixture:synthetic@example.test/private?fake=1 '+'.'.repeat(250)});
 const hidden=h.run({action:'open',url:'https://example.test/new'});
 assert.equal(hidden.nativeProbe,undefined);
 const shown=h.run({action:'open',url:'https://example.test/new',probe:true});
 assert.equal(shown.nativeProbe.name,'Error');
 assert.ok(shown.nativeProbe.message.length<=160);
 assert.equal(shown.nativeProbe.message.includes('https:'),false);
 assert.equal(shown.nativeProbe.message.includes('synthetic'),false);
});

test('the bridge marks every mutation transport failure unknown including open',async()=>{
 for(const action of ['navigate','switch','focus','open']){
  const query=createMacInstanceBridge(async()=>{throw Object.assign(Error('synthetic timeout'),{code:'MAC_COMMAND_TIMEOUT'});});
  await assert.rejects(query({action,processId:42}),error=>error.code==='BROWSER_COMMAND_TIMEOUT'&&error.details.effectOutcome==='unknown');
 }
});

test('malformed mutation output cannot claim an effect never started',async()=>{
 for(const action of ['navigate','switch','focus','open','read','list']){
  const query=createMacInstanceBridge(async()=>({stdout:'{incomplete'}));
  await assert.rejects(query({action,processId:42}),error=>error.code==='BROWSER_RESPONSE_INVALID'&&error.details.effectOutcome===(['read','list'].includes(action)?'not_started':'unknown'));
 }
});

test('the bridge exposes native probe details only for opt-in queries',async()=>{
 const query=createMacInstanceBridge(async()=>({stdout:JSON.stringify({error:'BROWSER_COMMAND_FAILED',effectOutcome:'not_started',nativeProbe:{name:'Error',message:'Synthetic selector failure'}})}));
 await assert.rejects(query({action:'read',processId:42}),error=>error.details.nativeProbe===undefined);
 await assert.rejects(query({action:'read',processId:42,probe:true}),error=>error.details.nativeProbe.message==='Synthetic selector failure');
});

test('opt-in transport diagnostics preserve bounded crash codes without URL data or retries',async()=>{
 let calls=0;
 const query=createMacInstanceBridge(async()=>{calls++;throw Object.assign(Error('Synthetic native failure https://fixture:synthetic@example.test/private '+'.'.repeat(250)),{code:'MAC_COMMAND_FAILED',details:{code:null,signal:'SIGABRT'}});});
 await assert.rejects(query({action:'open',processId:42,probe:true}),error=>{
  assert.equal(error.details.effectOutcome,'unknown');
  assert.equal(error.details.nativeProbe.operationStage,'transport');
  assert.equal(error.details.nativeProbe.code,'MAC_COMMAND_FAILED');
  assert.equal(error.details.nativeProbe.details.code,null);
  assert.equal(error.details.nativeProbe.details.signal,'SIGABRT');
  assert.ok(error.details.nativeProbe.message.length<=160);
  assert.equal(error.details.nativeProbe.message.includes('https:'),false);
  assert.equal(error.details.nativeProbe.message.includes('synthetic'),false);
  return true;
 });
 assert.equal(calls,1);
 await assert.rejects(query({action:'open',processId:42}),error=>error.details.nativeProbe===undefined);
 assert.equal(calls,2);
});
