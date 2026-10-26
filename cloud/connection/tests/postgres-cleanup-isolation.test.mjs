import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const bin=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(bin,'initdb')).then(()=>true,()=>false);
const literal=v=>"'"+String(v).replaceAll("'","''")+"'";

test('actual PostgreSQL cleanup cannot couple unrelated device requests through locked expired rows',{skip:!available,timeout:60000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-pg-cleanup-')),cluster=path.join(root,'db'),socket=path.join(root,'s');await fs.mkdir(socket,{mode:0o700});
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG'))delete env[key];env.PGTZ='UTC';
 t.diagnostic('Owned PostgreSQL fixture: '+root);
 t.after(async()=>{if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});await fs.rm(root,{recursive:true,force:true});assert.equal(await fs.stat(root).catch(()=>null),null);});
 execFileSync(path.join(bin,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});
 const args=['-X','-v','ON_ERROR_STOP=1','-h',socket,'-p','5432','-d','postgres','-U',os.userInfo().username,'-tA','-q'];
 const sql=s=>execFileSync(path.join(bin,'psql'),args,{input:s,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon;create role authenticated;create role service_role;');sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 sql("insert into pc_connection.config values(true,encode(sha256(convert_to('owned-transport','UTF8')),'hex'));create table public.unrelated_business_data(value text);insert into public.unrelated_business_data values('keep original');");
 const a=randomUUID(),b=randomUUID(),token='synthetic-device-token';
 for(const id of [a,b])sql(`insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen,session) values(${literal(id)},'owned','darwin','fixture','["system.info"]',${literal(token)},clock_timestamp(),'owned-session');`);
 const invoke=(action,body={})=>`select coalesce(public.pc_connection_dispatch('owned-transport',${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`;
 const heartbeat=()=>JSON.parse(sql("set statement_timeout='600ms';"+invoke('heartbeat',{deviceId:b,tokenHash:token,session:'owned-session'})));
 async function lock(statement){
  const child=spawn(path.join(bin,'psql'),args,{env,stdio:['pipe','pipe','pipe']});let stderr='';child.stderr.on('data',b=>{stderr+=b;});
  const done=new Promise(resolve=>child.once('exit',resolve));
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('owned lock unavailable: '+stderr)),5000);let output='';child.stdout.on('data',b=>{output+=b;if(output.includes('OWNED_LOCK_READY')){clearTimeout(timer);resolve();}});child.once('error',reject);child.stdin.write('begin;'+statement+';\n\\echo OWNED_LOCK_READY\n');});
  return async()=>{child.stdin.end('rollback;\n');await done;};
 }
 for(const state of ['queued','dispatched','completed'])await t.test('locked expired '+state+' cannot block another device or discovery',async()=>{
  const id=randomUUID(),deadline=state==='completed'?"clock_timestamp()-interval '2 days'":"clock_timestamp()-interval '2 seconds'";
  sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,session,fingerprint) values(${literal(id)},${literal(a)},'owner','system.info','{}',${literal(state)},${deadline},'owned-session','owned-fingerprint');`);
  const release=await lock(`select id from pc_connection.requests where id=${literal(id)} for update`);
  try{assert.equal(heartbeat().accepted,true);assert.equal(JSON.parse(sql("set statement_timeout='600ms';"+invoke('list'))).length,2);}
  finally{await release();}
  sql(invoke('heartbeat',{deviceId:a,tokenHash:token,session:'owned-session'}));
  if(state==='completed')assert.equal(sql(`select count(*) from pc_connection.requests where id=${literal(id)};`),'0');
  else assert.equal(sql(`select state from pc_connection.requests where id=${literal(id)};`),state==='queued'?'not_started':'unknown');
 });
 await t.test('locked expired invitation cannot block a current device',async()=>{
  sql("insert into pc_connection.invitations values('expired-owned-token','owned','darwin',clock_timestamp()-interval '1 hour');");
  const release=await lock("select token_hash from pc_connection.invitations where token_hash='expired-owned-token' for update");
  try{assert.equal(heartbeat().accepted,true);}finally{await release();}
  heartbeat();assert.equal(sql("select count(*) from pc_connection.invitations where token_hash='expired-owned-token';"),'0');
 });
 await t.test('a held device lock cannot block discovery or a peer heartbeat',async()=>{
  const release=await lock(`select id from pc_connection.devices where id=${literal(a)} for update`);
  try{assert.equal(heartbeat().accepted,true);assert.equal(JSON.parse(sql("set statement_timeout='600ms';"+invoke('list'))).length,2);}finally{await release();}
 });
 await t.test('global cleanup is bounded and device expiry preserves no-replay outcomes',()=>{
  sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,session) select gen_random_uuid(),${literal(a)},'owner','system.info','{"fixture":"must erase"}',case when n%2=0 then 'queued' else 'dispatched' end,clock_timestamp()-interval '1 second','owned-session' from generate_series(1,129) n;`);
  sql(invoke('list'));assert.equal(sql("select count(*) from pc_connection.requests where state in ('queued','dispatched');"),'1');
  sql(invoke('heartbeat',{deviceId:a,tokenHash:token,session:'owned-session'}));
  assert.equal(sql("select count(*) from pc_connection.requests where state in ('queued','dispatched');"),'0');
  assert.equal(sql("select count(*) from pc_connection.requests where args<>'{}'::jsonb;"),'0');
  assert.equal(sql("select count(*) from pc_connection.requests where state='unknown' and result->'error'->>'outcome'<>'unknown';"),'0');
  assert.equal(sql("select count(*) from pc_connection.requests where state='not_started' and result->'error'->>'retrySafe'<>'true';"),'0');
 });
 await t.test('migration and rollback are exact, idempotent, preserve grants and reject drift',async()=>{
  // Exercise the historical migration against its independently frozen source.
  sql(await fs.readFile(new URL('./fixtures/dispatch-isolated-cleanup.sql',import.meta.url),'utf8'));
  const forward=await fs.readFile(new URL('../supabase/migrations/20261025202643_personal_commands_isolate_request_cleanup.sql',import.meta.url),'utf8'),rollback=await fs.readFile(new URL('../supabase/rollback-isolate-request-cleanup.sql',import.meta.url),'utf8');
  const definition=()=>JSON.parse(sql("select to_json(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));"));
  const fixed=definition(),metadata=sql("select proacl::text||':'||proowner::text||':'||prosecdef::text||':'||proconfig::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),rows=sql('select count(*) from pc_connection.requests;');
  sql(rollback);const old=definition();assert.notEqual(old,fixed);sql(rollback);assert.equal(definition(),old);
  sql(forward);assert.equal(definition(),fixed);const version=sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");sql(forward);assert.equal(sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),version);
  assert.equal(sql("select proacl::text||':'||proowner::text||':'||prosecdef::text||':'||proconfig::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),metadata);assert.equal(sql('select count(*) from pc_connection.requests;'),rows);
  const drifted=fixed.replace('begin\n','begin\n  -- unrelated concurrent source edit\n');sql(drifted);for(const change of [forward,rollback])assert.throws(()=>sql(change),/PC_CONNECTION_SOURCE_CHANGED/);assert.equal(definition(),drifted);sql(fixed);
 });
 assert.equal(sql('select value from public.unrelated_business_data;'),'keep original');
});
