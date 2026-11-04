import {windowsHelper} from '../src/platform/windows.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {tempConfig,directoryAlias} from './helpers.mjs';
import {connectCompanion,readConnection,connectionStatus,createCloudCompanion} from '../src/companion/connection.mjs';

const token='synthetic-device-token-'.repeat(3),principal=createHash('sha256').update('synthetic-owner').digest('hex');
const nativeCompanionPlatform=['darwin','win32'].includes(process.platform);
async function fixture(t){
 const config=await tempConfig();t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 t.diagnostic('Owned runtime fixture: '+config.__root);
 const dir=path.join(config.stateDir,'devices/cloud'),file=path.join(config.__root,'connection.pcdevice');
 const invitation={protocolVersion:1,platform:process.platform,url:'https://fixture.example.test',invitation:'synthetic-invitation-'.repeat(3),expiresAt:Date.now()+60000};
 await fs.writeFile(file,JSON.stringify(invitation));return {config,dir,file,invitation};
}
test('one connection file pairs once, saves private credentials and reuses them without another enrollment',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t),deviceId=randomUUID();let calls=0;
 const request=async()=>{calls++;return {deviceId,token};};
 const options={file:f.file,stateDir:f.dir,platform:process.platform,tools:[],request};
 const first=await connectCompanion(options);assert.equal(first.deviceId,deviceId);assert(!JSON.stringify(first).includes(token));
 assert.equal((await readConnection(f.dir)).token,token);if(process.platform!=='win32')assert.equal((await fs.stat(path.join(f.dir,'device.json'))).mode&0o777,0o600);
 else assert(!String(await fs.readFile(path.join(f.dir,'cloud-connection.dpapi'),'utf8')).includes(token));
 assert.equal((await connectCompanion(options)).alreadyConnected,true);assert.equal(calls,1);assert.equal(await fs.readFile(f.file,'utf8'),JSON.stringify(f.invitation));
});
test('bad, expired, wrong-platform and non-TLS invitations never enroll or touch emergency stop',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t);let calls=0;const request=async()=>{calls++;throw Error('MUST_NOT_CALL');};
 for(const patch of [{protocolVersion:2},{expiresAt:0},{platform:'unsupported'},{url:'http://fixture.test'},{url:'https://user:pass@fixture.test'},{url:'https://fixture.test/?token=secret'}]){
  await fs.writeFile(f.file,JSON.stringify({...f.invitation,...patch}));await assert.rejects(connectCompanion({file:f.file,stateDir:f.dir,platform:process.platform,tools:[],request}));
 }assert.equal(calls,0);assert.equal(await fs.access(f.config.killSwitchFile).then(()=>true,()=>false),false);
});
test('a lost pairing ACK remains uncertain across restart and is never blindly repeated',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t);let effects=0;const options={file:f.file,stateDir:f.dir,platform:process.platform,tools:[],request:async()=>{effects++;throw Object.assign(Error('PRIVATE_NETWORK_DETAIL'),{code:'DEVICE_NETWORK_TIMEOUT'});}};
 await assert.rejects(connectCompanion(options),{code:'PAIRING_OUTCOME_UNKNOWN'});await assert.rejects(connectCompanion(options),{code:'PAIRING_OUTCOME_UNKNOWN'});assert.equal(effects,1);
 const status=await connectionStatus(f.dir);assert.equal(status.pairing,'outcome_unknown');assert.equal(status.reachability,'not_probed');assert(!JSON.stringify(status).includes(f.invitation.invitation));assert(!JSON.stringify(status).includes('PRIVATE_NETWORK_DETAIL'));
});
test('status separates cached connection observations from current reachability',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t),deviceId=randomUUID();await connectCompanion({file:f.file,stateDir:f.dir,platform:process.platform,tools:[],request:async()=>({deviceId,token})});
 await fs.writeFile(path.join(f.dir,'connection-status.json'),JSON.stringify({status:'connected',processId:2147483647,updatedAt:'2000-01-01T00:00:00Z'}));
 const status=await connectionStatus(f.dir);assert.equal(status.reachability,'not_probed');assert.equal(status.observationStale,true);assert.equal(status.workerProcessAlive,false);assert(!JSON.stringify(status).includes(token));
});
test('concurrent pairing has one enrollment and symlinked state is refused',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t);let effects=0;const request=async()=>{effects++;await new Promise(r=>setTimeout(r,50));return {deviceId:randomUUID(),token};};
 const results=await Promise.allSettled([1,2].map(()=>connectCompanion({file:f.file,stateDir:f.dir,platform:process.platform,tools:[],request})));
 assert.equal(effects,1);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const link=path.join(f.config.__root,'linked-state');await directoryAlias(f.dir,link);await assert.rejects(connectCompanion({file:f.file,stateDir:link,platform:process.platform,tools:[],request}));assert.equal(effects,1);
});
test('enrollment never overwrites a connection concurrently saved by another existing entry point',{skip:!nativeCompanionPlatform},async t=>{
 const f=await fixture(t),previous={url:f.invitation.url,deviceId:randomUUID(),token:'existing-synthetic-token-'.repeat(3)},bytes=JSON.stringify(previous);
 const storedFile=path.join(f.dir,process.platform==='win32'?'cloud-connection.dpapi':'device.json');
 const storedBytes=process.platform==='win32'?await windowsHelper('secret',bytes,['-Action','protect']):bytes;
 const request=async()=>{await fs.writeFile(storedFile,storedBytes,{mode:0o600,flag:'wx'});return {deviceId:randomUUID(),token};};
 await assert.rejects(connectCompanion({file:f.file,stateDir:f.dir,tools:[],request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 assert.equal(await fs.readFile(storedFile,'utf8'),storedBytes);assert.equal((await readConnection(f.dir)).deviceId,previous.deviceId);
});
test('packaged cloud execution reuses authenticated runtime, policy, stop and durable task outcomes',async t=>{
 const f=await fixture(t),connection={url:'https://fixture.example.test',deviceId:randomUUID(),token},file=path.join(f.config.__root,'result café.txt'),other={clientId:'hub-'+'b'.repeat(64)};
 let nextJob,completed;const request=async(_c,route,{body}={})=>{if(route.endsWith('/announce'))return {};if(route.includes('/poll'))return {job:nextJob};if(route.endsWith('/result')){completed=body;nextJob=null;return {ok:true};}return {};};
 let c=await createCloudCompanion({config:f.config,connection,stateDir:f.dir,request});
 try{
  nextJob={id:randomUUID(),principal,tool:'task.run',args:{operationId:'companion-owned-outcome',steps:[{tool:'filesystem.write',args:{path:file,content:'actual owned café 🧪'}},{tool:'filesystem.read',args:{path:file}}]},deadline:Date.now()+60000};
  await c.worker.once();assert.equal(completed.result.status,'completed');assert.equal(await fs.readFile(file,'utf8'),'actual owned café 🧪');
  await assert.rejects(c.runtime.call('task.status',{operationId:'companion-owned-outcome'},other),{code:'TASK_NOT_FOUND'});
  await c.close();c=await createCloudCompanion({config:f.config,connection,stateDir:f.dir,request});
  const state=await c.runtime.call('task.status',{operationId:'companion-owned-outcome'},{clientId:'hub-'+principal});assert.equal(state.status,'completed');
  // Only disposable state. The live emergency marker is never a test fixture.
  await fs.writeFile(f.config.killSwitchFile,'STOP');nextJob={id:randomUUID(),principal,tool:'filesystem.write',args:{path:file,content:'must not happen'},deadline:Date.now()+60000};
  await c.worker.once();assert.equal(completed.result.error.code,'KILL_SWITCH_ACTIVE');assert.equal(await fs.readFile(file,'utf8'),'actual owned café 🧪');
 }finally{await c.close();}
});
