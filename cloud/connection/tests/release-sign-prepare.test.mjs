import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {FleetReleases} from '../src/fleet-releases.mjs';
import {prepareCloudFleetRelease} from '../src/release-sign-prepare.mjs';
import {protectedWindowsComponentPaths,validateProtectedReadbackConfig} from '../src/release-protected-readback.mjs';
import {windowsRecoveryFiles} from '../src/windows-recovery-files.mjs';

const h=value=>createHash('sha256').update(value).digest('hex');
const targetHash='a'.repeat(64),oldHash='b'.repeat(64),scriptHash='c'.repeat(64),oldManifest='d'.repeat(64),newManifest='e'.repeat(64),tree='f'.repeat(64);
function fixture({priorRemainingMs=10800000}={}){
 const now=Date.now(),ownerToken='owner-'+randomUUID(),accountId=h(ownerToken),deviceId=randomUUID(),sourceCommit='1'.repeat(40),oldSourceCommit='2'.repeat(40);
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const fleet=new FleetReleases({store:{},accountId,keys:new Map([['test',publicKey]]),artifactOrigins:['https://example.test'],signer:{keyId:'test',privateKey},now:()=>now});
 let signCalls=0;const originalSign=fleet.sign.bind(fleet);fleet.sign=manifest=>{signCalls++;return originalSign(manifest);};
 const files=protectedWindowsComponentPaths.map(path=>({path,kind:'file',sha256:targetHash,size:10}));
 const readback={schemaVersion:1,kind:'windows-protected-installed-readback-v1',deviceId,manifest:{sha256:newManifest,previousManifestSha256:oldManifest,ownerSid:'S-1-5-21-1-2-3-4',adminDeviceId:deviceId,adminTicketVersion:1,processHostContractVersion:2},journal:{state:'committed',oldManifestSha256:oldManifest,newManifestSha256:newManifest,rollbackAvailable:true},files:files.map(row=>({...row,kind:undefined,administratorOwned:true,canonicalPath:true})).map(({kind,...row})=>row)};
 const qualification=(platform,arch,archiveSha256)=>({schemaVersion:1,kind:'local-fleet-release-qualification-v1',sourceCommit,platform,arch,treeDigest:tree,archiveSha256,result:'passed',checks:3});
 const artifact=(platform,arch,archiveSha256,componentBaseline)=>({platform,arch,format:'tar.gz',url:`https://example.test/releases/${platform}-${arch}.tar.gz`,bytes:1024,sha256:archiveSha256,treeDigest:tree,qualification:qualification(platform,arch,archiveSha256),componentBaseline});
 const baseline={schemaVersion:1,kind:'installed-protected-components-v1',deviceId,sourceCommit:'2'.repeat(40),files:files.map((row,i)=>({path:row.path,sha256:i===0?oldHash:row.sha256,size:row.size}))};
 const plan={releaseId:'targeted-v1-cloud-test',sourceCommit,sequence:2,channel:'owner-development',accountId,deviceIds:[deviceId],issuedAt:now,expiresAt:now+3600000,artifacts:[artifact('darwin','arm64','3'.repeat(64),null),artifact('win32','x64','4'.repeat(64),baseline)]};
 const previousManifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'prior-release',sourceCommit:oldSourceCommit,sequence:1,channel:'owner-development',accountId,deviceIds:[deviceId],issuedAt:now-priorRemainingMs+3600000,expiresAt:now+priorRemainingMs,protocolVersion:1,stateVersion:1,artifacts:plan.artifacts.map(a=>({platform:a.platform,arch:a.arch,format:a.format,url:a.url,bytes:a.bytes,sha256:a.sha256,treeDigest:a.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}))};
 const previousEnvelope=originalSign(previousManifest);fleet.rpc=async(action,request)=>{assert.equal(action,'status');assert.equal(request.channel,'owner-development');return {template:{manifest:previousManifest,envelope:previousEnvelope,digest:h(Buffer.from(previousEnvelope.payload,'base64'))},devices:[{deviceId,platform:'darwin'}]};};
 const config={schemaVersion:1,deviceId,stateDirectory:'C:\\Users\\Owner\\.personal-commands-device\\runtime',protectedRoot:'C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-1-2-3-4',nonce:randomUUID(),scriptSha256:scriptHash,powerShellPath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'};
 const body={schemaVersion:1,requestId:randomUUID(),plan,protectedReadbackConfig:config};
 const saved=new Map();let calls=0,verifications=0;
 const store={
  async releaseSignRpc(action,request){
   const existing=saved.get(request.requestId);
   if(action==='read')return existing?{prepared:true,idempotent:true,...existing}:{prepared:false};
   if(action!=='prepare')throw Error('unexpected');
   if(existing)throw Error('duplicate prepare');
   const record={digest:request.digest,manifest:request.manifest,envelope:request.envelope,summary:request.summary};saved.set(request.requestId,record);
   return {prepared:true,idempotent:false,...record};
  },
  async call({deviceId:actual,tool,args,requestId,principal}){
   calls++;assert.equal(actual,deviceId);assert.equal(tool,'process.exec');assert.equal(principal,accountId);assert.equal(args.executable,config.powerShellPath);assert.equal(args.args[0],'-NoLogo');
   assert.equal(args.args.at(-2),'-EncodedCommand');
   const command=Buffer.from(args.args.at(-1),'base64').toString('utf16le');
   assert.ok(command.startsWith("$ProgressPreference='SilentlyContinue';"));
   assert.ok(command.includes(config.scriptSha256));assert.ok(command.includes(config.nonce));
   return {requestId,exitCode:0,timedOut:false,outputComplete:true,truncated:false,sourceTruncated:false,moreAvailable:false,lines:[{kind:'stdout',text:JSON.stringify(readback)}]};
  },
  async receipt(){throw Error('unexpected receipt');}
 };
 const verifyHostedArtifact=async (a)=>{verifications++;return {bytes:a.bytes,sha256:a.sha256,treeDigest:a.treeDigest,executableProfileVerified:true,platformMetadataVerified:true,files:a.platform==='win32'?[...files,{path:'scripts/read-windows-protected-upgrade.ps1',kind:'file',sha256:scriptHash,size:100},...windowsRecoveryFiles.map(path=>({path,kind:'file',sha256:targetHash,size:100}))]:[{path:'src/devices/runtime-child.mjs',kind:'file',sha256:targetHash,size:10},{path:'bin/komlan-ax',kind:'file',sha256:targetHash,size:10},{path:'native/Accessibility.swift',kind:'file',sha256:targetHash,size:10},{path:'runtime/node',kind:'file',sha256:targetHash,size:100}]};};
 return {body,fleet,store,ownerToken,verifyHostedArtifact,readback,oldSourceCommit,counts:()=>({calls,verifications,signCalls}),now:()=>now};
}

test('cloud prepare signs only after hosted bytes and fresh protected readback; lost reply is idempotent',async()=>{
 const f=fixture();const first=await prepareCloudFleetRelease(f.body,f);
 assert.equal(first.prepared,true);assert.equal(first.idempotent,false);assert.equal(first.summary.protectedJournalState,'committed');assert.equal(first.summary.macNativeContinuityVerified,true);assert.deepEqual(f.counts(),{calls:1,verifications:3,signCalls:1});
 const second=await prepareCloudFleetRelease(f.body,f);assert.equal(second.idempotent,true);assert.deepEqual(second.envelope,first.envelope);assert.deepEqual(f.counts(),{calls:1,verifications:3,signCalls:1});
});

test('new Windows signing requires the coordinator while prior Mac verification remains historical',async()=>{
 const f=fixture(),contexts=[];
 const result=await prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:async(a,context)=>{
  contexts.push({platform:a.platform,sourceCommit:context.sourceCommit,required:context.requireWindowsColdCoordinator});
  return f.verifyHostedArtifact(a,context);
 }});
 assert.equal(result.prepared,true);
 assert.ok(contexts.some(row=>row.platform==='win32'&&row.sourceCommit===f.body.plan.sourceCommit&&row.required===true));
 assert.ok(contexts.some(row=>row.platform==='darwin'&&row.sourceCommit===f.oldSourceCommit&&row.required===undefined));
 const missing=fixture();
 await assert.rejects(prepareCloudFleetRelease(missing.body,{...missing,verifyHostedArtifact:async(a,context)=>{
  const verified=await missing.verifyHostedArtifact(a,context);
  return a.platform==='win32'?{...verified,files:verified.files.filter(row=>row.path!=='scripts/coordinate-windows-cold-recovery.ps1')}:verified;
 }}),{code:'RELEASE_HOSTED_COORDINATOR_MISSING'});
 assert.equal(missing.counts().signCalls,0);
});

test('Mac-only targeted preparation verifies hosted bytes and signed Mac native continuity without Windows readback',async()=>{
 const f=fixture();f.body.plan.artifacts=f.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');f.body.protectedReadbackConfig=null;
 const first=await prepareCloudFleetRelease(f.body,f);
 assert.equal(first.prepared,true);assert.equal(first.summary.protectedJournalState,'not_applicable');assert.equal(first.summary.protectedDeviceId,null);assert.equal(first.summary.macNativeContinuityVerified,true);
 assert.deepEqual(f.counts(),{calls:0,verifications:2,signCalls:1});
 const manifest=JSON.parse(Buffer.from(first.envelope.payload,'base64'));
 assert.deepEqual(manifest.artifacts.map(artifact=>artifact.platform),['darwin']);assert.deepEqual(manifest.deviceIds,f.body.plan.deviceIds);
 const second=await prepareCloudFleetRelease(f.body,f);assert.equal(second.idempotent,true);assert.deepEqual(second.envelope,first.envelope);
 assert.deepEqual(f.counts(),{calls:0,verifications:2,signCalls:1});
});

function windowsRecovery(f){
 const plan=f.body.plan;
 plan.releaseId='targeted-v1-windows-recovery-test-laptop';
 plan.artifacts=[plan.artifacts.find(artifact=>artifact.platform==='win32')];
 plan.artifacts[0].componentBaseline.files[0].sha256=targetHash;
 const rpc=f.fleet.rpc;
 f.fleet.rpc=async(...args)=>({...await rpc(...args),devices:[{deviceId:plan.deviceIds[0],platform:'win32'}]});
 return f;
}

test('exact Windows recovery signs after unchanged protected readback and uses no Mac archive',async()=>{
 const f=windowsRecovery(fixture());
 f.fleet.macNativeBaseline=()=>assert.fail('unexpected Mac baseline');
 const prepared=await prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:async(artifact,context)=>{
  assert.equal(artifact.platform,'win32');assert.equal(context.requireWindowsColdCoordinator,true);
  assert.equal(context.requireWindowsRecoveryCoordinator,true);
  return f.verifyHostedArtifact(artifact,context);
 }});
 const accepted=f.fleet.verify(prepared.envelope,f.body.plan.channel);
 assert.deepEqual(accepted.manifest.deviceIds,f.body.plan.deviceIds);
 assert.deepEqual(accepted.manifest.artifacts.map(({platform,arch})=>[platform,arch]),[['win32','x64']]);
 assert.equal(prepared.summary.macNativeContinuityVerified,false);
 assert.equal(prepared.summary.protectedDeviceId,f.body.plan.deviceIds[0]);
 assert.deepEqual(f.counts(),{calls:1,verifications:1,signCalls:1});
});

test('Windows-only signing refuses an archived v1 coordinator without the v2 native proof before reading the device',async()=>{
 const f=windowsRecovery(fixture());
 await assert.rejects(prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:async(artifact,context)=>{
  const result=await f.verifyHostedArtifact(artifact,context);
  return {...result,files:result.files.filter(row=>row.path!=='src/platform/windows-offline-coordinator-proof.ps1')};
 }}),{code:'RELEASE_HOSTED_COORDINATOR_MISSING'});
 assert.deepEqual(f.counts(),{calls:0,verifications:1,signCalls:0});
});

test('Windows recovery refuses expanded scope, wrong member, or any protected delta before signing',async()=>{
 const expanded=windowsRecovery(fixture());expanded.body.plan.deviceIds.push(randomUUID());
 await assert.rejects(prepareCloudFleetRelease(expanded.body,expanded),{code:'RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID'});
 const member=windowsRecovery(fixture()),rpc=member.fleet.rpc;
 member.fleet.rpc=async(...args)=>({...await rpc(...args),devices:[{deviceId:member.body.plan.deviceIds[0],platform:'darwin'}]});
 await assert.rejects(prepareCloudFleetRelease(member.body,member),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});
 const delta=windowsRecovery(fixture());delta.body.plan.artifacts[0].componentBaseline.files[0].sha256=oldHash;
 await assert.rejects(prepareCloudFleetRelease(delta.body,delta),{code:'FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED'});
 for(const f of [expanded,member,delta]){assert.equal(f.counts().calls,0);assert.equal(f.counts().signCalls,0);}
});

for(const target of ['mac-only','full','corrupt-history'])test('after a Windows recovery head, the next '+target+' plan uses the last published Mac bytes',async()=>{
 const f=fixture(),status=await f.fleet.rpc('status',{channel:f.body.plan.channel}),old=status.template;
 const windows={...old.manifest,releaseId:'targeted-v1-windows-recovery-prior-head',sequence:2,artifacts:old.manifest.artifacts.filter(artifact=>artifact.platform==='win32')};
 const envelope=f.fleet.sign(windows),head=f.fleet.verify(envelope,f.body.plan.channel);
 f.fleet.rpc=async()=>({...status,template:head});
 f.body.plan.sequence=3;
 if(target==='mac-only'){
  f.body.plan.artifacts=f.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');
  f.body.protectedReadbackConfig=null;
 }
 let historyQueries=0;
 f.fleet.store.releasePlatformBaselineRpc=async request=>{
  historyQueries++;
  assert.deepEqual(request,{channel:f.body.plan.channel,arch:'arm64',expectedHeadDigest:head.digest,accountId:f.fleet.accountId});
  return {template:target==='corrupt-history'?{...old,digest:head.digest}:old};
 };
 if(target==='corrupt-history'){
  await assert.rejects(prepareCloudFleetRelease(f.body,f),{code:'RELEASE_MAC_NATIVE_BASELINE_UNAVAILABLE'});
  assert.equal(historyQueries,1);assert.equal(f.counts().signCalls,1);
  return;
 }
 const sources=[];
 const result=await prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:async(artifact,context)=>{
  if(artifact.platform==='darwin')sources.push(context.sourceCommit);
  return f.verifyHostedArtifact(artifact,context);
 }});
 assert.equal(historyQueries,1);assert.equal(result.prepared,true);
 assert.equal(result.summary.previousReleaseDigest,head.digest);
 assert.equal(result.summary.macNativeContinuityVerified,true);
 assert.deepEqual(sources.sort(),[f.body.plan.sourceCommit,f.oldSourceCommit].sort());
});

test('Mac-only exception is restricted to targeted releases and known Mac audience',async()=>{
 const nonTargeted=fixture();nonTargeted.body.plan.releaseId='shared-release';nonTargeted.body.plan.artifacts=nonTargeted.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');nonTargeted.body.protectedReadbackConfig=null;
 await assert.rejects(prepareCloudFleetRelease(nonTargeted.body,nonTargeted),{code:'RELEASE_BOTH_PLATFORMS_REQUIRED'});assert.deepEqual(nonTargeted.counts(),{calls:0,verifications:0,signCalls:0});
 const windowsAudience=fixture();windowsAudience.body.plan.artifacts=windowsAudience.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');windowsAudience.body.protectedReadbackConfig=null;
 const prior=windowsAudience.fleet.rpc.bind(windowsAudience.fleet);
 windowsAudience.fleet.rpc=async(action,request)=>{const status=await prior(action,request);return {...status,devices:status.devices.map(device=>({...device,platform:'win32'}))};};
 await assert.rejects(prepareCloudFleetRelease(windowsAudience.body,windowsAudience),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});assert.equal(windowsAudience.counts().signCalls,0);assert.equal(windowsAudience.counts().calls,0);
 const unknownAudience=fixture();unknownAudience.body.plan.artifacts=unknownAudience.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');unknownAudience.body.protectedReadbackConfig=null;
 const original=unknownAudience.fleet.rpc.bind(unknownAudience.fleet);unknownAudience.fleet.rpc=async(action,request)=>({...await original(action,request),devices:[]});
 await assert.rejects(prepareCloudFleetRelease(unknownAudience.body,unknownAudience),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});assert.equal(unknownAudience.counts().signCalls,0);
 const missingInventory=fixture();missingInventory.body.plan.artifacts=missingInventory.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');missingInventory.body.protectedReadbackConfig=null;
 const originalStatus=missingInventory.fleet.rpc.bind(missingInventory.fleet);missingInventory.fleet.rpc=async(action,request)=>{const {devices,...status}=await originalStatus(action,request);return status;};
 await assert.rejects(prepareCloudFleetRelease(missingInventory.body,missingInventory),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});assert.equal(missingInventory.counts().signCalls,0);
});

test('Mac-only request rejects irrelevant Windows readback config and still refuses hosted or native drift',async()=>{
 const config=fixture();config.body.plan.artifacts=config.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');
 await assert.rejects(prepareCloudFleetRelease(config.body,config),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});assert.deepEqual(config.counts(),{calls:0,verifications:0,signCalls:0});
 const hosted=fixture();hosted.body.plan.artifacts=hosted.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');hosted.body.protectedReadbackConfig=null;
 await assert.rejects(prepareCloudFleetRelease(hosted.body,{...hosted,verifyHostedArtifact:async(a,context)=>{const result=await hosted.verifyHostedArtifact(a,context);return context.sourceCommit===hosted.body.plan.sourceCommit?{...result,sha256:oldHash}:result;}}),{code:'RELEASE_HOSTED_ARTIFACT_MISMATCH'});assert.equal(hosted.counts().signCalls,0);
 const native=fixture();native.body.plan.artifacts=native.body.plan.artifacts.filter(artifact=>artifact.platform==='darwin');native.body.protectedReadbackConfig=null;
 await assert.rejects(prepareCloudFleetRelease(native.body,{...native,verifyHostedArtifact:async(a,context)=>{const result=await native.verifyHostedArtifact(a,context);return context.sourceCommit===native.body.plan.sourceCommit?{...result,files:result.files.map(row=>row.path==='bin/komlan-ax'?{...row,sha256:oldHash}:row)}:result;}}),{code:'RELEASE_MAC_NATIVE_CONTINUITY_REQUIRED'});assert.equal(native.counts().signCalls,0);
});

test('protected readback runs from the owner profile outside protected agent state',async()=>{
 const f=fixture(),call=f.store.call.bind(f.store);
 f.store.call=async request=>{
  assert.equal(request.args.cwd,'C:\\Users\\Owner');
  assert.equal(request.args.executable,f.body.protectedReadbackConfig.powerShellPath);
  assert.equal(request.deviceId,f.body.protectedReadbackConfig.deviceId);
  return call(request);
 };
 const result=await prepareCloudFleetRelease(f.body,f);
 assert.equal(result.prepared,true);
 assert.deepEqual(f.counts(),{calls:1,verifications:3,signCalls:1});
});

test('previous signed Mac artifact is projected to the hosted verifier input shape',async()=>{
 const f=fixture();
 const previous=(await f.fleet.rpc('status',{channel:'owner-development'})).template.manifest.artifacts[0];
 assert.equal(previous.entrypoint,'src/devices/runtime-child.mjs');
 const keys=['arch','bytes','format','platform','sha256','treeDigest','url'];
 let priorChecked=false;
 const strictVerifier=async(artifact,context)=>{
  if(Object.keys(artifact).sort().join(',')!==keys.join(','))throw Object.assign(Error('HOSTED_RELEASE_INPUT_INVALID'),{code:'HOSTED_RELEASE_INPUT_INVALID'});
  if(context.sourceCommit===f.oldSourceCommit){assert.equal(artifact.platform,'darwin');priorChecked=true;}
  return f.verifyHostedArtifact(artifact,context);
 };
 const prepared=await prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:strictVerifier});
 assert.equal(prepared.prepared,true);assert.equal(priorChecked,true);
 assert.deepEqual(f.counts(),{calls:1,verifications:3,signCalls:1});
});

test('cloud prepare fails closed on wrong artifact digest, script or live journal',async()=>{
 const mismatch=fixture();await assert.rejects(prepareCloudFleetRelease(mismatch.body,{...mismatch,verifyHostedArtifact:async(a,context)=>{const result=await mismatch.verifyHostedArtifact(a,context);return context.sourceCommit===mismatch.body.plan.sourceCommit?{...result,sha256:oldHash}:result;}}),{code:'RELEASE_HOSTED_ARTIFACT_MISMATCH'});assert.equal(mismatch.counts().signCalls,0);
 const script=fixture();script.body.protectedReadbackConfig.scriptSha256=oldHash;await assert.rejects(prepareCloudFleetRelease(script.body,script),{code:'WINDOWS_PROTECTED_READBACK_SCRIPT_MISMATCH'});assert.equal(script.counts().calls,0);assert.equal(script.counts().signCalls,0);
 const journal=fixture();journal.readback.journal.state='pending';await assert.rejects(prepareCloudFleetRelease(journal.body,journal),{code:'FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED'});assert.equal(journal.counts().signCalls,0);
});

test('cloud prepare rejects missing fixed verifier and unbound owner before touching device',async()=>{
 const f=fixture();await assert.rejects(prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:null}),{code:'RELEASE_SIGN_SERVICE_UNAVAILABLE'});
 await assert.rejects(prepareCloudFleetRelease(f.body,{...f,ownerToken:'wrong-owner-credential-with-sufficient-length'}),{code:'RELEASE_SIGN_SERVICE_UNAVAILABLE'});
 assert.deepEqual(f.counts(),{calls:0,verifications:0,signCalls:0});
 const channel=fixture();channel.body.plan.channel='stable';await assert.rejects(prepareCloudFleetRelease(channel.body,channel),{code:'RELEASE_SIGN_PLAN_INVALID'});assert.equal(channel.counts().signCalls,0);
});

test('forged equal Windows baseline cannot skip live installed proof',async()=>{
 const forged=fixture();forged.body.plan.artifacts[1].componentBaseline.files[0].sha256=targetHash;forged.body.protectedReadbackConfig=null;
 await assert.rejects(prepareCloudFleetRelease(forged.body,forged),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});assert.deepEqual(forged.counts(),{calls:0,verifications:0,signCalls:0});
 const unchanged=fixture();unchanged.body.plan.artifacts[1].componentBaseline.files[0].sha256=targetHash;
 const prepared=await prepareCloudFleetRelease(unchanged.body,unchanged);assert.equal(prepared.prepared,true);assert.deepEqual(unchanged.counts(),{calls:1,verifications:3,signCalls:1});
});

test('alternate-drive or redirected PowerShell cannot forge a protected readback',async()=>{
 const f=fixture();
 for(const change of [
  {powerShellPath:'X:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'},
  {powerShellPath:'C:\\Users\\Owner\\fake-powershell.exe'},
  {stateDirectory:'C:\\Users\\Owner\\.personal-commands-device'},
  {stateDirectory:'C:\\Users\\Owner\\.personal-commands-device\\runtime\\..'},
  {stateDirectory:'X:\\Users\\Owner\\.personal-commands-device\\runtime'},
  {protectedRoot:'X:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-1-2-3-4'}
 ]){
  const config={...f.body.protectedReadbackConfig,...change};
  assert.throws(()=>validateProtectedReadbackConfig(config),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
  await assert.rejects(prepareCloudFleetRelease({...f.body,protectedReadbackConfig:config},f),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
 }
 assert.deepEqual(f.counts(),{calls:0,verifications:0,signCalls:0});
});

test('abandoned signed intent expires before the prior head and cannot starve renewal',async()=>{
 const tooClose=fixture({priorRemainingMs:5400000});
 await assert.rejects(prepareCloudFleetRelease(tooClose.body,tooClose),{code:'RELEASE_PRIOR_HEAD_TOO_CLOSE'});
 assert.equal(tooClose.counts().calls,0);assert.equal(tooClose.counts().signCalls,0);
 const tooLong=fixture();tooLong.body.plan.expiresAt=tooLong.now()+7200000;
 await assert.rejects(prepareCloudFleetRelease(tooLong.body,tooLong),{code:'RELEASE_SIGN_PLAN_INVALID'});
 assert.equal(tooLong.counts().signCalls,0);
});

test('a new or changed Mac native binary cannot be signed from owner metadata',async()=>{
 const f=fixture();const verify=async(a,context)=>{
  const result=await f.verifyHostedArtifact(a,context);
  const native={path:'bin/pc-pty-relay',kind:'file',sha256:targetHash,size:10};
  if(context.sourceCommit===f.body.plan.sourceCommit)return {...result,files:[...result.files,native]};
  return result;
 };
 await assert.rejects(prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:verify}),{code:'RELEASE_MAC_NATIVE_CONTINUITY_REQUIRED'});
 assert.equal(f.counts().calls,0);assert.equal(f.counts().signCalls,0);
 const changed=fixture(),changedVerifier=async(a,context)=>{
  const result=await changed.verifyHostedArtifact(a,context);
  return a.platform==='darwin'&&context.sourceCommit===changed.body.plan.sourceCommit?{...result,files:result.files.map(row=>row.path==='bin/komlan-ax'?{...row,sha256:oldHash}:row)}:result;
 };
 await assert.rejects(prepareCloudFleetRelease(changed.body,{...changed,verifyHostedArtifact:changedVerifier}),{code:'RELEASE_MAC_NATIVE_CONTINUITY_REQUIRED'});assert.equal(changed.counts().signCalls,0);
});

test('only the three reviewed Mac PTY additions may extend prior native inventory',async()=>{
 const f=fixture(),pins=[
  {path:'bin/pc-pty-relay',kind:'file',sha256:'b7602254591c17ef1691a05ecbe50e291026401cf1c1f1873d3e8a23f4738fab',size:52496},
  {path:'bin/pty-build.json',kind:'file',sha256:'d5f0eb5c9129e90edf92a36835aadd010469eb8fe715eecc78a9bd7b489a4dbb',size:165},
  {path:'native/macos/PtyRelay.c',kind:'file',sha256:'5bdefdbc16c03bcaf60bc3f150425d52b3006d1b399fb767302ebb6cfea8aa36',size:5446}
 ];
 const verify=async(a,context)=>{
  const result=await f.verifyHostedArtifact(a,context);
  return a.platform==='darwin'&&context.sourceCommit===f.body.plan.sourceCommit?{...result,files:[...result.files,...pins]}:result;
 };
 const prepared=await prepareCloudFleetRelease(f.body,{...f,verifyHostedArtifact:verify});assert.equal(prepared.prepared,true);assert.equal(f.counts().signCalls,1);
 const altered=fixture(),tampered=async(a,context)=>{
  const result=await altered.verifyHostedArtifact(a,context);
  return a.platform==='darwin'&&context.sourceCommit===altered.body.plan.sourceCommit?{...result,files:[...result.files,{...pins[0],sha256:oldHash},...pins.slice(1)]}:result;
 };
 await assert.rejects(prepareCloudFleetRelease(altered.body,{...altered,verifyHostedArtifact:tampered}),{code:'RELEASE_MAC_NATIVE_CONTINUITY_REQUIRED'});assert.equal(altered.counts().signCalls,0);
});
