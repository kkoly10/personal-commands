import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {connectCompanion,readConnection,connectionStatus} from '../src/companion/connection.mjs';
import {windowsHelper} from '../src/platform/windows.mjs';

// Linux exercises the portable protocol with a declared Mac endpoint. Native
// Mac/Windows runs use their own filesystem and the real Windows DPAPI helper.
const platform=process.platform==='win32'?'win32':'darwin';
const hash=value=>createHash('sha256').update(value).digest('hex');
const connectionName=process.platform==='win32'?'cloud-connection.dpapi':'device.json';
const attemptName=process.platform==='win32'?'managed-pairing-attempt.dpapi':'managed-pairing-attempt.json';
const tools=[{name:'system.info',description:'Read system information',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true}}];
const exists=file=>fs.access(file).then(()=>true,()=>false);
async function encode(value){const bytes=JSON.stringify(value);return process.platform==='win32'?windowsHelper('secret',bytes,['-Action','protect']):bytes;}
async function readPrivate(file){const bytes=await fs.readFile(file,'utf8');return JSON.parse(process.platform==='win32'?await windowsHelper('secret',bytes,['-Action','unprotect']):bytes);}
async function fixture(t){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-managed-enrollment-')));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const stateDir=path.join(root,'connection'),file=path.join(root,'connection.pcdevice');
 const invitation={protocolVersion:2,url:'https://managed.fixture.invalid',invitation:randomBytes(32).toString('base64url'),organizationId:randomUUID(),enrollmentId:randomUUID(),platform,expiresAt:Date.now()+60000};
 await fs.writeFile(file,JSON.stringify(invitation));
 return {root,stateDir,file,invitation,options:{file,stateDir,platform,hostname:'managed-fixture',tools}};
}
function receipt(body){return {protocolVersion:2,integrationId:'kocre-it-qa',organizationId:body.organizationId,enrollmentId:body.enrollmentId,attemptId:body.attemptId,deviceId:body.deviceId,platform:body.platform,consumedAt:Date.now()};}

test('managed enrollment persists its endpoint identity and private secret before one-use consumption',async t=>{
 const f=await fixture(t);let outgoing,calls=0;
 const request=async(connection,route,{body})=>{
  calls++;outgoing=structuredClone(body);
  assert.deepEqual(connection,{url:f.invitation.url,token:'pairing'});assert.equal(route,'/enroll/managed');
  const persisted=await readPrivate(path.join(f.stateDir,attemptName));
  assert.deepEqual(persisted.body,body);assert.equal(hash(persisted.token),body.tokenHash);
  assert.equal(persisted.invitationHash,hash(f.invitation.invitation));
  assert(!JSON.stringify(body).includes(persisted.token));assert(!Object.hasOwn(body,'token'));
  if(process.platform==='win32')assert(!(await fs.readFile(path.join(f.stateDir,attemptName),'utf8')).includes(persisted.token));
  else assert.equal((await fs.stat(path.join(f.stateDir,attemptName))).mode&0o777,0o600);
  return receipt(body);
 };
 const result=await connectCompanion({...f.options,request});
 const saved=await readConnection(f.stateDir);
 assert.equal(result.enrolled,true);assert.equal(result.protocolVersion,2);assert.equal(calls,1);
 assert.equal(saved.deviceId,outgoing.deviceId);assert.equal(hash(saved.token),outgoing.tokenHash);
 assert.equal(saved.managedEnrollment.organizationId,f.invitation.organizationId);
 assert.equal(saved.managedEnrollment.enrollmentId,f.invitation.enrollmentId);
 assert.equal(saved.managedEnrollment.invitationHash,hash(f.invitation.invitation));
 assert.equal(await exists(path.join(f.stateDir,attemptName)),false);
 assert(!JSON.stringify(result).includes(saved.token));assert(!JSON.stringify(result).includes(f.invitation.invitation));
 if(process.platform==='win32')assert(!(await fs.readFile(path.join(f.stateDir,connectionName),'utf8')).includes(saved.token));
 else assert.equal((await fs.stat(path.join(f.stateDir,connectionName))).mode&0o777,0o600);
});

test('a lost managed response recovers the same device after expiry and changed runtime metadata',async t=>{
 const f=await fixture(t);let consumed,firstBody,effects=0,calls=0;
 const request=async(_connection,_route,{body})=>{
  calls++;
  if(!consumed){firstBody=structuredClone(body);consumed=receipt(body);effects++;throw Object.assign(Error('private transport detail'),{code:'DEVICE_NETWORK_TIMEOUT'});}
  assert.deepEqual(body,firstBody);return consumed;
 };
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 const bytes=await fs.readFile(path.join(f.stateDir,attemptName),'utf8');
 const status=await connectionStatus(f.stateDir);
 assert.equal(status.configured,false);assert.equal(status.pairing,'outcome_unknown');
 assert(!JSON.stringify(status).includes(f.invitation.invitation));assert(!JSON.stringify(status).includes('private transport detail'));
 const originalNow=Date.now;t.mock.method(Date,'now',()=>f.invitation.expiresAt+5000);
 const result=await connectCompanion({...f.options,hostname:'changed-hostname',tools:[],request});
 Date.now.mock.restore();assert.equal(Date.now,originalNow);
 assert.equal(result.deviceId,consumed.deviceId);assert.equal(calls,2);assert.equal(effects,1);
 assert.equal((await readConnection(f.stateDir)).deviceId,firstBody.deviceId);
 assert.equal(await exists(path.join(f.stateDir,attemptName)),false);assert(bytes.length>0);
 const repeated=await connectCompanion({...f.options,request});assert.equal(repeated.alreadyConnected,true);assert.equal(calls,2);
});

test('another invitation or tenant cannot replace an uncertain managed attempt',async t=>{
 const f=await fixture(t);let calls=0;
 const request=async()=>{calls++;throw Object.assign(Error(),{code:'CONNECTION_DATABASE_TIMEOUT'});};
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 const before=await fs.readFile(path.join(f.stateDir,attemptName),'utf8');
 for(const patch of [{invitation:randomBytes(32).toString('base64url')},{organizationId:randomUUID()},{enrollmentId:randomUUID()},{url:'https://another.fixture.invalid'},{expiresAt:f.invitation.expiresAt+1}]){
  await fs.writeFile(f.file,JSON.stringify({...f.invitation,...patch}));
  await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_ATTEMPT_MISMATCH'});
 }
 assert.equal(calls,1);assert.equal(await fs.readFile(path.join(f.stateDir,attemptName),'utf8'),before);
 assert.equal(await exists(path.join(f.stateDir,connectionName)),false);
});

test('process death after hub consumption recovers from the private intent with no new device',async t=>{
 const f=await fixture(t),receiptFile=path.join(f.root,'synthetic-hub-receipt.json');
 const entry=new URL('../src/companion/connection.mjs',import.meta.url).href;
 const script=`import fs from 'node:fs/promises';import {createHash} from 'node:crypto';import {connectCompanion} from ${JSON.stringify(entry)};
 const options=JSON.parse(process.argv[1]);const receiptFile=options.receiptFile;delete options.receiptFile;
 await connectCompanion({...options,request:async(_connection,_route,{body})=>{
  const receipt={protocolVersion:2,integrationId:'kocre-it-qa',organizationId:body.organizationId,enrollmentId:body.enrollmentId,attemptId:body.attemptId,deviceId:body.deviceId,platform:body.platform,consumedAt:Date.now()};
  const handle=await fs.open(receiptFile,'wx',0o600);await handle.writeFile(JSON.stringify({fingerprint:createHash('sha256').update(JSON.stringify(body)).digest('hex'),receipt}));await handle.sync();await handle.close();process.exit(86);
 }});`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script,JSON.stringify({...f.options,receiptFile})],{encoding:'utf8',timeout:45000,windowsHide:true});
 assert.equal(child.status,86,child.stderr);assert.equal(child.stdout,'');assert.equal(child.stderr,'');
 assert.equal(await exists(path.join(f.stateDir,connectionName)),false);
 const committed=JSON.parse(await fs.readFile(receiptFile,'utf8')),intent=await readPrivate(path.join(f.stateDir,attemptName));
 assert.equal(intent.body.deviceId,committed.receipt.deviceId);let deliveries=0;
 const result=await connectCompanion({...f.options,request:async(_connection,_route,{body})=>{deliveries++;assert.equal(hash(JSON.stringify(body)),committed.fingerprint);return committed.receipt;}});
 assert.equal(deliveries,1);assert.equal(result.deviceId,committed.receipt.deviceId);
 assert.deepEqual(JSON.parse(await fs.readFile(receiptFile,'utf8')),committed);
 assert.equal(hash((await readConnection(f.stateDir)).token),intent.body.tokenHash);
});

test('failure to durably publish identity prevents any hub request',async t=>{
 const f=await fixture(t),target=path.join(f.stateDir,attemptName),rename=fs.rename;let calls=0;
 fs.rename=async(from,to)=>{if(to===target)throw Object.assign(Error('owned disk failure'),{code:'EIO'});return rename(from,to);};
 try{await assert.rejects(connectCompanion({...f.options,request:async()=>{calls++;}}),{code:'EIO'});}finally{fs.rename=rename;}
 assert.equal(calls,0);assert.equal(await exists(target),false);assert.equal(await exists(path.join(f.stateDir,connectionName)),false);
});

test('POSIX directory publication failure keeps a recoverable identity and prevents consumption',{skip:process.platform==='win32'},async t=>{
 const f=await fixture(t),open=fs.open;let calls=0;
 fs.open=async(file,...args)=>{const handle=await open(file,...args);if(file===f.stateDir)handle.sync=async()=>{throw Object.assign(Error('owned directory sync failure'),{code:'EIO'});};return handle;};
 try{await assert.rejects(connectCompanion({...f.options,request:async()=>{calls++;}}),{code:'EIO'});}finally{fs.open=open;}
 assert.equal(calls,0);const retained=await readPrivate(path.join(f.stateDir,attemptName));
 const result=await connectCompanion({...f.options,request:async(_connection,_route,{body})=>{calls++;assert.deepEqual(body,retained.body);return receipt(body);}});
 assert.equal(result.deviceId,retained.body.deviceId);assert.equal(calls,1);
});

test('POSIX final-publication failure retains intent until exact local recovery',{skip:process.platform==='win32'},async t=>{
 const f=await fixture(t),open=fs.open;let syncs=0,calls=0;
 fs.open=async(file,...args)=>{const handle=await open(file,...args);if(file===f.stateDir&&++syncs===2)handle.sync=async()=>{throw Object.assign(Error('owned final sync failure'),{code:'EIO'});};return handle;};
 const request=async(_connection,_route,{body})=>{calls++;return receipt(body);};
 try{await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});}finally{fs.open=open;}
 assert.equal(calls,1);assert.equal(await exists(path.join(f.stateDir,attemptName)),true);
 const before=await fs.readFile(path.join(f.stateDir,connectionName),'utf8');
 assert.equal((await connectCompanion({...f.options,request})).alreadyConnected,true);assert.equal(calls,1);
 assert.equal(await fs.readFile(path.join(f.stateDir,connectionName),'utf8'),before);assert.equal(await exists(path.join(f.stateDir,attemptName)),false);
});

test('invalid and expired managed handoffs never call the hub or modify local controls',async t=>{
 const f=await fixture(t);await fs.mkdir(f.stateDir,{recursive:true,mode:0o700});
 const control=path.join(f.stateDir,'PRIVATE_HUMAN');await fs.writeFile(control,'owner control');let calls=0;
 const request=async()=>{calls++;throw Error('must not call');};
 for(const patch of [{protocolVersion:3},{platform:platform==='win32'?'darwin':'win32'},{organizationId:'invalid'},{enrollmentId:'invalid'},{invitation:'short'},{invitation:'A'.repeat(44)},{expiresAt:Date.now()-1},{expiresAt:'tomorrow'},{url:'http://fixture.invalid'},{url:'https://fixture.invalid/?secret=bad'},{token:'unexpected-secret'}]){
  await fs.writeFile(f.file,JSON.stringify({...f.invitation,...patch}));
  await assert.rejects(connectCompanion({...f.options,request}));
 }
 assert.equal(calls,0);assert.equal(await fs.readFile(control,'utf8'),'owner control');
 assert.equal(await exists(path.join(f.stateDir,attemptName)),false);assert.equal(await exists(path.join(f.stateDir,connectionName)),false);
});

test('managed setup explicitly refuses to adopt an existing personal connection',async t=>{
 const f=await fixture(t);await fs.mkdir(f.stateDir,{recursive:true,mode:0o700});
 const personal={url:f.invitation.url,deviceId:randomUUID(),token:randomBytes(32).toString('base64url')};
 const bytes=await encode(personal),target=path.join(f.stateDir,connectionName);
 await fs.writeFile(target,bytes,{mode:0o600});let calls=0;
 await assert.rejects(connectCompanion({...f.options,request:async()=>{calls++;}}),{code:'DEVICE_ADOPTION_REQUIRED'});
 assert.equal(calls,0);assert.equal(await fs.readFile(target,'utf8'),bytes);assert.deepEqual(await readConnection(f.stateDir),personal);
 assert.equal(await exists(path.join(f.stateDir,attemptName)),false);
});

test('invalid runtime metadata is rejected before consuming or reserving the invitation',async t=>{
 const f=await fixture(t);let calls=0;
 const request=async(_connection,_route,{body})=>{calls++;return receipt(body);};
 for(const patch of [{hostname:'x'.repeat(121)},{hostname:'   '},{tools:[{name:'system.info',inputSchema:{type:'object'}}]},{tools:[{...tools[0],description:'x'.repeat(512001)}]}]){
  await assert.rejects(connectCompanion({...f.options,...patch,request}),{code:'PAIRING_INPUT_INVALID'});
  assert.equal(await exists(path.join(f.stateDir,attemptName)),false);
 }
 assert.equal(calls,0);assert.equal((await connectCompanion({...f.options,request})).enrolled,true);assert.equal(calls,1);
});

test('the legacy Windows connection artifact cannot be silently adopted',async t=>{
 const f=await fixture(t);await fs.mkdir(f.stateDir,{recursive:true,mode:0o700});
 const legacy=path.join(f.stateDir,'connection.dpapi');await fs.writeFile(legacy,'retained legacy owner connection',{mode:0o600});
 let calls=0;await assert.rejects(connectCompanion({...f.options,request:async()=>{calls++;}}),{code:'DEVICE_ADOPTION_REQUIRED'});
 assert.equal(calls,0);assert.equal(await fs.readFile(legacy,'utf8'),'retained legacy owner connection');
});

test('saved managed ownership allows exact setup replay and refuses another customer',async t=>{
 const f=await fixture(t);let calls=0;
 const request=async(_connection,_route,{body})=>{calls++;return receipt(body);};
 await connectCompanion({...f.options,request});
 const target=path.join(f.stateDir,connectionName),before=await fs.readFile(target,'utf8');
 assert.equal((await connectCompanion({...f.options,request})).alreadyConnected,true);
 for(const patch of [{organizationId:randomUUID()},{enrollmentId:randomUUID()},{invitation:randomBytes(32).toString('base64url')},{url:'https://other.fixture.invalid'}]){
  await fs.writeFile(f.file,JSON.stringify({...f.invitation,...patch}));
  await assert.rejects(connectCompanion({...f.options,request}),{code:'DEVICE_ADOPTION_REQUIRED'});
 }
 assert.equal(calls,1);assert.equal(await fs.readFile(target,'utf8'),before);
});

test('a mismatched or credential-bearing receipt cannot publish a connection',async t=>{
 for(const patch of [{deviceId:randomUUID()},{organizationId:randomUUID()},{enrollmentId:randomUUID()},{attemptId:randomUUID()},{token:'unexpected-bearer'},{consumedAt:0}]){
  const f=await fixture(t);
  await assert.rejects(connectCompanion({...f.options,request:async(_connection,_route,{body})=>({...receipt(body),...patch})}),{code:'PAIRING_OUTCOME_UNKNOWN'});
  assert.equal(await exists(path.join(f.stateDir,connectionName)),false);assert.equal(await exists(path.join(f.stateDir,attemptName)),true);
 }
});

test('concurrent managed enrollment has one owner and one consumption',async t=>{
 const f=await fixture(t);let calls=0,begin,release;
 const entered=new Promise(resolve=>{begin=resolve;}),blocked=new Promise(resolve=>{release=resolve;});
 const request=async(_connection,_route,{body})=>{calls++;begin();await blocked;return receipt(body);};
 const first=connectCompanion({...f.options,request});await entered;
 try{await assert.rejects(connectCompanion({...f.options,request}),{code:'DEVICE_AUTHORITY_BUSY'});}finally{release();}
 assert.equal((await first).enrolled,true);assert.equal(calls,1);
});

test('a connection published by another entry point is retained after managed consumption',async t=>{
 const f=await fixture(t),personal={url:f.invitation.url,deviceId:randomUUID(),token:randomBytes(32).toString('base64url')};
 const bytes=await encode(personal),target=path.join(f.stateDir,connectionName);
 const request=async(_connection,_route,{body})=>{await fs.writeFile(target,bytes,{flag:'wx',mode:0o600});return receipt(body);};
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 assert.equal(await fs.readFile(target,'utf8'),bytes);assert.equal((await readConnection(f.stateDir)).deviceId,personal.deviceId);
 await assert.rejects(connectCompanion({...f.options,request}),{code:'DEVICE_ADOPTION_REQUIRED'});
});

test('tampered private attempt cannot change the endpoint credential on retry',async t=>{
 const f=await fixture(t);let calls=0;const request=async()=>{calls++;throw Object.assign(Error(),{code:'CONNECTION_DATABASE_UNAVAILABLE'});};
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 const attemptFile=path.join(f.stateDir,attemptName),attempt=await readPrivate(attemptFile);
 attempt.token=randomBytes(32).toString('base64url');await fs.writeFile(attemptFile,await encode(attempt),{mode:0o600});
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_STATE_INVALID'});assert.equal(calls,1);
});

test('definitive managed revocation is reported without discarding uncertain identity',async t=>{
 const f=await fixture(t);let first;
 const request=async(_connection,_route,{body})=>{if(first)assert.deepEqual(body,first);else first=structuredClone(body);throw Object.assign(Error('private server detail'),{code:'INTEGRATION_ENROLLMENT_REVOKED'});};
 for(let i=0;i<2;i++)await assert.rejects(connectCompanion({...f.options,request}),error=>error.code==='INTEGRATION_ENROLLMENT_REVOKED'&&!error.message.includes('private server detail'));
 assert.equal(await exists(path.join(f.stateDir,connectionName)),false);assert.equal(await exists(path.join(f.stateDir,attemptName)),true);
});

test('legacy pairing cannot consume another invitation over a pending managed attempt',async t=>{
 const f=await fixture(t);let calls=0;const request=async()=>{calls++;throw Error('lost response');};
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});
 const {organizationId,enrollmentId,...legacy}=f.invitation;
 await fs.writeFile(f.file,JSON.stringify({...legacy,protocolVersion:1}));
 await assert.rejects(connectCompanion({...f.options,request}),{code:'PAIRING_OUTCOME_UNKNOWN'});assert.equal(calls,1);
});
