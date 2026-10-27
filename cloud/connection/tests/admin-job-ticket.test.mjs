import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {issueAdminJobTicket,verifyAdminJobTicket,submitSignedAdminJob} from '../src/admin-job-ticket.mjs';
import {ConnectionStore} from '../src/store.mjs';

const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const now=Date.parse('2026-10-26T14:00:00.000Z');
const job=()=>({id:'11111111-1111-4111-8111-111111111111',deviceId:'22222222-2222-4222-8222-222222222222',
 principal:'a'.repeat(64),tool:'system.admin.exec',args:{operationId:'driver-install-20261026',executable:'C:\\Windows\\System32\\pnputil.exe',expectedExecutableSha256:'a'.repeat(64),arguments:['/add-driver','C:\\owned\\intel.inf','/install'],timeoutMs:30000},
 dispatchDeadline:now+55000,deadline:now+120000});
const nonce='33333333-3333-4333-8333-333333333333';
const ticket=()=>issueAdminJobTicket(job(),{privateKey,now,nonce});

test('exact signed owner job verifies once and exposes only bound identity',async()=>{
 const used=new Set();const consumeNonce=async n=>!used.has(n)&&(used.add(n),true);
 const signed=ticket();const verified=await verifyAdminJobTicket(signed,job(),{publicKey,now:now+2000,consumeNonce});
 assert.equal(verified.requestId,job().id);assert.equal(verified.deviceId,job().deviceId);assert.equal(verified.principal,job().principal);
 await assert.rejects(verifyAdminJobTicket(signed,job(),{publicKey,now:now+3000,consumeNonce}),{code:'ADMIN_TICKET_REPLAY'});
});

test('local queue edits cannot turn a ticket into another target, actor or command',async()=>{
 const signed=ticket(),consumeNonce=async()=>true;
 for(const change of [
  j=>{j.deviceId='44444444-4444-4444-8444-444444444444';},
  j=>{j.principal='b'.repeat(64);},
  j=>{j.id='55555555-5555-4555-8555-555555555555';},
  j=>{j.args.arguments.push('/reboot');},
  j=>{j.args.executable='C:\\Windows\\System32\\cmd.exe';},
  j=>{j.dispatchDeadline+=1000;},
  j=>{j.deadline+=1000;},
  j=>{j.tool='system.maintenance.run';}
 ]){
  const changed=job();change(changed);
  await assert.rejects(verifyAdminJobTicket(signed,changed,{publicKey,now:now+1000,consumeNonce}),e=>/^ADMIN_(TICKET|JOB)_/.test(e.code));
 }
});

test('signature, expiry, claimed structure and nonce ledger fail closed',async()=>{
 const signed=ticket(),other=generateKeyPairSync('rsa',{modulusLength:3072}).publicKey;
 await assert.rejects(verifyAdminJobTicket(signed,job(),{publicKey:other,now:now+1000,consumeNonce:async()=>true}),{code:'ADMIN_TICKET_INVALID'});
 await assert.rejects(verifyAdminJobTicket(signed,job(),{publicKey,now:now+55000,consumeNonce:async()=>true}),{code:'ADMIN_TICKET_INVALID'});
 await assert.rejects(verifyAdminJobTicket(signed,job(),{publicKey,now:now+1000}),{code:'ADMIN_TICKET_NONCE_LEDGER_REQUIRED'});
 await assert.rejects(verifyAdminJobTicket(signed,job(),{publicKey,now:now+1000,consumeNonce:async()=>false}),{code:'ADMIN_TICKET_REPLAY'});
 const [body,proof]=signed.split('.');const bytes=JSON.parse(Buffer.from(body,'base64url'));bytes.newAuthority=true;
 await assert.rejects(verifyAdminJobTicket(Buffer.from(JSON.stringify(bytes)).toString('base64url')+'.'+proof,job(),{publicKey,now:now+1000,consumeNonce:async()=>true}),{code:'ADMIN_TICKET_INVALID'});
 const tampered=signed.slice(0,-1)+(signed.at(-1)==='A'?'B':'A');
 await assert.rejects(verifyAdminJobTicket(tampered,job(),{publicKey,now:now+1000,consumeNonce:async()=>true}),{code:'ADMIN_TICKET_INVALID'});
});

test('signer rejects weak key, invalid job and stale dispatch before a database call',async()=>{
 const weak=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
 assert.throws(()=>issueAdminJobTicket(job(),{privateKey:weak,now,nonce}),{code:'ADMIN_TICKET_SIGNER_INVALID'});
 const bad=job();bad.args.command=undefined;
 assert.throws(()=>issueAdminJobTicket(bad,{privateKey,now,nonce}),{code:'ADMIN_ARGUMENTS_INVALID'});
 const stale=job();stale.dispatchDeadline=now;
 assert.throws(()=>issueAdminJobTicket(stale,{privateKey,now,nonce}),{code:'ADMIN_JOB_INVALID'});
 const wrong=job();wrong.fingerprint='0'.repeat(64);
 assert.throws(()=>issueAdminJobTicket(wrong,{privateKey,now,nonce}),{code:'ADMIN_JOB_FINGERPRINT_MISMATCH'});
});

test('issuer binds the ticket to a durable submit ack and never returns the bearer ticket',async()=>{
 let submitted;const store={rpc:async(action,body)=>{assert.equal(action,'admin_submit');submitted=body;return {accepted:true,adminTicketStored:true,existing:false,requestId:body.id,fingerprint:body.fingerprint,storedTicketSha256:createHash('sha256').update(body.adminTicket).digest('hex')};}};
 const receipt=await submitSignedAdminJob(store,job(),{privateKey,now});
 assert.equal(receipt.stored,true);assert.equal(Object.hasOwn(receipt,'ticket'),false);
 assert.equal(submitted.id,job().id);assert.equal(submitted.deviceId,job().deviceId);
 assert.equal(submitted.tool,job().tool);assert.equal(submitted.principal,job().principal);
 assert.equal(createHash('sha256').update(submitted.adminArgsCanonical).digest('hex'),JSON.parse(Buffer.from(submitted.adminTicket.split('.')[0],'base64url')).argsSha256);
 assert.equal((await verifyAdminJobTicket(submitted.adminTicket,{...job(),fingerprint:submitted.fingerprint},{publicKey,now:now+1000,consumeNonce:async()=>true})).requestId,job().id);
});

test('an idempotent replay reports the previously stored ticket identity',async()=>{
 const original='f'.repeat(64);let proposed;
 const store={rpc:async(_action,body)=>{proposed=body.adminTicket;return {accepted:true,adminTicketStored:true,existing:true,requestId:body.id,fingerprint:body.fingerprint,storedTicketSha256:original};}};
 const result=await submitSignedAdminJob(store,job(),{privateKey,now});
 assert.equal(result.existing,true);assert.equal(result.storedTicketSha256,original);
 assert.notEqual(createHash('sha256').update(proposed).digest('hex'),original);
});

test('old dispatcher, wrong durable identity and unknown submit do not claim authorization',async()=>{
 for(const result of [{accepted:true},{accepted:true,adminTicketStored:true,requestId:job().id,fingerprint:'0'.repeat(64)},
  {accepted:true,adminTicketStored:true,existing:false,requestId:job().id,fingerprint:'0'.repeat(64),storedTicketSha256:'f'.repeat(64)}]){
  let calls=0;await assert.rejects(submitSignedAdminJob({rpc:async()=>{calls++;return result;}},job(),{privateKey,now}),{code:'ADMIN_TICKET_STORAGE_UNCONFIRMED'});assert.equal(calls,1);
 }
 let calls=0;
 await assert.rejects(submitSignedAdminJob({rpc:async()=>{calls++;throw Object.assign(Error('timeout'),{code:'CONNECTION_DATABASE_TIMEOUT'});}},job(),{privateKey,now}),{code:'CONNECTION_DATABASE_TIMEOUT'});
 assert.equal(calls,1);
});

test('old dispatcher fails before enqueue because admin_submit is a new action',async()=>{
 let queued=false;
 const oldDispatcher={rpc:async action=>{
  if(action==='submit'){queued=true;return {accepted:true};}
  throw Object.assign(Error('CONNECTION_ACTION_UNKNOWN'),{code:'CONNECTION_ACTION_UNKNOWN'});
 }};
 await assert.rejects(submitSignedAdminJob(oldDispatcher,job(),{privateKey,now}),{code:'CONNECTION_ACTION_UNKNOWN'});
 assert.equal(queued,false);
});

test('cloud call requires a configured signer and submits the exact signed durable job',async()=>{
 const input={deviceId:job().deviceId,principal:job().principal,tool:job().tool,args:job().args,requestId:job().id};
 let attempts=0;
 const missing=new ConnectionStore({url:'fixture',key:'fixture',transport:'fixture'});
 missing.rpc=async()=>{attempts++;throw Error('should not reach database');};
 await assert.rejects(missing.call(input),{code:'ADMIN_TICKET_SIGNER_NOT_CONFIGURED'});
 assert.equal(attempts,0);
 const configured=new ConnectionStore({url:'fixture',key:'fixture',transport:'fixture',adminTicketPrivateKey:privateKey});
 let submitted;
 configured.rpc=async(action,body)=>{
  if(action==='admin_submit'){
   submitted=body;
   return {accepted:true,adminTicketStored:true,existing:false,requestId:body.id,fingerprint:body.fingerprint,storedTicketSha256:createHash('sha256').update(body.adminTicket).digest('hex')};
  }
  assert.equal(action,'result');return {state:'completed',result:{ok:true}};
 };
 assert.equal((await configured.call(input)).ok,true);
 await verifyAdminJobTicket(submitted.adminTicket,{id:submitted.id,deviceId:submitted.deviceId,principal:submitted.principal,tool:submitted.tool,args:submitted.args,dispatchDeadline:submitted.dispatchDeadline,deadline:submitted.deadline,fingerprint:submitted.fingerprint},{publicKey,consumeNonce:async()=>true});
});
