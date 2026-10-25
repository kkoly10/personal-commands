import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {tempConfig} from './helpers.mjs';import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
const owner='hub-'+'b'.repeat(64),args={operationId:'maintenance-runtime-owned-001',plan:'probe'};
async function fixture(t){
 const config=await tempConfig({mode:'full',enableHostShell:true,platform:'win32'});
 const cloud=windowsCloudRuntime(config,{deviceToken:'synthetic-device-token-for-owned-fixture'});await cloud.agent.init();
 const manager=cloud.agent.registry.maintenance,host=path.join(config.__root,'fixture-host');await fs.writeFile(host,'fixture only, not executed');manager.hostPath=host;
 manager.probe=async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345'});
 let launches=0;manager.launch=()=>{launches++;return {pid:null,stopLauncher:()=>{}};};
 t.after(async()=>{await cloud.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const call=(tool,a)=>cloud.call(tool,a,{clientId:owner});
 return {cloud,manager,config,call,launches:()=>launches};
}
test('authenticated cloud maintenance cancel targets the existing run without a cross-tool idempotency conflict',async t=>{
 const f=await fixture(t);await f.call('system.maintenance.run',args);
 const cancelled=await f.call('system.maintenance.cancel',{operationId:args.operationId});
 assert.equal(cancelled.cancellationRequested,true);assert.equal(f.launches(),1);
 const root=f.manager.root(f.manager.key(args.operationId,{ownerClientId:owner}));assert.equal(await fs.readFile(path.join(root,'cancel'),'utf8'),'cancelled');
 const again=await f.call('system.maintenance.cancel',{operationId:args.operationId});assert.equal(again.cancellationRequested,true);assert.equal(f.launches(),1);
});
test('authenticated maintenance replay observes completion rather than returning the first submitted snapshot',async t=>{
 const f=await fixture(t);const first=await f.call('system.maintenance.run',args);assert.equal(first.state,'submitted');
 const {root,request}=await f.manager.request(args.operationId,{ownerClientId:owner});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id:request.id,fingerprint:request.fingerprint,plan:'probe',state:'completed',elevatedObserved:true,steps:[]}));
 const replay=await f.call('system.maintenance.run',args);assert.equal(replay.state,'completed');assert.equal(replay.idempotentReplay,true);assert.equal(f.launches(),1);
});
test('authenticated background authority survives a returned call and still cancels on client revocation',async t=>{
 const f=await fixture(t);await f.call('system.maintenance.run',args);await f.manager.renewLeases();assert.equal(f.manager.active.size,1);
 const root=f.manager.root(f.manager.key(args.operationId,{ownerClientId:owner}));assert.equal(await fs.stat(path.join(root,'cancel')).catch(()=>null),null);
 f.cloud.agent.revokeClient(owner);assert.equal(await fs.readFile(path.join(root,'cancel'),'utf8'),'cancelled');
});
