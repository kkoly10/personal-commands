import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceModel, readArguments, pendingRecords, responseState, escapeHtml, groups, safeRemoteControlUrl, safeMeshPortalUrl} from '../public/app/model.mjs';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const win='11111111-1111-4111-8111-111111111111',mac='22222222-2222-4222-8222-222222222222',meshNodeId='a'.repeat(96);
const standaloneSuffix='A'.repeat(62)+'@$';
test('an old command reply cannot move its uncertain receipt or unlock a new account command',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const request=source.slice(source.indexOf('async function requestNative('),source.indexOf('function nativeValue('));
 const model=new WorkspaceModel();model.devices=[{id:win,status:'online'}];model.acceptCatalog({device:{id:win},tools:[{name:'system.info'}]},model.select(win));
 const state={user:{id:'old-account'},activity:[],pending:[],busy:new Set()},saved=new Map();let finish;
 const context={model,state,crypto:{randomUUID:()=>mac},online:()=>true,Date,Error,Set,render:()=>{},notice:()=>{},settled:()=>{throw Error('Old reply must not settle');},remember:record=>{saved.set(state.user.id,[record]);state.pending.push(record);},api:()=>new Promise((resolve,reject)=>{finish=()=>reject(Object.assign(Error('Account changed'),{discarded:true}));})};
 vm.runInNewContext(request+';globalThis.run=requestNative;',context);
 const pending=context.run('system.info',{},{});assert.equal(saved.get('old-account').length,1);
 model.resetSession();state.user={id:'new-account'};state.pending=[];state.activity=[];state.busy=new Set([win]);finish();await pending;
 assert.equal(saved.has('new-account'),false);assert.equal(state.pending.length,0);assert.equal(state.busy.has(win),true);
});
test('a delayed catalog cannot retarget the selected computer or populate its actions',()=>{
 const m=new WorkspaceModel();m.devices=[{id:win,status:'online'},{id:mac,status:'online'}];const first=m.select(win),second=m.select(mac);
 assert.equal(m.acceptCatalog({device:{id:win},tools:[{name:'windows.only'}]},first),false);assert.deepEqual(m.tools,[]);
 assert.equal(m.acceptCatalog({device:{id:win},tools:[{name:'wrong.target'}]},second),false);
 assert.equal(m.acceptCatalog({device:{id:mac},tools:[{name:'mac.only'}]},second),true);assert.equal(m.canSend(win,true),false);assert.equal(m.canSend(mac,true),true);assert.equal(m.canSend(mac,false),false);
});
test('remote-control URL must be an HTTPS Mesh node handoff, never a script or credential URL',()=>{
 const url=`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`;
 assert.equal(safeRemoteControlUrl(url),url);
 for(const value of ['javascript:alert(1)',url.replace('https://','https://user:pass@'),url+'&login=secret',url+'#token',url.replace('gotonode=','node='),url.replace('hide=31','hide=15')])assert.equal(safeRemoteControlUrl(value),null);
});
test('standalone MeshCentral portal URL uses an encoded node suffix, not a full control ID',()=>{
 const url=`https://remote.example.test/?gotonode=${encodeURIComponent(standaloneSuffix)}&viewmode=11&hide=31`;
 assert.equal(safeRemoteControlUrl(url),url);
 for(const changed of [url.replace(encodeURIComponent(standaloneSuffix),encodeURIComponent('node//'+standaloneSuffix)),url.replace(encodeURIComponent(standaloneSuffix),encodeURIComponent(standaloneSuffix+'?login=secret')),url+'&login=secret']) assert.equal(safeRemoteControlUrl(changed),null);
});
test('a late remote setup reply cannot open a link for a different computer or account',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const request=source.slice(source.indexOf('function priorRemoteHandoff('),source.indexOf('async function selectDevice('));
 const state={remote:null,remoteGeneration:0},model={selectedId:win,sessionGeneration:1,acceptsSession(n){return n===this.sessionGeneration;}};
 const pending=[];const context={state,model,online:()=>true,render:()=>{},encodeURIComponent,safeRemoteControlUrl,safeMeshPortalUrl,api:()=>new Promise(resolve=>pending.push(resolve))};
 vm.runInNewContext(request+';globalThis.load=loadRemoteControl;',context);
 const first=context.load(win);model.selectedId=mac;const second=context.load(mac);
 pending[0]({deviceId:win,launchable:true,url:'https://wrong.example'});await first;
 assert.equal(state.remote.deviceId,mac);assert.equal(state.remote.state,'loading');
 pending[1]({deviceId:mac,launchable:true,url:'https://right.example'});await second;
 assert.equal(state.remote.deviceId,mac);
 model.sessionGeneration++;const third=context.load(mac);state.remoteGeneration++;state.remote=null;pending[2]({deviceId:mac,launchable:true,url:'https://old-account.example'});await third;
 assert.equal(state.remote,null);
});
test('a transient remote setup failure preserves only a prior same-device handoff',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const request=source.slice(source.indexOf('function priorRemoteHandoff('),source.indexOf('async function selectDevice('));
 const prior={deviceId:win,state:'provider_signin_required',launchable:true,embeddable:false,url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`};
 const state={remote:prior,remoteGeneration:0,remoteFrameDeviceId:null};
 const model={selectedId:win,sessionGeneration:1,acceptsSession(n){return n===this.sessionGeneration;}};
 let failure=Object.assign(Error('CONNECTION_DATABASE_UNAVAILABLE'),{status:503});
 const context={state,model,online:()=>true,render:()=>{},encodeURIComponent,safeRemoteControlUrl,safeMeshPortalUrl,api:async()=>{throw failure;}};
 vm.runInNewContext(request+';globalThis.load=loadRemoteControl;',context);
 await context.load(win);
 assert.equal(state.remote.url,prior.url);
 assert.equal(state.remote.refreshState,'unavailable');
 failure=Object.assign(Error('DEVICE_UNKNOWN'),{status:400});
 await context.load(win);
 assert.equal(state.remote.state,'unavailable');
 assert.equal(state.remote.url,undefined);
 state.remote=prior;failure=null;
 let response={deviceId:win,state:'not_enrolled',launchable:false};
 context.api=async()=>response;
 await context.load(win);
 assert.equal(state.remote.state,'not_enrolled');
 assert.equal(state.remote.url,undefined);
 state.remote=prior;response={deviceId:mac,state:'provider_signin_required',launchable:true,url:prior.url};
 await context.load(win);
 assert.equal(state.remote.state,'unavailable');
 assert.equal(state.remote.url,undefined);
});
test('selecting the same device retains a prior handoff, while changing target clears it',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const selection=source.slice(source.indexOf('function priorRemoteHandoff('),source.indexOf('async function loadRemoteControl('))+source.slice(source.indexOf('async function selectDevice('),source.indexOf('async function refresh('));
 const model=new WorkspaceModel();model.devices=[{id:win,status:'online'},{id:mac,status:'online'}];model.select(win);
 const prior={deviceId:win,state:'provider_signin_required',launchable:true,url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`};
 const state={remote:prior,remoteGeneration:0,remoteFrameDeviceId:null,fileReadGeneration:0,result:null};
 const files={deviceId:win,select(id){this.deviceId=id;}};
 const context={state,model,files,route:()=> 'remote',savePref:()=>{},render:()=>{},online:()=>true,safeRemoteControlUrl,safeMeshPortalUrl,encodeURIComponent,loadRemoteControl:()=>{},notice:()=>{},api:async()=>({device:{id:model.selectedId},tools:[]})};
 vm.runInNewContext(selection+';globalThis.select=selectDevice;',context);
 await context.select(win);
 assert.equal(state.remote?.url,prior.url);
 await context.select(mac);
 assert.equal(state.remote,null);
});
test('an authoritative device-list removal clears a previously loaded handoff',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const refresh=source.slice(source.indexOf('async function refresh('),source.indexOf('function remember('));
 const model=new WorkspaceModel();model.devices=[{id:win,status:'online'}];model.select(win);
 const state={authenticated:true,user:null,workspace:null,dataState:'current',remote:{deviceId:win,state:'provider_signin_required',launchable:true,url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`},remoteGeneration:0,remoteFrameDeviceId:null};
 const button={disabled:false};
 const context={state,model,navigator:{onLine:true},$:()=>button,pref:()=>null,render:()=>{},notice:()=>{},selectDevice:async()=>{},api:async path=>path==='devices'?{devices:[{id:mac,status:'online'}],observedAt:new Date().toISOString()}:{}};
 vm.runInNewContext(refresh+';globalThis.refresh=refresh;',context);
 await context.refresh();
 assert.equal(state.remote,null);
 assert.equal(state.remoteGeneration,1);
 assert.equal(button.disabled,false);
});
test('remote-control page offers a mapped offline computer but never claims Mesh readiness',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const page=source.slice(source.indexOf('function remoteControlPage()'),source.indexOf('function help()'));
 const state={remote:{deviceId:win,state:'provider_signin_required',launchable:true,embeddable:true,url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`},remoteFrameDeviceId:null};
 const model={selectedId:win,device:{id:win,label:'Fixture PC',status:'online'}};
 let hubOnline=true;
 const context={state,model,online:()=>hubOnline,safeRemoteControlUrl,safeMeshPortalUrl,heading:()=>'',devicePicker:()=>'',icon:()=>'',e:escapeHtml};
 vm.runInNewContext(page+';globalThis.page=remoteControlPage;',context);
 assert.match(context.page(),/href="https:\/\/remote\.example\.test/);
 assert.match(context.page(),/data-embed-remote/);
 assert(!context.page().includes('<iframe'));
 state.remoteFrameDeviceId=win;
 assert.match(context.page(),/<iframe class="remote-control-iframe"/);
 assert.match(context.page(),/src="\/app\/api\/remote-frame\?deviceId=11111111-1111-4111-8111-111111111111"/);
 assert(!context.page().includes('login='));
 assert.match(context.page(),/MeshCentral agent status is unverified/);
 assert.match(context.page(),/When available, a connected AI assistant can use separate Mesh KVM tools/);
 assert.match(context.page(),/does not verify the sidecar, Mesh relay, or assistant tool connection for the selected device/);
 assert.match(context.page(),/The human MeshCentral viewer has its own access controls/);
 assert.doesNotMatch(context.page(),/does not yet let an AI agent drive this MeshCentral session/);
 hubOnline=false;
 assert.match(context.page(),/previously loaded device mapping/);
 assert.match(context.page(),/href="https:\/\/remote\.example\.test/);
 assert.doesNotMatch(context.page(),/data-check-remote(?![^>]*disabled)/);
 state.remote=null;
 assert.doesNotMatch(context.page(),/href="https:\/\/remote\.example\.test/);
 state.remote={deviceId:win,state:'provider_signin_required',launchable:true,embeddable:true,url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31`};
 hubOnline=true;
 model.selectedId=mac;assert(!context.page().includes('href="https://remote.example.test'));
 assert(!context.page().includes('<iframe'));
 model.selectedId=win;model.device.status='offline';assert(context.page().includes('href="https://remote.example.test'));
 assert.match(context.page(),/Personal Commands reports it offline/);
 state.remote.url=`https://remote.example.test/?gotonode=${encodeURIComponent(standaloneSuffix)}&viewmode=11&hide=31`;
 assert.match(context.page(),/gotonode=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA%40%24/);
 model.device.status='online';state.remote.url='javascript:alert(1)';assert(!context.page().includes('href="javascript:'));
 assert(!context.page().includes('<iframe'));
 state.remote={deviceId:win,state:'not_configured',launchable:false};assert(!context.page().includes('href="https://remote.example.test'));
 state.remote={deviceId:win,state:'not_enrolled',launchable:false,providerPortalUrl:'https://remote.example.test/'};
 assert.match(context.page(),/Browse computers in MeshCentral/);
 assert.match(context.page(),/link is not bound to the selected Personal Commands device/);
 assert.match(context.page(),/Personal Commands Stop and Private do not govern this separate human session/);
 assert.match(context.page(),/href="https:\/\/remote\.example\.test\/"/);
 assert.doesNotMatch(context.page(),/Check this device in MeshCentral/);
 hubOnline=false;
 assert.match(context.page(),/previously loaded MeshCentral portal remains available/);
 state.remote.providerPortalUrl='https://remote.example.test/?login=secret';
 assert.doesNotMatch(context.page(),/Browse computers in MeshCentral/);
 model.selectedId=mac;
 state.remote.providerPortalUrl='https://remote.example.test/';
 assert.doesNotMatch(context.page(),/Browse computers in MeshCentral/);
});

test('manual Mesh portal survives only a transient same-device refresh',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const request=source.slice(source.indexOf('function priorRemoteHandoff('),source.indexOf('async function selectDevice('));
 const prior={deviceId:win,state:'not_enrolled',launchable:false,providerPortalUrl:'https://remote.example.test/'};
 const state={remote:prior,remoteGeneration:0,remoteFrameDeviceId:null};
 const model={selectedId:win,sessionGeneration:1,acceptsSession(n){return n===this.sessionGeneration;}};
 let failure=Object.assign(Error('CONNECTION_DATABASE_UNAVAILABLE'),{status:503});
 const context={state,model,online:()=>true,render:()=>{},encodeURIComponent,safeRemoteControlUrl,safeMeshPortalUrl,api:async()=>{throw failure;}};
 vm.runInNewContext(request+';globalThis.load=loadRemoteControl;',context);
 await context.load(win);
 assert.equal(state.remote.providerPortalUrl,prior.providerPortalUrl);
 assert.equal(state.remote.refreshState,'unavailable');
 failure=Object.assign(Error('DEVICE_UNKNOWN'),{status:400});
 await context.load(win);
 assert.equal(state.remote.state,'unavailable');
 assert.equal(state.remote.providerPortalUrl,undefined);
});
test('an active embedded provider view is not discarded by an unrelated status render',async()=>{
 const source=await fs.readFile(new URL('../public/app/app.mjs',import.meta.url),'utf8');
 const renderSource=source.slice(source.indexOf('function render(){'),source.indexOf('async function loadRemoteControl('));
 const main={innerHTML:'owned active provider frame'},network={innerHTML:''},banner={hidden:false};let rebound=0;
 const context={$:selector=>selector==='#main .remote-control-iframe'?{}:selector==='#main'?main:selector==='#network-status'?network:selector==='#offline-banner'?banner:null,
   navigation:()=>{},route:()=> 'remote',navigator:{onLine:true},state:{dataState:'current',authenticated:true,remoteFrameDeviceId:win},model:{selectedId:win},bindMain:()=>{rebound++;}};
 vm.runInNewContext(renderSource+';globalThis.run=render;',context);
 context.run();assert.equal(main.innerHTML,'owned active provider frame');assert.equal(rebound,0);
 assert.equal(banner.hidden,true);
});
test('selection changes, offline devices and incomplete catalogs disable dispatch',()=>{
 const m=new WorkspaceModel();m.devices=[{id:win,status:'offline'}];const generation=m.select(win);assert.equal(m.canSend(win,true),false);m.acceptCatalog({device:{id:win},tools:[]},generation);assert.equal(m.canSend(win,true),false);assert.throws(()=>m.acceptCatalog({device:{id:win}},generation));
});
test('disconnect and reconnect discard delayed device metadata from the previous browser session',async()=>{
 const model=new WorkspaceModel();model.devices=[{id:win,status:'online'}];const catalog=model.select(win),session=model.sessionGeneration;
 let finish;const delayed=new Promise(resolve=>{finish=resolve;}).then(value=>{if(model.acceptsSession(session))model.acceptCatalog(value,catalog);});
 model.resetSession();model.devices=[{id:mac,status:'online'}];const next=model.select(mac);model.acceptCatalog({device:{id:mac},tools:[{name:'current-only'}]},next);
 finish({device:{id:win},tools:[{name:'PRIVATE_OLD_SESSION'}]});await delayed;
 assert.equal(model.selectedId,mac);assert.deepEqual(model.tools,[{name:'current-only'}]);assert.equal(model.acceptsSession(session),false);
 model.resetSession();assert.deepEqual(model.devices,[]);assert.deepEqual(model.tools,[]);assert.equal(model.selectedId,'');
});
test('form arguments preserve Unicode, zero, explicit false, nested input and one operation identity',()=>{
 const schema={properties:{path:{type:'string'},count:{type:'integer'},enabled:{type:'boolean'},options:{type:'object'},args:{type:'array'},operationId:{type:'string'},defaultValue:{type:'string'}}};
 const result=readArguments(new Map([['path','café 日本語'],['count','0'],['enabled','false'],['options','{"mode":"exact"}'],['args','["a b"]'],['defaultValue','']]),schema,mac);
 assert.deepEqual(result,{path:'café 日本語',count:0,enabled:false,options:{mode:'exact'},args:['a b'],operationId:mac});
 assert.throws(()=>readArguments(new Map([['options','{bad']]),schema,mac),/valid JSON/);
});
test('pending restoration contains receipt metadata only, excludes stale, malformed and future records',()=>{
 const now=Date.now(),valid={deviceId:win,requestId:mac,tool:'filesystem.write',startedAt:now,args:{content:'PRIVATE'},key:'PRIVATE',result:'PRIVATE'};
 assert.deepEqual(pendingRecords([valid],now),[{deviceId:win,requestId:mac,tool:'filesystem.write',startedAt:now}]);
 assert.deepEqual(pendingRecords([{...valid,startedAt:now-86400001},{...valid,deviceId:'-'.repeat(36)},{...valid,startedAt:now+120000}],now),[]);
});
test('an absent or unknown receipt never settles an action whose outcome is still uncertain',()=>{
 for(const response of [{receipt:null},{receipt:{state:'unknown'}},{receipt:{state:'dispatched'}},{result:{requestState:'unknown'}},{effectOutcome:'unknown',error:{code:'REPLY_LOST'}}])assert.deepEqual(responseState(response),{pending:true,failed:false});
 assert.deepEqual(responseState({receipt:{state:'completed',result:{ok:true}}}),{pending:false,failed:false});
 assert.deepEqual(responseState({receipt:{state:'failed',result:{error:{code:'STOPPED'}}}}),{pending:false,failed:true});
});
test('native and page content is escaped before insertion into the workspace',()=>{
 const escaped=escapeHtml('<img src=x onerror="alert(1)">&\'');assert(!escaped.includes('<img'));assert.match(escaped,/&lt;img/);assert.match(escaped,/&quot;/);assert.equal(groups.filter(g=>g.pattern.test('documents.read')).length,1);
});
async function workerFixture(){
 const handlers={},puts=[],adds=[],deleted=[],cached={kind:'generic-shell'},opened=[];
 const context={URL,Set,Promise,Response,self:{location:{origin:'https://workspace.invalid'},clients:{claim:async()=>{}},addEventListener:(event,handler)=>handlers[event]=handler},fetch:async()=>({ok:true,type:'basic',clone:()=>({generic:true})}),caches:{open:async name=>{opened.push(name);return {addAll:async values=>adds.push(...values),put:async(...args)=>puts.push(args),match:async()=>cached};},keys:async()=>['pc-workspace-shell-old','another-app-cache'],delete:async key=>deleted.push(key)}};
 vm.runInNewContext(await fs.readFile(new URL('../public/app/sw.js',import.meta.url),'utf8'),context);
 return {context,handlers,puts,adds,deleted,cached,opened};
}
test('service worker never intercepts API, mutations, query secrets or other origins',async()=>{
 const f=await workerFixture();
 for(const [url,method]of [['https://workspace.invalid/app/api/devices','GET'],['https://workspace.invalid/app/api/call','POST'],['https://workspace.invalid/app/','POST'],['https://workspace.invalid/app/?key=PRIVATE','GET'],['https://other.invalid/app/','GET'],['https://workspace.invalid/media/files-walkthrough.mp4','GET'],['https://workspace.invalid/media/files.jpg','GET']]){let intercepted=false;f.handlers.fetch({request:{url,method,mode:'cors'},respondWith:()=>{intercepted=true;}});assert.equal(intercepted,false);}
 assert.equal(f.puts.length,0);
});
test('offline fallback serves only the generic shell and never queues an action',async()=>{
 const f=await workerFixture();f.context.fetch=async()=>{throw Error('OFFLINE');};let response;
 f.handlers.fetch({request:{url:'https://workspace.invalid/app/',method:'GET',mode:'navigate'},respondWith:p=>{response=p;},waitUntil:()=>{}});
 assert.equal(await response,f.cached);assert.equal(f.puts.length,0);
});
test('only the credential-free versioned entry uses fresh online HTML and a generic offline fallback',async()=>{
 const f=await workerFixture(),fresh={kind:'new-index'};let fetched=0,response;f.context.fetch=async()=>{fetched++;return fresh;};
 const request={url:'https://workspace.invalid/app/?app=1',method:'GET',mode:'navigate'};
 f.handlers.fetch({request,respondWith:p=>{response=p;}});assert.equal(await response,fresh);assert.equal(fetched,1);assert.equal(f.puts.length,0);
 f.context.fetch=async()=>{throw Error('OFFLINE');};f.handlers.fetch({request,respondWith:p=>{response=p;}});assert.equal(await response,f.cached);assert.equal(f.puts.length,0);
 for(const url of ['https://workspace.invalid/app/?app=1&token=PRIVATE','https://workspace.invalid/app/?app=2','https://workspace.invalid/app/api/session?app=1']){let intercepted=false;f.handlers.fetch({request:{...request,url},respondWith:()=>{intercepted=true;}});assert.equal(intercepted,false);}
});
test('the online entry loads a complete immutable app module group and keeps the installed app identity',async()=>{
 const html=await fs.readFile(new URL('../public/app/index.html',import.meta.url),'utf8'),match=html.match(/src="(\/app\/releases\/[a-f0-9]{20}\/app\.mjs)"/);assert(match);
 const directory=match[1].slice(1,match[1].lastIndexOf('/')+1);
 for(const name of ['app.mjs','model.mjs','flows.mjs','styles.css'])assert.equal((await fs.readFile(new URL('../public/'+directory+name,import.meta.url),'utf8')).replaceAll('\r\n','\n'),(await fs.readFile(new URL('../public/app/'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n'));
 const manifest=JSON.parse(await fs.readFile(new URL('../public/app/manifest.webmanifest',import.meta.url),'utf8'));assert.equal(manifest.id,'/app/');assert.equal(manifest.scope,'/app/');assert.equal(manifest.start_url,'/app/?app=1');
 assert(html.includes('href="/app/?app=1"'));
});
test('one cached release never fetches a different server module into its cohort',async()=>{
 const f=await workerFixture();let fetched=false,response;f.context.fetch=async()=>{fetched=true;return {kind:'different-build'};};
 f.handlers.fetch({request:{url:'https://workspace.invalid/app/app.mjs',method:'GET',mode:'cors'},respondWith:p=>{response=p;}});
 assert.equal(await response,f.cached);assert.equal(fetched,false);assert.equal(f.opened.length,1);assert.match(f.opened[0],/^pc-workspace-shell-[a-f0-9]{20}$/);
});
test('every precached asset exists and cache activation preserves unrelated apps',async()=>{
 const f=await workerFixture();let installed;f.handlers.install({waitUntil:p=>{installed=p;}});await installed;
 assert(!f.adds.some(path=>path.includes('/api/')||path.includes('?')));
 for(const pathname of f.adds){const local=pathname==='/app/'?'app/index.html':pathname.slice(1);assert((await fs.stat(new URL('../public/'+local,import.meta.url))).isFile(),pathname);}
 let activated;f.handlers.activate({waitUntil:p=>{activated=p;}});await activated;assert.deepEqual(f.deleted,['pc-workspace-shell-old']);
});
