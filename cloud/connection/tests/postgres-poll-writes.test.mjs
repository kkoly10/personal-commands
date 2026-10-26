import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
const execute=promisify(execFile),bin=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(bin,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";

test('actual disposable PostgreSQL preserves polling behavior without empty presence writes',{skip:!available,timeout:60000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-pg-poll-')),cluster=path.join(root,'db'),socket=path.join(root,'s');await fs.mkdir(socket,{mode:0o700});
 t.diagnostic('Owned PostgreSQL fixture: '+root);
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG'))delete env[key];env.PGTZ='UTC';
 t.after(async()=>{if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});await fs.rm(root,{recursive:true,force:true});});
 execFileSync(path.join(bin,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 try{execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});}
 catch(error){t.diagnostic('Owned PostgreSQL startup log: '+(await fs.readFile(path.join(root,'postgres.log'),'utf8').catch(()=>'unavailable')).slice(-8192));throw error;}
 const args=['-X','-v','ON_ERROR_STOP=1','-h',socket,'-p','5432','-d','postgres','-U',os.userInfo().username,'-tA','-q'];
 const sql=statement=>execFileSync(path.join(bin,'psql'),args,{input:statement,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon; create role authenticated; create role service_role;');
 sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 sql(`insert into pc_connection.config values(true,encode(sha256(convert_to('owned-synthetic-transport','UTF8')),'hex'));create table public.qa_device_updates(n integer);create function public.qa_count_updates() returns trigger language plpgsql as $$begin insert into public.qa_device_updates values(1);return new;end$$;create trigger qa_device_update after update on pc_connection.devices for each row execute function public.qa_count_updates();`);
 const deviceId=randomUUID(),requestId=randomUUID(),principal='c'.repeat(64),tokenHash='a'.repeat(64);
 const invoke=(action,body)=>`select coalesce(public.pc_connection_dispatch('owned-synthetic-transport',${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`;
 const poll=(extra={})=>invoke('poll',{deviceId,tokenHash,session:'owned-session',presence:false,...extra});
 const reset=(session='owned-session')=>sql(`truncate pc_connection.requests,pc_connection.devices,public.qa_device_updates;insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen,session) values(${literal(deviceId)},'owned fixture','darwin','fixture','["system.info"]',${literal(tokenHash)},'2000-01-01T00:00:00Z',${session===null?'null':literal(session)});`);
 const updates=()=>Number(sql('select count(*) from public.qa_device_updates;'));
 const queue=()=>sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline,fingerprint) values(${literal(requestId)},${literal(deviceId)},${literal(principal)},'system.info','{}','queued',clock_timestamp()+interval '1 minute',clock_timestamp()+interval '1 minute','synthetic-fingerprint');`);

 await t.test('same-session internal checks produce zero actual row updates',()=>{
  reset();for(let i=0;i<10;i++)assert.equal(sql(poll()),'null');assert.equal(updates(),0);assert.equal(sql(`select extract(year from last_seen)::integer from pc_connection.devices where id=${literal(deviceId)};`),'2000');
 });
 await t.test('real and legacy device polls still update presence',()=>{
  reset();sql(poll({presence:true}));assert.equal(updates(),1);assert.equal(sql(`select last_seen>clock_timestamp()-interval '10 seconds' from pc_connection.devices where id=${literal(deviceId)};`),'t');
  reset();sql(invoke('poll',{deviceId,tokenHash,session:'owned-session'}));assert.equal(updates(),1);
  reset();sql(poll({presence:null}));assert.equal(updates(),1);
 });
 await t.test('first session binding remains possible without inventing fresh presence',()=>{
  reset(null);sql(poll());assert.equal(updates(),1);assert.equal(sql(`select session||':'||extract(year from last_seen)::integer from pc_connection.devices where id=${literal(deviceId)};`),'owned-session:2000');
 });
 await t.test('an unchanged presence check still dispatches queued work once',()=>{
  reset();queue();const job=JSON.parse(sql(poll()));assert.equal(job.id,requestId);assert.equal(sql(poll()),'null');assert.equal(updates(),0);assert.equal(sql(`select state from pc_connection.requests where id=${literal(requestId)};`),'dispatched');
 });
 await t.test('wrong credentials and superseded sessions leave owned rows untouched',()=>{
  reset();queue();for(const body of [{tokenHash:'b'.repeat(64)},{session:'wrong-session'}])assert.throws(()=>sql(poll(body)),/DEVICE_AUTHENTICATION_REQUIRED|DEVICE_SESSION_SUPERSEDED/);
  assert.equal(updates(),0);assert.equal(sql(`select state from pc_connection.requests where id=${literal(requestId)};`),'queued');
 });
 await t.test('concurrent internal checks cannot dispatch the same queued request twice',async()=>{
  reset();queue();const results=await Promise.all([1,2].map(()=>execute(path.join(bin,'psql'),[...args,'-c',poll()],{env,timeout:10000})));
  const values=results.map(x=>JSON.parse(x.stdout.trim()));assert.equal(values.filter(Boolean).length,1);assert.equal(values.find(Boolean).id,requestId);assert.equal(updates(),0);
 });

 await t.test('exact forward migration, idempotent replay and rollback preserve the dispatcher',async()=>{
  const definition=()=>JSON.parse(sql("select to_json(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));"));
  // The historical migration predates both cleanup isolation and load shedding.
  sql(await fs.readFile(new URL('./fixtures/dispatch-isolated-cleanup.sql',import.meta.url),'utf8'));
  const current=definition();
  // Historical migrations are intentionally bound to their original exact
  // function. Exercise that history, then restore the current cleanup repair.
  sql(await fs.readFile(new URL('../supabase/rollback-isolate-request-cleanup.sql',import.meta.url),'utf8'));
  const fixed=definition(),start=fixed.indexOf('    -- PostgreSQL still writes'),end=fixed.indexOf('    select * into j from pc_connection.requests',start);assert(start>0&&end>start);
  const old="    update pc_connection.devices set session=p_body->>'session',last_seen=case when coalesce((p_body->>'presence')::boolean,true) then clock_now else last_seen end where id=did;\n";
  const baseline=fixed.slice(0,start)+old+fixed.slice(end);
  const migration=await fs.readFile(new URL('../supabase/migrations/20261019162558_personal_commands_skip_empty_presence_writes.sql',import.meta.url),'utf8');
  const rollback=await fs.readFile(new URL('../supabase/rollback-skip-empty-presence-writes.sql',import.meta.url),'utf8');
  sql(baseline);sql(migration);assert.equal(definition(),fixed);
  const version=sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");sql(migration);assert.equal(sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),version);
  sql(rollback);assert.equal(definition(),baseline);sql(migration);assert.equal(definition(),fixed);
  reset();sql(poll());assert.equal(updates(),0);
  const drifted=fixed.replace('begin\n','begin\n  -- owned drift probe\n');sql(drifted);assert.throws(()=>sql(migration),/PC_CONNECTION_SOURCE_CHANGED/);assert.equal(definition(),drifted);sql(current);
 });
});
