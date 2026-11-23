import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {FleetReleases,releaseConfigFromEnv,verifyFleetEnvelope} from '../src/fleet-releases.mjs';
import {signReleaseOffer,verifyReleaseOffer} from '../../../agent/src/updates/release-offer.mjs';
import {ConnectionStore} from '../src/store.mjs';

const {publicKey,privateKey}=generateKeyPairSync('ed25519'),keys=new Map([['release-test',publicKey]]),accountId='a'.repeat(64),deviceId=randomUUID(),otherDevice=randomUUID();
const now=Date.now(),artifactOrigins=['https://release.invalid'];
const manifest=(changes={})=>({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'owner-release-1',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:now-1000,expiresAt:now+604799000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'tar.gz',url:'https://release.invalid/owner-release-1.tar.gz',bytes:1024,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}],...changes});
const signed=m=>signReleaseOffer(m,{keyId:'release-test',privateKey});
const context={keys,accountId,channel:'stable',artifactOrigins,now};
const offerQuery={session:'active-session',channel:'stable',arch:'x64',protocolVersion:1,stateVersion:1};
const template=m=>({manifest:m,envelope:signed(m),digest:createHash('sha256').update(Buffer.from(signed(m).payload,'base64')).digest('hex')});

test('cloud and endpoint agree on the signed immutable release wire format',()=>{
 const envelope=signed(manifest());
 const cloud=verifyFleetEnvelope(envelope,context),endpoint=verifyReleaseOffer(envelope,{...context,deviceId,platform:'win32',arch:'x64'});
 assert.deepEqual(cloud.manifest,endpoint.manifest);assert.equal(cloud.digest,endpoint.digest);
 for(const change of [{extra:true},{accountId:'f'.repeat(64)},{channel:'other'},{protocolVersion:2},{sequence:0},{deviceIds:[]},{expiresAt:now-1},{artifacts:[{...manifest().artifacts[0],url:'https://untrusted.invalid/release.tar.gz'}]}]){
  const candidate=signed(manifest(change));assert.throws(()=>verifyFleetEnvelope(candidate,context));assert.throws(()=>verifyReleaseOffer(candidate,{...context,deviceId,platform:'win32',arch:'x64'}));
 }
});

test('dedicated Windows recovery verifies and renews only the signed exact laptop audience',async()=>{
 const channel='owner-development',binding={...context,channel};
 const initial=manifest({channel,releaseId:'targeted-v1-windows-recovery-fixture',expiresAt:now+1800000});
 let approved=template(initial);const calls=[];
 const service=new FleetReleases({store:{releaseRpc:async(action,body)=>{
  calls.push(action);
  if(action==='status')return {template:approved,devices:[{deviceId,platform:'win32'},{deviceId:otherDevice,platform:'win32'}]};
  if(action==='current')return {template:approved,platform:'win32',offer:null};
  if(action==='renew'){approved=template(body.manifest);return {renewed:true};}
  if(action==='offer')return {digest:body.digest,envelope:body.envelope};
  assert.fail(action);
 }},...binding,signer:{keyId:'release-test',privateKey},now:()=>now});
 const exact=await service.exactDeviceOffer({channel,deviceId,arch:'x64'});
 assert.equal(exact.digest,approved.digest);
 await assert.rejects(service.exactDeviceOffer({channel,deviceId:otherDevice,arch:'x64'}),{code:'RELEASE_AUDIENCE_DENIED'});
 const query={...offerQuery,channel};
 assert.equal((await service.offer(otherDevice,'synthetic-device-token',query)).reason,'RELEASE_AUDIENCE_PENDING');
 assert.equal(calls.filter(action=>action==='renew').length,1);
 assert.deepEqual(approved.manifest.deviceIds,[deviceId]);
 assert.deepEqual(approved.manifest.artifacts,initial.artifacts);
 const offered=await service.offer(deviceId,'synthetic-device-token',query);
 const endpoint={...binding,deviceId,platform:'win32',arch:'x64'};
 assert.equal(verifyReleaseOffer(offered.envelope,endpoint).digest,approved.digest);
 assert.throws(()=>verifyReleaseOffer(offered.envelope,{...endpoint,deviceId:otherDevice}),{code:'RELEASE_DEVICE_MISMATCH'});
 for(const change of [{deviceIds:[deviceId,otherDevice]},{artifacts:[{...initial.artifacts[0],arch:'arm64'}]},{artifacts:[{...initial.artifacts[0],platform:'darwin'}]}]){
  const invalid=signed({...initial,...change});
  assert.throws(()=>verifyFleetEnvelope(invalid,binding),{code:'RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID'});
  assert.throws(()=>verifyReleaseOffer(invalid,endpoint),{code:'RELEASE_WINDOWS_RECOVERY_SCOPE_INVALID'});
 }
});

test('direct Windows recovery publication requires the v2 archive and an enrolled laptop even when offline',async()=>{
 const channel='owner-development',release=manifest({channel,releaseId:'targeted-v1-windows-recovery-offline'});
 const approved=template(release),calls=[];
 let devices=[{deviceId,platform:'win32',connectivity:'offline',lastSeen:null}],current=null,missingProof=false,revokedDuringVerification=false;
 const service=new FleetReleases({store:{releaseRpc:async(action,body)=>{
  calls.push(action);
  if(action==='status')return {template:current,devices};
  assert.equal(action,'publish');assert.equal(body.digest,approved.digest);
  return {published:true};
 }},...context,now:()=>now,verifyHostedArtifact:async(artifact,options)=>{
  calls.push('verifyHosted');
  assert.equal(artifact.platform,'win32');assert.equal(artifact.entrypoint,undefined);
  assert.deepEqual(options,{sourceCommit:release.sourceCommit,requireWindowsRecoveryCoordinator:true});
  if(missingProof)throw Object.assign(Error('fixture missing v2 proof'),{code:'HOSTED_RELEASE_REQUIRED_FILE'});
  if(revokedDuringVerification)devices=[];
 }});
 const body={channel,envelope:approved.envelope};
 assert.equal((await service.publish(body)).published,true);
 assert.deepEqual(calls,['status','verifyHosted','status','publish']);
 for(const invalid of [[],[{deviceId:otherDevice,platform:'win32'}],[{deviceId,platform:'darwin'}]]){
  devices=invalid;
  await assert.rejects(service.publish(body),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});
 }
 assert.equal(calls.filter(action=>action==='publish').length,1);
 devices=[{deviceId,platform:'win32',connectivity:'offline'}];missingProof=true;
 await assert.rejects(service.publish(body),{code:'HOSTED_RELEASE_REQUIRED_FILE'});
 assert.equal(calls.filter(action=>action==='publish').length,1);
 missingProof=false;revokedDuringVerification=true;
 await assert.rejects(service.publish(body),{code:'RELEASE_SIGN_AUDIENCE_INVALID'});
 assert.equal(calls.filter(action=>action==='publish').length,1);
 current=approved;
 assert.equal((await service.publish(body)).published,true);
 assert.deepEqual(calls.slice(-2),['status','publish']);
});

test('a signed Linux browser artifact has the same wire verification and truthful compatibility status',async()=>{
 const linux=manifest({artifacts:[{...manifest().artifacts[0],platform:'linux',arch:'x64'}]}),approved=template(linux);
 const cloud=verifyFleetEnvelope(approved.envelope,context),endpoint=verifyReleaseOffer(approved.envelope,{...context,deviceId,platform:'linux',arch:'x64'});assert.equal(cloud.digest,endpoint.digest);
 assert.throws(()=>verifyFleetEnvelope(signed({...linux,artifacts:[{...linux.artifacts[0],arch:'arm64'}]}),context),{code:'RELEASE_ARTIFACT_INVALID'});
 const service=new FleetReleases({store:{releaseRpc:async()=>({template:approved,devices:[{platform:'linux',desiredDigest:approved.digest,compatibility:'RELEASE_PLATFORM_UNSUPPORTED'},{platform:'darwin',desiredDigest:null}]})},...context,now:()=>now});
 const status=await service.status('stable');assert.equal(status.devices[0].compatibility,'compatible');assert.equal(status.devices[1].compatibility,'RELEASE_PLATFORM_UNSUPPORTED');
});
test('release service refuses tampering, unknown signer and noncanonical signed payloads',()=>{
 const original=signed(manifest());assert.throws(()=>verifyFleetEnvelope({...original,signature:'A'.repeat(88)},context),{code:'RELEASE_SIGNATURE_INVALID'});
 assert.throws(()=>verifyFleetEnvelope({...original,keyId:'unknown'},context),{code:'RELEASE_SIGNER_UNTRUSTED'});
 assert.throws(()=>verifyFleetEnvelope({...original,extra:true},context),{code:'RELEASE_ENVELOPE_INVALID'});
});
test('release signer configuration must match an independently pinned public key',()=>{
 const pem=publicKey.export({type:'spki',format:'pem'}),secret=privateKey.export({type:'pkcs8',format:'pem'});
 const env={PC_RELEASE_PUBLIC_KEYS:JSON.stringify({'release-test':pem}),PC_RELEASE_ARTIFACT_ORIGINS:JSON.stringify(artifactOrigins),PC_RELEASE_SIGNING_KEY:secret,PC_RELEASE_SIGNING_KEY_ID:'release-test'};
 assert.equal(releaseConfigFromEnv(env).signer.keyId,'release-test');
 const other=generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});
 assert.throws(()=>releaseConfigFromEnv({...env,PC_RELEASE_SIGNING_KEY:other}),{code:'RELEASE_SIGNER_CONFIG_INVALID'});
 assert.throws(()=>releaseConfigFromEnv({PC_RELEASE_PUBLIC_KEYS:'invalid'}),{code:'RELEASE_TRUST_CONFIG_INVALID'});
});
test('future compatible device gets an exact-audience derivative of only the approved template',async()=>{
 const approved=template(manifest());let saved;
 const store={releaseRpc:async(action,body)=>{if(action==='current')return {platform:'win32',template:approved,offer:saved};assert.equal(action,'offer');saved=body;return {envelope:body.envelope,digest:body.digest};}};
 const service=new FleetReleases({store,...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 const result=await service.offer(otherDevice,'synthetic-device-token',offerQuery);
 assert.equal(result.assigned,true);const accepted=verifyReleaseOffer(result.envelope,{...context,deviceId:otherDevice,platform:'win32',arch:'x64'});
 assert.deepEqual(accepted.manifest.deviceIds,[otherDevice]);
 assert.deepEqual({...accepted.manifest,deviceIds:manifest().deviceIds},manifest());
 assert.equal(saved.templateDigest,approved.digest);
 assert.equal((await service.offer(otherDevice,'synthetic-device-token',offerQuery)).digest,result.digest);
});
test('signed targeted-v1 release offers only listed devices while legacy releases retain fleet enrollment',async()=>{
 const mac=randomUUID(),linux=randomUUID(),offlineWindows=randomUUID(),fresh=randomUUID(),targeted=manifest({releaseId:'targeted-v1-owner-release-6',sequence:6,deviceIds:[deviceId],artifacts:[...manifest().artifacts,{...manifest().artifacts[0],platform:'linux',url:'https://release.invalid/linux.tar.gz'},{...manifest().artifacts[0],platform:'darwin',url:'https://release.invalid/mac.tar.gz'}]}),approved=template(targeted);
 const devices=new Map([[deviceId,'win32'],[mac,'darwin'],[linux,'linux'],[offlineWindows,'win32']]),offers=[];let cachedOffer=null;
 const store={releaseRpc:async(action,body)=>{
  if(action==='current')return {platform:devices.get(body.deviceId),template:approved,offer:cachedOffer};
  if(action==='offer'){offers.push(body);return {envelope:body.envelope,digest:body.digest};}
  if(action==='status')return {template:approved,devices:[...devices].map(([id,platform])=>({deviceId:id,platform,desiredDigest:null,desiredReleaseId:targeted.releaseId,desiredSourceCommit:targeted.sourceCommit,desiredSequence:targeted.sequence}))};
  assert.fail(action);
 }};
 const service=new FleetReleases({store,...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 devices.set(fresh,'win32'); // A later enrollment must not inherit the targeted channel head.
 for(const id of [mac,linux,offlineWindows,fresh])assert.equal((await service.offer(id,'synthetic-device-token',offerQuery)).reason,'RELEASE_AUDIENCE_PENDING');
 assert.equal(offers.length,0);
 const result=await service.offer(deviceId,'synthetic-device-token',offerQuery);assert.equal(result.assigned,true);assert.equal(offers.length,1);
 assert.deepEqual(verifyFleetEnvelope(result.envelope,context).manifest.deviceIds,[deviceId]);
 cachedOffer=template({...targeted,deviceIds:[deviceId,mac]});
 await assert.rejects(service.offer(deviceId,'synthetic-device-token',offerQuery),{code:'RELEASE_STORAGE_CORRUPT'});
 cachedOffer=null;
 const status=await service.status('stable');assert.equal(status.devices.find(d=>d.deviceId===deviceId).compatibility,'device_arch_not_yet_observed');
 for(const id of [mac,linux,offlineWindows,fresh]){
  const excluded=status.devices.find(d=>d.deviceId===id);
  assert.equal(excluded.compatibility,'RELEASE_AUDIENCE_PENDING');
  assert.equal(excluded.desiredReleaseId,null);assert.equal(excluded.desiredSourceCommit,null);assert.equal(excluded.desiredSequence,null);
 }
});
test('owner exact-device envelope is the same signed derivative as the device feed without writing an offer',async()=>{
 const mac=randomUUID(),base=manifest(),targeted=manifest({releaseId:'targeted-v1-cold-adoption',deviceIds:[deviceId,mac],artifacts:[...base.artifacts,{...base.artifacts[0],platform:'darwin',arch:'arm64',url:'https://release.invalid/mac.tar.gz'}]}),approved=template(targeted),calls=[];
 const store={releaseRpc:async(action,body)=>{
  calls.push({action,body});
  if(action==='status')return {template:approved,devices:[{deviceId,platform:'win32'},{deviceId:mac,platform:'darwin'}]};
  if(action==='current')return {platform:'darwin',template:approved,offer:null};
  if(action==='offer')return {envelope:body.envelope,digest:body.digest};
  assert.fail(action);
 }};
 const service=new FleetReleases({store,...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 const exact=await service.exactDeviceOffer({channel:'stable',deviceId:mac,arch:'arm64'});
 assert.deepEqual(calls.map(row=>row.action),['status']);assert.equal(exact.prepared,true);
 assert.equal(exact.headDigest,approved.digest);assert.equal(exact.sourceCommit,targeted.sourceCommit);
 const verified=verifyReleaseOffer(exact.envelope,{...context,deviceId:mac,platform:'darwin',arch:'arm64'});
 assert.equal(verified.digest,exact.digest);assert.deepEqual(verified.manifest.deviceIds,[mac]);
 assert.deepEqual({...verified.manifest,deviceIds:targeted.deviceIds},targeted);
 const normal=await service.offer(mac,'synthetic-device-token',{...offerQuery,arch:'arm64'});
 assert.deepEqual(normal.envelope,exact.envelope);assert.equal(normal.digest,exact.digest);
});
test('exact-device envelope fails closed on stale, unlisted, unregistered or unsupported current heads',async()=>{
 const approved=template(manifest({releaseId:'targeted-v1-cold-adoption'})),row={deviceId,platform:'win32'};
 const run=async({head=approved,devices=[row],signer=true,requested=deviceId,arch='x64'}={})=>{
  const calls=[],service=new FleetReleases({store:{releaseRpc:async(action,body)=>{calls.push({action,body});assert.equal(action,'status');return {template:head,devices};}},...context,signer:signer?{keyId:'release-test',privateKey}:null,now:()=>now});
  let error;try{await service.exactDeviceOffer({channel:'stable',deviceId:requested,arch});}catch(e){error=e;}
  assert(error);assert(calls.every(call=>call.action==='status'));return {error,calls};
 };
 assert.equal((await run({head:null})).error.code,'RELEASE_CURRENT_HEAD_REQUIRED');
 assert.equal((await run({head:template(manifest())})).error.code,'RELEASE_EXACT_DEVICE_TARGET_REQUIRED');
 assert.equal((await run({head:template(manifest({releaseId:'targeted-v1-expired',issuedAt:now-604800000,expiresAt:now}))})).error.code,'RELEASE_EXPIRED');
 assert.equal((await run({requested:otherDevice})).error.code,'RELEASE_AUDIENCE_DENIED');
 assert.equal((await run({devices:[]})).error.code,'RELEASE_DEVICE_NOT_ELIGIBLE');
 assert.equal((await run({devices:[row,row]})).error.code,'RELEASE_STORAGE_CORRUPT');
 assert.equal((await run({devices:[{deviceId,platform:'darwin'}]})).error.code,'RELEASE_PLATFORM_UNSUPPORTED');
 assert.equal((await run({arch:'arm64'})).error.code,'RELEASE_PLATFORM_UNSUPPORTED');
 assert.equal((await run({head:{...approved,digest:'f'.repeat(64)}})).error.code,'RELEASE_STORAGE_CORRUPT');
 assert.equal((await run({head:{...approved,manifest:{...approved.manifest,sourceCommit:'e'.repeat(40)}}})).error.code,'RELEASE_STORAGE_CORRUPT');
 const absent=await run({signer:false});assert.equal(absent.error.code,'RELEASE_SIGNER_NOT_CONFIGURED');assert.equal(absent.calls.length,0);
});
test('unconfigured signer does not broaden audience and unsupported components get explicit reasons',async()=>{
 const approved=template(manifest()),store={releaseRpc:async()=>({platform:'win32',template:approved})};
 const service=new FleetReleases({store,...context,now:()=>now});
 assert.equal((await service.offer(otherDevice,'synthetic-device-token',offerQuery)).reason,'RELEASE_AUDIENCE_PENDING');
 const browser=new FleetReleases({store:{releaseRpc:async()=>({platform:'linux',template:approved})},...context,now:()=>now});
 assert.equal((await browser.offer(otherDevice,'synthetic-device-token',offerQuery)).reason,'RELEASE_PLATFORM_UNSUPPORTED');
 assert.equal((await service.offer(deviceId,'synthetic-device-token',{...offerQuery,protocolVersion:2})).reason,'RELEASE_COMPATIBILITY_BLOCKED');
});
test('targeted renewal advances sequence without widening its signed audience',async()=>{
 let approved=template(manifest({releaseId:'targeted-v1-renewed-owner',issuedAt:now-604000000,expiresAt:now+800000}));const previous=approved;let renewals=0;
 const store={releaseRpc:async(action,body)=>{
  if(action==='current')return {platform:'win32',template:approved};
  if(action==='renew'){renewals++;assert.equal(body.expectedDigest,previous.digest);approved=body;return {renewed:true};}
  else if(action==='offer')return body;
  else assert.fail(action);
 }};
 const service=new FleetReleases({store,...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 const result=await service.offer(deviceId,'synthetic-device-token',offerQuery);
 assert.equal(renewals,1);assert.equal(result.sequence,2);assert.notEqual(result.digest,previous.digest);
 const {sequence,issuedAt,expiresAt,...rest}=approved.manifest;
 const {sequence:oldSequence,issuedAt:oldIssuedAt,expiresAt:oldExpiresAt,...oldRest}=previous.manifest;
 assert.deepEqual(rest,oldRest);assert.equal(sequence,oldSequence+1);assert.equal(expiresAt-issuedAt,604800000);
 assert.equal((await service.offer(otherDevice,'synthetic-device-token',offerQuery)).reason,'RELEASE_AUDIENCE_PENDING');
});
test('a prepared next sequence defers only its conflicting automatic renewal',async()=>{
 const approved=template(manifest({issuedAt:now-604000000,expiresAt:now+800000}));let renewals=0;
 const store={releaseRpc:async action=>{
  if(action==='status')return {template:approved,devices:[]};
  if(action==='renew'){renewals++;throw Object.assign(Error('reserved'),{code:'RELEASE_SIGN_SEQUENCE_RESERVED'});}
  assert.fail(action);
 }};
 const service=new FleetReleases({store,...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 const status=await service.status('stable');assert.equal(status.template.digest,approved.digest);assert.equal(status.renewalDeferred,true);assert.equal(renewals,1);
 const broken=new FleetReleases({store:{releaseRpc:async action=>{if(action==='status')return {template:approved,devices:[]};throw Object.assign(Error('database unavailable'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});}},...context,signer:{keyId:'release-test',privateKey},now:()=>now});
 await assert.rejects(broken.status('stable'),{code:'CONNECTION_DATABASE_UNAVAILABLE'});
});
test('expired offers never activate without a signer renewal and reports cannot fabricate an offline phase',async()=>{
 const approved=template(manifest({issuedAt:now-604800000,expiresAt:now-1}));const calls=[];
 const service=new FleetReleases({store:{releaseRpc:async(action,body)=>{calls.push(action);return {platform:'win32',template:approved};}},...context,now:()=>now});
 assert.equal((await service.offer(deviceId,'synthetic-device-token',offerQuery)).reason,'RELEASE_EXPIRED');assert.deepEqual(calls,['current']);
 await assert.rejects(service.report(deviceId,'synthetic-device-token',{session:'active-session',channel:'stable',reportId:randomUUID(),counter:1,desiredDigest:null,phase:'offline',actualSourceCommit:null,actualReleaseDigest:null,reasonCode:null}),{code:'RELEASE_REPORT_INVALID'});
});
test('publication verifies before storage and forbids caller-selected account metadata',async()=>{
 let calls=0;const service=new FleetReleases({store:{releaseRpc:async()=>{calls++;return {published:true};}},...context,now:()=>now});
 await assert.rejects(service.publish({channel:'stable',envelope:signed(manifest({accountId:'f'.repeat(64)}))}),{code:'RELEASE_ACCOUNT_MISMATCH'});
 await assert.rejects(service.publish({channel:'stable',envelope:signed(manifest()),accountId}),{code:'RELEASE_PUBLICATION_INVALID'});assert.equal(calls,0);
 assert.equal((await service.publish({channel:'stable',envelope:signed(manifest())})).published,true);assert.equal(calls,1);
});
test('release persistence is a fixed separate RPC and transport ambiguity is never retried',async()=>{
 let count=0;const store=new ConnectionStore({url:'https://db.invalid',key:'synthetic',transport:'synthetic',fetchImpl:async(url,options)=>{count++;assert.equal(url,'https://db.invalid/rest/v1/rpc/pc_release_dispatch');assert.equal(JSON.parse(options.body).p_action,'publish');throw new DOMException('synthetic lost reply','TimeoutError');}});
 await assert.rejects(store.releaseRpc('publish',{}),{code:'CONNECTION_DATABASE_TIMEOUT'});assert.equal(count,1);
});
test('supervisor observations are an optional complete typed group, never a partially accepted identity',async()=>{
 const calls=[],service=new FleetReleases({store:{releaseRpc:async(action,body)=>{calls.push(body);return {accepted:true};}},...context});
 const body={session:'current-session',channel:'stable',reportId:randomUUID(),counter:1,desiredDigest:null,phase:'pending',actualSourceCommit:null,actualReleaseDigest:null,reasonCode:null};
 await assert.rejects(service.report(deviceId,'synthetic-device-token',{...body,supervisorSourceCommit:'b'.repeat(40)}),{code:'RELEASE_REPORT_INVALID'});
 await assert.rejects(service.report(deviceId,'synthetic-device-token',{...body,supervisorSourceCommit:['b'.repeat(40)],supervisorReleaseDigest:'c'.repeat(64),supervisorTreeDigest:'d'.repeat(64)}),{code:'RELEASE_REPORT_INVALID'});
 assert.equal(calls.length,0);
 await service.report(deviceId,'synthetic-device-token',{...body,supervisorSourceCommit:null,supervisorReleaseDigest:null,supervisorTreeDigest:null});
 assert.equal(calls.length,1);assert.equal(calls[0].supervisorSourceCommit,null);
});
