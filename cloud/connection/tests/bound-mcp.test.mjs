import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';

const mac='11111111-1111-4111-8111-111111111111',win='22222222-2222-4222-8222-222222222222';
const read={name:'filesystem.read',description:'Read an owned fixture',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path'],additionalProperties:false},annotations:{readOnlyHint:true}};
const write={name:'filesystem.write',description:'Write an owned fixture',inputSchema:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content'],additionalProperties:false}};
async function fixture(t){
 const env={PC_DB_TRANSPORT:'synthetic',PC_OWNER_TOKEN:'synthetic-owner',PC_SUPABASE_URL:'https://fixture.invalid',PC_SUPABASE_KEY:'synthetic',PC_DEFAULT_DEVICE_ID:mac};
 const prior=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [k,v]of Object.entries(prior))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const calls=[],receipts=[],rows=[{id:mac,label:'Mac',platform:'darwin',status:'online',capabilities:['facetime.status']},{id:win,label:'Windows',platform:'win32',status:'online',capabilities:[read.name,write.name]}];
 let catalog=[read,write],macCatalog=[],outcome={encoding:'utf8',content:'fixture café'},fault;
 t.mock.method(ConnectionStore.prototype,'list',async()=>rows);
 t.mock.method(ConnectionStore.prototype,'describe',async id=>id===win?catalog:macCatalog);
 t.mock.method(ConnectionStore.prototype,'call',async a=>{calls.push(a);if(fault)throw fault;return {...outcome,requestId:a.requestId,requestState:'completed'};});
 t.mock.method(ConnectionStore.prototype,'receipt',async (...a)=>{receipts.push(a);return {state:'completed',result:{ok:true}};});
 const {default:handler}=await import('../api/index.mjs?bound='+randomUUID());
 const server=http.createServer((req,res)=>handler(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 async function rpc(method,params={},options={}){
  const response=await fetch('http://127.0.0.1:'+server.address().port+(options.path??'/mcp/device/'+win),{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream',...(options.auth===false?{}:{authorization:'Bearer synthetic-owner'})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
  const text=await response.text();return {status:response.status,body:JSON.parse(text.includes('data:')?text.split('\n').findLast(x=>x.startsWith('data:')).slice(5):text)};
 }
 const call=(name,args={},options={})=>rpc('tools/call',{name,arguments:args,...(options.meta?{_meta:options.meta}:{})},options);
 return {rpc,call,calls,receipts,rows,setCatalog:v=>{catalog=v;},setMacCatalog:v=>{macCatalog=v;},setOutcome:v=>{outcome=v;},setFault:v=>{fault=v;}};
}
const value=r=>JSON.parse(r.body.result.content.filter(c=>c.type==='text').at(-1).text);

test('device-bound discovery exposes current exact native schemas without Mac-only tools or dispatch wrapper',async t=>{
 const f=await fixture(t),r=await f.rpc('tools/list');assert.equal(r.status,200);const tools=r.body.result.tools;
 assert.deepEqual(tools.map(x=>x.name).sort(),[read.name,write.name,'connection.receipt'].sort());
 const schema=tools.find(x=>x.name===read.name).inputSchema;assert.equal(schema.properties.path.type,'string');assert(!schema.properties.deviceId);assert(!schema.properties.args);assert.deepEqual(schema.required,['path']);
 assert.equal(f.calls.length,0);
});
test('a normal native call binds Windows, validates native arguments and retains receipt identity',async t=>{
 const f=await fixture(t),requestId=randomUUID(),args={path:'owned-file'};
 const r=await f.call(read.name,args,{meta:{'personalcommands/requestId':requestId}});assert.equal(r.status,200);assert(!r.body.result.isError);assert.equal(value(r).text,'fixture café');
 assert.equal(value(r).deviceId,win);assert.equal(f.calls.length,1);assert.equal(f.calls[0].deviceId,win);assert.equal(f.calls[0].requestId,requestId);assert.deepEqual(f.calls[0].args,args);
 await f.call(write.name,{path:'owned-file',content:7});assert.equal(f.calls.length,1);
});
test('direct Mac browser listing requires explicit browser before dispatch',async t=>{
 const f=await fixture(t),tool={name:'browser.list_tabs',description:'List native Mac browser tabs',inputSchema:{type:'object',properties:{browser:{type:'string'}},additionalProperties:false}};
 f.rows[0].capabilities.push(tool.name);f.setMacCatalog([tool]);f.setOutcome({browser:'Google Chrome',complete:true,tabs:[{title:'Outlook'}]});
 const target={path:'/mcp/device/'+mac};
 const omitted=await f.call(tool.name,{},target);
 assert.equal(omitted.body.result.isError,true);assert.equal(value(omitted).error.code,'BROWSER_SELECTION_REQUIRED');assert.equal(value(omitted).effectOutcome,'not_started');assert.equal(f.calls.length,0);
 const chrome=await f.call(tool.name,{browser:'Google Chrome'},target);
 assert.equal(value(chrome).browser,'Google Chrome');assert.equal(f.calls.length,1);assert.deepEqual(f.calls[0].args,{browser:'Google Chrome'});
 f.setOutcome({browser:'Safari',complete:true,tabs:[]});
 const safari=await f.call(tool.name,{browser:'Safari'},target);
 assert.equal(value(safari).browser,'Safari');assert.equal(f.calls.length,2);assert.deepEqual(f.calls[1].args,{browser:'Safari'});
});
test('compact hub removes legacy schema load while preserving the old endpoint',async t=>{
 const f=await fixture(t),small=await f.rpc('tools/list',{}, {path:'/mcp/hub'}),legacy=await f.rpc('tools/list',{}, {path:'/mcp'});
 assert.equal(small.status,200);assert.equal(small.body.result.tools.length,18);assert(legacy.body.result.tools.length>100);assert(small.body.result.tools.every(x=>x.name.startsWith('devices.')||x.name.startsWith('remote.desktop.')||x.name.startsWith('mesh.kvm.')||['mesh.recovery.inspect','mesh.recovery.call'].includes(x.name)||['browser.workspace','browser.viewer.renew','browser.workspace.executors','browser.workspace.profiles','browser.workspace.recover'].includes(x.name)));assert.equal(small.body.result.tools.find(x=>x.name==='browser.workspace.profiles')._meta.ui.visibility[0],'app');
});
test('exact-name specialization is small, rejects unknown filters and prevents out-of-filter dispatch',async t=>{
 const f=await fixture(t),p='/mcp/device/'+win+'?tools=filesystem.read',r=await f.rpc('tools/list',{}, {path:p});assert.equal(r.status,200);assert.deepEqual(r.body.result.tools.map(x=>x.name).sort(),['connection.receipt',read.name]);
 await f.call(write.name,{path:'owned',content:'blocked'},{path:p});assert.equal(f.calls.length,0);
 assert.equal((await f.rpc('tools/list',{}, {path:p+',no.such.tool'})).status,400);
});
test('authentication, unknown/revoked targets and malformed catalogs cause zero execution',async t=>{
 const f=await fixture(t);assert.equal((await f.rpc('tools/list',{}, {auth:false})).status,401);
 assert.equal((await f.rpc('tools/list',{}, {path:'/mcp/device/'+randomUUID()})).status,400);
 f.rows[1].status='revoked';assert.equal((await f.rpc('tools/list')).status,400);f.rows[1].status='online';
 for(const catalog of [[read,read],[{...read,inputSchema:null}],[{...read,name:'connection.receipt'}],[{...read,inputSchema:{type:'not-a-type'}}]]){
  f.setCatalog(catalog);const listed=await f.rpc('tools/list');assert.equal(listed.status,200);assert.deepEqual(listed.body.result.tools.map(t=>t.name),['connection.receipt']);assert.match(listed.body.result.tools[0].description,/unavailable/);
  const rejected=await f.call(read.name,{path:'owned'});assert(rejected.body.error);
 }assert.equal(f.calls.length,0);
});
test('catalog changes are re-read and offline/privacy failures never route to the Mac',async t=>{
 const f=await fixture(t);await f.rpc('tools/list');f.setCatalog([read]);let r=await f.rpc('tools/list');assert.equal(r.body.result.tools.length,2);
 for(const code of ['DEVICE_OFFLINE','PRIVATE_HUMAN_ACTIVE','KILL_SWITCH_ACTIVE']){
  f.setFault(Object.assign(Error('PRIVATE_DETAIL'),{code}));r=await f.call(read.name,{path:'owned'});assert(r.body.result.isError);assert.equal(value(r).error.code,code);assert.equal(f.calls.at(-1).deviceId,win);
 }
});
test('uncertain effects preserve read-only bound reconciliation; invalid retry metadata never submits',async t=>{
 const f=await fixture(t),requestId=randomUUID();f.setFault(Object.assign(Error('PRIVATE_DETAIL'),{code:'CONNECTION_DATABASE_TIMEOUT',requestId,deviceId:win,effectOutcome:'unknown'}));
 const r=await f.call(write.name,{path:'owned',content:'once'},{meta:{'personalcommands/requestId':requestId}});assert(r.body.result.isError);const result=value(r);assert.equal(result.requestId,requestId);assert.equal(result.reconciliation.tool,'connection.receipt');
 await f.call('connection.receipt',{requestId});assert.equal(f.receipts[0][0],win);assert.equal(f.receipts[0][1],requestId);assert.equal(f.calls.length,1);
 await f.call(write.name,{path:'owned',content:'once'},{meta:{'personalcommands/requestId':'bad'}});assert.equal(f.calls.length,1);
});
test('a broken native catalog cannot strand the receipt of an already attempted effect',async t=>{
 const f=await fixture(t),requestId=randomUUID();f.setCatalog([{...read,inputSchema:null}]);
 const r=await f.call('connection.receipt',{requestId});assert.equal(r.status,200);assert.equal(value(r).state,'completed');assert.equal(f.receipts[0][0],win);assert.equal(f.calls.length,0);
});
test('bound native binary/image results remain intact',async t=>{
 const f=await fixture(t);f.setOutcome({encoding:'base64',data:'aGVsbG8='});assert.equal(value(await f.call(read.name,{path:'owned'})).data,'aGVsbG8=');
 f.rows[1].capabilities.push('screen.capture');f.setCatalog([{...read,name:'screen.capture'}]);f.setOutcome({data:'aGVsbG8=',mimeType:'image/png'});const r=await f.call('screen.capture',{path:'owned'});assert.equal(r.body.result.content.filter(x=>x.type==='image').length,1);
});
test('Vercel wildcard rewrite metadata does not invalidate native discovery or its exact filter',async t=>{
 const f=await fixture(t),p='/mcp/device/'+win+'?path='+encodeURIComponent('device/'+win);
 const listed=await f.rpc('tools/list',{}, {path:p});assert.equal(listed.status,200);assert(listed.body.result.tools.some(t=>t.name===read.name));
 const filtered=await f.rpc('tools/list',{}, {path:p+'&tools=filesystem.read'});assert.equal(filtered.status,200);assert.deepEqual(filtered.body.result.tools.map(t=>t.name).sort(),['connection.receipt',read.name]);
 await f.call(read.name,{path:'owned'},{path:p});assert.equal(f.calls.length,1);assert.equal(f.calls[0].deviceId,win);
});
test('rewrite metadata cannot change the bound target, hide duplicate filters or permit arbitrary query keys',async t=>{
 const f=await fixture(t),p='/mcp/device/'+win;
 for(const query of ['path='+encodeURIComponent('device/'+mac),'path=device%2F'+win+'&path=device%2F'+win,'path=device%2F'+win+'&tools=filesystem.read&tools=filesystem.write','unexpected=fixture']){
  const r=await f.call(read.name,{path:'owned'},{path:p+'?'+query});assert.equal(r.status,400);assert.equal(r.body.error.code,'DEVICE_TOOL_FILTER_INVALID');
 }assert.equal(f.calls.length,0);
});
