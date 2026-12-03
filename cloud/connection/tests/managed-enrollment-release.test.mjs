import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {execFileSync,execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {prepareManagedEnrollmentRelease,MANAGED_ENROLLMENT_MIGRATION,MANAGED_ENROLLMENT_MIGRATION_SHA256} from '../scripts/prepare-managed-enrollment-release.mjs';

const source=await fs.readFile(MANAGED_ENROLLMENT_MIGRATION,'utf8'),hash=value=>createHash('sha256').update(value).digest('hex');
test('release builder pins exact source and requires an observed owner dispatcher digest',()=>{
 assert.equal(hash(source),MANAGED_ENROLLMENT_MIGRATION_SHA256);
 assert.throws(()=>prepareManagedEnrollmentRelease(source),/OWNER_DISPATCHER_SHA256_REQUIRED/);
 assert.throws(()=>prepareManagedEnrollmentRelease(source+'\n',{expectedDispatcherSha256:'a'.repeat(64)}),/MANAGED_ENROLLMENT_SOURCE_CHANGED/);
 const result=prepareManagedEnrollmentRelease(source,{expectedDispatcherSha256:'a'.repeat(64)});
 assert.equal(result.wrapperSha256,hash(result.sql));assert.match(result.sql,/begin isolation level repeatable read/);
 assert.match(result.sql,/in access share mode/);assert.doesNotMatch(result.sql,/in (?:access exclusive|share row exclusive|share) mode/);
 assert.ok(result.sql.indexOf('commit;')<result.sql.indexOf("'committed',true"));
});

const pg=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
test('guarded release native PostgreSQL fixtures',{skip:!available,timeout:90000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-managed-release-')),cluster=path.join(root,'db'),socket=path.join(root,'s');await fs.mkdir(socket,{mode:0o700});
 const env={...process.env,PGTZ:'UTC'};for(const key of Object.keys(env))if(key.startsWith('PG')&&key!=='PGTZ')delete env[key];
 let host=socket,port=5432;
 if(process.env.PC_TEST_PG_TCP==='1'){const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});port=server.address().port;await new Promise(resolve=>server.close(resolve));host='127.0.0.1';}
 t.after(async()=>{if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});await fs.rm(root,{recursive:true,force:true});});
 execFileSync(path.join(pg,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 const connection=host===socket?`-k ${socket} -h '' -p ${port}`:`-k '' -h 127.0.0.1 -p ${port}`;
 try{execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`${connection} -c shared_buffers=16MB -c max_connections=12`,'-w','start'],{env,stdio:'pipe',timeout:15000});}
 catch(error){t.diagnostic((await fs.readFile(path.join(root,'postgres.log'),'utf8')).slice(-4096));throw error;}
 const executable=process.env.PC_TEST_PSQL??path.join(pg,'psql'),args=database=>['-X','-v','ON_ERROR_STOP=1','-h',host,'-p',String(port),'-d',database,'-U',os.userInfo().username,'-tA','-q'];
 const sql=(text,database='postgres')=>execFileSync(executable,args(database),{input:text,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:20000}).trim();
 const asyncSql=(text,database)=>new Promise((resolve,reject)=>{const child=execFile(executable,args(database),{env,encoding:'utf8',timeout:20000},(error,stdout,stderr)=>error?reject(Object.assign(error,{stderr})):resolve(stdout.trim()));child.stdin.end(text);});
 sql('create role anon;create role authenticated;create role service_role;');
 let sequence=0;
 const base=await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8');
 function fixture({empty=false}={}){
  const database='managed_release_'+(++sequence);sql('create database '+database+';');
  const q=text=>sql(text,database);
  if(empty)return {database,q};
  q(base);q(`insert into pc_connection.config values(true,${literal(hash('synthetic transport'))});
   insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen) values('00000000-0000-4000-8000-000000000001','Existing owner','win32','fixture','["system.health"]',${literal(hash('synthetic endpoint'))},clock_timestamp());
   insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline) values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',${literal(hash('synthetic owner'))},'system.health','{}','dispatched',clock_timestamp()+interval '10 minutes');`);
  const dispatcher=q("select pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);");
  const observed=q("select encode(sha256(convert_to(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure),'UTF8')),'hex');");
  return {database,q,dispatcher,observed,wrapper:prepareManagedEnrollmentRelease(source,{expectedDispatcherSha256:observed}).sql};
 }
 const fails=(fn,code)=>assert.throws(fn,error=>String(error.stderr??error.message).includes(code),code);
 await t.test('wrong database and schema shape cannot receive the migration',()=>{
  const empty=fixture({empty:true});fails(()=>empty.q(prepareManagedEnrollmentRelease(source,{expectedDispatcherSha256:'a'.repeat(64)}).sql),'PC_MANAGED_TRANSPORT_SCHEMA_REQUIRED');
  assert.equal(empty.q("select to_regclass('pc_connection.managed_enrollments') is null;"),'t');
  const f=fixture();f.q('alter table pc_connection.requests drop column result_sha256;');fails(()=>f.q(f.wrapper),'PC_MANAGED_TRANSPORT_SHAPE_MISMATCH');
 });
 await t.test('unexpected dispatcher or partial prior managed schema is rejected',()=>{
  const f=fixture();fails(()=>f.q(prepareManagedEnrollmentRelease(source,{expectedDispatcherSha256:'0'.repeat(64)}).sql),'PC_MANAGED_OWNER_DISPATCHER_MISMATCH');
  f.q('create table pc_connection.managed_enrollments(id integer);');fails(()=>f.q(f.wrapper),'PC_MANAGED_UNEXPECTED_PREEXISTING_STATE');
  assert.equal(f.q("select to_regprocedure('public.pc_integration_dispatch(text,text,jsonb)') is null;"),'t');
 });
 await t.test('normal release commits while preserving existing dispatched owner work and function ACL',()=>{
  const f=fixture(),before=f.q("select to_jsonb(p)::text from pg_proc p where p.oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");
  const result=JSON.parse(f.q(f.wrapper));assert.equal(result.committed,true);assert.equal(result.ownerDispatcherMatches,true);assert.equal(result.migrationSha256,MANAGED_ENROLLMENT_MIGRATION_SHA256);
  assert.equal(f.q("select to_jsonb(p)::text from pg_proc p where p.oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),before);
  assert.equal(f.q("select state from pc_connection.requests where id='00000000-0000-4000-8000-000000000002';"),'dispatched');
  assert.equal(f.q('select count(*) from pc_connection.managed_enrollments;'),'0');
  fails(()=>f.q(f.wrapper),'PC_MANAGED_UNEXPECTED_PREEXISTING_STATE');
 });
 await t.test('injected owner-data change rolls back the whole candidate',()=>{
  const f=fixture(),before=f.q('select transport_hash from pc_connection.config;');
  const changed=f.wrapper.replace('-- END PINNED MIGRATION',"update pc_connection.config set transport_hash='MUST_ROLL_BACK';\n-- END PINNED MIGRATION");
  fails(()=>f.q(changed),'PC_MANAGED_EXISTING_STATE_CHANGED');assert.equal(f.q('select transport_hash from pc_connection.config;'),before);
  assert.equal(f.q("select to_regclass('pc_connection.managed_enrollments') is null;"),'t');
 });
 await t.test('injected owner-function ACL change rolls back even when its source hash is unchanged',()=>{
  const f=fixture();
  const changed=f.wrapper.replace('-- END PINNED MIGRATION',"revoke execute on function public.pc_connection_dispatch(text,text,jsonb) from anon;\n-- END PINNED MIGRATION");
  fails(()=>f.q(changed),'PC_MANAGED_EXISTING_STATE_CHANGED');assert.equal(f.q("select has_function_privilege('anon','public.pc_connection_dispatch(text,text,jsonb)','execute');"),'t');
  assert.equal(f.q("select to_regclass('pc_connection.managed_enrollments') is null;"),'t');
 });
 await t.test('concurrent normal heartbeat remains live and is not mistaken for migration data changes',async()=>{
  const f=fixture(),application='pc-managed-release-'+randomUUID();
  const delayed="set application_name="+literal(application)+";\n"+f.wrapper.replace('-- BEGIN PINNED MIGRATION','select pg_sleep(2);\n-- BEGIN PINNED MIGRATION');
  const running=asyncSql(delayed,f.database);let ready=false;
  for(let attempt=0;attempt<20;attempt++){
   if(f.q('select exists(select 1 from pg_stat_activity where application_name='+literal(application)+" and wait_event='PgSleep');")==='t'){ready=true;break;}
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.equal(ready,true,'release must reach the controlled snapshot barrier');
  f.q("set statement_timeout='1000ms';update pc_connection.devices set hostname='heartbeat-concurrent',last_seen=clock_timestamp() where id='00000000-0000-4000-8000-000000000001';");
  const result=await running;assert.match(result,/"committed":\s*true/);
  assert.equal(f.q("select hostname from pc_connection.devices where id='00000000-0000-4000-8000-000000000001';"),'heartbeat-concurrent');
 });
});
