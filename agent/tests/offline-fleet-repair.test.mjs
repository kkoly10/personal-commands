import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {inventory} from '../src/installation/release-kit.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';
import {repairOfflineFleet,validateOfflineRepairStartup,inspectOfflineRepairHistory,verifyLinuxColdBoundary,offlineRepairSource,offlineRepairRecordLimit} from '../src/companion/offline-fleet-repair.mjs';
import {UpdatingCloudCompanion} from '../src/companion/updating-connection.mjs';
import {parseOfflineRepairArgs} from '../scripts/repair-offline-fleet.mjs';

const targetSource='d'.repeat(40),origin='https://personal-commands-connection.vercel.app',accountId='a'.repeat(64);
const channelText=state=>JSON.stringify({...state,checksum:sha256(canonical(state))})+'\n';
async function write(root,name,value){const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,value,{mode:0o600});return file;}
async function fixture(t){
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-offline-repair-'));
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-offline-repair-'));await fs.rm(root,{recursive:true,force:true});});
 const state=path.join(root,'connection'),runtime=path.join(root,'runtime');for(const dir of [state,runtime])await fs.mkdir(dir,{mode:0o700});
 const packages=[];for(const sourceCommit of [offlineRepairSource,targetSource]){
  const input=path.join(root,'input-'+sourceCommit.slice(0,6)),builds=path.join(root,'build-'+sourceCommit.slice(0,6));await fs.mkdir(input,{mode:0o700});await fs.mkdir(builds,{mode:0o700});
  await write(input,'src/devices/runtime-child.mjs','// inert unit fixture; never executed\n');await write(input,'runtime/node','inert unit runtime');await write(input,'personal-commands','#!/bin/sh\nexit 1\n');
  for(const name of ['supervisor-entry.mjs','supervisor-bootstrap.mjs','supervisor-handoff.mjs','installed-host.mjs','browser-installed-entry.mjs'])await write(input,'src/companion/'+name,'// inert unit fixture\n');
  await write(input,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit,platform:'linux',arch:'x64'}));const files=await inventory(input);await write(input,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
  packages.push(await prepareExecutableReleasePackage(input,{directory:builds,sourceCommit,platform:'linux',arch:'x64'}));
 }
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),connection={url:origin,deviceId:randomUUID(),token:'unit-secret-not-exported-'.repeat(3)};
 const releaseTrust={keys:new Map([['fixture',publicKey]]),accountId,channel:'owner-development',artifactOrigins:[origin],protocolVersion:1,stateVersion:1};
 const manifests=packages.map((built,i)=>({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'fixture-'+i,sourceCommit:i?targetSource:offlineRepairSource,sequence:i+1,channel:'owner-development',accountId,deviceIds:[connection.deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'linux',arch:'x64',format:'tar.gz',url:origin+'/releases/unit-'+i+'.tar.gz',bytes:1,sha256:'b'.repeat(64),treeDigest:built.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]}));
 const sign=m=>signReleaseOffer(m,{keyId:'fixture',privateKey}),offers=manifests.map(sign),offerDigests=offers.map(e=>sha256(Buffer.from(e.payload,'base64'))),custodyId=randomUUID();
 const prior={schemaVersion:1,accountId,deviceId:connection.deviceId,channel:'owner-development',highestSequence:1,highestDigest:offerDigests[0],selected:{input:{root:packages[0].root,envelope:offers[0]},digest:offerDigests[0],custodyId},transition:null};
 const original=channelText(prior);await write(state,'release-channel.json',original);await fs.mkdir(path.join(state,'runtime-dispatch'),{mode:0o700});await fs.mkdir(path.join(state,'runtime-custody'),{mode:0o700});
 const browserId=randomUUID(),browser={sessionId:browserId,owner:'unit-owner',profileId:'unit-profile',openOperationId:'unit-open-operation',state:'closed',controller:'transitioning',operations:[{operationId:'old-uncertain-operation',fingerprint:'e'.repeat(64),state:'unknown'}],downloads:[]};
 const browserFile=await write(runtime,'managed-browser/receipts/'+browserId+'.json',JSON.stringify(browser));
 const config={stateDir:runtime,deviceConnectionStateDir:state,platform:'linux',arch:'x64',runtimeRole:'browser-only-worker',killSwitchFile:path.join(runtime,'KILL_SWITCH'),idempotencyFile:path.join(runtime,'idempotency.jsonl')};
 const cold={cgroup:'/sys/fs/cgroup/system.slice/pc-browser-worker.service',retiredProcesses:[{pid:999998,startTicks:'1'},{pid:999999,startTicks:'2'}]};
 const verifyBoundary=async()=>({kind:'observed-linux-cold-boundary',...cold,observedAt:'2026-10-30T00:00:00.000Z',oldOwnedProcesses:0,browserProcesses:0});
 const options={config,stateDir:state,installedRoot:packages[1].root,envelope:offers[1],releaseTrust,readConnection:async()=>({...connection}),expectedChannelSha256:sha256(original),repairId:randomUUID(),...cold,verifyBoundary};
 const readState=()=>fs.readFile(path.join(state,'release-channel.json'),'utf8').then(JSON.parse);
 return {root,state,runtime,packages,config,connection,releaseTrust,manifests,offers,offerDigests,custodyId,prior,original,browserId,browser,browserFile,options,readState,sign};
}

test('signed offline selection preserves HWM, tombstones and old custody without claiming clean retirement; exact lost ACK reconciles',async t=>{
 const f=await fixture(t),before=await fs.readFile(f.browserFile),history=await inspectOfflineRepairHistory(f.config,f.state);
 const result=await repairOfflineFleet(f.options);assert.equal(result.repaired,true);assert.equal(result.serviceStarted,false);assert.equal(result.cleanRuntimeCustodyClaimed,false);assert.equal(result.highestSequence,2);
 const state=await f.readState();assert.equal(state.selected.operatorRepairId,f.options.repairId);assert.equal(state.selected.custodyId,undefined);assert.equal(state.highestDigest,f.offerDigests[1]);assert.deepEqual(await fs.readFile(f.browserFile),before);
 assert.deepEqual(await inspectOfflineRepairHistory(f.config,f.state),history);assert.equal(await fs.stat(path.join(f.state,'runtime-custody',f.custodyId+'.json')).then(()=>true,()=>false),false);
 const record=JSON.parse(await fs.readFile(path.join(f.state,'operator-cold-repairs',f.options.repairId+'.json')));assert.equal(Buffer.from(record.previousChannel,'base64').toString(),f.original);assert.equal(JSON.stringify(record).includes(f.connection.token),false);
 const again=await repairOfflineFleet(f.options);assert.equal(again.alreadyRepaired,true);assert.deepEqual(await f.readState(),state);
});

test('real device authority excludes a still-running peer and prevents any repair publication',async t=>{
 const f=await fixture(t),peer=new DeviceAuthority(f.config);await peer.acquire();try{await assert.rejects(repairOfflineFleet(f.options),{code:'DEVICE_AUTHORITY_BUSY'});}finally{await peer.release();}assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('only exact fresh signed higher source, account and audience can select the repair target',async t=>{
 for(const change of [f=>({expectedChannelSha256:'0'.repeat(64)}),f=>({envelope:f.sign({...f.manifests[1],deviceIds:[randomUUID()]})}),f=>({envelope:f.sign({...f.manifests[1],accountId:'f'.repeat(64)})}),f=>({envelope:f.offers[0]}),f=>({envelope:{...f.offers[1],signature:'A'.repeat(88)}})]){
  const f=await fixture(t);await assert.rejects(repairOfflineFleet({...f.options,...change(f)}));assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 }
 const f=await fixture(t);await fs.appendFile(path.join(f.packages[1].root,'src/devices/runtime-child.mjs'),'// drift');await assert.rejects(repairOfflineFleet(f.options));assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('every noncompleted global RPC row and every nonclosed browser lifecycle refuses without rewriting history',async t=>{
 for(const state of ['intent','awaiting_delivery','unknown']){const f=await fixture(t),name='c'.repeat(64)+'.json',row={version:1,jobSha256:name.slice(0,-5),dispatchSha256:'d'.repeat(64),generation:1,state};await write(f.state,'runtime-dispatch/'+name,JSON.stringify(row));await assert.rejects(repairOfflineFleet(f.options),{code:'OFFLINE_REPAIR_RPC_UNCONFIRMED'});assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);}
 for(const state of ['opening','ready','recovering','recovery_required','disconnected']){const f=await fixture(t),value=JSON.stringify({...f.browser,state});await fs.writeFile(f.browserFile,value);await assert.rejects(repairOfflineFleet(f.options),{code:'OFFLINE_REPAIR_BROWSER_NOT_CLOSED'});assert.equal(await fs.readFile(f.browserFile,'utf8'),value);}
});

test('Stop, privacy, malformed execution history and cold-proof failure never grant a repair',async t=>{
 const f=await fixture(t);await write(f.runtime,'KILL_SWITCH','owner stop');await assert.rejects(repairOfflineFleet(f.options),{code:'OFFLINE_REPAIR_OWNER_CONTROL_ACTIVE'});
 const g=await fixture(t);await write(g.runtime,'idempotency.jsonl',JSON.stringify({operationId:'missing-required-fields',status:'completed'})+'\n');await assert.rejects(repairOfflineFleet(g.options),{code:'OFFLINE_REPAIR_IDEMPOTENCY_INVALID'});
 const h=await fixture(t);await assert.rejects(repairOfflineFleet({...h.options,verifyBoundary:async()=>{throw Object.assign(Error(),{code:'OFFLINE_REPAIR_OLD_PROCESS_ALIVE'});}}),{code:'OFFLINE_REPAIR_OLD_PROCESS_ALIVE'});
 for(const x of [f,g,h])assert.equal(await fs.readFile(path.join(x.state,'release-channel.json'),'utf8'),x.original);
});

test('a contradictory browser profile owner artifact refuses despite a closed lifecycle tombstone',async t=>{
 const f=await fixture(t),key=sha256(f.browser.owner+'\0'+f.browser.profileId);await write(f.runtime,'managed-browser/'+key+'/profile/SingletonLock','unexpected non-symlink profile owner');
 await assert.rejects(repairOfflineFleet(f.options),{code:'OFFLINE_REPAIR_PROFILE_OWNER_UNCONFIRMED'});assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('a still-live recorded browser profile owner refuses even if the process has no Chrome name',async t=>{
 const f=await fixture(t),key=sha256(f.browser.owner+'\0'+f.browser.profileId);await write(f.runtime,'managed-browser/'+key+'/process.json',JSON.stringify({pid:process.pid,endpoint:'ws://127.0.0.1:1/devtools/browser/unit'}));
 await assert.rejects(repairOfflineFleet(f.options),{code:'OFFLINE_REPAIR_PROFILE_OWNER_ALIVE'});assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('a raced owner-control write is refused after recording intent and before selecting new code',async t=>{
 const f=await fixture(t);let checks=0;const verifyBoundary=async args=>{if(++checks===2)await write(f.runtime,'full-control.json','concurrently changed owner selection');return f.options.verifyBoundary(args);};
 await assert.rejects(repairOfflineFleet({...f.options,verifyBoundary}),{code:'OFFLINE_REPAIR_STATE_CHANGED'});assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('a known failure after immutable intent publication resumes with the same repair ID and unchanged old channel',async t=>{
 const f=await fixture(t);let calls=0;await assert.rejects(repairOfflineFleet({...f.options,verifyBoundary:async args=>{if(++calls===2)throw Object.assign(Error(),{code:'COLD_PROOF_LOST'});return f.options.verifyBoundary(args);}}),{code:'COLD_PROOF_LOST'});
 assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);const record=await fs.readFile(path.join(f.state,'operator-cold-repairs',f.options.repairId+'.json'));
 const result=await repairOfflineFleet(f.options);assert.equal(result.repaired,true);assert.deepEqual(await fs.readFile(path.join(f.state,'operator-cold-repairs',f.options.repairId+'.json')),record);
});

test('publication cannot commit a repair record larger than the startup reader supports',async t=>{
 const f=await fixture(t);await assert.rejects(repairOfflineFleet({...f.options,verifyBoundary:async()=>({...await f.options.verifyBoundary(),observedAt:'x'.repeat(offlineRepairRecordLimit)})}),{code:'OFFLINE_REPAIR_RECORD_TOO_LARGE'});
 assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);assert.equal(await fs.stat(path.join(f.state,'operator-cold-repairs',f.options.repairId+'.json')).then(()=>true,()=>false),false);
});

test('a new channel watermark or global dispatch after repair publication invalidates exact startup authorization',async t=>{
 const f=await fixture(t);await repairOfflineFleet(f.options);const state=await f.readState(),args={config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.releaseTrust,state,verifyBoundary:f.options.verifyBoundary};
 await assert.rejects(validateOfflineRepairStartup({...args,state:{...state,highestSequence:3}}),{code:'OFFLINE_REPAIR_STARTUP_CHANGED'});
 const name='c'.repeat(64)+'.json';await write(f.state,'runtime-dispatch/'+name,JSON.stringify({version:1,jobSha256:name.slice(0,-5),dispatchSha256:'d'.repeat(64),generation:1,state:'completed'}));await assert.rejects(validateOfflineRepairStartup(args),{code:'OFFLINE_REPAIR_HISTORY_CHANGED'});
});

test('repair-bound startup permits only exact pre-enable staged retry; new custody consumes the authorization irrevocably',async t=>{
 const f=await fixture(t);await repairOfflineFleet(f.options);const state=await f.readState(),base={config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.releaseTrust,verifyBoundary:f.options.verifyBoundary};
 assert.equal(await validateOfflineRepairStartup({...base,state}),true);
 const staged={...state,transition:{from:state.selected,to:{input:state.selected.input,digest:state.selected.digest},phase:'staged'}};assert.equal(await validateOfflineRepairStartup({...base,state:staged}),true);
 await assert.rejects(validateOfflineRepairStartup({...base,state:{...staged,transition:{...staged.transition,phase:'prepared'}}}),{code:'OFFLINE_REPAIR_STARTUP_TRANSITION_INVALID'});
 const consumed={...state,selected:{input:state.selected.input,digest:state.selected.digest,custodyId:randomUUID()},transition:null};assert.equal(await validateOfflineRepairStartup({...base,state:consumed}),false);
 await write(f.state,'release-channel.json',channelText((({checksum,...body})=>body)(consumed)));
 const host=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.releaseTrust,hosted:{},verifyTree:async()=>{throw Error('Must refuse before any candidate');},request:async()=>{throw Error('No cloud requests permitted');}});
 await assert.rejects(host.init(),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});assert.equal(host.stateFault,true);assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8')).selected,consumed.selected);
});

test('startup refuses history changes, foreign role and repair-record directory aliases',async t=>{
 const f=await fixture(t);await repairOfflineFleet(f.options);const state=await f.readState(),args={config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.releaseTrust,state,verifyBoundary:f.options.verifyBoundary};
 await fs.appendFile(f.browserFile,' ');await assert.rejects(validateOfflineRepairStartup(args),{code:'OFFLINE_REPAIR_HISTORY_CHANGED'});
 await assert.rejects(validateOfflineRepairStartup({...args,config:{...f.config,platform:'win32'}}),{code:'OFFLINE_REPAIR_LINUX_BROWSER_ONLY'});
 if(process.platform!=='win32'){const folder=path.join(f.state,'operator-cold-repairs'),renamed=folder+'-owned';await fs.rename(folder,renamed);await fs.symlink(renamed,folder);await assert.rejects(validateOfflineRepairStartup(args),{code:'OFFLINE_REPAIR_DIRECTORY_INVALID'});}
});

test('startup rechecks controls after the OS boundary observation before authorizing an initial child',async t=>{
 const f=await fixture(t);await repairOfflineFleet(f.options);const state=await f.readState();
 await assert.rejects(validateOfflineRepairStartup({config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.releaseTrust,state,verifyBoundary:async args=>{await write(f.runtime,'full-control.json','changed during cold observation');return f.options.verifyBoundary(args);}}),{code:'OFFLINE_REPAIR_HISTORY_CHANGED'});
});

test('the native boundary cannot be replaced by an arbitrary empty cgroup or root claims in CLI arguments',async()=>{
 await assert.rejects(verifyLinuxColdBoundary({oldRoot:'/old',targetRoot:'/new',cgroup:'/tmp/not-a-service',retiredProcesses:[]} ),{code:'OFFLINE_REPAIR_COLD_PROOF_REQUIRED'});
 assert.throws(()=>parseOfflineRepairArgs(['--force','true']),{code:'OFFLINE_REPAIR_USAGE'});
});

test('Linux cold history records exact interrupted dispatch bytes without changing the legacy no-residue format',async t=>{
 const f=await fixture(t),name='c'.repeat(64)+'.json',raw=JSON.stringify({version:1,jobSha256:name.slice(0,-5),dispatchSha256:'d'.repeat(64),generation:1,state:'completed',resultSha256:'e'.repeat(64)});
 const file=await write(f.state,'runtime-dispatch/'+name,raw),before=await inspectOfflineRepairHistory(f.config,f.state);
 assert.equal(before.dispatchResidues,undefined);
 const residue=file+'.'+randomUUID()+'.tmp';await fs.writeFile(residue,'',{mode:0o600});
 const after=await inspectOfflineRepairHistory(f.config,f.state);
 assert.deepEqual(after.dispatch,before.dispatch);
 assert.equal(after.dispatchResidues.length,1);assert.equal(after.dispatchResidues[0].bytes,0);
 assert.equal(await fs.readFile(file,'utf8'),raw);
 assert.equal((await fs.stat(residue)).size,0);
});
