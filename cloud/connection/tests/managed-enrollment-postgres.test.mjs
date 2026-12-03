import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {integrationPrincipal} from '../src/managed-enrollment.mjs';

const pg=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const hash=value=>createHash('sha256').update(value).digest('hex');
test('managed enrollment native PostgreSQL contract',{skip:!available,timeout:90000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-managed-pg-')),cluster=path.join(root,'db'),socket=path.join(root,'s');await fs.mkdir(socket,{mode:0o700});
 const env={...process.env,PGTZ:'UTC'};for(const key of Object.keys(env))if(key.startsWith('PG')&&key!=='PGTZ')delete env[key];
 let port=5432,host=socket;
 if(process.env.PC_TEST_PG_TCP==='1'){
  const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));host='127.0.0.1';
 }
 t.after(async()=>{if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});await fs.rm(root,{recursive:true,force:true});});
 execFileSync(path.join(pg,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 const connectionOptions=host===socket?`-k ${socket} -h '' -p ${port}`:`-k '' -h 127.0.0.1 -p ${port}`;
 try{execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`${connectionOptions} -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});}
 catch(error){t.diagnostic('Owned PostgreSQL startup: '+(await fs.readFile(path.join(root,'postgres.log'),'utf8').catch(()=>'log unavailable')).slice(-8192));throw error;}
 const sql=text=>execFileSync(process.env.PC_TEST_PSQL??path.join(pg,'psql'),['-X','-v','ON_ERROR_STOP=1','-h',host,'-p',String(port),'-d','postgres','-U',os.userInfo().username,'-tA','-q'],{input:text,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon;create role authenticated;create role service_role;');
 sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 const originalDispatcher=sql("select pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);");
 sql(await fs.readFile(new URL('../migrations/20261203-kocre-managed-enrollment.sql',import.meta.url),'utf8'));
 sql(`insert into pc_connection.config values(true,${literal(hash('synthetic-transport'))});`);
 const authority={integrationId:'kocre-test',authorityExpiresAt:Date.now()+10*86400000,allowedPolicies:['kocre-health-diagnostics-v1']};
 const query=(action,body,transport='synthetic-transport')=>`select public.pc_integration_dispatch(${literal(transport)},${literal(action)},${literal(JSON.stringify(body))}::jsonb);`;
 const rpc=(action,body,extra={})=>JSON.parse(sql(query(action,{...body,...authority,...extra})));
 const consume=body=>JSON.parse(sql(query('consume',{...body,allowedIssuers:[{id:authority.integrationId,expiresAt:authority.authorityExpiresAt}]})));
 const normal=(action,body)=>JSON.parse(sql(`select coalesce(public.pc_connection_dispatch('synthetic-transport',${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`));
 const fails=(fn,code)=>assert.throws(fn,error=>String(error.stderr??error.message).includes(code),code);
 const newIssue=patch=>({requestId:randomUUID(),organizationId:randomUUID(),enrollmentId:randomUUID(),invitationHash:hash(randomUUID()),label:'Owned enrollment QA',platform:'win32',expiresAt:Date.now()+60000,...patch});
 const context=issue=>({organizationId:issue.organizationId,enrollmentId:issue.enrollmentId});
 const body=issue=>({protocolVersion:2,invitationHash:issue.invitationHash,...context(issue),attemptId:randomUUID(),deviceId:randomUUID(),tokenHash:hash(randomUUID()),platform:'win32',hostname:'owned-native-fixture',capabilities:['system.health','system.info'],tools:['system.health','system.info'].map(name=>({name,description:name,inputSchema:{type:'object',properties:{}}}))});
 const grant=(issue,device,patch={})=>({requestId:randomUUID(),...context(issue),deviceId:device.deviceId,policyId:'kocre-health-diagnostics-v1',expiresAt:Date.now()+60000,expectedRevision:0,...patch});
 function setup(){const issue=newIssue();rpc('issue',issue);const device=body(issue);consume(device);normal('announce',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned',hostname:device.hostname,capabilities:device.capabilities,tools:device.tools});return {issue,device};}
 const submission=(issue,device,patch={})=>({id:randomUUID(),...context(issue),deviceId:device.deviceId,tool:'system.health',args:{},principal:integrationPrincipal(authority.integrationId,issue.organizationId,issue.enrollmentId),fingerprint:hash(randomUUID()),deadline:Date.now()+60000,dispatchDeadline:Date.now()+60000,...patch});

 await t.test('additive migration preserves owner dispatch and rejects wrong transport',()=>{
  assert.equal(sql("select pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);"),originalDispatcher);
  fails(()=>sql(query('issue',newIssue(),'wrong')),'CONNECTION_TRANSPORT_REQUIRED');
  assert.equal(sql("select has_table_privilege('anon','pc_connection.managed_enrollments','SELECT');"),'f');
  assert.equal(sql("select has_table_privilege('authenticated','pc_connection.managed_enrollment_receipts','INSERT');"),'f');
 });
 const first=newIssue();
 await t.test('issue is exact replay and immutable identity without storing bearer',()=>{
  const initial=rpc('issue',first),again=rpc('issue',first);assert.deepEqual(initial,again);assert.equal(initial.issueRequestId,first.requestId);assert.equal(initial.invitationHash,first.invitationHash);assert.equal(initial.grant.revision,0);
  fails(()=>rpc('issue',{...first,label:'changed'}),'INTEGRATION_REQUEST_CONFLICT');
  fails(()=>rpc('issue',{...first,requestId:randomUUID()}),'INTEGRATION_ENROLLMENT_CONFLICT');
  fails(()=>rpc('status',{...context(first),organizationId:randomUUID()}),'INTEGRATION_ENROLLMENT_UNKNOWN');
  fails(()=>rpc('status',{...context(first),invitationHash:hash('different')}),'INTEGRATION_INVITATION_MISMATCH');
 });
 const firstDevice=body(first);
 await t.test('wrong tenant/platform cannot consume; exact response-loss replay creates only one endpoint',()=>{
  fails(()=>consume({...firstDevice,organizationId:randomUUID()}),'INTEGRATION_INVITATION_INVALID');
  fails(()=>consume({...firstDevice,platform:'darwin'}),'INTEGRATION_INVITATION_INVALID');
  const result=consume(firstDevice),replay=consume(firstDevice);assert.deepEqual(replay,result);assert.equal(result.deviceId,firstDevice.deviceId);assert.equal(Object.hasOwn(result,'token'),false);
  for(const patch of [{attemptId:randomUUID()},{deviceId:randomUUID()},{tokenHash:hash('wrong')},{hostname:'changed'}])fails(()=>consume({...firstDevice,...patch}),'INTEGRATION_CONSUME_CONFLICT');
  assert.equal(sql(`select count(*) from pc_connection.devices where id=${literal(firstDevice.deviceId)};`),'1');
  const status=rpc('status',context(first));assert.equal(status.phase,'consumed');assert.equal(status.device.id,firstDevice.deviceId);assert.equal(status.grant.active,false);
 });
 await t.test('existing owner endpoint cannot be adopted by a new invitation',()=>{
  const issue=newIssue();rpc('issue',issue);const candidate=body(issue);
  const ownerDevice=randomUUID(),ownerInvitationHash=hash(randomUUID());
  normal('invite',{tokenHash:ownerInvitationHash,label:'Existing owner workstation',platform:'win32',expiresAt:Date.now()+60000});
  normal('enroll',{invitationHash:ownerInvitationHash,deviceId:ownerDevice,tokenHash:hash('private-owner-secret'),platform:'win32',hostname:'owner',capabilities:['system.health'],tools:[]});
  const before=sql(`select row_to_json(d)::text from pc_connection.devices d where id=${literal(ownerDevice)};`);
  fails(()=>consume({...candidate,deviceId:ownerDevice}),'INTEGRATION_DEVICE_EXISTS');
  assert.equal(sql(`select row_to_json(d)::text from pc_connection.devices d where id=${literal(ownerDevice)};`),before);
  assert.equal(rpc('status',context(issue)).phase,'invited');assert.equal(rpc('status',context(first)).device.id,firstDevice.deviceId);
 });
 await t.test('unused expiry blocks consume while exact completed receipt remains recoverable',()=>{
  const issue=newIssue({expiresAt:Date.now()+1200});rpc('issue',issue);const device=body(issue);consume(device);
  const unused=newIssue({expiresAt:Date.now()+900});rpc('issue',unused);
  sql('select pg_sleep(1.3);');
  assert.equal(consume(device).deviceId,device.deviceId);fails(()=>consume(body(unused)),'INTEGRATION_INVITATION_INVALID');assert.equal(rpc('status',context(unused)).phase,'expired');
 });
 await t.test('pre-issue disconnect is a permanent tombstone and exact retry remains harmless',()=>{
  const issue=newIssue(),revoke={requestId:randomUUID(),...context(issue)};
  const result=rpc('revoke',revoke);assert.equal(result.phase,'revoked');assert.equal(result.issueRequestId,null);assert.equal(result.invitationHash,null);assert.equal(result.grant.revision,1);
  assert.deepEqual(rpc('revoke',revoke),result);fails(()=>rpc('issue',issue),'INTEGRATION_ENROLLMENT_REVOKED');
  assert.equal(rpc('revoke',{...revoke,requestId:randomUUID()}).grant.revision,1);
 });
 await t.test('grant requires exact consumed endpoint and exact fixed policy with revision checks',()=>{
  const {issue,device}=setup(),g=grant(issue,device);
  fails(()=>rpc('capabilities',{...context(issue),deviceId:device.deviceId}),'INTEGRATION_GRANT_REQUIRED');
  fails(()=>rpc('grant',{...g,deviceId:firstDevice.deviceId}),'INTEGRATION_SCOPE_DENIED');
  fails(()=>rpc('grant',{...g,policyId:'owner-full'}),'INTEGRATION_INPUT_INVALID');
  const result=rpc('grant',g);assert.equal(result.grant.revision,1);assert.equal(result.grant.active,true);assert.deepEqual(rpc('grant',g),result);
  fails(()=>rpc('grant',{...g,requestId:randomUUID()}),'INTEGRATION_REVISION_CONFLICT');
  const capabilities=rpc('capabilities',{...context(issue),deviceId:device.deviceId});assert.equal(capabilities.tools.length,2);
 });
 await t.test('only exact diagnostics can enqueue and authority expiry caps dispatch lifetime',()=>{
  const {issue,device}=setup(),g=grant(issue,device);rpc('grant',g);const call=submission(issue,device);
  for(const patch of [{tool:'process.exec'},{args:{refreshConnections:true}},{principal:hash('other')},{deviceId:firstDevice.deviceId}])fails(()=>rpc('submit',{...call,...patch}),'INTEGRATION_SCOPE_DENIED');
  assert.equal(rpc('submit',call).accepted,true);assert.equal(rpc('submit',call).existing,true);
  const request=JSON.parse(sql(`select json_build_object('deadline',floor(extract(epoch from deadline)*1000),'principal',principal) from pc_connection.requests where id=${literal(call.id)};`));
  assert.equal(request.deadline,Math.min(call.deadline,g.expiresAt));assert.equal(request.principal,call.principal);
  fails(()=>rpc('result',{...context(issue),deviceId:device.deviceId,id:call.id},{integrationId:'other'}),'INTEGRATION_ENROLLMENT_UNKNOWN');
 });
 await t.test('revoke cancels queued work, retains running result reconciliation and never revives via an old grant receipt',()=>{
  const {issue,device}=setup(),g=grant(issue,device);rpc('grant',g);
  const running=submission(issue,device);rpc('submit',running);assert.equal(normal('poll',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned'}).id,running.id);
  const queued=submission(issue,device);rpc('submit',queued);const rev=rpc('revoke',{requestId:randomUUID(),...context(issue)});assert.equal(rev.phase,'revoked');assert.equal(rev.grant.active,false);
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:queued.id}).state,'not_started');
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:running.id}).state,'dispatched');
  normal('complete',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned',id:running.id,result:{ok:true}});
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:running.id}).state,'completed');
  assert.equal(rpc('grant',g).phase,'revoked');fails(()=>rpc('grant',{...g,requestId:randomUUID(),expectedRevision:2}),'INTEGRATION_ENROLLMENT_REVOKED');
  fails(()=>rpc('submit',submission(issue,device)),'INTEGRATION_ENROLLMENT_REVOKED');fails(()=>consume(device),'INTEGRATION_ENROLLMENT_REVOKED');
  assert.equal(sql(`select revoked from pc_connection.devices where id=${literal(device.deviceId)};`),'f');assert.equal(normal('poll',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned'}),null);
 });
 await t.test('offline receipt lookup reconciles expired queued and dispatched work without a heartbeat or owner cleanup',()=>{
  const {issue,device}=setup(),g=grant(issue,device,{expiresAt:Date.now()+2200});rpc('grant',g);
  const running=submission(issue,device);rpc('submit',running);assert.equal(normal('poll',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned'}).id,running.id);
  const call=submission(issue,device);rpc('submit',call);sql('select pg_sleep(2.3);');
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:running.id}).state,'unknown');
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:call.id}).state,'not_started');
  assert.equal(normal('poll',{deviceId:device.deviceId,tokenHash:device.tokenHash,session:'owned'}),null);
  fails(()=>rpc('capabilities',{...context(issue),deviceId:device.deviceId}),'INTEGRATION_GRANT_EXPIRED');
 });
 await t.test('owner-level revocation preserves scoped history without restoring device authority',()=>{
  const {issue,device}=setup();rpc('grant',grant(issue,device));const call=submission(issue,device);rpc('submit',call);
  normal('revoke',{deviceId:device.deviceId});
  assert.equal(rpc('result',{...context(issue),deviceId:device.deviceId,id:call.id}).state,'not_started');
  fails(()=>rpc('submit',submission(issue,device)),'INTEGRATION_ENROLLMENT_REVOKED');
  assert.equal(sql(`select revoked from pc_connection.devices where id=${literal(device.deviceId)};`),'t');
 });
 await t.test('an expired integration or removed issuer cannot create or recover endpoints',()=>{
  fails(()=>rpc('status',context(first),{authorityExpiresAt:Date.now()-1}),'INTEGRATION_SCOPE_DENIED');
  fails(()=>JSON.parse(sql(query('consume',{...firstDevice,allowedIssuers:[]}))),'INTEGRATION_INVITATION_INVALID');
  assert.equal(sql("select pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);"),originalDispatcher);
 });
});
