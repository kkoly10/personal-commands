import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as state from '../browser-ui/state.mjs';

test('address selects on first pointer focus, retains later caret placement and preserves a dirty draft during status updates',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();
 const url=p.$('url');url.value='https://example.com/a/very/long/path?public=fixture';
 url.onpointerdown({clientX:5,clientY:5});url.focus();url.onfocus();url.onclick();assert.equal(url.selectionStart,0);assert.equal(url.selectionEnd,url.value.length);
 url.onpointerdown({clientX:8,clientY:5});url.selectionStart=url.selectionEnd=12;url.onclick();p.advance(1);assert.equal(url.selectionStart,12,'Later taps can edit within the URL');
 url.value='example.org/draft';url.oninput();url.blur();url.onblur();
 p.sockets.at(-1).emit({type:'status',value:{sessionId:'owned-session',state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com/agent-updated'}});
 assert.equal(url.value,'example.org/draft','An in-flight frame/status cannot replace an unsent URL');
 url.onkeydown({key:'Escape',preventDefault(){}});assert.equal(url.value,'https://example.com/agent-updated');
});

test('history is capability-aware, single-flight, binds an actual entry and never repeats on reconnect',async t=>{
 let release;const gate=new Promise(r=>{release=r;});const p=await panel(t,{inputHook:m=>m.action==='input'?gate:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();
 assert.equal(p.$('back').disabled,true,'Older devices cannot receive unsupported input');
 p.sockets.at(-1).emit({type:'status',value:{sessionId:'owned-session',state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com',pageId:'page',documentGeneration:1,viewportGeneration:1,capabilities:{navigation:true},navigation:{currentEntryId:4,backEntryId:3,forwardEntryId:null,canGoBack:true,canGoForward:false}}});
 assert.equal(p.$('back').disabled,false);assert.equal(p.$('forward').disabled,true);
 const first=p.$('back').onclick();await p.settle();assert.equal(p.$('back').disabled,true);await p.$('back').onclick();
 assert.equal(p.calls.filter(c=>c.action==='input').length,1);assert.equal(p.calls.filter(c=>c.action==='input')[0].args.event.entryId,3);
 release();await first;await p.settle();p.sockets.at(-1).disconnect();p.advance(1000);await p.settle();assert.equal(p.calls.filter(c=>c.action==='input').length,1);
});

test('options is a compact disclosure; Escape closes it and restores keyboard focus',async t=>{
 const p=await panel(t);p.$('options').hidden=true;p.$('more').onclick();assert.equal(p.$('options').hidden,false);assert.equal(p.$('more')['aria-expanded'],'true');
 p.listeners.get('keydown')({key:'Escape',preventDefault(){}});assert.equal(p.$('options').hidden,true);assert.equal(p.document.activeElement,p.$('more'));
});

test('a transient page capture failure clears after a fresh frame without hiding an unrelated input warning',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();
 const socket=p.sockets.at(-1);socket.emit({type:'error',error:{code:'BROWSER_PROTOCOL_FAILED'}});assert.equal(p.$('message').textContent,'The page is updating…');
 socket.emit({type:'frame',jpeg:'AA==',frame:{width:700,height:500,pageId:'page',documentGeneration:1,viewportGeneration:1}});await p.settle();assert.equal(p.$('message').hidden,true);
 socket.emit({type:'error',error:{code:'BROWSER_INPUT_STALE'}});await p.$('take').onclick();p.$('text').value='preserve on confirmed refusal';
 socket.emit({type:'frame',jpeg:'AA==',frame:{width:700,height:500,pageId:'page',documentGeneration:1,viewportGeneration:1}});await p.settle();assert.match(p.$('message').textContent,/You have control/);assert.equal(p.$('text').value,'preserve on confirmed refusal');
});

// Exercise the real UI module and its event handlers. This bounded DOM/relay
// fixture tests wiring and races, not Safari rendering or Internet media.
async function panel(t,{embedded=false,initialResult,call,profiles=[],bitmap=async()=>({close(){}}),autoFrame=true,inputHook,messageHook,displayMode='fullscreen',hostContext={},messageFailure=false,authSession={authenticated:true,access:'connection_key'}}={}){
 const elements=new Map(),listeners=new Map(),calls=[],sockets=[],timers=new Set(),scheduled=new Map(),clock={now:Date.now()},intervals=[];let host;
 const classes=()=>{const values=new Set();return {toggle(name,on){if(on===undefined)on=!values.has(name);on?values.add(name):values.delete(name);return on;},contains:name=>values.has(name)};},style=()=>({setProperty(name,value){this[name]=value;},removeProperty(name){delete this[name];}});
 const document={documentElement:{style:style(),clientWidth:393,clientHeight:852},body:{classList:classes()},activeElement:null,getElementById(id){if(!elements.has(id))elements.set(id,{id,value:id==='profile'?'workspace':id==='url'?'https://example.com':'',disabled:['go','take','return','text','reconnect','recover','enter'].includes(id),hidden:id==='screen',style:style(),dataset:{},classList:classes(),options:[],textContent:'',scrollLeft:0,scrollTop:0,clientWidth:350,clientHeight:250,setAttribute(name,value){this[name]=value;},contains(target){return target===this;},setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},select(){this.selectionStart=0;this.selectionEnd=this.value.length;},focus(){document.activeElement=this;},blur(){if(document.activeElement===this)document.activeElement=null;},scrollIntoView(){calls.push({localScroll:id});},replaceChildren(...v){this.options=v;this.value=v[0]?.value??'';},add(v){this.options.push(v);},getBoundingClientRect(){return {left:0,top:0,width:350,height:250};},getContext(){return {drawImage(){},clearRect(){calls.push({action:"clear_view"});}};},setPointerCapture(){},releasePointerCapture(){}});return elements.get(id);}};
 document.hidden=false;document.addEventListener=(name,fn)=>listeners.set(name,fn);
 class FixtureDate extends Date{static now(){return clock.now;}}
 const nativeProfiles=new Map(),result=(id='owned-session',where={execution:'local',deviceId:'mac'},profileId='workspace')=>({structuredContent:{sessionId:id,profileId,state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'},_meta:{'pc/browser':{...where,sessionId:id,url:'wss://synthetic.invalid/'+where.deviceId+'/'+id,viewerToken:'synthetic-ticket',expiresAt:clock.now+600000}}});
 const server=async(name,args)=>{calls.push({name,args:structuredClone(args)});const key=(args.execution??'local')+':'+(args.deviceId??'mac'),available=typeof profiles==='function'?profiles(args):profiles,reply=(id=args.sessionId??'owned-session')=>result(id,{execution:args.execution??'local',deviceId:args.deviceId??'mac'},args.profileId??available.find(p=>p.sessionId===id)?.profileId??nativeProfiles.get(key)??'workspace');let value;if(call)value=await call(name,args,reply);if(value===undefined)value=name==='browser.workspace.executors'?{structuredContent:{executors:[{execution:'local',deviceId:'mac',platform:'darwin',label:'Mac',status:'online',mediaAvailable:true},{execution:'local',deviceId:'windows',platform:'win32',label:'Windows',status:'online',mediaAvailable:true},{execution:'cloud',deviceId:'cloud',platform:'linux',label:'Cloud',status:'online',mediaAvailable:true}]}}:name==='browser.workspace.profiles'?{structuredContent:{execution:args.execution,deviceId:args.deviceId,profiles:available}}:reply();if(!value.isError&&value.structuredContent?.profileId)nativeProfiles.set(key,value.structuredContent.profileId);return value;};
 class App{constructor(){host=this;}async connect(){if(initialResult)await this.ontoolresult(initialResult);}callServerTool({name,arguments:args}){return server(name,args);}getHostContext(){return {displayMode:'inline',availableDisplayModes:['inline','fullscreen'],...hostContext};}async requestDisplayMode(args){calls.push({display:args});return {mode:args.mode==='inline'?'inline':displayMode};}async sendMessage(args){calls.push({hostMessage:args});await messageHook?.(args);if(messageFailure==='rejected')return {isError:true};if(messageFailure)throw Error('Host message unavailable');return {};}}
 class Socket{static OPEN=1;constructor(url){this.sessionId=new URL(url).pathname.split('/').at(-1)||'owned-session';this.readyState=1;sockets.push(this);queueMicrotask(()=>this.onopen?.());}send(raw){const m=JSON.parse(raw);if(m.type==='authenticate'){queueMicrotask(()=>{this.emit({type:'welcome'});this.emit({type:'status',value:{sessionId:this.sessionId,state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'}});if(autoFrame)this.emit({type:'frame',jpeg:'AA==',frame:{sessionId:this.sessionId,width:700,height:500,pageId:'page',documentGeneration:1,viewportGeneration:1}});});return;}calls.push(m);void Promise.resolve(inputHook?.(m)).then(error=>this.emit({type:'response',id:m.id,...(error?{error:{code:error}}:{value:m.action==='control'?{sessionId:this.sessionId,state:'ready',controller:m.args.controller,leaseEpoch:2,url:'https://example.com'}:m.action==='input'?{delivered:true,sequence:m.args.sequence}:{sessionId:this.sessionId,state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'}})}));}emit(value){this.onmessage?.({data:JSON.stringify(value)});}close(){this.readyState=3;this.onclose?.({code:1000});}disconnect(code=1006){this.readyState=3;this.onclose?.({code});}}
 const window={parent:null,innerWidth:393,innerHeight:852,addEventListener:(name,fn)=>listeners.set(name,fn)};window.parent=embedded?{}:window;
 const source=(await fs.readFile(new URL('../browser-ui/app.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');
 const context=vm.createContext({document,window,App,...state,liveBrowserView:value=>state.liveBrowserView(value,clock.now),WebSocket:Socket,Option:class{constructor(text,value){this.text=text;this.value=value;}},URL,crypto:webcrypto,AbortController,Blob,Uint8Array,atob,createImageBitmap:bitmap,Image:class{set src(value){assert.match(value,/^data:image\/jpeg;base64,/);queueMicrotask(()=>this.onload?.());}},queueMicrotask,Date:FixtureDate,navigator:{onLine:true},console,fetch:async(path,options={})=>({ok:true,json:()=>path==='/app/api/session'?authSession:server({'executors':'browser.workspace.executors','profiles':'browser.workspace.profiles','workspace':'browser.workspace','renew':'browser.viewer.renew','recover':'browser.workspace.recover'}[path.split('/').at(-1)],options.body?JSON.parse(options.body):{})}),setInterval:fn=>{intervals.push(fn);return 0;},setTimeout:(fn,ms)=>{const id=setTimeout(fn,ms);timers.add(id);scheduled.set(id,{fn,ms,at:clock.now+ms});return id;},clearTimeout:id=>{clearTimeout(id);timers.delete(id);scheduled.delete(id);}});
 await vm.runInContext('(async()=>{'+source+'})()',context);t.after(()=>{for(const id of timers)clearTimeout(id);for(const socket of sockets)socket.close();});
 const settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};await settle();
 return {advance:ms=>{clock.now+=ms;for(const [id,item]of [...scheduled])if(item.at<=clock.now){clearTimeout(id);scheduled.delete(id);item.fn();}},tick:()=>intervals.forEach(fn=>fn()),$:id=>document.getElementById(id),document,window,calls,sockets,listeners,result,settle,hostResult:value=>host.ontoolresult(value),hostContext:value=>host.onhostcontextchanged(value),expire:ms=>{for(const [id,item]of scheduled)if(item.ms===ms){clearTimeout(id);scheduled.delete(id);item.fn();}}};
}

test('one Enter transaction owns text delivery through key ACK and cannot double-submit or hand back early',async t=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{inputHook:m=>m.action==='input'&&m.args.event.kind==='key'?gate:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 const first=p.$('enter').onclick();await p.settle();
 assert.equal(p.$('enter').disabled,true);assert.equal(p.$('return').disabled,true);
 await p.$('enter').onclick();await p.$('return').onclick();await p.settle();
 assert.equal(p.calls.filter(c=>c.action==='input'&&c.args.event.kind==='key').length,1);assert.equal(p.calls.filter(c=>c.hostMessage).length,0);
 release();await first;await p.settle();assert.equal(p.$('enter').disabled,false);assert.equal(p.$('return').disabled,false);
});
test('an unconfirmed text response clears the local draft and never sends Enter or repeats text',async t=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{inputHook:m=>m.action==='input'?gate:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();p.$('text').value='owned synthetic text';
 const send=p.$('enter').onclick();await p.settle();p.expire(12000);await send;
 assert.equal(p.$('text').value,'');assert.match(p.$('message').textContent,/unconfirmed|not confirmed/i);
 release();await p.settle();assert.equal(p.calls.filter(c=>c.action==='input').length,1);assert.equal(p.calls.some(c=>c.action==='input'&&c.args.event.kind==='key'),false);
});
test('a webpage click remains in flight until ACK and cannot be interrupted by Done',async t=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{inputHook:m=>m.action==='input'?gate:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 p.$('screen').onclick({clientX:50,clientY:50});await p.settle();assert.equal(p.$('return').disabled,true);await p.$('return').onclick();assert.equal(p.calls.filter(c=>c.hostMessage).length,0);
 release();await p.settle();assert.equal(p.$('return').disabled,false);
});
test('a missing webpage text target keeps the unsent draft and explains how to select a field',async t=>{
 const p=await panel(t,{inputHook:m=>m.action==='input'?'BROWSER_TEXT_TARGET_REQUIRED':undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();p.$('text').value='still unsent';await p.$('send').onclick();
 assert.equal(p.$('text').value,'still unsent');assert.match(p.$('message').textContent,/Select a text field/);assert.equal(p.calls.filter(c=>c.action==='input').length,1);
});
test('fullscreen respects host insets and partial usable-height updates without reconnecting or clearing a draft',async t=>{
 const p=await panel(t,{embedded:true,hostContext:{displayMode:'fullscreen',platform:'mobile',safeAreaInsets:{top:59,right:0,bottom:112,left:0},containerDimensions:{height:852,width:393}},initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 await p.$('take').onclick();p.$('text').value='owned unsent draft';
 const before=p.calls.filter(c=>c.name==='browser.viewer.renew').length,socket=p.sockets.at(-1);
 p.hostContext({containerDimensions:{height:480}});
 assert.equal(p.document.documentElement.style['--pc-safe-top'],'59px');assert.equal(p.document.documentElement.style['--pc-safe-bottom'],'112px');assert.equal(p.document.documentElement.style['--pc-host-height'],'480px');
 assert.equal(p.document.body.classList.contains('compact-height'),true);
 assert.equal(p.document.body.classList.contains('expanded'),true);assert.equal(p.$('text').value,'owned unsent draft');assert.equal(p.sockets.at(-1),socket);assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,before);
 p.hostContext({safeAreaInsets:{bottom:136}});assert.equal(p.document.documentElement.style['--pc-safe-top'],'59px');assert.equal(p.document.documentElement.style['--pc-safe-bottom'],'136px');
});

test('an unexpected disconnect reconnects only the same view and never replays input or control',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 await p.$('take').onclick();const before=p.calls.length;p.sockets.at(-1).disconnect();p.advance(1000);await p.settle();
 const calls=p.calls.slice(before),renewals=calls.filter(c=>c.name==='browser.viewer.renew');assert.equal(renewals.length,1);assert.equal(renewals[0].args.sessionId,'owned-session');assert.equal(renewals[0].args.deviceId,'mac');
 assert.equal(calls.filter(c=>c.action==='input'||c.action==='control'||c.name==='browser.workspace').length,0);assert.equal(p.$('take').disabled,false);
});

test('a live viewer refreshes its ten-minute ticket before expiry without opening a replacement browser',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}}),before=p.calls.length;
 p.advance(540001);await p.settle();
 const calls=p.calls.slice(before);assert.equal(calls.filter(c=>c.name==='browser.viewer.renew').length,1);assert.equal(calls.filter(c=>c.name==='browser.workspace'||c.action==='input'||c.action==='control').length,0);
});

test('automatic retries are bounded, remain quiet while hidden, and cannot follow a computer switch',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 for(const delay of [1000,2000,4000]){p.sockets.at(-1).disconnect();p.advance(delay);await p.settle();}
 const attempts=p.calls.filter(c=>c.name==='browser.viewer.renew').length;p.sockets.at(-1).disconnect();p.advance(30000);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,attempts);
 await p.$('reconnect').onclick();await p.settle();p.document.hidden=true;p.sockets.at(-1).disconnect();p.advance(3000);await p.settle();const hiddenAttempts=p.calls.filter(c=>c.name==='browser.viewer.renew').length;
 p.document.hidden=false;p.listeners.get('visibilitychange')();p.advance(1000);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,hiddenAttempts+1);
 p.sockets.at(-1).disconnect();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();const switched=p.calls.length;p.advance(30000);await p.settle();assert(!p.calls.slice(switched).some(c=>c.name==='browser.viewer.renew'));
});

test('a stale live picture recovers its view without retrying the previously sent text',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('take').onclick();p.$('text').value='owned fixture';await p.$('send').onclick();const sent=p.calls.filter(c=>c.action==='input').length;
 p.advance(13000);p.tick();p.advance(1000);await p.settle();assert(p.calls.filter(c=>c.name==='browser.viewer.renew').length>=2);assert.equal(p.calls.filter(c=>c.action==='input').length,sent);
});

test('closed sessions and account changes stop automatic recovery without opening or restoring a browser',async t=>{
 let closed=false;const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}},call:async name=>closed&&name==='browser.viewer.renew'?{isError:true,structuredContent:{error:{code:'BROWSER_SESSION_CLOSED'}}}:undefined});
 closed=true;p.sockets.at(-1).disconnect();p.advance(1000);await p.settle();const count=p.calls.length;p.advance(60000);await p.settle();assert.equal(p.calls.length,count);assert.equal(p.$('open').hidden,false);assert(!p.calls.some(c=>c.name==='browser.workspace'||c.name==='browser.workspace.recover'));
 const q=await panel(t,{authSession:{authenticated:true,user:{id:'old-account'},workspace:{id:'workspace'}}});q.$('executor').value='local:mac';await q.$('executor').onchange();await q.$('open').onclick();await q.settle();q.sockets.at(-1).disconnect();q.listeners.get('storage')({key:'pc.account-scope',newValue:'new-account'});const before=q.calls.length;q.advance(30000);await q.settle();assert.equal(q.calls.length,before);assert.equal(q.$('screen').hidden,true);
});

test('uncertain text delivery is never replayed by automatic view recovery or a late acknowledgement',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});const p=await panel(t,{embedded:true,inputHook:m=>m.action==='input'?waiting:undefined,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 await p.$('take').onclick();p.$('text').value='owned uncertain input';const sending=p.$('send').onclick();await p.settle();p.sockets.at(-1).disconnect();p.advance(1000);await p.settle();release();await sending;await p.settle();assert.equal(p.calls.filter(c=>c.action==='input').length,1);assert.equal(p.$('text').value,'');assert.equal(p.calls.filter(c=>c.hostMessage).length,0);
});

test('proactive renewal defers a live composition and a healthy visibility change does not interrupt the view',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('take').onclick();const initial=p.calls.filter(c=>c.name==='browser.viewer.renew').length;
 p.document.hidden=true;p.listeners.get('visibilitychange')();p.document.hidden=false;p.listeners.get('visibilitychange')();p.advance(1000);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,initial);
 p.advance(538000);p.sockets.at(-1).emit({type:'frame',jpeg:'AA==',frame:{sessionId:'owned-session',width:700,height:500,pageId:'page',documentGeneration:1,viewportGeneration:1}});await p.settle();p.$('text').oncompositionstart();p.advance(1001);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,initial);
 p.$('text').oncompositionend();p.advance(1000);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,initial+1);
});

test('visibility can resume a pagehidden viewer without requiring a pageshow event, while hidden pageshow stays quiet',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}}),before=p.calls.filter(c=>c.name==='browser.viewer.renew').length;
 p.document.hidden=true;p.listeners.get('pagehide')();p.listeners.get('pageshow')();await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,before);
 p.listeners.get('pagehide')();p.document.hidden=false;p.listeners.get('visibilitychange')();p.advance(1000);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,before+1);assert(!p.calls.some(c=>c.name==='browser.workspace'||c.action==='input'||c.action==='control'));
});

test('a replaced executor connection cannot be automatically reclaimed by two competing views',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}}),before=p.calls.filter(c=>c.name==='browser.viewer.renew').length;
 p.sockets.at(-1).disconnect(1012);p.advance(1000);await p.settle();p.listeners.get('online')();p.listeners.get('visibilitychange')();p.advance(70000);p.tick();await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,before);
 await p.$('reconnect').onclick();await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,before+1);
});
test('only the appropriate connect or ownership action is visible and typing is an explicit local tray',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();assert.equal(p.$('open').hidden,false);assert.equal(p.$('reconnect').hidden,true);assert.equal(p.$('recover').hidden,true);
 await p.$('open').onclick();await p.settle();assert.equal(p.$('open').hidden,true);assert.equal(p.$('take').hidden,false);assert.equal(p.$('return').hidden,true);assert.equal(p.$('typing').hidden,true);
 await p.$('take').onclick();assert.equal(p.$('take').hidden,true);assert.equal(p.$('type').hidden,false);assert.equal(p.$('return').hidden,false);assert.equal(p.$('typing').hidden,true);
 await p.$('type').onclick();p.$('text').value='unsent';await p.$('typing-close').onclick();assert.equal(p.$('typing').hidden,true);await p.$('type').onclick();assert.equal(p.$('text').value,'unsent');assert.equal(p.calls.filter(c=>c.action==='input').length,0);
});

test('compact-view More is local presentation and preserves the session and unsent draft',async t=>{
 const p=await panel(t,{embedded:true,hostContext:{displayMode:'fullscreen',containerDimensions:{height:393}},initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 await p.$('take').onclick();p.$('text').value='owned unsent draft';const socket=p.sockets.at(-1),before=p.calls.length;
 // Match the HTML default; the bounded DOM fixture does not parse attributes.
 p.$('options').hidden=true;
 await p.$('more').onclick();assert.equal(p.document.body.classList.contains('options-open'),true);assert.equal(p.$('options').hidden,false);
 await p.$('more').onclick();assert.equal(p.document.body.classList.contains('options-open'),false);assert.equal(p.$('options').hidden,true);
 assert.equal(p.$('text').value,'owned unsent draft');assert.equal(p.sockets.at(-1),socket);assert.equal(p.calls.length,before);
});
test('closing enlarged view preserves human ownership and draft; explicit Done alone hands back and closes the enlarged view',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('expand').onclick();await p.$('take').onclick();p.$('text').value='private draft';
 await p.$('expand').onclick();assert.equal(p.document.body.classList.contains('expanded'),false);assert.equal(p.$('text').value,'private draft');assert.equal(p.calls.filter(c=>c.hostMessage).length,0);assert.equal(p.calls.filter(c=>c.action==='control').length,1);
 await p.$('expand').onclick();await p.$('return').onclick();assert.equal(p.calls.filter(c=>c.hostMessage).length,1);assert.equal(p.document.body.classList.contains('expanded'),false);assert.equal(p.$('text').value,'');
});
test('a pending handback cannot be interrupted by retaking the same browser and a late acknowledgement cannot close another computer',async t=>{
 let release;const pendingMessage=new Promise(resolve=>{release=resolve;});const p=await panel(t,{embedded:true,messageHook:()=>pendingMessage,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});
 await p.$('expand').onclick();await p.$('take').onclick();const done=p.$('return').onclick();await p.settle();assert.equal(p.$('take').disabled,true);assert.equal(p.$('go').disabled,true);
 p.$('executor').value='cloud:cloud';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();const closeCalls=p.calls.filter(c=>c.display?.mode==='inline').length;release();await done;assert.equal(p.calls.filter(c=>c.display?.mode==='inline').length,closeCalls);assert.equal(p.$('executor').value,'cloud:cloud');
});
test('a single saved browser is chosen without exposing its technical profile while multiple browsers remain selectable',async t=>{
 const single=await panel(t,{profiles:[{sessionId:'saved',profileId:'owner-workspace-20261024',state:'ready'}]});single.$('executor').value='cloud:cloud';await single.$('executor').onchange();assert.equal(single.$('existing').value,'saved');assert.equal(single.$('existing-label').hidden,true);
 const many=await panel(t,{profiles:[{sessionId:'a',profileId:'work',state:'ready'},{sessionId:'b',profileId:'personal',state:'ready'}]});many.$('executor').value='cloud:cloud';await many.$('executor').onchange();assert.equal(many.$('existing-label').hidden,false);assert.equal(many.$('existing').value,'');
 const html=await fs.readFile(new URL('../browser-ui/view.html',import.meta.url),'utf8');assert.match(html,/<details[^>]+id="advanced"[^>]*>[\s\S]*?id="profile"[\s\S]*?<\/details>/);
});

test('ordinary address opens the selected Mac from a disconnected panel; Go and Enter use the same path',async t=>{
 for(const method of ['open','go','enter'])await t.test(method,async t=>{
  const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();p.$('url').value='google.com';
  if(method!=='open')assert.equal(p.$('go').disabled,false,'Go must open a browser when none exists on this computer');
  if(method==='enter')p.$('url').onkeydown({key:'Enter',preventDefault(){}});else await p.$(method).onclick();await p.settle();
  const opened=p.calls.filter(c=>c.name==='browser.workspace');assert.equal(opened.length,1,p.$('message').textContent);assert.equal(opened[0].args.url,'https://google.com/');assert.equal(opened[0].args.deviceId,'mac');
 });
});
test('bad addresses never dispatch opening; duplicate taps and uncertain retries reuse one operation',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});let attempt=0;
 const p=await panel(t,{call:async(name,args,result)=>{if(name!=='browser.workspace')return;if(++attempt===1){await waiting;throw Error('Connection interrupted');}return result();}});
 p.$('executor').value='local:mac';await p.$('executor').onchange();p.$('url').value='javascript:alert(1)';await p.$('open').onclick();assert.equal(attempt,0);
 p.$('url').value='google.com';const first=p.$('open').onclick();await p.$('open').onclick();assert.equal(attempt,1);release();await first;
 const original=p.calls.find(c=>c.name==='browser.workspace').args.operationId;
 p.$('url').value='other.example';await p.$('open').onclick();assert.equal(attempt,1);
 p.$('url').value='https://google.com/';await p.$('open').onclick();assert.equal(attempt,2);assert.equal(p.calls.filter(c=>c.name==='browser.workspace')[1].args.operationId,original);
});

test('reattaching a busy profile keeps the existing address and explains that Go is a separate navigation',async t=>{
 const p=await panel(t,{call:async(name,args,result)=>name==='browser.workspace'?{...result(),structuredContent:{...result().structuredContent,reattachedExisting:true,url:'https://already-open.invalid/'}}:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();p.$('url').value='different.invalid';await p.$('open').onclick();await p.settle();
 assert.equal(p.$('take').disabled,false);assert.match(p.$('message').textContent,/already open.*Press Go/);assert(!p.calls.some(c=>c.action==='input'||c.action==='control'));
});
test('a late renewal for Mac cannot steal a newly selected cloud panel or trigger reopening',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{call:async(name,args,result)=>{if(name==='browser.viewer.renew'){await waiting;return result();}}});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();
 const renewal=p.$('reconnect').onclick();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();release();await renewal;await p.settle();assert.equal(p.$('executor').value,'cloud:cloud');assert.equal(p.$('take').disabled,true);assert.equal(p.$('go').disabled,false);assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,1);
});
test('restored chat renews its exact viewer instead of reusing a spent ticket; bfcache does not replay opening or input',async t=>{
 const old={_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session',url:'wss://synthetic.invalid',viewerToken:'spent',expiresAt:1}}};
 const p=await panel(t,{embedded:true,initialResult:old});
 assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,1);
 assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,0);
 assert.equal(p.$('take').disabled,false);
 p.listeners.get('pagehide')({persisted:true});await p.listeners.get('pageshow')?.({persisted:true});await p.settle();
 assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,2);
 assert.equal(p.$('take').disabled,false);assert.equal(p.calls.filter(c=>c.action==='input'||c.name==='browser.workspace').length,0);
 // An ordinary peer disconnect must stay disconnected, not fight another phone.
 p.sockets.at(-1).close();await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,2);
});
test('explicit reconnect remains usable after a mobile pagehide without a persisted pageshow',async t=>{
 const initial={_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}};
 const p=await panel(t,{embedded:true,initialResult:initial});p.listeners.get('pagehide')({persisted:false});
 await p.$('reconnect').onclick();await p.settle();
 assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,2,'a mobile lifecycle flag must not silently swallow a human reconnect');assert.equal(p.$('take').disabled,false);
});
test('a host reply without hidden viewer metadata produces an actionable error instead of silent disconnect',async t=>{
 const p=await panel(t,{call:async(name,args,result)=>name==='browser.viewer.renew'?{structuredContent:result().structuredContent}:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('reconnect').onclick();
 assert.match(p.$('message').textContent,/metadata|host.*reply|connection details/i);assert.equal(p.$('take').disabled,true);
});
test('ChatGPT canonical metadata wrapper reconnects the exact session and refuses a different session',async t=>{
 let wrong=false;const p=await panel(t,{call:async(name,args,result)=>name==='browser.viewer.renew'?{toolResponseMetadata:{mcp_tool_result:result(wrong?'different-session':'owned-session')}}:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('reconnect').onclick();await p.settle();assert.equal(p.$('take').disabled,false);
 wrong=true;await p.$('reconnect').onclick();assert.equal(p.$('take').disabled,true);assert.match(p.$('message').textContent,/different browser/);
 wrong=false;p.$('executor').value='cloud:cloud';await p.$('executor').onchange();p.$('executor').value='local:mac';await p.$('executor').onchange();await p.settle();assert.equal(p.$('take').disabled,false);assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').at(-1).args.sessionId,'owned-session','rejected metadata must not poison the remembered browser');
});
test('a relay welcome without a decoded picture is not reported as connected and times out visibly',async t=>{
 const p=await panel(t,{autoFrame:false});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,true);assert.match(p.$('message').textContent,/Waiting for the live picture/);p.expire(15000);assert.match(p.$('message').textContent,/No live picture arrived/);
});
test('WKWebView image fallback works and an old suspended decode cannot block a new connection',async t=>{
 const p=await panel(t,{bitmap:null});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);
 let release,n=0;const stalled=new Promise(resolve=>{release=resolve;}),q=await panel(t,{bitmap:()=>++n===1?stalled:Promise.resolve({close(){}})});q.$('executor').value='local:mac';await q.$('executor').onchange();await q.$('open').onclick();await q.settle();assert.equal(q.$('take').disabled,true);await q.$('reconnect').onclick();await q.settle();assert.equal(q.$('take').disabled,false);release({close(){}});await q.settle();assert.equal(q.$('take').disabled,false);
});
test('a socket error remains visible after close instead of turning into an unexplained disconnect',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();p.sockets.at(-1).onerror();p.sockets.at(-1).close();assert.match(p.$('message').textContent,/could not reach the live relay/);assert.equal(p.$('take').disabled,true);
});
test('a stalled WKWebView bitmap decoder falls back within a bounded interval',async t=>{
 const p=await panel(t,{bitmap:()=>new Promise(()=>{})});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,true);p.expire(2500);await p.settle();assert.equal(p.$('take').disabled,false);
});
test('phone tap and swipe target the live canvas only, with no duplicate compatibility click',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();await p.settle();
 const canvas=p.$('screen'),event=(x,y)=>({pointerType:'touch',pointerId:1,clientX:x,clientY:y,preventDefault(){}});
 assert.equal(typeof canvas.onpointerdown,'function');canvas.onpointerdown(event(50,60));canvas.onpointerup(event(50,60));canvas.onclick(event(50,60));await p.settle();
 assert.equal(p.calls.filter(c=>c.action==='input'&&c.args.event.kind==='click').length,1);
 canvas.onpointerdown(event(100,200));canvas.onpointermove(event(100,100));canvas.onpointerup(event(100,100));await p.settle();
 assert(p.calls.some(c=>c.action==='input'&&c.args.event.kind==='scroll'&&c.args.event.deltaY>0));
 const n=p.calls.filter(c=>c.action==='input').length;await p.$('return').onclick();canvas.onpointerdown(event(50,60));canvas.onpointerup(event(50,60));await p.settle();assert.equal(p.calls.filter(c=>c.action==='input').length,n);
});

test('a changed web account clears the actual panel and a late opening cannot reconnect it, including bfcache',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{authSession:{authenticated:true,user:{id:'old-account'},workspace:{id:'owned-workspace'}},call:async(name,args,result)=>{if(name==='browser.workspace'){await waiting;return result();}}});
 p.$('executor').value='local:mac';await p.$('executor').onchange();const opening=p.$('open').onclick();
 p.listeners.get('storage')({key:'pc.account-scope',newValue:'new-account'});release();await opening;await p.settle();
 assert.equal(p.$('screen').hidden,true);assert.equal(p.$('url').value,'');assert.equal(p.$('text').value,'');assert.equal(p.$('signin').hidden,false);
 assert.equal(p.$('open').disabled,true);assert.equal(p.$('go').disabled,true);assert.equal(p.sockets.length,0);assert(p.calls.some(c=>c.action==='clear_view'));
 p.listeners.get('pageshow')({persisted:true});await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,0);assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,1);
});
test('an unlinked verified account receives a link-workspace explanation without discovering executors',async t=>{
 const p=await panel(t,{authSession:{authenticated:true,user:{id:'unlinked-account'},workspace:null}});
 assert.equal(p.calls.filter(c=>c.name==='browser.workspace.executors').length,0);assert.equal(p.$('signin').hidden,false);assert.match(p.$('message').textContent,/Link your existing workspace/);
});
test('a verified capacity refusal opens nothing and permits only a later explicit fresh opening',async t=>{
 for(const embedded of [false,true]){
  let attempts=0;const p=await panel(t,{embedded,call:async name=>{if(name==='browser.workspace'&&++attempts===1)return {isError:true,content:[{type:'text',text:JSON.stringify({error:{code:'BROWSER_SESSION_CAPACITY'}})}]};}});
  p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();
  assert.equal(attempts,1);assert.equal(p.sockets.length,0);assert.match(p.$('message').textContent,/already open.*saved browser.*No new browser was opened/);
  const original=p.calls.find(c=>c.name==='browser.workspace').args.operationId;
  p.$('url').value='https://example.com/new-choice';await p.$('open').onclick();await p.settle();assert.equal(attempts,2);assert.equal(p.sockets.length,1);assert.notEqual(p.calls.filter(c=>c.name==='browser.workspace').at(-1).args.operationId,original);
 }
});
test('an unknown structured broker failure cannot clear an opening identity or permit a changed opening',async t=>{
 let attempts=0;const p=await panel(t,{call:async name=>{if(name==='browser.workspace'&&++attempts===1)return {isError:true,content:[{type:'text',text:JSON.stringify({error:{code:'CONNECTION_DATABASE_UNAVAILABLE'}})}]};}});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();const original=p.calls.find(c=>c.name==='browser.workspace').args.operationId;
 p.$('url').value='https://example.com/changed';await p.$('open').onclick();assert.equal(attempts,1);assert.match(p.$('message').textContent,/previous opening(?: on this computer)? is unconfirmed/);
 p.$('url').value='https://example.com';await p.$('open').onclick();await p.settle();assert.equal(attempts,2);assert.equal(p.calls.filter(c=>c.name==='browser.workspace').at(-1).args.operationId,original);
});

test('Open browser enlarges the exact existing browser without opening or renewing another session',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}}),before=p.calls.filter(c=>c.name==='browser.workspace'||c.name==='browser.viewer.renew').length;
 await p.$('open').onclick();await p.settle();
 assert(p.calls.some(c=>c.display?.mode==='fullscreen'));
 assert.equal(p.calls.filter(c=>c.name==='browser.workspace'||c.name==='browser.viewer.renew').length,before);assert(!p.calls.some(c=>c.action==='input'||c.action==='control'));
});

test('phone text remains a private draft until Send and clears only after native delivery is acknowledged',async t=>{
 let acknowledge;const waiting=new Promise(r=>{acknowledge=r;});
 const p=await panel(t,{inputHook:m=>m.action==='input'?waiting:undefined});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 p.$('text').value='synthetic café 日本語';p.$('text').oninput({isComposing:false});await p.settle();assert.equal(p.calls.filter(c=>c.action==='input').length,0);assert.equal(p.$('text').value,'synthetic café 日本語');
 const sending=p.$('send').onclick();await p.settle();assert.equal(p.$('text').value,'synthetic café 日本語');acknowledge();await sending;assert.equal(p.$('text').value,'');
 assert.deepEqual(p.calls.filter(c=>c.action==='input').map(c=>c.args.event),[{kind:'text',text:'synthetic café 日本語'}]);
});

test('failed text delivery keeps the draft, and Enter never submits after a rejected text input',async t=>{
 const p=await panel(t,{inputHook:m=>m.action==='input'?'BROWSER_INPUT_STALE':undefined});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 p.$('text').value='synthetic draft';p.$('text').oninput({isComposing:false});await p.$('enter').onclick();await p.settle();assert.equal(p.$('text').value,'synthetic draft');assert.equal(p.calls.filter(c=>c.action==='input'&&c.args.event.kind==='key').length,0);assert.match(p.$('message').textContent,/STALE|not sent|confirm/i);
});

test('return to agent sends a same-browser continuation only after handback, without exporting a draft or claiming authentication',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('take').onclick();p.$('text').value='SYNTHETIC_PRIVATE_DRAFT';
 await p.$('return').onclick();await p.settle();const sent=p.calls.find(c=>c.hostMessage);assert(sent);const text=JSON.stringify(sent.hostMessage);assert(text.includes('owned-session'));assert(text.includes('mac'));assert(!text.includes('SYNTHETIC_PRIVATE_DRAFT'));assert(!text.includes('https://example.com'));assert.match(text,/inspect|verify/i);assert(!p.calls.some(c=>c.action==='input'));
 const handback=p.calls.findIndex(c=>c.action==='control'&&c.args.controller==='agent');assert(handback>=0&&handback<p.calls.indexOf(sent));assert.equal(p.$('text').value,'');
});

test('a host message failure does not undo native handback or silently resend a continuation',async t=>{
 const p=await panel(t,{embedded:true,messageFailure:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('take').onclick();await p.$('return').onclick();await p.settle();assert.equal(p.$('take').disabled,false);assert.equal(p.calls.filter(c=>c.hostMessage).length,1);assert.match(p.$('message').textContent,/returned.*tell|notify/i);
});

test('IME text waits for Send, editing during delivery preserves the new suffix, and reconnect clears drafts and composition',async t=>{
 let acknowledge;const waiting=new Promise(r=>{acknowledge=r;});const p=await panel(t,{inputHook:m=>m.action==='input'?waiting:undefined});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 p.$('text').oncompositionstart();p.$('text').value='日本語';p.$('text').oninput({isComposing:true});p.$('text').onkeydown({key:'Enter',isComposing:true,preventDefault(){}});p.$('text').oncompositionend();await p.settle();assert(!p.calls.some(c=>c.action==='input'));
 const pending=p.$('send').onclick();await p.settle();p.$('text').value+=' café';acknowledge();await pending;assert.equal(p.$('text').value,' café');
 p.$('text').oncompositionstart();p.listeners.get('pagehide')({});await p.$('reconnect').onclick();await p.settle();await p.$('take').onclick();assert.equal(p.$('text').value,'');assert.equal(p.$('text').disabled,false);p.$('text').value='new';p.$('text').oninput({});assert.equal(p.$('send').disabled,false);
});

test('an Enter queued from an empty draft cannot target a newly selected computer',async t=>{
 const p=await panel(t);p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();const pending=p.$('enter').onclick();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();await pending;await p.settle();assert(!p.calls.some(c=>c.action==='input'));
});

test('host refusal of fullscreen remains an inline view without a false fullscreen claim or website action',async t=>{
 const p=await panel(t,{embedded:true,displayMode:'inline',initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('open').onclick();await p.settle();assert.match(p.$('message').textContent,/kept the inline view/);assert.equal(p.$('expand')['aria-label'],'Enlarge view');assert(!p.calls.some(c=>c.action==='input'||c.action==='control'));
});

test('a structured host rejection of continuation is not reported as a resumed agent',async t=>{
 const p=await panel(t,{embedded:true,messageFailure:'rejected',initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('take').onclick();await p.$('return').onclick();assert.match(p.$('message').textContent,/could not be notified/);assert.equal(p.calls.filter(c=>c.hostMessage).length,1);
});

test('partial host theme or viewport updates cannot reset the enlarged presentation',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}}});await p.$('open').onclick();assert.equal(p.$('expand')['aria-label'],'Close enlarged view');p.hostContext({theme:'dark'});p.hostContext({containerDimensions:{height:600}});assert.equal(p.$('expand')['aria-label'],'Close enlarged view');
});

test('an account change clears a phone draft and a late input acknowledgement cannot restore controls or send Enter',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{authSession:{authenticated:true,user:{id:'old-account'},workspace:{id:'owned-workspace'}},inputHook:m=>m.action==='input'?waiting:undefined});
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.$('take').onclick();
 p.$('text').value='owned synthetic private draft';p.$('text').oninput({});const pending=p.$('enter').onclick();await p.settle();
 p.listeners.get('storage')({key:'pc.account-scope',newValue:'other-account'});release();await pending;await p.settle();
 assert.equal(p.$('text').value,'');assert.equal(p.$('text').type,'password');assert.equal(p.$('screen').hidden,true);assert.equal(p.$('signin').hidden,false);
 for(const id of ['open','go','send','enter','next','return'])assert.equal(p.$(id).disabled,true,id);
 assert.equal(p.calls.filter(c=>c.action==='input').length,1);assert(!p.calls.some(c=>c.action==='input'&&c.args.event.kind==='key'));assert(!p.calls.some(c=>c.hostMessage));
 p.listeners.get('pageshow')({persisted:true});await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,0);
});
test('an old account profile reply cannot repopulate the saved-browser selector after account invalidation',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});
 const p=await panel(t,{authSession:{authenticated:true,user:{id:'old-account'},workspace:{id:'owned-workspace'}},call:async name=>{if(name==='browser.workspace.profiles'){await waiting;return {structuredContent:{profiles:[{sessionId:'old-private-session',profileId:'old-private-profile',state:'ready'}]}};}}});
 p.$('executor').value='local:mac';const loading=p.$('executor').onchange();p.listeners.get('storage')({key:'pc.account-scope',newValue:'other-account'});release();await loading;await p.settle();
 assert.equal(p.$('open').disabled,true);assert.equal(p.$('signin').hidden,false);assert(!p.$('existing').options.some(o=>o.value==='old-private-session'));assert.equal(p.sockets.length,0);
});
test('changing accounts clears already visible saved-profile names as well as cached profile metadata',async t=>{
 const p=await panel(t,{authSession:{authenticated:true,user:{id:'old-account'},workspace:{id:'owned-workspace'}},profiles:[{sessionId:'old-private-session',profileId:'old-private-profile',state:'ready'}]});
 p.$('executor').value='local:mac';await p.$('executor').onchange();assert(p.$('existing').options.some(o=>o.value==='old-private-session'));
 p.listeners.get('storage')({key:'pc.account-scope',newValue:'other-account'});await p.settle();
 assert.equal(p.$('existing-label').hidden,true);assert(!p.$('existing').options.some(o=>o.value==='old-private-session'));assert.equal(p.$('profile').value,'workspace');assert.equal(p.$('open').disabled,true);
});

test('restoring a definitely closed session leaves Open usable and never tries recovery or opening without a click',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{structuredContent:{profileId:'saved-owner-profile'},_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'closed-session'}}},call:async(name)=>name==='browser.viewer.renew'?{isError:true,content:[{type:'text',text:JSON.stringify({error:{code:'BROWSER_SESSION_CLOSED'}})}]}:undefined});
 assert.equal(p.$('reconnect').disabled,true);assert.equal(p.$('recover').disabled,true);assert.equal(p.$('open').disabled,false);assert.equal(p.$('go').disabled,false);assert.match(p.$('message').textContent,/closed.*Connect/i);
 assert(!p.calls.some(c=>c.name==='browser.workspace'||c.name==='browser.workspace.recover'));
 await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,1);assert.equal(p.calls.find(c=>c.name==='browser.workspace').args.profileId,'saved-owner-profile');
});

test('Open can replace a definitely closed binding in one explicit click, but a transport error cannot create another session',async t=>{
 for(const code of ['BROWSER_SESSION_CLOSED','BROWSER_SESSION_NOT_FOUND','CONNECTION_REQUEST_FAILED'])await t.test(code,async t=>{
  let broken=false;const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}},call:async name=>broken&&name==='browser.viewer.renew'?{isError:true,content:[{type:'text',text:JSON.stringify({error:{code}})}]}:undefined});
  p.sockets.at(-1).close();broken=true;await p.$('open').onclick();await p.settle();
  assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,code==='CONNECTION_REQUEST_FAILED'?0:1);assert(!p.calls.some(c=>c.name==='browser.workspace.recover'));
 });
});

test('Mac, Windows and cloud each open and restore the exact selected executor, with independent profile drafts',async t=>{
 const p=await panel(t,{embedded:true});
 for(const key of ['local:mac','cloud:cloud','local:windows']){p.$('executor').value=key;await p.$('executor').onchange();assert.equal(p.$('profile').value,'workspace');p.$('profile').value=key.split(':')[1]+'-profile';await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false,key+' did not connect');}
 for(const key of ['local:mac','cloud:cloud','local:windows']){p.$('executor').value=key;await p.$('executor').onchange();await p.settle();assert.equal(p.$('profile').value,key.split(':')[1]+'-profile');assert.equal(p.$('take').disabled,false);}
 assert.deepEqual(p.calls.filter(c=>c.name==='browser.workspace').map(c=>c.args.deviceId),['mac','cloud','windows']);
});

test('an uncertain opening on Mac cannot poison cloud or Windows; returning to Mac reconciles its original operation',async t=>{
 let macAttempts=0;const p=await panel(t,{call:async(name,args)=>{if(name==='browser.workspace'&&args.deviceId==='mac'&&++macAttempts===1)throw Error('Transport interrupted');}});
 for(const key of ['local:mac','cloud:cloud','local:windows']){p.$('executor').value=key;await p.$('executor').onchange();await p.$('open').onclick();await p.settle();if(!key.endsWith('mac'))assert.equal(p.$('take').disabled,false,key);}
 p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);
 const mac=p.calls.filter(c=>c.name==='browser.workspace'&&c.args.deviceId==='mac');assert.equal(mac.length,2);assert.equal(mac[0].args.operationId,mac[1].args.operationId);assert.equal(p.calls.filter(c=>c.name==='browser.workspace').length,4);
});

test('a slow Mac opening does not disable another executor and its late result cannot steal that view',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});const p=await panel(t,{call:async(name,args,result)=>{if(name==='browser.workspace'&&args.deviceId==='mac'){await waiting;return result();}}});
 p.$('executor').value='local:mac';await p.$('executor').onchange();const mac=p.$('open').onclick();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();assert.equal(p.$('open').disabled,false);await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);release();await mac;await p.settle();assert.equal(p.$('executor').value,'cloud:cloud');assert.equal(p.$('take').disabled,false);
});

test('redelivered original host results cannot reset a human-selected computer or recycle a spent viewer ticket',async t=>{
 const initial={_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'owned-session'}}},p=await panel(t,{embedded:true,initialResult:initial});
 await p.hostResult(initial);await p.settle();assert.equal(p.calls.filter(c=>c.name==='browser.viewer.renew').length,1);
 p.$('executor').value='cloud:cloud';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();await p.hostResult(initial);await p.settle();assert.equal(p.$('executor').value,'cloud:cloud');assert.equal(p.$('take').disabled,false);
});

test('connection diagnostics appear before the live viewport instead of below the phone keyboard controls',async()=>{
 const html=await fs.readFile(new URL('../browser-ui/view.html',import.meta.url),'utf8');assert(html.indexOf('id="message"')<html.indexOf('<main id="stage"'));
});

test('a closed lifecycle outcome in structuredContent works even when the chat host converts tool failures to exceptions',async t=>{
 const p=await panel(t,{embedded:true,initialResult:{_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:'closed-session'}}},call:async name=>name==='browser.viewer.renew'?{structuredContent:{state:'closed',error:{code:'BROWSER_SESSION_CLOSED'}}}:undefined});
 assert.equal(p.$('reconnect').disabled,true);assert.equal(p.$('go').disabled,false);assert.match(p.$('message').textContent,/closed.*Connect/i);await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);
});

test('a definite opening capacity refusal can be retried after capacity returns without replaying the refused operation',async t=>{
 let count=0;const p=await panel(t,{call:async name=>name==='browser.workspace'&&++count===1?{isError:true,content:[{type:'text',text:JSON.stringify({error:{code:'BROWSER_SESSION_CAPACITY'}})}]}:undefined});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);const opened=p.calls.filter(c=>c.name==='browser.workspace');assert.equal(opened.length,2);assert.notEqual(opened[0].args.operationId,opened[1].args.operationId);
});

test('switching computers preserves the original address needed to reconcile an uncertain opening',async t=>{
 let tries=0;const p=await panel(t,{call:async(name,args)=>{if(name==='browser.workspace'&&args.deviceId==='mac'&&++tries===1)throw Error('Transport interrupted');}});p.$('executor').value='local:mac';await p.$('executor').onchange();p.$('url').value='original-mac.invalid';await p.$('open').onclick();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();p.$('url').value='cloud.invalid';p.$('executor').value='local:mac';await p.$('executor').onchange();assert.equal(p.$('url').value,'https://original-mac.invalid/');await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);const opened=p.calls.filter(c=>c.name==='browser.workspace');assert.equal(opened[0].args.operationId,opened[1].args.operationId);
});

test('the single existing cloud browser is visible and Open connects it without creating another profile or navigating',async t=>{
 const p=await panel(t,{embedded:true,profiles:args=>args.deviceId==='cloud'?[{sessionId:'saved-cloud-session',profileId:'owner-workspace',state:'ready'}]:[]});p.$('executor').value='cloud:cloud';await p.$('executor').onchange();assert.equal(p.$('existing').value,'saved-cloud-session');assert.equal(p.$('profile').value,'owner-workspace');assert(!p.calls.some(c=>c.name==='browser.workspace'));
 await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);const opened=p.calls.find(c=>c.name==='browser.viewer.renew');assert.deepEqual(opened.args,{execution:'cloud',deviceId:'cloud',sessionId:'saved-cloud-session'});assert(!p.calls.some(c=>c.name==='browser.workspace'||c.action==='input'||c.action==='control'||c.name==='browser.workspace.recover'));
});

test('multiple open profiles require an explicit choice and a new profile remains an explicit selection',async t=>{
 const profiles=[{sessionId:'saved-one',profileId:'one',state:'ready'},{sessionId:'saved-two',profileId:'two',state:'ready'}],p=await panel(t,{profiles});p.$('executor').value='local:mac';await p.$('executor').onchange();assert.equal(p.$('existing').value,'');p.$('existing').value='saved-two';await p.$('existing').onchange();assert.equal(p.$('profile').value,'two');await p.$('open').onclick();await p.settle();assert.equal(p.calls.find(c=>c.name==='browser.viewer.renew').args.sessionId,'saved-two');assert.equal(p.$('take').disabled,false);assert(!p.calls.some(c=>c.name==='browser.workspace'));
 p.$('existing').value='';await p.$('existing').onchange();p.$('profile').value='new-explicit-profile';p.$('profile').oninput();await p.$('open').onclick();await p.settle();const opened=p.calls.filter(c=>c.name==='browser.workspace').at(-1);assert.equal(opened.args.profileId,'new-explicit-profile');assert(!opened.args.sessionId);
});

test('a late Mac profile list cannot overwrite the cloud selection or a manually edited new profile',async t=>{
 let release;const waiting=new Promise(resolve=>{release=resolve;});const p=await panel(t,{profiles:args=>[{sessionId:args.deviceId+'-existing',profileId:args.deviceId+'-saved',state:'ready'}],call:async(name,args,result)=>{if(name==='browser.workspace.profiles'&&args.deviceId==='mac'){await waiting;return {structuredContent:{profiles:[{sessionId:'mac-existing',profileId:'mac-saved',state:'ready'}]}};}}});
 p.$('executor').value='local:mac';const mac=p.$('executor').onchange();p.$('executor').value='cloud:cloud';await p.$('executor').onchange();p.$('profile').value='human-new-profile';p.$('profile').oninput();release();await mac;assert.equal(p.$('executor').value,'cloud:cloud');assert.equal(p.$('profile').value,'human-new-profile');assert.equal(p.$('existing').value,'');assert.equal(p.$('open').disabled,false);
});

test('an open-profile listing that becomes closed cannot trap Open in another dead-session loop',async t=>{
 const p=await panel(t,{profiles:[{sessionId:'closed-after-listing',profileId:'owner-profile',state:'ready'}],call:async(name,args)=>name==='browser.viewer.renew'?{structuredContent:{error:{code:'BROWSER_SESSION_CLOSED'}}}:undefined});p.$('executor').value='local:mac';await p.$('executor').onchange();await p.$('open').onclick();await p.settle();assert.equal(p.$('take').disabled,false);assert.equal(p.calls.find(c=>c.name==='browser.workspace').args.profileId,'owner-profile');assert(!p.calls.find(c=>c.name==='browser.workspace').args.sessionId);
});
