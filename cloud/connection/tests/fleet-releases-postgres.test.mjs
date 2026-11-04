import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {FleetReleases,verifyFleetEnvelope} from '../src/fleet-releases.mjs';
import {signReleaseOffer} from '../../../agent/src/updates/release-offer.mjs';

const pg=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const hash=value=>createHash('sha256').update(value).digest('hex');
const execute=promisify(execFile);

test('owned PostgreSQL release service keeps fleet publication, enrollment, renewal and reports account/session bound',{skip:!available,timeout:120000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-fleet-release-pg-')),cluster=path.join(root,'db'),socket=path.join(root,'s');
 await fs.mkdir(socket,{mode:0o700});const env={...process.env,PGTZ:'UTC'};
 for(const key of Object.keys(env))if(key.startsWith('PG')&&key!=='PGTZ')delete env[key];
 t.after(async()=>{
  if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});
  await fs.rm(root,{recursive:true,force:true});
 });
 execFileSync(path.join(pg,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=16`,'-w','start'],{env,stdio:'pipe',timeout:15000});
 const args=['-X','-v','ON_ERROR_STOP=1','-h',socket,'-d','postgres','-U',os.userInfo().username,'-tA','-q'];
 const sql=statement=>execFileSync(path.join(pg,'psql'),args,{input:statement,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon; create role authenticated; create role service_role;');
 sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 const dispatcherBefore=sql("select md5(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));");
 sql(await fs.readFile(new URL('../supabase/migrations/20261030100219_shared_fleet_release_control.sql',import.meta.url),'utf8'));
 sql(await fs.readFile(new URL('../supabase/migrations/20261030102606_shared_fleet_supervisor_observations.sql',import.meta.url),'utf8'));
 sql(await fs.readFile(new URL('../supabase/migrations/20261104084420_targeted_release_audience.sql',import.meta.url),'utf8'));
 sql(await fs.readFile(new URL('../supabase/rollback-targeted-release-audience-20261104.sql',import.meta.url),'utf8'));
 sql(await fs.readFile(new URL('../supabase/migrations/20261104084420_targeted_release_audience.sql',import.meta.url),'utf8'));
 assert.equal(sql("select md5(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));"),dispatcherBefore);
 const transport='owned-fleet-transport',accountId=hash('owned-fleet-owner'),deviceId=randomUUID(),macId=randomUUID(),linuxId=randomUUID();
 const token='synthetic-fleet-device-token',session='session-1',artifactOrigins=['https://release.invalid'];
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),keys=new Map([['fixture',publicKey]]),context={keys,accountId,channel:'stable',artifactOrigins};
 const envelope=manifest=>signReleaseOffer(manifest,{keyId:'fixture',privateKey});
 const manifest=(changes={})=>({schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'release-1',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+172800000,protocolVersion:1,stateVersion:1,artifacts:['win32','darwin'].map(platform=>({platform,arch:'x64',format:'tar.gz',url:`https://release.invalid/${platform}.tar.gz`,bytes:100,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'})),...changes});
 const insertDevice=(id,platform,lastSeen='clock_timestamp()')=>sql(`insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen,session) values(${literal(id)},${literal(platform)},${literal(platform)},'owned-fixture','[]',${literal(hash(token))},${lastSeen},${literal(session)});`);
 sql(`insert into pc_connection.config values(true,${literal(hash(transport))});`);insertDevice(deviceId,'win32');insertDevice(macId,'darwin',"clock_timestamp()-interval '1 hour'");insertDevice(linuxId,'linux');
 const rpc=async(action,body,credential=transport)=>{
  try{const result=await execute(path.join(pg,'psql'),[...args,'-c',`set role anon; select public.pc_release_dispatch(${literal(credential)},${literal(action)},${literal(JSON.stringify(body))}::jsonb);`],{env,timeout:10000});return JSON.parse(result.stdout.trim());}
  catch(error){const code=String(error.stderr??'').match(/ERROR:\s+([A-Z_]+)/)?.[1]??'POSTGRES_ERROR';throw Object.assign(Error(code),{code});}
 };
 const store={releaseRpc:rpc},service=new FleetReleases({store,accountId,keys,artifactOrigins,signer:{keyId:'fixture',privateKey}});
 const query={session,channel:'stable',arch:'x64',protocolVersion:1,stateVersion:1};
 let original,offered;
 await t.test('tables are inaccessible and both transport and exact bound owner are required',async()=>{
  assert.throws(()=>sql('set role anon; select * from pc_releases.accounts;'));
  await assert.rejects(rpc('status',{accountId,channel:'stable'},'wrong-transport'),{code:'CONNECTION_TRANSPORT_REQUIRED'});
  original=manifest();assert.equal((await service.publish({envelope:envelope(original),channel:'stable'})).published,true);
  await assert.rejects(rpc('status',{accountId:'f'.repeat(64),channel:'stable'}),{code:'RELEASE_ACCOUNT_MISMATCH'});
 });
 await t.test('owner publication is immutable and a lost reply can be reconciled without a new release',async()=>{
  assert.equal((await service.publish({envelope:envelope(original),channel:'stable'})).idempotent,true);
  await assert.rejects(service.publish({envelope:envelope({...original,sourceCommit:'e'.repeat(40)}),channel:'stable'}),{code:'RELEASE_EQUIVOCATION_REJECTED'});
  const high={...original,sequence:3};await service.publish({envelope:envelope(high),channel:'stable'});
  await assert.rejects(service.publish({envelope:envelope({...original,sequence:2}),channel:'stable'}),{code:'RELEASE_DOWNGRADE_REJECTED'});
  await assert.rejects(service.publish({envelope:envelope({...original,sequence:4,sourceCommit:'e'.repeat(40)}),channel:'stable'}),{code:'RELEASE_ID_REUSED'});
  assert.equal((await service.publish({envelope:envelope(original),channel:'stable'})).currentSequence,3);
 });
 await t.test('existing/offline fleet is assigned one source and Linux is explicitly unsupported',async()=>{
  const status=await service.status('stable');assert.equal(status.devices.length,3);assert.equal(new Set(status.devices.map(d=>d.desiredSourceCommit)).size,1);
  assert.equal(status.devices.find(d=>d.deviceId===macId).phase,'offline');
  assert.equal(status.devices.find(d=>d.deviceId===linuxId).compatibility,'RELEASE_PLATFORM_UNSUPPORTED');
  assert.equal((await service.offer(linuxId,token,query)).reason,'RELEASE_PLATFORM_UNSUPPORTED');
 });
 await t.test('feed authenticates exact device/session, future enrollment and exact audience',async()=>{
  await assert.rejects(service.offer(deviceId,'incorrect-long-device-token',query),{code:'DEVICE_AUTHENTICATION_REQUIRED'});
  await assert.rejects(service.offer(deviceId,token,{...query,session:'superseded'}),{code:'DEVICE_SESSION_SUPERSEDED'});
  offered=await service.offer(deviceId,token,query);assert.equal(offered.assigned,true);
  assert.equal((await service.offer(deviceId,token,query)).digest,offered.digest);
  const future=randomUUID();insertDevice(future,'win32');const result=await service.offer(future,token,query);
  assert.equal(result.sourceCommit,offered.sourceCommit);assert.deepEqual(verifyFleetEnvelope(result.envelope,context).manifest.deviceIds,[future]);
  assert.notEqual(result.digest,offered.digest);
  sql(`update pc_connection.devices set revoked=true where id=${literal(future)};`);
  await assert.rejects(service.offer(future,token,query),{code:'DEVICE_UNKNOWN_OR_REVOKED'});
 });
 await t.test('reports enforce durable identity, monotonic current-session counters and observed active equality',async()=>{
  const body={session,channel:'stable',reportId:randomUUID(),counter:1,desiredDigest:offered.digest,phase:'deferred_busy',actualSourceCommit:'a'.repeat(40),actualReleaseDigest:'a'.repeat(64),reasonCode:'RUNTIME_BUSY'};
  assert.equal((await service.report(deviceId,token,body)).accepted,true);
  assert.equal((await service.report(deviceId,token,body)).idempotent,true);
  await assert.rejects(service.report(deviceId,token,{...body,phase:'staging'}),{code:'RELEASE_REPORT_ID_REUSED'});
  await assert.rejects(service.report(deviceId,token,{...body,reportId:randomUUID()}),{code:'RELEASE_REPORT_OUT_OF_ORDER'});
  await assert.rejects(service.report(deviceId,token,{...body,reportId:randomUUID(),counter:2,phase:'active'}),{code:'RELEASE_REPORT_ACTIVE_MISMATCH'});
  const active={...body,reportId:randomUUID(),counter:2,phase:'active',actualSourceCommit:offered.sourceCommit,actualReleaseDigest:offered.digest,reasonCode:null};
  await service.report(deviceId,token,active);
  const legacy=(await service.status('stable')).devices.find(d=>d.deviceId===deviceId);assert.equal(legacy.phase,'pending');assert.equal(legacy.reportedPhase,'active');assert.equal(legacy.reasonCode,'SUPERVISOR_UNOBSERVED');
  const supervised={...active,reportId:randomUUID(),counter:3,supervisorSourceCommit:offered.sourceCommit,supervisorReleaseDigest:offered.digest,supervisorTreeDigest:'d'.repeat(64)};
  await assert.rejects(service.report(deviceId,token,{...supervised,supervisorSourceCommit:'e'.repeat(40)}),{code:'RELEASE_REPORT_SUPERVISOR_MISMATCH'});
  await assert.rejects(service.report(deviceId,token,{...supervised,supervisorTreeDigest:'f'.repeat(64)}),{code:'RELEASE_REPORT_SUPERVISOR_MISMATCH'});
  await service.report(deviceId,token,supervised);assert.equal((await service.status('stable')).devices.find(d=>d.deviceId===deviceId).phase,'active');
  sql(`update pc_connection.devices set session='session-2' where id=${literal(deviceId)};`);
  await assert.rejects(service.report(deviceId,token,active),{code:'DEVICE_SESSION_SUPERSEDED'});
  assert.equal((await service.status('stable')).devices.find(d=>d.deviceId===deviceId).phase,'pending');
  assert.equal((await service.status('stable')).devices.find(d=>d.deviceId===deviceId).supervisorConverged,false);
  await service.report(deviceId,token,{...supervised,session:'session-2',counter:1,reportId:randomUUID()});
  sql(`update pc_connection.devices set session=${literal(session)} where id=${literal(deviceId)};`);
 });
 await t.test('concurrent expiry catch-up renews one global sequence and leaves earlier offers immutable',async()=>{
  const expiring=manifest({releaseId:'release-2',sequence:10,issuedAt:Date.now()-6*86400000,expiresAt:Date.now()+3600000});
  await service.publish({envelope:envelope(expiring),channel:'stable'});
  const [windows,mac]=await Promise.all([service.offer(deviceId,token,query),service.offer(macId,token,query)]);
  assert.equal(windows.sequence,11);assert.equal(mac.sequence,11);assert.equal(windows.sourceCommit,mac.sourceCommit);
  assert.equal(sql(`select count(*) from pc_releases.releases where account_id=${literal(accountId)} and channel='stable' and sequence>10;`),'1');
  assert.equal(sql(`select digest from pc_releases.offers where account_id=${literal(accountId)} and channel='stable' and sequence=3 and device_id=${literal(deviceId)};`),offered.digest);
  assert.equal((await service.offer(deviceId,token,query)).digest,windows.digest);
  const renewedReport={session,channel:'stable',reportId:randomUUID(),counter:5,desiredDigest:windows.digest,phase:'active',actualSourceCommit:windows.sourceCommit,actualReleaseDigest:windows.digest,reasonCode:null,supervisorSourceCommit:windows.sourceCommit,supervisorReleaseDigest:offered.digest,supervisorTreeDigest:'d'.repeat(64)};
  await service.report(deviceId,token,renewedReport);assert.equal((await service.status('stable')).devices.find(d=>d.deviceId===deviceId).supervisorConverged,true);
  const oldReport={session,channel:'stable',reportId:randomUUID(),counter:99,desiredDigest:offered.digest,phase:'active',actualSourceCommit:offered.sourceCommit,actualReleaseDigest:offered.digest,reasonCode:null};
  await assert.rejects(service.report(deviceId,token,oldReport),{code:'RELEASE_REPORT_ASSIGNMENT_STALE'});
  const current=await rpc('current',{accountId,channel:'stable',deviceId,tokenHash:hash(token),session});
  const bad={...current.template.manifest,sourceCommit:'e'.repeat(40),sequence:12,issuedAt:Date.now(),expiresAt:Date.now()+604800000};
  const checked=verifyFleetEnvelope(envelope(bad),context);
  await assert.rejects(rpc('renew',{accountId,channel:'stable',expectedDigest:current.template.digest,...checked}),{code:'RELEASE_RENEWAL_INVALID'});
 });
 await t.test('targeted release leaves other enrolled and offline devices on their installed release',async()=>{
  const otherWin=randomUUID();insertDevice(otherWin,'win32',"clock_timestamp()-interval '1 hour'");
  const targeted=manifest({releaseId:'targeted-v1-release-12',sequence:12,deviceIds:[deviceId],artifacts:[...original.artifacts,{...original.artifacts[0],platform:'linux',url:'https://release.invalid/linux.tar.gz'}]});
  await service.publish({envelope:envelope(targeted),channel:'stable'});
  const fresh=randomUUID();insertDevice(fresh,'win32');
  for(const id of [macId,linuxId,otherWin,fresh])assert.equal((await service.offer(id,token,query)).reason,'RELEASE_AUDIENCE_PENDING');
  const status=await service.status('stable');
  for(const id of [macId,linuxId,otherWin,fresh]){
   const excluded=status.devices.find(d=>d.deviceId===id);
   assert.equal(excluded.compatibility,'RELEASE_AUDIENCE_PENDING');
   assert.equal(excluded.desiredReleaseId,null);assert.equal(excluded.desiredSourceCommit,null);assert.equal(excluded.desiredSequence,null);
  }
  const templateDigest=hash(Buffer.from(envelope(targeted).payload,'base64'));
  const forbidden={...targeted,deviceIds:[linuxId]},forbiddenEnvelope=envelope(forbidden);
  await assert.rejects(service.rpc('offer',{deviceId:linuxId,tokenHash:hash(token),session,channel:'stable',templateDigest,manifest:forbidden,envelope:forbiddenEnvelope,digest:hash(Buffer.from(forbiddenEnvelope.payload,'base64'))}),{code:'RELEASE_AUDIENCE_DENIED'});
  const widened={...targeted,deviceIds:[deviceId,macId]},widenedEnvelope=envelope(widened);
  await assert.rejects(service.rpc('offer',{deviceId,tokenHash:hash(token),session,channel:'stable',templateDigest,manifest:widened,envelope:widenedEnvelope,digest:hash(Buffer.from(widenedEnvelope.payload,'base64'))}),{code:'RELEASE_OFFER_INVALID'});
  const assigned=await service.offer(deviceId,token,query);assert.equal(assigned.assigned,true);
  assert.deepEqual(verifyFleetEnvelope(assigned.envelope,context).manifest.deviceIds,[deviceId]);
  await assert.rejects(service.publish({envelope:envelope({...targeted,sequence:13,deviceIds:[deviceId,linuxId]}),channel:'stable'}),{code:'RELEASE_ID_REUSED'});
  assert.equal((await service.status('stable')).template.sequence,12);
  const rollback=await fs.readFile(new URL('../supabase/rollback-targeted-release-audience-20261104.sql',import.meta.url),'utf8');
  assert.throws(()=>sql(rollback),/TARGETED_RELEASE_ROLLBACK_REQUIRES_REVIEW/);
 });
});
