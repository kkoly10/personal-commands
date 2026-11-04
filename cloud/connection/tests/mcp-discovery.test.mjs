import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {connectionMcpHandler} from '../src/mcp.mjs';
import {content} from '../src/mcp.mjs';
import fs from 'node:fs/promises';import path from 'node:path';
import {tempConfig} from '../../../agent/tests/helpers.mjs';
import {SearchManager,searchProperties} from '../../../agent/src/search-manager.mjs';
const mac='11111111-1111-4111-8111-111111111111',win='22222222-2222-4222-8222-222222222222';
async function fixture(t,changes={},options={}){
 const calls=[],rows=[{id:mac,label:'Mac',platform:'darwin',status:'online',capabilities:['system.health']},{id:win,label:'Windows',platform:'win32',status:'online',capabilities:['system.info'],token:'MUST_NOT_RETURN'},{id:'33333333-3333-4333-8333-333333333333',label:'Retired',status:'revoked'}];
 const store={list:async()=>rows,call:async a=>{calls.push(a);return a.tool==='agent.capabilities'?{tools:[{name:'system.health'}]}:{ok:true};},...changes};
 const handler=connectionMcpHandler(store,{defaultDeviceId:mac,ownerToken:'synthetic-owner-token',...options}),server=http.createServer((req,res)=>handler(req,res));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const rpc=async(method,params={})=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const text=await r.text();assert.equal(r.status,200,text);return JSON.parse(text.includes('data:')?text.split('\n').findLast(x=>x.startsWith('data:')).slice(5):text);};
 const call=async(name,args={})=>{const wire=await rpc('tools/call',{name,arguments:args});return {wire:wire.result,value:JSON.parse(wire.result.content.filter(c=>c.type==='text').at(-1).text)};};return {rpc,call,calls,rows,store};
}
test('hub initialization and fresh tool listing explain explicit multi-computer routing',async t=>{const f=await fixture(t);const hello=await f.rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fixture',version:'1'}});assert.match(hello.result.instructions,/multi-computer cloud hub/);assert.match(hello.result.instructions,/phone.*Mac Chrome.*browser\.list_tabs/s);assert.match(hello.result.instructions,/args:\{browser:"Google Chrome"\}/);assert.match(hello.result.instructions,/rejects an omitted Mac browser before dispatch/);assert.match(hello.result.instructions,/Verify the result browser is exactly "Google Chrome"/);assert.match(hello.result.instructions,/existing Windows Chrome tabs/);assert.match(hello.result.instructions,/separate managed browser profile/);const listed=await f.rpc('tools/list');assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/Mac Chrome tabs.*browser\.list_tabs/);assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/args:\{browser:"Google Chrome"\}/);assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/omitted Mac browser is rejected before dispatch/);assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/Verify the returned browser is "Google Chrome"/);assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/existing Windows Chrome tabs/);assert.match(listed.result.tools.find(x=>x.name==='browser.list_tabs').description,/already-open Mac Chrome tabs from any chat device/);assert.match(listed.result.tools.find(x=>x.name==='browser.list_tabs').description,/pass \{browser:"Google Chrome"\}/);});
test('compact hub also explains how to inspect existing Chrome from a phone chat',async t=>{
 const f=await fixture(t,{}, {surface:'hub'});
 const hello=await f.rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fixture',version:'1'}});
 assert.match(hello.result.instructions,/phone.*browser\.list_tabs/s);
 assert.match(hello.result.instructions,/args:\{browser:"Google Chrome"\}/);
 const listed=await f.rpc('tools/list');
 assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/Mac.*browser\.list_tabs/);
 assert.match(listed.result.tools.find(x=>x.name==='devices.call').description,/omitted Mac browser is rejected before dispatch/);
});
test('omitted Mac browser cannot silently return Safari; explicit Safari and Chrome preserve their own tabs',async t=>{
 const tabs={browser:'Google Chrome',complete:true,totalTabs:2,instances:[{pid:1234,tabs:[{title:'Outlook',url:'https://outlook.office.com/'},{title:'SharePoint',url:'https://example.sharepoint.com/'}]}]};
 const f=await fixture(t,{call:async a=>{f.calls.push(a);return a.args.browser==='Google Chrome'?tabs:{browser:'Safari',complete:true,totalTabs:0,instances:[],tabs:[]};}});
 for(const [name,args] of [['devices.call',{deviceId:mac,tool:'browser.list_tabs'}],['browser.list_tabs',{}]]){
  const {wire,value}=await f.call(name,args);
  assert.equal(wire.isError,true);assert.equal(value.error.code,'BROWSER_SELECTION_REQUIRED');assert.equal(value.effectOutcome,'not_started');assert.deepEqual(value.availableBrowsers,['Safari','Google Chrome','Chromium','Brave Browser','Microsoft Edge']);assert.match(value.instruction,/Google Chrome/);
 }assert.equal(f.calls.length,0);
 const safari=(await f.call('devices.call',{deviceId:mac,tool:'browser.list_tabs',args:{browser:'Safari'}})).value;
 assert.equal(safari.browser,'Safari');assert.equal(safari.totalTabs,0);
 const routed=(await f.call('devices.call',{deviceId:mac,tool:'browser.list_tabs',args:{browser:'Google Chrome'}})).value;
 assert.deepEqual(routed,tabs);
 assert.deepEqual((await f.call('browser.list_tabs',{browser:'Google Chrome'})).value,tabs);
 assert.deepEqual(f.calls.map(a=>({deviceId:a.deviceId,tool:a.tool,args:a.args})),[{deviceId:mac,tool:'browser.list_tabs',args:{browser:'Safari'}},{deviceId:mac,tool:'browser.list_tabs',args:{browser:'Google Chrome'}},{deviceId:mac,tool:'browser.list_tabs',args:{browser:'Google Chrome'}}]);
 const windows=(await f.call('devices.call',{deviceId:win,tool:'browser.list_tabs'})).value;
 assert.equal(windows.browser,'Safari');assert.equal(f.calls.at(-1).deviceId,win);
});
test('old capability calls retain native tools and reveal Windows without exposing device credentials',async t=>{const f=await fixture(t);const {value}=await f.call('agent.capabilities');assert.deepEqual(value.tools,[{name:'system.health'}]);assert.equal(value.connection.devices.length,2);assert(value.connection.devices.some(d=>d.deviceId===win));assert.equal(value.connection.originalToolsDeviceId,mac);assert.equal(value.connection.routingTool,'devices.call');assert(!JSON.stringify(value).includes('MUST_NOT_RETURN'));assert.deepEqual(f.calls.map(x=>x.deviceId),[mac]);});
test('Mac offline remains an error but does not hide independently online Windows',async t=>{const f=await fixture(t,{call:async()=>{throw Object.assign(Error('offline'),{code:'DEVICE_OFFLINE'});}});const {wire,value}=await f.call('system.health');assert.equal(wire.isError,true);assert.equal(value.error.code,'DEVICE_OFFLINE');assert(value.connection.devices.some(d=>d.deviceId===win&&d.status==='online'));assert.equal(value.ok,undefined);});
test('Mac privacy refusal remains a refusal; hub discovery reveals no Mac screen or native tool data',async t=>{const f=await fixture(t,{call:async()=>({error:{code:'PRIVATE_HUMAN_ACTIVE'}})});const {wire,value}=await f.call('agent.capabilities');assert.equal(wire.isError,true);assert.equal(value.error.code,'PRIVATE_HUMAN_ACTIVE');assert.equal(value.tools,undefined);assert.equal(value.connection.devices.length,2);});
test('a discovery outage does not turn successful Mac health into a missing-Windows claim',async t=>{const f=await fixture(t);let lists=0;f.store.list=async()=>{if(++lists===1)return f.rows;throw Error('private backend detail');};const {value}=await f.call('system.health');assert.equal(value.ok,true);assert.equal(value.connection.discovery,'unavailable');assert.equal(value.connection.devices,undefined);assert(!JSON.stringify(value).includes('private backend detail'));});
test('legacy write calls preserve their Mac target and never choose Windows implicitly',async t=>{const f=await fixture(t);const args={path:'/synthetic/file',content:'synthetic'};const {value}=await f.call('filesystem.write',args);assert.equal(value.connection,undefined);assert.equal(f.calls.length,1);assert.equal(f.calls[0].deviceId,mac);assert.deepEqual(f.calls[0].args,args);});

test('existing capability binding refreshes hub metadata without calling a computer or claiming ChatGPT reload',async t=>{const f=await fixture(t);const described=[];f.store.describe=async id=>{described.push(id);return [{name:id===win?'system.info':'system.health',description:'fixture',inputSchema:{type:'object'}}];};const {value}=await f.call('agent.capabilities',{refreshConnections:true});assert.equal(value.connection.refresh.status,'completed');assert.equal(value.connection.refresh.refreshedDeviceCount,2);assert.equal(value.connection.refresh.chatGptToolCatalogRefreshed,false);assert.deepEqual(described.sort(),[mac,win]);assert.equal(f.calls.length,0);assert.equal(value.connection.devices.find(d=>d.deviceId===win).catalog.toolNames[0],'system.info');assert(!JSON.stringify(value).includes('MUST_NOT_RETURN'));});
test('a later refresh sees a new device and changed schemas through the same registered binding',async t=>{const f=await fixture(t);let schema={type:'object'};f.store.describe=async id=>[{name:id===win?'system.info':'system.health',description:'fixture',inputSchema:schema}];const first=(await f.call('agent.capabilities',{refreshConnections:true})).value;const hash=first.connection.devices.find(d=>d.deviceId===win).catalog.digest;const extra='44444444-4444-4444-8444-444444444444';f.rows.push({id:extra,label:'New PC',platform:'win32',status:'online',capabilities:['system.health']});schema={type:'object',properties:{changed:{type:'boolean'}}};const second=(await f.call('agent.capabilities',{refreshConnections:true})).value;assert.equal(second.connection.devices.length,3);assert.notEqual(second.connection.devices.find(d=>d.deviceId===win).catalog.digest,hash);assert.equal(f.calls.length,0);});
test('refresh reports per-device catalog failures as partial without leaking backend errors',async t=>{const f=await fixture(t);f.store.describe=async id=>{if(id===win)throw Error('PRIVATE_BACKEND_DETAIL');return [{name:'system.health',description:'fixture',inputSchema:{type:'object'}}];};const {value}=await f.call('agent.capabilities',{refreshConnections:true});assert.equal(value.connection.refresh.status,'partial');assert.equal(value.connection.devices.find(d=>d.deviceId===win).catalog.status,'unavailable');assert(!JSON.stringify(value).includes('PRIVATE_BACKEND_DETAIL'));assert.equal(f.calls.length,0);});
test('refresh discovery failure is an error and never claims it refreshed ChatGPT',async t=>{const f=await fixture(t,{list:async()=>{throw Error('PRIVATE_BACKEND_DETAIL');}});const {wire,value}=await f.call('agent.capabilities',{refreshConnections:true});assert.equal(wire.isError,true);assert.equal(value.error.code,'CONNECTION_DISCOVERY_UNAVAILABLE');assert.equal(value.connection.refresh.chatGptToolCatalogRefreshed,false);assert(!JSON.stringify(value).includes('PRIVATE_BACKEND_DETAIL'));});
test('refresh rejects execution fields and revoked/unknown targets before computer dispatch',async t=>{const f=await fixture(t);for(const args of [{refreshConnections:true,tool:'filesystem.write'},{refreshConnections:'yes'},{refreshConnections:true,deviceId:'not-a-uuid'}]){const {value}=await f.call('agent.capabilities',args);assert.equal(value.error.code,'INVALID_ARGUMENT');}const {value}=await f.call('agent.capabilities',{refreshConnections:true,deviceId:'33333333-3333-4333-8333-333333333333'});assert.equal(value.error.code,'DEVICE_UNKNOWN');assert.equal(f.calls.length,0);});
test('large refreshes bound catalog reads and support an explicit remaining device',async t=>{const f=await fixture(t);for(let i=4;i<24;i++)f.rows.push({id:i.toString(16).padStart(8,'0')+'-4444-4444-8444-444444444444',label:'Fixture '+i,platform:'win32',status:'online',capabilities:['system.health']});let reads=0;f.store.describe=async()=>{reads++;return [{name:'system.health',description:'fixture',inputSchema:{type:'object'}}];};const {value}=await f.call('agent.capabilities',{refreshConnections:true});assert.equal(reads,16);assert.equal(value.connection.refresh.status,'partial');const pending=value.connection.devices.find(d=>d.catalog.status==='not_refreshed');assert(pending);const targeted=(await f.call('agent.capabilities',{refreshConnections:true,deviceId:pending.deviceId})).value;assert.equal(targeted.connection.refresh.status,'completed');assert.equal(targeted.connection.devices.length,1);assert.equal(reads,17);});
test('malformed or duplicate catalog entries never produce a successful refresh',async t=>{const f=await fixture(t);const good={name:'system.info',description:'fixture',inputSchema:{type:'object'}};for(const rows of [[{...good,inputSchema:'invalid'}],[{...good,inputSchema:[]}],[good,good]]){f.store.describe=async()=>rows;const {value}=await f.call('agent.capabilities',{refreshConnections:true,deviceId:win});assert.equal(value.connection.refresh.status,'partial');assert.equal(value.connection.devices[0].catalog.status,'unavailable');}});

test('binary file reads survive the cloud without being mislabeled as images',async t=>{
 const bytes=Buffer.from([0,255,1,0,7]),value={path:'fixture.bin',encoding:'base64',data:bytes.toString('base64'),size:bytes.length};
 for(const tool of ['filesystem.read','dev.http_probe',undefined]){
  const blocks=content(value,tool),body=JSON.parse(blocks[0].text);
  assert.equal(body.data,value.data);assert.equal(body.imageDataReturnedSeparately,undefined);assert.equal(blocks.length,1);
 }
 const f=await fixture(t,{call:async()=>value});
 const result=await f.call('devices.call',{deviceId:win,tool:'filesystem.read',args:{path:'fixture.bin',encoding:'base64'}});
 assert.equal(result.value.data,value.data);
});

test('legacy and explicitly routed screenshots preserve real MCP image blocks',async t=>{
 const value={path:'fixture.png',data:'aGVsbG8=',mimeType:'image/png',bytes:5};
 const f=await fixture(t,{call:async()=>value});
 for(const [name,args] of [['screen.capture',{path:'fixture.png',returnBase64:true}],['devices.call',{deviceId:win,tool:'screen.capture',args:{path:'fixture.png',returnBase64:true}}]]){
  const result=await f.call(name,args),images=result.wire.content.filter(c=>c.type==='image');
  assert.equal(images.length,1);assert.equal(images[0].data,value.data);assert.equal(images[0].mimeType,'image/png');
  assert.equal(result.value.data,undefined);assert.equal(result.value.imageDataReturnedSeparately,true);
 }
});

test('device dispatch normalizes UTF-8 files and task results using the selected native tool',async t=>{
 const f=await fixture(t,{call:async a=>a.tool==='task.run'?{results:[{encoding:'utf8',content:'task café'}]}:{encoding:'utf8',content:'file café'}});
 const file=await f.call('devices.call',{deviceId:win,tool:'filesystem.read',args:{path:'fixture'}});
 assert.equal(file.value.text,'file café');assert.equal(file.value.content,undefined);
 const task=await f.call('devices.call',{deviceId:win,tool:'task.run',args:{operationId:'fixture-task',steps:[]}});
 assert.equal(task.value.results[0].text,'task café');assert.equal(task.value.results[0].content,undefined);
});

test('image-like arbitrary tool data is retained and never silently discarded',()=>{
 for(const mimeType of [undefined,'application/octet-stream','image/svg+xml']){
  const value={data:'aGVsbG8=',mimeType};const blocks=content(value,'filesystem.read');
  assert.equal(JSON.parse(blocks[0].text).data,value.data);assert.equal(blocks.length,1);
 }
});

test('lost database responses preserve a read-only receipt path through the actual MCP protocol',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444';
 const f=await fixture(t,{call:async()=>{throw Object.assign(Error('PRIVATE_DATABASE_DETAIL'),{code:'CONNECTION_DATABASE_TIMEOUT',requestId,deviceId:win,effectOutcome:'unknown'});}});
 const {wire,value}=await f.call('devices.call',{deviceId:win,tool:'filesystem.write',args:{path:'synthetic-owned-file',content:'fixture'},requestId});
 assert.equal(wire.isError,true);assert.equal(value.requestId,requestId);assert.equal(value.effectOutcome,'unknown');assert.deepEqual(value.reconciliation,{tool:'devices.receipt',arguments:{deviceId:win,requestId}});assert(!JSON.stringify(value).includes('PRIVATE_DATABASE_DETAIL'));
});
test('Mesh MCP call is independent of device discovery and binds the verified owner principal',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444',seen=[];
 const f=await fixture(t,{list:async()=>{throw Error('DATABASE_OFFLINE');},call:async()=>{throw Error('MUST_NOT_USE_DEVICE_DISPATCH');}},
  {meshRecovery:{async call(value){seen.push(value);return {deviceId:win,requestId,tool:'system.health',result:{healthy:true},effectOutcome:'completed',targetReplyVerified:true};}}});
 const {wire,value}=await f.call('mesh.recovery.call',{deviceId:win,requestId,tool:'system.health',args:{}});
 assert.equal(wire.isError,undefined);assert.equal(value.result.healthy,true);assert.equal(seen.length,1);
 assert.match(seen[0].principal,/^[a-f0-9]{64}$/);assert.equal(seen[0].deviceId,win);assert.equal(f.calls.length,0);
});
test('Mesh MCP uncertain effect never points to the unavailable database receipt',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444';
 const f=await fixture(t,{list:async()=>{throw Error('DATABASE_OFFLINE');}},
  {meshRecovery:{async call(){throw Object.assign(Error('private detail'),{code:'MESH_RPC_TIMEOUT',effectOutcome:'unknown',deviceId:win,requestId});}}});
 const {wire,value}=await f.call('mesh.recovery.call',{deviceId:win,requestId,tool:'system.maintenance.run',args:{plan:'image_check'}});
 assert.equal(wire.isError,true);assert.equal(value.effectOutcome,'unknown');assert.equal(value.requestId,requestId);
 assert.equal(value.reconciliation,undefined);assert(!JSON.stringify(value).includes('private detail'));
});
test('existing devices.call binding uses Mesh only after a predispatch database failure with exact request ID',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444',seen=[];
 const databaseError=()=>Object.assign(Error('private database detail'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
 const f=await fixture(t,{list:async()=>{throw databaseError();},call:async()=>{throw Error('MUST_NOT_DISPATCH');}},
  {meshRecovery:{async call(value){seen.push(value);return {deviceId:win,requestId,tool:'system.info',result:{hostname:'fixture'},effectOutcome:'completed',targetReplyVerified:true};}}});
 const hello=await f.rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fixture',version:'1'}});
 assert.match(hello.result.instructions,/mesh\.recovery\.call/);
 assert.match(hello.result.instructions,/refresh the Personal Commands connection/);
 assert.match(hello.result.instructions,/host safety rejection/);
 const listed=await f.rpc('tools/list');assert(listed.result.tools.some(row=>row.name==='mesh.recovery.call'));
 const {wire,value}=await f.call('devices.call',{deviceId:win,requestId,tool:'system.info',args:{}});
 assert.equal(wire.isError,undefined);assert.equal(value.result.hostname,'fixture');assert.equal(seen.length,1);
 assert.equal(seen[0].deviceId,win);assert.equal(seen[0].requestId,requestId);assert.match(seen[0].principal,/^[a-f0-9]{64}$/);
 const missing=await f.call('devices.call',{deviceId:win,tool:'system.info',args:{}});
 assert.equal(missing.wire.isError,true);assert.equal(missing.value.error.code,'CONNECTION_DATABASE_UNAVAILABLE');assert.equal(seen.length,1);
});
test('an uncertain device-dispatch failure never initiates a Mesh call',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444';let relayCalls=0,dispatchCalls=0;
 const f=await fixture(t,{call:async()=>{dispatchCalls++;throw Object.assign(Error('private'),{code:'CONNECTION_DATABASE_TIMEOUT',requestId,deviceId:win,effectOutcome:'unknown'});}},
  {meshRecovery:{async call(){relayCalls++;throw Error('MUST_NOT_USE_MESH');}}});
 const {wire,value}=await f.call('devices.call',{deviceId:win,requestId,tool:'filesystem.write',args:{path:'owned',content:'value'}});
 assert.equal(wire.isError,true);assert.equal(value.effectOutcome,'unknown');assert.equal(dispatchCalls,1);assert.equal(relayCalls,0);
});
test('predispatch Mesh fallback in an old devices.call binding returns an actual image block',async t=>{
 const requestId='44444444-4444-4444-8444-444444444444',png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082','hex').toString('base64');
 const f=await fixture(t,{list:async()=>{throw Object.assign(Error(),{code:'CONNECTION_DATABASE_UNAVAILABLE'});}},
  {meshRecovery:{async call(){return {deviceId:win,requestId,tool:'screen.capture',result:{mimeType:'image/png',data:png,bytes:68},effectOutcome:'completed',targetReplyVerified:true};}}});
 const {wire,value}=await f.call('devices.call',{deviceId:win,requestId,tool:'screen.capture',args:{path:'owned.png',returnBase64:true}});
 assert.equal(wire.content.filter(block=>block.type==='image').length,1);assert.equal(value.result.imageDataReturnedSeparately,true);
 assert.equal(value.result.data,undefined);
});
test('an old host search schema receives a same-device recovery route to real native cursor results',async t=>{
 const c=await tempConfig(),search=new SearchManager(c),calls=[];t.after(async()=>{await search.close();await fs.rm(c.__root,{recursive:true,force:true});});await fs.writeFile(path.join(c.__root,'a.txt'),'INV-101\nINV-202\nINV-101\n');
 const tools=[{name:'filesystem.search_start',description:'Current regex and context search',inputSchema:{type:'object',properties:searchProperties,required:['path','pattern']}}];
 const f=await fixture(t,{describe:async id=>{assert.equal(id,mac);return tools;},call:async a=>{assert.equal(a.deviceId,mac);calls.push(a);if(a.tool==='filesystem.search')return search.search(a.args,{ownerClientId:a.principal});if(a.tool==='filesystem.search_start')return search.start(a.args,{ownerClientId:a.principal});if(a.tool==='filesystem.search_read')return search.read(a.args,{ownerClientId:a.principal});throw Error('UNEXPECTED_TOOL');}});
 const old={path:c.__root,pattern:'INV-(101|202)',mode:'content',extensions:['.txt'],caseSensitive:true},legacy=(await f.call('filesystem.search',old)).value;
 assert.equal(legacy.regex,false);assert.equal(legacy.resultCount,0);assert.deepEqual(calls[0].args,old);assert.deepEqual(legacy.discovery.capabilities,{tool:'devices.capabilities',arguments:{deviceId:mac}});
 const current=(await f.call('devices.capabilities',legacy.discovery.capabilities.arguments)).value;assert.equal(current.catalogSource,'DEVICE_ANNOUNCEMENT');assert.equal(current.tools[0].inputSchema.properties.regex.type,'boolean');assert.match(current.catalogSha256,/^[a-f0-9]{64}$/);
 const started=(await f.call('devices.call',{deviceId:mac,tool:'filesystem.search_start',args:{...old,regex:true,contextLines:1}})).value;await search.get(started.searchId,{ownerClientId:calls.at(-1).principal}).done;
 const first=(await f.call('devices.call',{deviceId:mac,tool:'filesystem.search_read',args:{searchId:started.searchId,limit:2,offset:0}})).value;
 const second=(await f.call('devices.call',{deviceId:mac,tool:'filesystem.search_read',args:{searchId:started.searchId,limit:2,offset:first.nextOffset}})).value;
 assert.equal(first.results.length,2);assert.equal(second.results.length,1);assert.equal(second.moreAvailable,false);assert.equal(second.workerStopped,true);assert.ok(calls.every(a=>a.deviceId===mac));
});
test('legacy search privacy refusal stays a refusal without a recovery hint or other-device dispatch',async t=>{
 const f=await fixture(t,{call:async()=>({error:{code:'PRIVATE_HUMAN_ACTIVE'}})}),r=await f.call('filesystem.search',{path:'/owned',pattern:'a'});assert.equal(r.wire.isError,true);assert.equal(r.value.error.code,'PRIVATE_HUMAN_ACTIVE');assert.equal(r.value.discovery,undefined);
});
