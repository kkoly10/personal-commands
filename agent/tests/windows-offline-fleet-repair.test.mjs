import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../src/device-authority.mjs';import {inventory} from '../src/installation/release-kit.mjs';import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';import {signReleaseOffer} from '../src/updates/release-offer.mjs';import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';
import {repairWindowsOfflineFleet as repair,recoverWindowsOfflineFleet as recover,verifyWindowsOfflineRecoveryOffer as preflight,validateWindowsOfflineRepairStartup as validate,inspectWindowsRepairHistory as inspect,windowsOfflineRepairSource as source,windowsOfflineRepairRecordLimit as limit} from '../src/companion/windows-offline-fleet-repair.mjs';import {UpdatingCloudCompanion} from '../src/companion/updating-connection.mjs';
const origin='https://personal-commands-connection.vercel.app',accountId='a'.repeat(64),targetSource='e'.repeat(40),sid='S-1-5-21-1-2-3-1001';
const coordinatorFixtureSource='# owned inert coordinator test fixture\n';
const wire=v=>JSON.stringify({...v,checksum:sha256(canonical(v))})+'\n';
async function write(root,name,value){const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,value,{mode:0o600});return file;}
async function fixture(t,oldSource=source){
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-win-cold-'));t.after(async()=>{assert.equal(path.dirname(await fs.realpath(root)),parent);assert(path.basename(root).startsWith('pc-win-cold-'));await fs.rm(root,{recursive:true,force:true});});
 const state=path.join(root,'connection'),runtime=path.join(root,'runtime');for(const dir of [state,runtime])await fs.mkdir(dir,{mode:0o700});const packages=[];
 for(const sourceCommit of [oldSource,targetSource]){const input=path.join(root,'input-'+sourceCommit.slice(0,6)),build=path.join(root,'build-'+sourceCommit.slice(0,6));for(const d of [input,build])await fs.mkdir(d,{mode:0o700});await write(input,'src/devices/runtime-child.mjs','// inert test, never executed\n');await write(input,'runtime/node.exe','inert test node');await write(input,'scripts/coordinate-windows-cold-recovery.ps1',coordinatorFixtureSource);const hashes={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){await write(input,'bin/windows/'+name,'inert '+name);hashes[name]=sha256('inert '+name);}await write(input,'bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:hashes}));const files=await inventory(input);await write(input,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));packages.push(await prepareExecutableReleasePackage(input,{directory:build,sourceCommit,platform:'win32',arch:'x64'}));}
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),connection={url:origin,deviceId:randomUUID(),token:'unit-secret-not-exported-'.repeat(3)},trust={keys:new Map([['fixture',publicKey]]),accountId,channel:'owner-development',artifactOrigins:[origin],protocolVersion:1,stateVersion:1};
 const manifests=packages.map((p,i)=>({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'owned-cold-'+i,sourceCommit:i?targetSource:oldSource,sequence:i?4:2,channel:'owner-development',accountId,deviceIds:[connection.deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'zip',url:origin+'/releases/unit-'+i+'.zip',bytes:1,sha256:'b'.repeat(64),treeDigest:p.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]})),sign=m=>signReleaseOffer(m,{keyId:'fixture',privateKey}),offers=manifests.map(sign),digests=offers.map(e=>sha256(Buffer.from(e.payload,'base64'))),custodyId=randomUUID();
 const prior={schemaVersion:1,accountId,deviceId:connection.deviceId,channel:'owner-development',highestSequence:3,highestDigest:sha256(Buffer.from(sign({...manifests[0],sequence:3}).payload,'base64')),selected:{input:{root:packages[0].root,envelope:offers[0]},digest:digests[0],custodyId},transition:null},original=wire(prior);await write(state,'release-channel.json',original);for(const name of ['runtime-dispatch','runtime-custody'])await fs.mkdir(path.join(state,name),{mode:0o700});
 await write(state,'cloud-connection.dpapi','unit-ciphertext-only-not-a-real-secret');for(const name of ['cloud-service.dpapi','cloud-owner.dpapi','mesh-recovery.dpapi'])await write(state,name,'synthetic opaque cipher '+name);const bootstrap={schemaVersion:1,accountId,deviceId:connection.deviceId,channel:'owner-development',keys:{fixture:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:[origin],initialRelease:prior.selected.input,nativePins:null,pollIntervalMs:30000,runtimeRole:'desktop'};await write(runtime,'fleet-updater/bootstrap.json',wire(bootstrap));await write(runtime,'full-control.json',JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:'2026-10-30T00:00:00.000Z'}));
 await write(runtime,'clients.json',JSON.stringify({version:1,clients:[{clientId:'legacy-mcp',kind:'ai',digest:sha256(connection.token),generation:1,revoked:false}]}));await write(runtime,'clients.json.initialized','1');
 const browser={sessionId:randomUUID(),owner:'unit-owner',profileId:'unit-profile',openOperationId:'unit-open',state:'closed',controller:'human',operations:[{operationId:'retained-unknown',state:'unknown'}],downloads:[]},browserFile=await write(runtime,'managed-browser/receipts/'+browser.sessionId+'.json',JSON.stringify(browser));
 const sessionId=randomUUID(),outcome={version:1,successful:false,exitCode:7,timedOut:false,pending:false,signal:null,status:'exited',sessionId},rows=[{operationId:'old-uncertain',tool:'app.open_path',fingerprint:'f'.repeat(64),ts:'2026-10-29T00:00:00.000Z',status:'failed_or_uncertain',errorCode:'UNKNOWN'},{operationId:'known-exit-seven',tool:'process.exec',fingerprint:'f'.repeat(64),ts:'2026-10-29T00:00:00.000Z',status:'completed',resultHash:'b'.repeat(64),executionOutcome:outcome}],idempotencyFile=await write(runtime,'idempotency.jsonl',rows.map(JSON.stringify).join('\n')+'\n');
 const task={version:1,id:'c'.repeat(64),fingerprint:'d'.repeat(64),status:'uncertain',reasonCode:'TASK_STEP_FAILED',steps:1,completedSteps:0,inFlight:{index:0,tool:'process.exec',sideEffect:true,uncertainOutcome:true},receipts:[],failure:{version:1,stepIndex:0,tool:'process.exec',reasonCode:'NONZERO_EXIT',observedAt:'2026-10-29T00:00:00.000Z',process:{sessionId,status:'exited',exitCode:7,timedOut:false,outputComplete:true,signal:null}}},taskFile=await write(runtime,'tasks/'+task.id+'.json',JSON.stringify(task));
 const config={stateDir:runtime,deviceConnectionStateDir:state,platform:'win32',arch:'x64',runtimeRole:'desktop',deviceAuthorityKey:'personal-commands:win32:'+os.homedir(),killSwitchFile:path.join(runtime,'KILL_SWITCH'),idempotencyFile};
 const proof={schemaVersion:1,kind:'windows-cold-process-proof-v1',ownerSid:sid,sessionId:1,retiredProcesses:[{pid:999997,creationTicks:'638900000000000000',ownerSid:sid,executable:path.join(packages[0].root,'runtime','node.exe'),role:'monitor'},{pid:999998,creationTicks:'638900000000000001',ownerSid:sid,executable:path.join(packages[0].root,'runtime','node.exe'),role:'runtime'}]};
 const verifyBoundary=async()=>({kind:'observed-windows-cold-boundary',ownerSid:sid,sessionId:1,retiredProcesses:proof.retiredProcesses,observedAt:'2026-10-30T00:00:00.000Z',oldOwnedProcesses:0,browserProfileProcesses:0,visibleTerminalProcesses:0,globalMeshSocketBlockers:0,cleanRuntimeCustodyClaimed:false});
 const authorityConfig={...config,deviceAuthorityKey:undefined};
 const options={authorityFactory:()=>new DeviceAuthority(authorityConfig),config,stateDir:state,installedRoot:packages[1].root,envelope:offers[1],releaseTrust:trust,readConnection:async()=>({...connection}),expectedChannelSha256:sha256(original),repairId:randomUUID(),proof,verifyBoundary};
 const readState=()=>fs.readFile(path.join(state,'release-channel.json'),'utf8').then(JSON.parse),startup=state=>({config,connection,stateDir:state?options.stateDir:options.stateDir,releaseTrust:trust,state,verifyBoundary});
 return {authorityConfig,root,state,runtime,packages,connection,trust,manifests,offers,digests,prior,original,config,options,sign,readState,startup,browser,browserFile,idempotencyFile,task,taskFile};
}
function offlineCoordinator(f){
 const manifest={...f.manifests[1],releaseId:'targeted-v1-windows-recovery-owned-test',
  artifacts:[{...f.manifests[1].artifacts[0],format:'tar.gz',url:origin+'/releases/owned-coordinator.tar.gz'}]};
 const envelope=f.sign(manifest),offerSha256=sha256(JSON.stringify(envelope)),oldRoot=f.packages[0].root;
 const proof={schemaVersion:2,kind:'windows-already-offline-coordinator-proof-v2',ownerSid:sid,sessionId:1,
  repairId:f.options.repairId,deviceId:f.connection.deviceId,accountId,oldRoot,trampolineRoot:oldRoot,targetRoot:f.options.installedRoot,
  channelSha256:f.options.expectedChannelSha256,offerSha256,requestSha256:'f'.repeat(64),coordinatorSha256:sha256(coordinatorFixtureSource)};
 const verifyBoundary=async()=>({...await f.options.verifyBoundary(),retiredProcesses:[],coordinatorMode:'already-offline',coordinatorRepairId:proof.repairId});
 return {...f.options,envelope,offerSha256,proof,verifyBoundary};
}
test('v2 signed preflight is read-only and successful repair rechecks native absence, exact history and current startup', {skip:process.platform!=='win32'}, async t=>{
 const f=await fixture(t,'ff676a0d43bfcb731d00ecf7645c311cf4fb1643'),options=offlineCoordinator(f);
 assert.equal((await preflight(options)).validated,true);
 const intent=path.join(f.state,'operator-cold-repairs-windows',options.repairId+'.json');
 await assert.rejects(fs.stat(intent),{code:'ENOENT'});
 assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 assert.equal((await recover(options)).cleanRuntimeCustodyClaimed,false);
 const repaired=await f.readState(),record=JSON.parse(await fs.readFile(intent,'utf8'));
 assert.deepEqual(record.boundary.retiredProcesses,[]);
 assert.equal(record.proof.kind,options.proof.kind);
 assert.equal(record.previousChannelSha256,options.proof.channelSha256);
 assert.equal(await validate({...f.startup(repaired),verifyBoundary:options.verifyBoundary}),true);
 assert.equal((await recover(options)).alreadyRepaired,true);
});
test('v2 refuses foreign offers, exact-stage mismatch, fabricated observations, and unsafe saved history', {skip:process.platform!=='win32'}, async t=>{
 for(const mutate of [
  (f,o)=>{o.envelope=f.offers[1];o.offerSha256=o.proof.offerSha256=sha256(JSON.stringify(o.envelope));},
  (_f,o)=>{o.proof.coordinatorSha256='0'.repeat(64);},
  (_f,o)=>{o.proof.deviceId=randomUUID();},
  (f,o)=>{o.verifyBoundary=f.options.verifyBoundary;},
  async(f)=>write(f.state,'runtime-dispatch/'+'f'.repeat(64)+'.json',JSON.stringify({version:1,jobSha256:'f'.repeat(64),dispatchSha256:'e'.repeat(64),generation:1,state:'intent'})),
  async(f)=>fs.appendFile(f.idempotencyFile,JSON.stringify({operationId:'unresolved-v2',tool:'app.open_path',status:'reserved',fingerprint:'e'.repeat(64),ts:'2026-10-30T00:00:00.000Z'})+'\n')
 ]){
  const f=await fixture(t,'ff676a0d43bfcb731d00ecf7645c311cf4fb1643'),options=offlineCoordinator(f);await mutate(f,options);
  await assert.rejects(recover(options));
  assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 }
});
test('Windows cold migration preserves every replay tombstone, Full/DPAPI/bootstrap byte and HWM, then reconciles exact lost ACK',async t=>{const f=await fixture(t),before=await inspect(f.config,f.state),result=await repair(f.options);assert.equal(result.highestSequence,4);assert.equal(result.cleanRuntimeCustodyClaimed,false);assert.equal(result.serviceStarted,false);const s=await f.readState();assert.equal(s.selected.operatorRepairId,f.options.repairId);assert.equal(s.selected.custodyId,undefined);assert.deepEqual(await inspect(f.config,f.state),before);const raw=await fs.readFile(path.join(f.state,'operator-cold-repairs-windows',f.options.repairId+'.json'),'utf8'),r=JSON.parse(raw);assert.equal(raw.includes(f.connection.token),false);assert.equal(Buffer.from(r.previousChannel,'base64').toString(),f.original);assert.equal((await repair(f.options)).alreadyRepaired,true);assert.equal(await fs.readFile(path.join(f.state,'operator-cold-repairs-windows',f.options.repairId+'.json'),'utf8'),raw);});

test('explicit custody recovery accepts a compatible later signed Windows source without fabricating clean shutdown',async t=>{
 const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');
 await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_SOURCE_UNSUPPORTED'});
 const receipt=path.join(f.state,'runtime-custody',f.prior.selected.custodyId+'.json');
 await assert.rejects(fs.stat(receipt),{code:'ENOENT'});
 const before=await inspect(f.config,f.state);
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 const result=await recover(f.options),state=await f.readState();
 assert.equal(result.cleanRuntimeCustodyClaimed,false);
 assert.equal(result.serviceStarted,false);
 assert.equal(state.highestSequence,4);
 assert.equal(state.selected.operatorRepairId,f.options.repairId);
 assert.equal(state.selected.custodyId,undefined);
 assert.deepEqual(await inspect(f.config,f.state),before);
 await assert.rejects(fs.stat(receipt),{code:'ENOENT'});
 const record=JSON.parse(await fs.readFile(path.join(f.state,'operator-cold-repairs-windows',f.options.repairId+'.json'),'utf8'));
 assert.equal(record.kind,'windows-operator-cold-fleet-recovery-v1');
 assert.equal(record.oldSourceCommit,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');
 assert.equal(Buffer.from(record.previousChannel,'base64').toString(),f.original);
 assert.equal(await validate(f.startup(state)),true);
 assert.equal((await recover(f.options)).alreadyRepaired,true);
 const consumed={...state,selected:{input:state.selected.input,digest:state.selected.digest,custodyId:randomUUID()},transition:null};
 assert.equal(await validate(f.startup(consumed)),false);
 const {checksum,...body}=consumed;await write(f.state,'release-channel.json',wire(body));
 const host=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.trust,hosted:{},verifyTree:async()=>{throw Error('No candidate allowed');},request:async()=>{throw Error('No network allowed');}});
 host.authority=new DeviceAuthority(f.authorityConfig);
 await assert.rejects(host.init(),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});
 await assert.rejects(recover(f.options),{code:'WINDOWS_REPAIR_CHANNEL_CHANGED'});
});

test('explicit custody recovery preserves unresolved-job and owner-control refusals for later sources',async t=>{
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 for(const mutate of [
  f=>write(f.state,'runtime-dispatch/'+'f'.repeat(64)+'.json',JSON.stringify({version:1,jobSha256:'f'.repeat(64),dispatchSha256:'e'.repeat(64),generation:1,state:'unknown',resultSha256:'a'.repeat(64)})),
  f=>write(f.runtime,'KILL_SWITCH','owner stop'),
 ]){
  const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');await mutate(f);
  await assert.rejects(recover(f.options));
  assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 }
});
test('the real unchanged DeviceAuthority excludes a live peer before any publication',async t=>{const f=await fixture(t),peer=await new DeviceAuthority(f.authorityConfig).acquire();try{await assert.rejects(repair(f.options),{code:'DEVICE_AUTHORITY_BUSY'});}finally{await peer.release();}assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);});
test('wrong device/account/signature/sequence/source/role/tree and channel CAS all refuse',async t=>{for(const change of [f=>({expectedChannelSha256:'0'.repeat(64)}),f=>({envelope:f.sign({...f.manifests[1],deviceIds:[randomUUID(),randomUUID()]})}),f=>({envelope:f.sign({...f.manifests[1],accountId:'0'.repeat(64)})}),f=>({envelope:f.offers[0]}),f=>({config:{...f.config,runtimeRole:'browser-only-worker'}}),f=>({envelope:{...f.offers[1],signature:'A'.repeat(88)}})]){const f=await fixture(t);await assert.rejects(repair({...f.options,...change(f)}));assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);}const f=await fixture(t);await fs.appendFile(path.join(f.packages[1].root,'src/devices/runtime-child.mjs'),'drift');await assert.rejects(repair(f.options));const g=await fixture(t),p={...g.prior,selected:{...g.prior.selected,input:{...g.prior.selected.input,envelope:g.sign({...g.manifests[0],sourceCommit:'b'.repeat(40)})}}};p.selected.digest=sha256(Buffer.from(p.selected.input.envelope.payload,'base64'));const text=wire(p);await write(g.state,'release-channel.json',text);await assert.rejects(repair({...g.options,expectedChannelSha256:sha256(text)}),{code:'WINDOWS_REPAIR_SOURCE_UNSUPPORTED'});});
test('every global RPC uncertainty and nonclosed browser refuses while retaining bytes',async t=>{for(const state of ['intent','awaiting_delivery','unknown']){const f=await fixture(t);await write(f.state,'runtime-dispatch/'+ 'f'.repeat(64)+'.json',JSON.stringify({version:1,jobSha256:'f'.repeat(64),dispatchSha256:'e'.repeat(64),generation:1,state}));await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_RPC_UNCONFIRMED'});}for(const state of ['ready','opening','disconnected','recovery_required']){const f=await fixture(t),text=JSON.stringify({...f.browser,state});await fs.writeFile(f.browserFile,text);await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_BROWSER_NOT_CLOSED'});assert.equal(await fs.readFile(f.browserFile,'utf8'),text);}});
test('reserved execution, unconfirmed terminal app and task mismatch are never waived',async t=>{for(const row of [{operationId:'reserved',tool:'app.open_path',status:'reserved'},{operationId:'terminal',tool:'terminal.app_run',status:'failed_or_uncertain'}]){const f=await fixture(t);await fs.appendFile(f.idempotencyFile,JSON.stringify({...row,fingerprint:'e'.repeat(64),ts:'2026-10-30T00:00:00.000Z'})+'\n');await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_OPERATION_ACTIVE_OR_UNCONFIRMED'});}const f=await fixture(t);await fs.writeFile(f.taskFile,JSON.stringify({...f.task,failure:{...f.task.failure,process:{...f.task.failure.process,exitCode:8}}}));await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_TASK_NOT_TERMINAL'});});
test('private protected maintenance must be exactly authenticated completed, never assumed from local absence',async t=>{const f=await fixture(t),id='a'.repeat(64),b=JSON.stringify({version:2,id,tool:'system.admin.exec',executorBasis:'existing_enrolled_executor'});await write(f.runtime,'maintenance/'+id+'/request.json',b);const inspectHistory=(config,stateDir)=>inspect(config,stateDir,{observeMaintenance:async({requests})=>new Map(requests.map(r=>[r.id,{...r,state:'running',completed:false,executionEnded:false}]))});await assert.rejects(repair({...f.options,inspectHistory}),{code:'WINDOWS_REPAIR_MAINTENANCE_UNCONFIRMED'});const completed=(config,stateDir)=>inspect(config,stateDir,{observeMaintenance:async({requests})=>new Map(requests.map(r=>[r.id,{...r,state:'completed',completed:true,executionEnded:true}]))});assert.equal((await repair({...f.options,inspectHistory:completed})).repaired,true);assert.equal(await fs.readFile(path.join(f.runtime,'maintenance',id,'request.json'),'utf8'),b);});
test('Full/Stop/DPAPI identity and late owner controls remain binding',async t=>{const f=await fixture(t);await write(f.runtime,'KILL_SWITCH','stop');await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_OWNER_CONTROL_ACTIVE'});const g=await fixture(t);let n=0;await assert.rejects(repair({...g.options,verifyBoundary:async args=>{if(++n===2)await write(g.runtime,'owner-settings.json','{}');return g.options.verifyBoundary(args);}}),{code:'WINDOWS_REPAIR_STATE_CHANGED'});assert.equal(await fs.readFile(path.join(g.state,'release-channel.json'),'utf8'),g.original);const h=await fixture(t);await write(h.runtime,'full-control.json','{}');await assert.rejects(repair(h.options),{code:'WINDOWS_REPAIR_FULL_CONTROL_REQUIRED'});});
test('immutable intent can reconcile one ID after known precommit failure; size bound precedes channel mutation',async t=>{const f=await fixture(t);let n=0;await assert.rejects(repair({...f.options,verifyBoundary:async args=>{if(++n===2)throw Object.assign(Error(),{code:'WINDOWS_COLD_PROOF_LOST'});return f.options.verifyBoundary(args);}}),{code:'WINDOWS_COLD_PROOF_LOST'});assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);assert.equal((await repair(f.options)).repaired,true);const g=await fixture(t);await assert.rejects(repair({...g.options,verifyBoundary:async()=>({...await g.options.verifyBoundary(),observedAt:'x'.repeat(limit)})}),{code:'WINDOWS_REPAIR_RECORD_TOO_LARGE'});assert.equal(await fs.readFile(path.join(g.state,'release-channel.json'),'utf8'),g.original);});
test('startup allows only exact staged retry and new custody irrevocably consumes repair before further effects',async t=>{const f=await fixture(t);await repair(f.options);const state=await f.readState(),args=f.startup(state);assert.equal(await validate(args),true);assert.equal(await validate({...args,state:{...state,transition:{from:state.selected,to:{input:state.selected.input,digest:state.selected.digest},phase:'staged'}}}),true);await assert.rejects(validate({...args,state:{...state,highestSequence:5}}),{code:'WINDOWS_REPAIR_STARTUP_CHANGED'});const consumed={...state,selected:{input:state.selected.input,digest:state.selected.digest,custodyId:randomUUID()},transition:null};assert.equal(await validate({...args,state:consumed}),false);const {checksum,...body}=consumed;await write(f.state,'release-channel.json',wire(body));const host=new UpdatingCloudCompanion({config:f.config,connection:f.connection,stateDir:f.state,releaseTrust:f.trust,hosted:{},verifyTree:async()=>{throw Error('No candidate allowed');},request:async()=>{throw Error('No network allowed');}});host.authority=new DeviceAuthority(f.authorityConfig);await assert.rejects(host.init(),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_CHANNEL_CHANGED'});});
test('startup checks history after actual boundary, preserving uncertainty on concurrent changes',async t=>{const f=await fixture(t);await repair(f.options);const state=await f.readState();await assert.rejects(validate({...f.startup(state),verifyBoundary:async args=>{await fs.appendFile(f.browserFile,' ');return f.options.verifyBoundary(args);}}),{code:'WINDOWS_REPAIR_HISTORY_CHANGED'});});
test('all four opaque DPAPI files bind startup, including mesh refresh which is permitted only after consumption',async t=>{const f=await fixture(t);assert.equal((await inspect(f.config,f.state)).dpapiFiles.length,4);await repair(f.options);const state=await f.readState();await fs.appendFile(path.join(f.state,'mesh-recovery.dpapi'),'cipher refresh');await assert.rejects(validate(f.startup(state)),{code:'WINDOWS_REPAIR_HISTORY_CHANGED'});});
test('an already accepted target watermark is retained exactly rather than reset or incremented',async t=>{const f=await fixture(t),prior={...f.prior,highestSequence:4,highestDigest:f.digests[1]},text=wire(prior);await write(f.state,'release-channel.json',text);assert.equal((await repair({...f.options,expectedChannelSha256:sha256(text)})).highestSequence,4);assert.equal((await f.readState()).highestDigest,f.digests[1]);});
test('native request remnants and Mesh uncertain tombstones refuse without replay or deletion',async t=>{const f=await fixture(t);await write(f.runtime,'native-requests/'+randomUUID()+'.ps1','// retained request');await assert.rejects(repair(f.options),{code:'WINDOWS_REPAIR_NATIVE_REQUEST_UNCONFIRMED'});const g=await fixture(t);await write(g.state,'mesh-recovery-requests/'+ 'a'.repeat(64)+'.json',JSON.stringify({version:1,fingerprint:'b'.repeat(64),state:'attempted',at:'2026-10-30T00:00:00.000Z'}));await assert.rejects(repair(g.options),{code:'WINDOWS_REPAIR_MESH_REQUEST_UNCONFIRMED'});});
test('client authorization metadata and sentinel remain exact pre-enable identity bindings',async t=>{const f=await fixture(t);await repair(f.options);const state=await f.readState();await fs.appendFile(path.join(f.runtime,'clients.json'),' ');await assert.rejects(validate(f.startup(state)),{code:'WINDOWS_REPAIR_HISTORY_CHANGED'});});

test('cold recovery preserves exact historical UI reservation and pending terminal receipt without replay',async t=>{
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 const {loadWindowsFrozenCheckpoint}=await import('../src/updates/windows-frozen-idempotency.mjs');
 const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');
 const frozen=[
  {operationId:'historical-ui-click',tool:'ui.click_element',fingerprint:'a'.repeat(64),ts:'2026-10-26T14:08:16.767Z',status:'reserved'},
  {operationId:'historical-terminal',tool:'terminal.app_run',fingerprint:'b'.repeat(64),ts:'2026-10-29T00:18:32.416Z',status:'completed',resultHash:'c'.repeat(64),executionOutcome:{version:1,successful:false,status:'unknown',exitCode:null,pending:true,timedOut:false,signal:null,sessionId:randomUUID()}}
 ];
 await fs.appendFile(f.idempotencyFile,frozen.map(JSON.stringify).join('\n')+'\n');
 const before=await fs.readFile(f.idempotencyFile);
 const offer=f.sign({...f.manifests[1],deviceIds:[randomUUID(),f.connection.deviceId]});
 const result=await recover({...f.options,envelope:offer});
 assert.equal(result.repaired,true);
 assert.deepEqual(await fs.readFile(f.idempotencyFile),before);
 const state=await f.readState(),record=JSON.parse(await fs.readFile(path.join(f.state,'operator-cold-repairs-windows',f.options.repairId+'.json')));
 assert.equal(record.history.frozenIdempotency.length,2);
 const checkpoint=await loadWindowsFrozenCheckpoint(f.config);
 assert.equal(checkpoint.rows.size,2);
 assert.equal(checkpoint.checkpoint.originalJournalSha256,sha256(before));
 assert.equal(await validate(f.startup(state)),true);
 assert.equal((await recover({...f.options,envelope:offer})).alreadyRepaired,true);
});

test('frozen cold recovery rejects live terminal, changed journal, and Stop or Private controls',async t=>{
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 const row={operationId:'historical-ui-click',tool:'ui.click_element',fingerprint:'a'.repeat(64),ts:'2026-10-26T14:08:16.767Z',status:'reserved'};
 for(const setup of [
  async f=>{const prior=f.options.verifyBoundary;f.options.verifyBoundary=async args=>({...await prior(args),visibleTerminalProcesses:1});},
  async f=>{await write(f.runtime,'KILL_SWITCH','stop');},
  async f=>{await write(f.runtime,'PRIVATE_HUMAN','private');},
 ]){
  const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');await fs.appendFile(f.idempotencyFile,JSON.stringify(row)+'\n');await setup(f);
  await assert.rejects(recover(f.options));
  assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 }
 const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');await fs.appendFile(f.idempotencyFile,JSON.stringify(row)+'\n');
 let n=0;const boundary=f.options.verifyBoundary;
 await assert.rejects(recover({...f.options,verifyBoundary:async args=>{const v=await boundary(args);if(++n===2)await fs.appendFile(f.idempotencyFile,JSON.stringify({...row,operationId:'new-reservation'})+'\n');return v;}}),{code:'WINDOWS_REPAIR_STATE_CHANGED'});
 assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
});

test('a precommit or tampered frozen checkpoint cannot waive a historical row',async t=>{
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 const {loadWindowsFrozenCheckpoint,windowsFrozenCheckpointFile}=await import('../src/updates/windows-frozen-idempotency.mjs');
 const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');
 const row={operationId:'historical-ui-click',tool:'ui.click_element',fingerprint:'a'.repeat(64),ts:'2026-10-26T14:08:16.767Z',status:'reserved'};
 await fs.appendFile(f.idempotencyFile,JSON.stringify(row)+'\n');
 let observations=0;
 await assert.rejects(recover({...f.options,verifyBoundary:async args=>{const boundary=await f.options.verifyBoundary(args);if(++observations===2)throw Object.assign(Error('injected before channel CAS'),{code:'WINDOWS_COLD_PROOF_LOST'});return boundary;}}),{code:'WINDOWS_COLD_PROOF_LOST'});
 assert.equal(await fs.readFile(path.join(f.state,'release-channel.json'),'utf8'),f.original);
 await assert.rejects(loadWindowsFrozenCheckpoint(f.config),{code:'WINDOWS_FROZEN_CHECKPOINT_INVALID'});
 assert.equal((await recover(f.options)).repaired,true);
 assert.equal((await loadWindowsFrozenCheckpoint(f.config)).rows.size,1);
 const file=windowsFrozenCheckpointFile(f.config),checkpoint=JSON.parse(await fs.readFile(file));
 await fs.writeFile(file,JSON.stringify({...checkpoint,rows:[]})+'\n');
 await assert.rejects(loadWindowsFrozenCheckpoint(f.config),{code:'WINDOWS_FROZEN_CHECKPOINT_INVALID'});
});

test('durable frozen checkpoint makes only exact historical rows idle across append and compaction',async t=>{
 const {recoverWindowsOfflineFleet:recover}=await import('../src/companion/windows-offline-fleet-repair.mjs');
 const {AgentRuntime}=await import('../src/runtime.mjs');
 const {tempConfig}=await import('./helpers.mjs');
 const f=await fixture(t,'ae2f2269b26561d33ad330d1e56323ce00cbccf0');
 const frozen=[
  {operationId:'historical-ui-click',tool:'ui.click_element',fingerprint:'a'.repeat(64),ts:'2026-10-26T14:08:16.767Z',status:'reserved'},
  {operationId:'historical-terminal',tool:'terminal.app_run',fingerprint:'b'.repeat(64),ts:'2026-10-29T00:18:32.416Z',status:'completed',resultHash:'c'.repeat(64),executionOutcome:{version:1,successful:false,status:'unknown',exitCode:null,pending:true,timedOut:false,signal:null,sessionId:randomUUID()}}
 ];
 await fs.appendFile(f.idempotencyFile,frozen.map(JSON.stringify).join('\n')+'\n');
 await recover(f.options);
 const base=await tempConfig({stateDir:f.runtime,deviceConnectionStateDir:f.state,platform:'win32',killSwitchFile:path.join(f.runtime,'KILL_SWITCH'),idempotencyFile:f.idempotencyFile});
 t.after(()=>fs.rm(base.__root,{recursive:true,force:true}));
 const runtime=await new AgentRuntime(base).init();t.after(()=>runtime.close());
 let ready=await runtime.updateReadinessSnapshot();
 assert.equal(ready.counts.idempotency,0,JSON.stringify(ready));assert.equal(ready.counts.terminalUnconfirmed,0);assert.equal(ready.counts.idempotencyJournal,0);assert.equal(ready.resourceState,'observed_idle');
 await write(f.runtime,'KILL_SWITCH',JSON.stringify({version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',confirmedOnDevice:true,createdAt:new Date().toISOString()}));ready=await runtime.updateReadinessSnapshot();assert.equal(ready.controls.stop,true);assert.ok(ready.reasons.includes('STOP_OR_SAFETY_HOLD'));await fs.rm(path.join(f.runtime,'KILL_SWITCH'));
 await write(f.runtime,'PRIVATE_HUMAN','private');ready=await runtime.updateReadinessSnapshot();assert.equal(ready.controls.privateHuman,true);assert.ok(ready.reasons.includes('PRIVATE_HUMAN'));await fs.rm(path.join(f.runtime,'PRIVATE_HUMAN'));
 await runtime.idempotency.compact();
 ready=await runtime.updateReadinessSnapshot();assert.equal(ready.resourceState,'observed_idle',JSON.stringify(ready));
 const successor=f.sign({...f.manifests[1],sequence:5,releaseId:'owned-cold-successor'}),successorDigest=sha256(Buffer.from(successor.payload,'base64'));
 const channel=await f.readState(),{checksum:ignored,...channelBody}=channel;
 await write(f.state,'release-channel.json',wire({...channelBody,highestSequence:5,highestDigest:successorDigest,selected:{input:{root:f.packages[1].root,envelope:successor},digest:successorDigest,custodyId:randomUUID()},transition:null}));
 ready=await runtime.updateReadinessSnapshot();assert.equal(ready.resourceState,'observed_idle',JSON.stringify(ready));
 const next={operationId:'new-live-reservation',tool:'ui.click_element',fingerprint:'d'.repeat(64),ts:new Date().toISOString(),status:'reserved'};
 await fs.appendFile(f.idempotencyFile,JSON.stringify(next)+'\n');
 await runtime.idempotency._withLock(()=>runtime.idempotency._reloadUnlocked());
 ready=await runtime.updateReadinessSnapshot();assert.equal(ready.counts.idempotency,1);assert.equal(ready.resourceState,'busy');
 await fs.appendFile(f.idempotencyFile,JSON.stringify({...next,status:'failed_or_uncertain'})+'\n');
 await runtime.idempotency._withLock(()=>runtime.idempotency._reloadUnlocked());
 await fs.appendFile(f.idempotencyFile,JSON.stringify({...frozen[0],fingerprint:'e'.repeat(64)})+'\n');
 await runtime.idempotency._withLock(()=>runtime.idempotency._reloadUnlocked());
 ready=await runtime.updateReadinessSnapshot();assert.ok(ready.counts.idempotency>=1);assert.ok(ready.unsampled.includes('idempotencyJournal'),JSON.stringify(ready));
 const checkpointFile=path.join(f.runtime,'frozen-idempotency-checkpoint.json'),checkpoint=JSON.parse(await fs.readFile(checkpointFile));
 await fs.writeFile(checkpointFile,JSON.stringify({...checkpoint,rows:[]})+'\n');
 ready=await runtime.updateReadinessSnapshot();assert.ok(ready.unavailable.includes('idempotencyJournal'));assert.equal(ready.resourceState,'unknown');
});

test('Windows cold repair binds retained temporary dispatch evidence without treating it as a result',async t=>{
 const f=await fixture(t),job='f'.repeat(64),name=job+'.json';
 const raw=JSON.stringify({version:1,jobSha256:job,dispatchSha256:'e'.repeat(64),generation:1,state:'completed',resultSha256:'d'.repeat(64)});
 const file=await write(f.state,'runtime-dispatch/'+name,raw);
 const residue=file+'.'+randomUUID()+'.tmp';await fs.writeFile(residue,'{"interrupted',{mode:0o600});
 const history=await inspect(f.config,f.state);
 assert.deepEqual(history.dispatch,[{name,sha256:sha256(raw),bytes:Buffer.byteLength(raw)}]);
 assert.equal(history.dispatchResidues.length,1);
 assert.equal(history.dispatchResidues[0].canonicalSha256,history.dispatch[0].sha256);
 const repaired=await repair(f.options);assert.equal(repaired.cleanRuntimeCustodyClaimed,false);
 assert.equal(await validate(f.startup(await f.readState())),true);
 assert.equal(await fs.readFile(file,'utf8'),raw);assert.equal(await fs.readFile(residue,'utf8'),'{"interrupted');
 // The extra evidence is actually bound into the signed repair's observation.
 await fs.appendFile(residue,'changed');
 await assert.rejects(validate(f.startup(await f.readState())));
});
