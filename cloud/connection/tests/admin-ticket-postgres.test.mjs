import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {submitSignedAdminJob,verifyAdminJobTicket} from '../src/admin-job-ticket.mjs';

const pg=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const hash=value=>createHash('sha256').update(value).digest('hex');

test('owned PostgreSQL stores an exact signed admin job once and exposes the ticket only to its device poll',{skip:!available,timeout:60000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-admin-ticket-pg-')),cluster=path.join(root,'db'),socket=path.join(root,'s');
 await fs.mkdir(socket,{mode:0o700});
 const env={...process.env,PGTZ:'UTC'};for(const key of Object.keys(env))if(key.startsWith('PG')&&key!=='PGTZ')delete env[key];
 t.after(async()=>{
  if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});
  await fs.rm(root,{recursive:true,force:true});
 });
 execFileSync(path.join(pg,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});
 const sql=statement=>execFileSync(path.join(pg,'psql'),['-X','-v','ON_ERROR_STOP=1','-h',socket,'-d','postgres','-U',os.userInfo().username,'-tA','-q'],{input:statement,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon; create role authenticated; create role service_role;');
 sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 const transport='owned-admin-transport',deviceId=randomUUID(),otherDeviceId=randomUUID(),requestId=randomUUID(),principal='a'.repeat(64),tokenHash='b'.repeat(64),now=Date.now();
 sql(`insert into pc_connection.config values(true,${literal(hash(transport))});
  insert into pc_connection.devices(id,label,platform,hostname,capabilities,token_hash,last_seen)
  values(${literal(deviceId)},'owned Windows','win32','fixture','["system.admin.exec","system.info"]',${literal(tokenHash)},clock_timestamp()),
  (${literal(otherDeviceId)},'other Windows','win32','other','["system.admin.exec"]',${literal('c'.repeat(64))},clock_timestamp());`);
 const rpc=async(action,body)=>{
  try{return JSON.parse(sql(`select coalesce(public.pc_connection_dispatch(${literal(transport)},${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`));}
  catch(error){const code=String(error.stderr??'').match(/ERROR:\s+([A-Z_]+)/)?.[1]??'POSTGRES_ERROR';throw Object.assign(Error(code),{code});}
 };
 const args={operationId:'owned-admin-test',executable:'C:\\Windows\\System32\\pnputil.exe',expectedExecutableSha256:'a'.repeat(64),arguments:['/enum-devices'],timeoutMs:30000};
 const job={id:requestId,deviceId,principal,tool:'system.admin.exec',args,dispatchDeadline:now+55000,deadline:now+120000};
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 await t.test('legacy dispatch and malformed privileged tickets cannot queue work',async()=>{
  await assert.rejects(rpc('submit',job),{code:'ADMIN_TICKET_REQUIRED'});
  await assert.rejects(rpc('admin_submit',{...job,adminTicket:'invalid',fingerprint:'0'.repeat(64)}),{code:'ADMIN_TICKET_INVALID'});
  await assert.rejects(rpc('admin_submit',{...job,adminTicket:'a.b',adminArgsCanonical:'{}',fingerprint:'0'.repeat(64)}),{code:'ADMIN_TICKET_INVALID'});
  assert.equal(sql('select count(*) from pc_connection.requests;'),'0');
 });
 let ticket,storedHash;
 await t.test('signed submit is atomic, device-bound, and has one durable identity',async()=>{
  const store={rpc:async(action,body)=>{if(action==='admin_submit')ticket=body.adminTicket;return rpc(action,body);}};
  const receipt=await submitSignedAdminJob(store,job,{privateKey,now});
  storedHash=receipt.storedTicketSha256;
  assert.equal(receipt.existing,false);assert.equal(storedHash,hash(ticket));
  assert.equal(sql(`select encode(sha256(convert_to(admin_ticket,'UTF8')),'hex') from pc_connection.requests where id=${literal(requestId)};`),storedHash);
  const poll=await rpc('poll',{deviceId,tokenHash,session:'owned-session'});
  assert.equal(poll.id,requestId);assert.equal(poll.adminTicket,ticket);assert.equal(poll.tool,'system.admin.exec');
  assert.deepEqual(JSON.parse(poll.adminArgsCanonical),args);
  await verifyAdminJobTicket(poll.adminTicket,job,{publicKey,now:now+1000,consumeNonce:async()=>true});
  const other=await rpc('poll',{deviceId:otherDeviceId,tokenHash:'c'.repeat(64),session:'other-session'});
  assert.equal(other,null);
  assert.equal(JSON.stringify(await rpc('result',{deviceId,id:requestId,principal})).includes(ticket),false);
  assert.equal(JSON.stringify(await rpc('list',{})).includes(ticket),false);
 });
 await t.test('expired tickets clear command bytes without redispatch',async()=>{
  const stale={...job,id:randomUUID(),args:{...args,operationId:'owned-expired-admin'}};
  await submitSignedAdminJob({rpc},stale,{privateKey,now});
  sql(`update pc_connection.requests set dispatch_deadline=clock_timestamp()-interval '1 second' where id=${literal(stale.id)};`);
  const receipt=await rpc('result',{deviceId,id:stale.id,principal});assert.equal(receipt.state,'not_started');
  assert.equal(sql(`select admin_ticket is null and admin_args_canonical is null and args='{}'::jsonb from pc_connection.requests where id=${literal(stale.id)};`),'t');
  const replay=await submitSignedAdminJob({rpc},stale,{privateKey,now:now+2000});assert.equal(replay.existing,true);
  assert.equal((await rpc('result',{deviceId,id:stale.id,principal})).state,'not_started');
 });
 await t.test('completion erases bearer bytes and replay reports the original hash without rerunning',async()=>{
  await rpc('complete',{deviceId,tokenHash,session:'owned-session',id:requestId,result:{ok:true}});
  assert.equal(sql(`select admin_ticket is null from pc_connection.requests where id=${literal(requestId)};`),'t');
  assert.equal(sql(`select admin_args_canonical is null from pc_connection.requests where id=${literal(requestId)};`),'t');
  const replay=await submitSignedAdminJob({rpc},job,{privateKey,now:now+2000});
  assert.equal(replay.existing,true);assert.equal(replay.storedTicketSha256,storedHash);
  assert.equal(sql(`select count(*) from pc_connection.requests where id=${literal(requestId)};`),'1');
  const changed={...job,args:{...args,expectedExecutableSha256:'a'.repeat(64),arguments:['/add-driver','unapproved.inf']}};
  await assert.rejects(submitSignedAdminJob({rpc},changed,{privateKey,now:now+3000}),{code:'DEVICE_REQUEST_ID_CONFLICT'});
 });
});
