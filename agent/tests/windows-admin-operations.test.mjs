import {authorize} from '../src/policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {WindowsMaintenance,maintenancePlans} from '../src/platform/windows-maintenance.mjs';
import {tempConfig} from './helpers.mjs';
import * as api from '../src/platform/windows-admin-operations.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const adapter={kind:'network_adapter',action:'enable',instanceId:'PCI\\VEN_8086&DEV_24FB\\OWNED',expectedName:'Owned Intel Wireless',expectedDriverVersion:'19.51.38.2'};
const service={kind:'service_control',action:'stop',serviceName:'OwnedExampleSvc',expectedName:'Owned Example Service',expectedBinarySha256:'a'.repeat(64)};
const removal={kind:'driver_package_remove',publishedName:'oem42.inf',expectedInfSha256:'b'.repeat(64)};
const context={ownerClientId:'owned-admin-test-client',actorKind:'ai',assertActive:async()=>{},recheckAuthorization:async()=>{}};
async function fixture(t,{supported=true}={}){
 const c=await tempConfig({platform:'win32',mode:'full',enableHostShell:true,allowNetworkCommands:true});
 const host=path.join(c.__root,'owned-host');await fs.writeFile(host,'fixture never executed');
 const protectedRoot=path.join(c.__root,'protected-fixture');await fs.mkdir(path.join(protectedRoot,'runs'),{recursive:true});
 const broker={ready:true,storageVerified:true,installRoot:protectedRoot,sourceSha256:'c'.repeat(64),portableLibrarySha256:'d'.repeat(64),processHostSha256:digest('fixture never executed'),supportsAdminOperations:supported,adminOperationsSha256:supported?'e'.repeat(64):null};
 const calls=[];
 const m=new WindowsMaintenance(c,{hostPath:host,probe:async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker}),launch:args=>{calls.push(args);return {pid:null,stopLauncher(){}};}});
 t.after(async()=>{m.close();await fs.rm(c.__root,{recursive:true,force:true});});
 return {c,m,calls,broker};
}
function normalized(op){assert(api,'typed admin operation module is missing');return api.normalizeAdminOperation(op);}
test('admin operation is an actual discoverable maintenance plan',()=>assert(maintenancePlans.includes('admin_operation')));
for(const op of [adapter,service,removal])test('strict typed contract: '+op.kind,()=>assert.deepEqual(normalized(op),op));
test('network operations reject wildcard, shell fragments, unknown fields and ambiguity',()=>{
 for(const change of [{instanceId:'*'},{instanceId:'PCI\\X;Stop-Process'},{instanceId:'PCI\\X\nY'},{instanceId:'PCI\\X"'},{action:'toggle'},{force:true},{expectedName:''},{expectedDriverVersion:'*'}])assert.throws(()=>normalized({...adapter,...change}));
});
test('service operations reject executable replacement and wildcard targets',()=>{
 for(const change of [{serviceName:'*'},{serviceName:'x;y'},{action:'delete'},{expectedBinarySha256:'bad'},{binaryPath:'C:\\x.exe'},{expectedName:''}])assert.throws(()=>normalized({...service,...change}));
});
test('driver removal never accepts a source path, force, uninstall or reboot flag',()=>{
 for(const change of [{publishedName:'..\\oem42.inf'},{publishedName:'*.inf'},{force:true},{uninstall:true},{reboot:true},{expectedInfSha256:'BAD'}])assert.throws(()=>normalized({...removal,...change}));
});
test('serialization is deterministic and binds the exact administrative scope',()=>{
 const a=normalized(adapter),b=normalized(Object.fromEntries(Object.entries(adapter).reverse()));assert.equal(JSON.stringify(a),JSON.stringify(b));
 assert.notEqual(JSON.stringify(a),JSON.stringify(normalized({...adapter,action:'disable'})));
});
test('legacy broker refuses new admin plan before dispatch, without UAC fallback',async t=>{
 const {m,c,calls}=await fixture(t,{supported:false});
 await assert.rejects(m.run({operationId:'owned-admin-old-broker',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:adapter},context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED'});
 assert.equal(calls.length,0);assert.equal(await fs.stat(m.root(m.key('owned-admin-old-broker',context))).catch(()=>null),null);
});
test('existing enrolled broker receives one exact operation and no free-form command',async t=>{
 const {m,c,calls}=await fixture(t);const request={operationId:'owned-admin-unique-001',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:adapter};
 const first=await m.run(request,context);assert.equal(first.elevation,'existing_enrolled_executor');assert.equal(first.requestedOutcomeVerified,false);
 const row=(await m.request(request.operationId,context)).request;assert.equal(row.adminOperationJson,JSON.stringify(adapter));assert.equal(row.adminOperationsSha256,'e'.repeat(64));
 assert.equal(row.fingerprint,digest('admin_operation\n'+c.hostname+'\n'+JSON.stringify(adapter)));
 assert.equal((await m.run(request,context)).idempotentReplay,true);assert.equal(calls.length,1);assert.equal('command' in calls[0],false);
 await assert.rejects(m.run({...request,adminOperation:{...adapter,action:'disable'}},context),{code:'MAINTENANCE_CONFLICT'});
});
test('exact hostname is mandatory and cross-plan administrative fields are refused',async t=>{
 const {m,c,calls}=await fixture(t);const r={operationId:'owned-admin-target-001',plan:'admin_operation',adminOperation:adapter};
 await assert.rejects(m.run(r,context));await assert.rejects(m.run({...r,expectedHostname:'OTHER-MACHINE'},context));
 await assert.rejects(m.run({...r,plan:'probe',expectedHostname:c.hostname},context));assert.equal(calls.length,0);
});
test('service and driver operations are fingerprint-distinct and owner-bound',async t=>{
 const {m,c}=await fixture(t);const r={operationId:'owned-service-first',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:service};await m.run(r,context);
 await assert.rejects(m.status(r,{...context,ownerClientId:'other-owner'}),{code:'MAINTENANCE_NOT_FOUND'});
 await assert.rejects(m.run({...r,adminOperation:removal},context),{code:'MAINTENANCE_CONFLICT'});
});
test('a caller cannot manufacture an already verified administrative receipt',async t=>{
 const {m,c}=await fixture(t);const r={operationId:'owned-admin-readback',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:adapter};await m.run(r,context);
 const {id,request}=await m.request(r.operationId,context),root=await m.receiptRoot(request,id);await fs.mkdir(root,{recursive:true});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,plan:r.plan,fingerprint:request.fingerprint,state:'completed',elevatedObserved:true,steps:[],requestedOutcomeVerified:true}));
 await assert.rejects(m.status(r,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
});

test('network permission revocation blocks typed operations before dispatch',async t=>{const {m,c,calls}=await fixture(t);await assert.rejects(m.run({operationId:'admin-network-revoked',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:adapter},{...context,effectiveConfig:{...c,allowNetworkCommands:false}}),{code:'NETWORK_COMMANDS_DISABLED'});assert.equal(calls.length,0);});
test('driver-removal respects app-management authorization and rejects cross-plan parameters',async t=>{const {m,c,calls}=await fixture(t);await assert.rejects(m.run({operationId:'admin-driver-revoked',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:removal},{...context,effectiveConfig:{...c,enableAppManagement:false}}),{code:'APP_MANAGEMENT_DISABLED'});await assert.rejects(m.run({operationId:'admin-confused-fields',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:adapter,driverZipPath:'C:\\other.zip'},context),{code:'INVALID_ARGUMENT'});assert.equal(calls.length,0);});

const adminMeta={toolName:'system.maintenance.run',sideEffect:true,risk:'full',capability:'process'};
for(const [kind,flag,code,op] of [['network','allowNetworkCommands','NETWORK_COMMANDS_DISABLED',adapter],['driver','enableAppManagement','APP_MANAGEMENT_DISABLED',removal]]){
 test('central authorization rechecks '+kind+' operation on a live authority change',async t=>{
  const {c}=await fixture(t);const args={operationId:'typed-admin-live-policy',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:op};
  await authorize(c,adminMeta,args,{actorKind:'ai'});
  await assert.rejects(authorize({...c,[flag]:false},adminMeta,args,{actorKind:'ai'}),{code});
 });
 test('queued '+kind+' lease is cancelled on revocation without dispatch replay',async t=>{
  const {m,c,calls}=await fixture(t);clearInterval(m.monitor);const r={operationId:'typed-admin-revoke-'+kind,plan:'admin_operation',expectedHostname:c.hostname,adminOperation:op};
  let current=c;const ctx={...context,recheckAuthorization:()=>authorize(current,adminMeta,r,{actorKind:'ai'})};
  await m.run(r,ctx);const {root,id}=await m.request(r.operationId,ctx);assert.equal(calls.length,1);
  current={...c,[flag]:false};await m.renewLeases();
  assert.equal(await fs.readFile(path.join(root,'cancel'),'utf8'),'cancelled');
  assert.equal(m.active.has(id),false);assert.equal(calls.length,1);
  const observation=JSON.parse(await fs.readFile(path.join(root,'monitor-observation.json'),'utf8'));assert.equal(observation.reasonCode,code);
 });
}
test('service operation permission does not accidentally require network access',async t=>{
 const {c}=await fixture(t);await authorize({...c,allowNetworkCommands:false},adminMeta,{operationId:'admin-local-service-only',plan:'admin_operation',expectedHostname:c.hostname,adminOperation:service},{actorKind:'ai'});
});
