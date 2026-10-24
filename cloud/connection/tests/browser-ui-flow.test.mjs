import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as state from '../browser-ui/state.mjs';

// Exercise the real UI module and its event handlers. This bounded DOM/relay
// fixture tests wiring and races, not Safari rendering or Internet media.
async function panel(t,{embedded=false,initialResult,call,authSession={authenticated:true,access:'connection_key'}}={}){
 const elements=new Map(),listeners=new Map(),calls=[],sockets=[],timers=new Set();
 const document={activeElement:null,getElementById(id){if(!elements.has(id))elements.set(id,{id,value:id==='profile'?'workspace':id==='url'?'https://example.com':'',disabled:['go','take','return','text','reconnect','recover','enter'].includes(id),hidden:id==='screen',style:{},dataset:{},classList:{toggle(){}},options:[],textContent:'',focus(){document.activeElement=this;},replaceChildren(...v){this.options=v;this.value=v[0]?.value??'';},add(v){this.options.push(v);},getBoundingClientRect(){return {left:0,top:0,width:350,height:250};},getContext(){return {drawImage(){},clearRect(){calls.push({action:"clear_view"});}};},setPointerCapture(){},releasePointerCapture(){}});return elements.get(id);}};
 const result=(id='owned-session')=>({structuredContent:{sessionId:id,profileId:'workspace',state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'},_meta:{'pc/browser':{execution:'local',deviceId:'mac',sessionId:id,url:'wss://synthetic.invalid',viewerToken:'synthetic-ticket',expiresAt:Date.now()+600000}}});
 const server=async(name,args)=>{calls.push({name,args:structuredClone(args)});if(call){const v=await call(name,args,result);if(v!==undefined)return v;}return name==='browser.workspace.executors'?{structuredContent:{executors:[{execution:'local',deviceId:'mac',platform:'darwin',label:'Mac',status:'online',mediaAvailable:true},{execution:'cloud',deviceId:'cloud',platform:'linux',label:'Cloud',status:'online',mediaAvailable:true}]}}:result();};
 class App{async connect(){if(initialResult)await this.ontoolresult(initialResult);}callServerTool({name,arguments:args}){return server(name,args);}}
 class Socket{static OPEN=1;constructor(){this.readyState=1;sockets.push(this);queueMicrotask(()=>this.onopen?.());}send(raw){const m=JSON.parse(raw);if(m.type==='authenticate'){queueMicrotask(()=>{this.emit({type:'welcome'});this.emit({type:'status',value:{sessionId:'owned-session',state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'}});this.emit({type:'frame',jpeg:'AA==',frame:{sessionId:'owned-session',width:700,height:500,pageId:'page',documentGeneration:1,viewportGeneration:1}});});return;}calls.push(m);queueMicrotask(()=>this.emit({type:'response',id:m.id,value:m.action==='control'?{sessionId:'owned-session',state:'ready',controller:m.args.controller,leaseEpoch:2,url:'https://example.com'}:{sessionId:'owned-session',state:'ready',controller:'agent',leaseEpoch:1,url:'https://example.com'}}));}emit(value){this.onmessage?.({data:JSON.stringify(value)});}close(){this.readyState=3;this.onclose?.({code:1000});}}
 const window={parent:null,addEventListener:(name,fn)=>listeners.set(name,fn)};window.parent=embedded?{}:window;
 const source=(await fs.readFile(new URL('../browser-ui/app.mjs',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');
 const context=vm.createContext({document,window,App,...state,WebSocket:Socket,Option:class{constructor(text,value){this.text=text;this.value=value;}},URL,crypto:webcrypto,Blob,Uint8Array,atob,createImageBitmap:async()=>({close(){}}),Image:class{},queueMicrotask,Date,console,fetch:async(path,options={})=>({ok:true,json:()=>path==='/app/api/session'?authSession:server({'executors':'browser.workspace.executors','workspace':'browser.workspace','renew':'browser.viewer.renew','recover':'browser.workspace.recover'}[path.split('/').at(-1)],options.body?JSON.parse(options.body):{})}),setInterval:()=>0,setTimeout:(fn,ms)=>{const id=setTimeout(fn,ms);timers.add(id);return id;},clearTimeout:id=>{clearTimeout(id);timers.delete(id);}});
 await vm.runInContext('(async()=>{'+source+'})()',context);t.after(()=>{for(const id of timers)clearTimeout(id);for(const socket of sockets)socket.close();});
 const settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};await settle();
 return {$:id=>document.getElementById(id),calls,sockets,listeners,result,settle};
}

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
