import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const source=await fs.readFile(new URL('../scripts/qualify-reconciled-workflows.mjs',import.meta.url),'utf8');
function extract(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a,'Harness boundary changed');return source.slice(a,b);}
const selector=extract('function ref(', '\nasync function act(');
test('browser labels cannot replace the unique editable control',()=>{
 const scope={};vm.runInNewContext(selector+';globalThis.select=ref',scope);
 const nodes=[{name:'Invoice note',role:'StaticText',ref:'label'},{name:'Invoice note',role:'textbox',ref:'input'}];
 assert.equal(scope.select({nodes},'Invoice note','textbox'),'input');
 assert.throws(()=>scope.select({nodes:[...nodes,{...nodes[1],ref:'duplicate'}]},'Invoice note','textbox'));
 assert.throws(()=>scope.select({nodes},'Invoice note','button'));
});
const starter=extract('async function startServer(', '\nasync function stopServer(');
function readiness({wrongDevice=false,ready=true}={}){
 const calls=[],device={hostname:'owned-host',id:'owned-device'};
 const scope={device,root:'owned-fixture',server:null,key:x=>x,delay:async()=>{},URL,console,text:async()=>JSON.stringify({pid:72,url:'http://127.0.0.1:43101',version:1}),call:async(tool,args)=>{calls.push({tool,args});if(tool==='process.start')return {sessionId:'owned-session',pid:42};if(tool==='process.read')return {status:'running',rendered:ready?'READY':''};if(tool==='dev.http_probe')return {status:200,text:JSON.stringify({hostname:device.hostname,deviceId:wrongDevice?'another-device':device.id,version:1})};throw Error('Unexpected test call');}};
 vm.runInNewContext(starter+';globalThis.start=startServer',scope);return {scope,calls};
}
test('Windows wrapper PID can differ from the application while independent readiness still binds its device',async()=>{
 const {scope,calls}=readiness();const value=await scope.start('fixture');assert.equal(value.pid,72);assert.equal(calls.filter(x=>x.tool==='process.start').length,1);assert(calls.some(x=>x.tool==='process.read'));assert(calls.some(x=>x.tool==='dev.http_probe'));
});
test('an API belonging to another computer cannot pass the readiness observer',async()=>{
 const {scope,calls}=readiness({wrongDevice:true});await assert.rejects(scope.start('fixture'),/readiness unverified/);assert.equal(calls.filter(x=>x.tool==='process.start').length,1);
});
test('missing process readiness cannot be replaced by a healthy unrelated URL',async()=>{
 const {scope,calls}=readiness({ready:false});await assert.rejects(scope.start('fixture'),/readiness unverified/);assert.equal(calls.filter(x=>x.tool==='process.start').length,1);assert.equal(calls.filter(x=>x.tool==='dev.http_probe').length,0);
});
test('cleanup observes an already-exited session without repeating its effect',async()=>{
 const stop=extract('async function stopServer(', '\nasync function observe(');let effects=0;const scope={assert,server:{sessionId:'owned-session'},call:async()=>({status:'exited',exitCode:0}),exec:async()=>{effects++;throw Error('Must not execute');},delay:async()=>{}};
 vm.runInNewContext(stop+';globalThis.stop=stopServer',scope);await scope.stop('cleanup');assert.equal(effects,0);assert.equal(scope.server,null);
});
test('final cleanup releases the owned browser before waiting for its API process to exit',()=>{
 const a=source.indexOf("checked('two-local-commits-clean-tree',true)");const tail=source.slice(a,source.indexOf("report.status='passed'",a));assert(a>0);assert(tail.indexOf("'close-browser'")<tail.indexOf("stopServer('stop-v2')"));assert(tail.includes('browser=null'));
});
