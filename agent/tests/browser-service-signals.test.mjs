import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const fixture=fileURLToPath(new URL('./fixtures/browser-service-signal-child.mjs',import.meta.url));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function childFixture(t,mode){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-signal-'))),messages=[],waiters=[];
 const child=fork(fixture,[mode,root],{stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});let stderr='';child.stderr.on('data',data=>stderr+=data);child.stdout.resume();
 child.on('message',message=>{messages.push(message);for(const waiter of [...waiters])if(waiter.event===message.event){waiters.splice(waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(message);}});
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 const event=name=>{const present=messages.find(m=>m.event===name);if(present)return Promise.resolve(present);return new Promise((resolve,reject)=>{const row={event:name,resolve,timer:setTimeout(()=>{waiters.splice(waiters.indexOf(row),1);reject(Error('Missing '+name+'; '+stderr));},5000)};waiters.push(row);});};
 t.after(async()=>{for(const waiter of waiters)clearTimeout(waiter.timer);if(child.exitCode===null&&child.signalCode===null){child.send({action:'fixture-cleanup'});const done=await Promise.race([exited,pause(1000).then(()=>null)]);if(!done){child.kill();await exited;}}await fs.rm(root,{recursive:true,force:true});});
 await event('ready');return {child,root,messages,event,exited};
}
function signal(f,kind='SIGTERM',native=process.platform!=='win32'){if(native)f.child.kill(kind);else f.child.send({action:'signal',signal:kind});}
test('real IPC browser child exits0 only after confirmed retirement and coalesces repeated signals',{timeout:15000},async t=>{
 const f=await childFixture(t,'clean');signal(f);await f.event('retirement-entered');signal(f,'SIGINT');await pause(100);assert.equal(f.child.exitCode,null);
 f.child.send({action:'release'});const retired=await f.event('retirement-result');assert.equal(retired.closed,true);const result=await Promise.race([f.exited,pause(1500).then(()=>({timeout:true}))]);assert.deepEqual(result,{code:0,signal:null});assert.equal(f.messages.filter(m=>m.event==='retirement-entered').length,1);
});
test('real IPC browser child keeps process alive for deferred, failed and unknown retirement',{timeout:15000},async t=>{
 for(const mode of ['defer','reject','unknown']){const f=await childFixture(t,mode);signal(f);await f.event('retirement-entered');await pause(100);assert.equal(f.child.exitCode,null,mode);f.child.send({action:'status'});const status=await f.event('status');assert.equal(status.connected,true);assert.equal(status.calls,1);}
});
test('signal does not overtake the actual supervisor handoff clean journal and IPC send',{timeout:15000},async t=>{
 const f=await childFixture(t,'clean');f.child.send({action:'handoff'});await f.event('handoff-close-entered');signal(f);await pause(100);assert.equal(f.child.exitCode,null);assert.equal(f.messages.filter(m=>m.event==='retirement-entered').length,0);
 f.child.send({action:'release-handoff'});const sent=await f.event('handoff-sent');assert.equal(sent.phase,'clean');assert.deepEqual(await f.exited,{code:0,signal:null});const record=JSON.parse(await fs.readFile(path.join(f.root,'supervisor-handoff.json'),'utf8'));assert.equal(record.phase,'clean');
});
test('a deferred handoff is followed by signal retirement, not a fabricated handoff',{timeout:15000},async t=>{
 const f=await childFixture(t,'clean');f.child.send({action:'handoff'});await f.event('handoff-close-entered');signal(f);await pause(50);assert.equal(f.messages.filter(m=>m.event==='retirement-entered').length,0);f.child.send({action:'release-handoff',closed:false});await f.event('retirement-entered');f.child.send({action:'release'});assert.deepEqual(await f.exited,{code:0,signal:null});const record=JSON.parse(await fs.readFile(path.join(f.root,'supervisor-handoff.json'),'utf8'));assert.equal(record.phase,'deferred');
});
test('unknown handoff retirement is not overridden by a simultaneous signal exit',{timeout:15000},async t=>{
 const f=await childFixture(t,'clean');f.child.send({action:'handoff'});await f.event('handoff-close-entered');signal(f);await pause(50);f.child.send({action:'reject-handoff'});await f.event('handoff-rejected');await pause(100);assert.equal(f.child.exitCode,null);assert.equal(f.messages.filter(m=>m.event==='retirement-entered').length,0);assert.equal(f.messages.filter(m=>m.event==='handoff-sent').length,0);const record=JSON.parse(await fs.readFile(path.join(f.root,'supervisor-handoff.json'),'utf8'));assert.equal(record.phase,'prepared');
});
test('production service closer retains coalesced signal handlers through host close and pending retirement',{timeout:15000},async t=>{
 const f=await childFixture(t,'clean');f.child.send({action:'finish-service'});await f.event('service-close-entered');signal(f);await f.event('retirement-entered');f.child.send({action:'release-service-close'});await pause(50);signal(f,'SIGINT');await pause(100);assert.equal(f.child.exitCode,null);assert.equal(f.messages.filter(m=>m.event==='retirement-entered').length,1);assert.equal(f.messages.filter(m=>m.event==='finish-service-result').length,0);f.child.send({action:'release'});assert.deepEqual(await f.exited,{code:0,signal:null});
});
test('production service closer preserves IPC and signal handlers when host close is deferred, rejected or unknown',{timeout:15000},async t=>{
 for(const mode of ['close-defer','close-reject','close-unknown']){const f=await childFixture(t,mode);f.child.send({action:'finish-service'});await f.event('service-close-entered');const result=await f.event('finish-service-result');assert.equal(result.closed,false);assert.equal(f.child.exitCode,null);signal(f);await f.event('retirement-entered');assert.equal(f.child.exitCode,null);}
});
test('native POSIX SIGTERM is delivered to the same production IPC handler',{skip:process.platform==='win32',timeout:15000},async t=>{
 const f=await childFixture(t,'clean');signal(f,'SIGTERM',true);await f.event('retirement-entered');assert.equal(f.child.exitCode,null);f.child.send({action:'release'});assert.deepEqual(await f.exited,{code:0,signal:null});
});
