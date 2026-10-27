import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';

const bin=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(bin,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";

test('disposable PostgreSQL sheds empty-poll maintenance without losing expiry or isolation',{skip:!available,timeout:60000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-pg-dispatch-load-')),cluster=path.join(root,'db'),socket=path.join(root,'s');
 await fs.mkdir(socket,{mode:0o700});
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('PG'))delete env[key];env.PGTZ='UTC';
 t.diagnostic('Owned PostgreSQL fixture: '+root);
 t.after(async()=>{if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});await fs.rm(root,{recursive:true,force:true});assert.equal(await fs.stat(root).catch(()=>null),null);});
 execFileSync(path.join(bin,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 execFileSync(path.join(bin,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});
 const args=['-X','-v','ON_ERROR_STOP=1','-h',socket,'-p','5432','-d','postgres','-U',os.userInfo().username,'-tA','-q'];
 const sql=s=>execFileSync(path.join(bin,'psql'),args,{input:s,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon;create role authenticated;create role service_role;');
 sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 sql(`insert into pc_connection.config values(true,encode(sha256(convert_to('owned-transport','UTF8')),'hex'));create table public.qa_dml(kind text);create function public.qa_mark_dml() returns trigger language plpgsql as $$begin insert into public.qa_dml values(TG_TABLE_NAME||':'||TG_OP);return null;end$$;create trigger qa_requests_update after update on pc_connection.requests for each statement execute function public.qa_mark_dml();create trigger qa_requests_delete after delete on pc_connection.requests for each statement execute function public.qa_mark_dml();create trigger qa_invitation_delete after delete on pc_connection.invitations for each statement execute function public.qa_mark_dml();`);
 const deviceId=randomUUID(),tokenHash='a'.repeat(64),principal='c'.repeat(64),session='owned-session';
 const invoke=(action,body)=>`select coalesce(public.pc_connection_dispatch('owned-transport',${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`;
 const poll=(presence=false)=>invoke('poll',{deviceId,tokenHash,session,presence});
 const reset=()=>{sql('truncate pc_connection.requests,pc_connection.invitations,pc_connection.devices,public.qa_dml;');sql(`insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen,session) values(${literal(deviceId)},'owned','win32','fixture','["system.info"]',${literal(tokenHash)},clock_timestamp(),${literal(session)});`);};
 const marks=()=>sql('select coalesce(string_agg(kind,\',\' order by kind),\'\') from public.qa_dml;');
 async function holdRow(statement){
  const child=spawn(path.join(bin,'psql'),args,{env,stdio:['pipe','pipe','pipe']});let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk;});
  const done=new Promise(resolve=>child.once('exit',resolve));
  await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('owned row lock unavailable: '+stderr)),5000);child.stdout.on('data',chunk=>{output+=chunk;if(output.includes('OWNED_LOCK_READY')){clearTimeout(timer);resolve();}});child.once('error',reject);child.stdin.write(`begin;${statement};\n\\echo OWNED_LOCK_READY\n`);});
  let released=false;return async()=>{if(!released){released=true;child.stdin.end('rollback;\n');}await done;};
 }
 async function blockedCall(statement){
  const workerEnv={...env,PGAPPNAME:'pc-dispatch-deadline-probe'};
  const child=spawn(path.join(bin,'psql'),[...args,'-c',statement],{env:workerEnv,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',v=>{stdout+=v;});child.stderr.on('data',v=>{stderr+=v;});
  const finished=new Promise(resolve=>child.once('exit',code=>resolve({code,stdout:stdout.trim(),stderr})));
  let waiting=false;for(let i=0;i<30;i++){waiting=sql("select exists(select 1 from pg_stat_activity where application_name='pc-dispatch-deadline-probe' and wait_event_type='Lock');")==='t';if(waiting)break;await delay(20);}
  assert.equal(waiting,true,'worker must be waiting on the held device lock before expiry');
  return {finished};
 }
 await t.test('internal queue checks execute no cleanup DML and never dispatch expired work',()=>{
  reset();const queued=randomUUID(),dispatched=randomUUID(),retained=randomUUID();
  sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline) values(${literal(queued)},${literal(deviceId)},${literal(principal)},'system.info','{}','queued',clock_timestamp()+interval '1 minute',clock_timestamp()-interval '1 second'),(${literal(dispatched)},${literal(deviceId)},${literal(principal)},'system.info','{}','dispatched',clock_timestamp()-interval '1 second',clock_timestamp()-interval '1 second'),(${literal(retained)},${literal(deviceId)},${literal(principal)},'system.info','{}','completed',clock_timestamp()-interval '2 days',clock_timestamp()-interval '2 days');insert into pc_connection.invitations values('expired-owned','owned','win32',clock_timestamp()-interval '1 hour');truncate public.qa_dml;`);
  assert.equal(sql(poll()),'null');assert.equal(marks(),'');assert.equal(sql(`select state from pc_connection.requests where id=${literal(queued)};`),'queued');
  assert.equal(sql(poll(true)),'null');assert.equal(marks(),'invitations:DELETE,requests:DELETE,requests:UPDATE');
  assert.equal(sql(`select state from pc_connection.requests where id=${literal(queued)};`),'not_started');assert.equal(sql(`select state from pc_connection.requests where id=${literal(dispatched)};`),'unknown');assert.equal(sql(`select count(*) from pc_connection.requests where id=${literal(retained)};`),'0');assert.equal(sql("select count(*) from pc_connection.invitations where token_hash='expired-owned';"),'0');
 });
 await t.test('receipt and submit still reconcile expired work after an internal check',()=>{
  reset();const queued=randomUUID(),expired=Array.from({length:8},()=>randomUUID());
  sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline) values(${literal(queued)},${literal(deviceId)},${literal(principal)},'system.info','{}','queued',clock_timestamp()+interval '1 minute',clock_timestamp()-interval '1 second');`);
  assert.equal(sql(poll()),'null');const receipt=JSON.parse(sql(invoke('result',{deviceId,id:queued,principal})));assert.equal(receipt.state,'not_started');assert.equal(receipt.result.error.retrySafe,true);
  for(const id of expired)sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline) values(${literal(id)},${literal(deviceId)},${literal(principal)},'system.info','{}','dispatched',clock_timestamp()-interval '1 second',clock_timestamp()-interval '1 second');`);
  const next=randomUUID(),accepted=JSON.parse(sql(invoke('submit',{deviceId,id:next,principal,tool:'system.info',args:{},deadline:Date.now()+60000,dispatchDeadline:Date.now()+60000,fingerprint:'owned-fingerprint'})));
  assert.equal(accepted.accepted,true);assert.equal(sql(`select count(*) from pc_connection.requests where state='unknown' and device_id=${literal(deviceId)};`),'8');assert.equal(JSON.parse(sql(poll())).id,next);
 });
 await t.test('a poll blocked past dispatch deadline cannot execute stale queued work',async()=>{
  reset();const id=randomUUID();sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline) values(${literal(id)},${literal(deviceId)},${literal(principal)},'system.info','{}','queued',clock_timestamp()+interval '2 minutes',clock_timestamp()+interval '800 milliseconds');`);
  const release=await holdRow(`select id from pc_connection.devices where id=${literal(deviceId)} for update`);try{const pending=await blockedCall(poll(true));await delay(950);await release();const result=await pending.finished;assert.equal(result.code,0,result.stderr);assert.equal(result.stdout,'null');assert.equal(sql(`select state from pc_connection.requests where id=${literal(id)};`),'not_started');}finally{await release();}
 });
 await t.test('a completion blocked past execution deadline cannot be accepted',async()=>{
  reset();const id=randomUUID();sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline,session) values(${literal(id)},${literal(deviceId)},${literal(principal)},'system.info','{}','dispatched',clock_timestamp()+interval '800 milliseconds',clock_timestamp()+interval '800 milliseconds',${literal(session)});`);
  const release=await holdRow(`select id from pc_connection.devices where id=${literal(deviceId)} for update`);try{const pending=await blockedCall(invoke('complete',{deviceId,tokenHash,session,id,result:{ok:true}}));await delay(950);await release();const result=await pending.finished;assert.notEqual(result.code,0);assert.match(result.stderr,/DEVICE_RESULT_STALE/);const receipt=JSON.parse(sql(invoke('result',{deviceId,id,principal})));assert.equal(receipt.state,'unknown','the non-raising receipt reconciles the timed-out effect');}finally{await release();}
 });
 await t.test('a completion blocked on its request row cannot be accepted late',async()=>{
  reset();const id=randomUUID();sql(`insert into pc_connection.requests(id,device_id,principal,tool,args,state,deadline,dispatch_deadline,session) values(${literal(id)},${literal(deviceId)},${literal(principal)},'system.info','{}','dispatched',clock_timestamp()+interval '800 milliseconds',clock_timestamp()+interval '800 milliseconds',${literal(session)});`);
  const release=await holdRow(`select id from pc_connection.requests where id=${literal(id)} for update`);try{const pending=await blockedCall(invoke('complete',{deviceId,tokenHash,session,id,result:{ok:true}}));await delay(950);await release();const result=await pending.finished;assert.notEqual(result.code,0);assert.match(result.stderr,/DEVICE_RESULT_STALE/);assert.equal(JSON.parse(sql(invoke('result',{deviceId,id,principal}))).state,'unknown');}finally{await release();}
 });
 await t.test('an invitation locked until after expiry cannot enroll a device',async()=>{
  reset();sql("insert into pc_connection.invitations values('owned-invitation','owned','win32',clock_timestamp()+interval '800 milliseconds');");
  const release=await holdRow("select token_hash from pc_connection.invitations where token_hash='owned-invitation' for update");try{const pending=await blockedCall(invoke('enroll',{invitationHash:'owned-invitation',platform:'win32',deviceId:randomUUID(),hostname:'fixture',capabilities:[],tokenHash:'b'.repeat(64)}));await delay(950);await release();const result=await pending.finished;assert.notEqual(result.code,0);assert.match(result.stderr,/PAIRING_INVALID_OR_EXPIRED/);assert.equal(sql('select count(*) from pc_connection.devices;'),'1');}finally{await release();}
 });
 await t.test('forward and rollback are exact, idempotent and reject drift',async()=>{
  // This historical migration has an intentionally frozen pre-admin input.
  sql(await fs.readFile(new URL('./fixtures/schema-before-owner-admin.sql',import.meta.url),'utf8'));
  const forward=await fs.readFile(new URL('../supabase/migrations/20261026161522_dispatch_load_shedding.sql',import.meta.url),'utf8'),rollback=await fs.readFile(new URL('../supabase/rollback-dispatch-load-shedding.sql',import.meta.url),'utf8');
  const hash=()=>sql("select md5(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));");
  const metadata=()=>sql("select proacl::text||':'||proowner::text||':'||prosecdef::text||':'||proconfig::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");
  const originalMeta=metadata();assert.equal(hash(),'c0e455db2799126836668ccebc62b8a5');
  sql(rollback);assert.equal(hash(),'4e26a681d468274f75acc290bc7d6282');const oldVersion=sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");sql(rollback);assert.equal(sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),oldVersion);
  sql(forward);assert.equal(hash(),'c0e455db2799126836668ccebc62b8a5');const newVersion=sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;");sql(forward);assert.equal(sql("select xmin::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"),newVersion);assert.equal(metadata(),originalMeta);
  const drifted=sql("select pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure);").replace('begin\n','begin\n  -- owned drift probe\n');sql(drifted);for(const change of [forward,rollback])assert.throws(()=>sql(change),/PC_CONNECTION_SOURCE_CHANGED/);assert.equal(hash(),sql("select md5(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));"));
 });
});
