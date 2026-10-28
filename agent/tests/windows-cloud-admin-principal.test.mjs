import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {buildRegistry} from '../src/registry.mjs';
import {registerWindowsAdminTools} from '../src/platform/windows-admin-tools.mjs';
import {jsonStable,sha256} from '../src/utils.mjs';
import {tempConfig} from './helpers.mjs';

const principal='a'.repeat(64),otherPrincipal='b'.repeat(64),clientId='hub-'+principal;
const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const command={operationId:'synthetic-signed-admin-principal',executable:'C:\\Windows\\System32\\whoami.exe',expectedExecutableSha256:'c'.repeat(64),arguments:[],timeoutMs:1000};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function jobFor(args=command,owner=principal){
 const now=Date.now();
 return {requestId:randomUUID(),deviceId,principal:owner,adminArgsCanonical:jsonStable(args),
  fingerprint:sha256(jsonStable({deviceId,tool:'system.admin.exec',args,principal:owner})),
  adminTicket:'Zml4dHVyZQ.c2lnbmF0dXJl',dispatchDeadline:now+55000,deadline:now+60000};
}
async function fixture(t,{execute}={}){
 const config=await tempConfig({mode:'full',enableHostShell:true});
 const observed=[],connected=[];
 const runtime=windowsCloudRuntime(config,{deviceToken:randomBytes(32).toString('base64url'),
  registryFactory:(c,manager)=>{
   const registry=buildRegistry(c,manager);
   // Keep the real Windows descriptor's schema/policy on every test platform.
   // The provider below never launches a process or contacts a real broker.
   if(!registry.has('system.admin.exec'))registerWindowsAdminTools(registry,{...c,platform:'win32'});
   return registry;
  },
  capabilityProviders:[{tool:'system.admin.exec',platform:process.platform,
   description:'Synthetic administrator transport observer; never executes an administrator command.',
   execute:async(args,context)=>{observed.push({args,context});return execute?execute(args,context):{fixtureOnly:true};}}]});
 const connect=runtime.agent.connectClient.bind(runtime.agent);
 runtime.agent.connectClient=async proof=>{const client=await connect(proof);connected.push({client,transportProof:proof});return client;};
 await runtime.agent.init();
 t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 return {runtime,config,observed,connected};
}

test('real Windows cloud adapter carries a signed job through its authenticated client closure',async t=>{
 const {runtime,observed,connected}=await fixture(t),job=jobFor();
 assert.deepEqual(await runtime.call('system.admin.exec',command,{clientId,adminJob:job,kind:'human',verified:true}),{fixtureOnly:true});
 assert.equal(observed.length,1);
 assert.deepEqual(observed[0].args,command);
 assert.equal(observed[0].context.ownerClientId,clientId);
 assert.equal(observed[0].context.actorKind,'ai','caller flags must not impersonate a human');
 assert.deepEqual(observed[0].context.adminJob,job);
 assert.deepEqual(connected[0].client.identity,{clientId,kind:'ai',generation:1});
 assert.equal(Object.isFrozen(connected[0].client),true);
 assert.equal(Object.hasOwn(connected[0].client,'principalToken'),false);
 await assert.rejects(runtime.agent.call('system.admin.exec',command,{principalToken:connected[0].transportProof,adminJob:job}),{code:'CLIENT_AUTHENTICATION_REQUIRED'});
 assert.equal(observed.length,1,'original transport proof must never become runtime authority');
});

test('signed administrator transport refuses missing/wrong principals and missing jobs before any provider',async t=>{
 const {runtime,observed}=await fixture(t);
 for(const invocation of [{},{clientId:'legacy-mcp'},{clientId:'hub-invalid'}])await assert.rejects(runtime.call('system.admin.exec',command,invocation),{code:'DEVICE_PRINCIPAL_INVALID'});
 for(const adminJob of [undefined,{},jobFor(command,otherPrincipal)])await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob}),{code:'ADMIN_JOB_TRANSPORT_INVALID'});
 assert.equal(observed.length,0);
});

test('authenticated signed-admin closure is fixed to its own principal and obeys explicit revocation',async t=>{
 const {runtime,observed,connected}=await fixture(t);
 await runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()});
 const client=connected[0].client;
 assert.equal(typeof client.callSignedAdmin,'function');
 for(const job of [undefined,{},jobFor(command,otherPrincipal)])await assert.rejects(client.callSignedAdmin(command,job),{code:'ADMIN_JOB_TRANSPORT_INVALID'});
 assert.equal(observed.length,1);
 client.revoke();
 await assert.rejects(client.callSignedAdmin(command,jobFor()),{code:'CLIENT_REVOKED'});
 assert.equal(observed.length,1);
});

test('durable registry revocation never reenrolls a signed administrator principal',async t=>{
 const {runtime,observed}=await fixture(t);
 await runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()});
 runtime.registry.revoke(clientId);
 await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}),{code:'CLIENT_REVOKED'});
 assert.equal(runtime.registry.read().clients.find(row=>row.clientId===clientId).revoked,true);
 assert.equal(observed.length,1);
});

test('new authenticated generation replaces the cached client while its old closure stays invalid',async t=>{
 const {runtime,observed,connected}=await fixture(t);
 await runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()});
 const oldClient=connected[0].client;
 runtime.registry.revoke(clientId);
 runtime.registry.enroll({clientId,kind:'ai',digest:principal});
 await assert.rejects(oldClient.callSignedAdmin(command,jobFor()),{code:'CLIENT_REVOKED'});
 await runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()});
 assert.equal(connected.length,2);
 assert.equal(connected[1].client.identity.generation,3);
 assert.equal(observed.length,2);
 await assert.rejects(oldClient.callSignedAdmin(command,jobFor()),{code:'CLIENT_REVOKED'});
});

test('revocation during a signed administrator provider suppresses its pending result',{timeout:10000},async t=>{
 const entered=deferred(),release=deferred();
 const {runtime,observed}=await fixture(t,{execute:async()=>{entered.resolve();await release.promise;return {fixtureOnly:true};}});
 const outcome=runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}).then(result=>({result}),error=>({error}));
 try{
  await Promise.race([entered.promise,outcome.then(value=>{throw value.error??Error('Provider completed without entering');})]);
  runtime.registry.revoke(clientId);release.resolve();
  assert.equal((await outcome).error?.code,'CLIENT_REVOKED');assert.equal(observed.length,1);
 }finally{release.resolve();await outcome;}
});

test('signed-admin closure retains Full, host-shell, Stop and privacy checks',async t=>{
 const {runtime,config,observed}=await fixture(t);
 config.mode='developer';
 await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}),{code:'FULL_MODE_REQUIRED'});
 config.mode='full';config.enableHostShell=false;
 await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}),{code:'CAPABILITY_DISABLED'});
 config.enableHostShell=true;
 await fs.writeFile(config.killSwitchFile,'owned stop');
 await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}),{code:'KILL_SWITCH_ACTIVE'});
 await fs.rm(config.killSwitchFile);
 const privacy=path.join(config.stateDir,'PRIVATE_HUMAN');await fs.writeFile(privacy,'owned privacy');
 await assert.rejects(runtime.call('system.admin.exec',command,{clientId,adminJob:jobFor()}),{code:'PRIVATE_HUMAN_ACTIVE'});
 assert.equal(observed.length,0);
});
