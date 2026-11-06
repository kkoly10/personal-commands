import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyLocalAppTarget} from '../src/authorization/local-app-target.mjs';
import {VerifiedTargetRegistry} from '../src/authorization/target-registry.mjs';
import {ProfilePolicyGate} from '../src/authorization/policy-gate.mjs';
import {PolicyError} from '../src/errors.mjs';
import {publicPolicyErrorDetails} from '../src/authorization/policy-error-details.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const args={app:'Fixture.exe',expectedPid:43210,action:'force_quit',force:true};
const meta={sideEffect:true,capability:'ui',risk:'full'};
const local={verifiedEnvironment:'local',targetVerified:true,verifiedExternalTarget:true,provider:'local_application'};
const probe=async(exe,argv,options)=>{assert.match(exe,/powershell\.exe$/);assert.equal(options.windowsHide,true);assert.match(argv.at(-1),/Get-Process -Id 43210 /);assert.ok(!argv.at(-1).includes('Fixture'));return {stdout:JSON.stringify({pid:43210,name:'Fixture',startTicks:'123'})};};
test('Windows verifies exact process identity using a bounded read-only probe',async()=>assert.deepEqual(await verifyLocalAppTarget(args,{platform:'win32',run:probe}),local));
test('wrong PID, wrong executable, missing lifetime and unreadable process fail closed',async()=>{
  for(const actual of [{pid:43211,name:'Fixture',startTicks:'123'},{pid:43210,name:'Other',startTicks:'123'},{pid:43210,name:'Fixture'}])await assert.rejects(verifyLocalAppTarget(args,{platform:'win32',run:async()=>({stdout:JSON.stringify(actual)})}),e=>e.code==='TARGET_REPLACED');
  await assert.rejects(verifyLocalAppTarget(args,{platform:'win32',run:async()=>{throw Error('denied');}}),e=>e.code==='APP_TARGET_UNVERIFIED');
});
test('malformed identities never invoke the OS',async()=>{
  let called=0;const run=async()=>{called++;};
  for(const expectedPid of [0,1,-1,'43210',2.5])await assert.rejects(verifyLocalAppTarget({...args,expectedPid},{platform:'win32',run}),e=>e.code==='APP_PID_REQUIRED');
  for(const app of ['',null,'Fixture\n.exe'])await assert.rejects(verifyLocalAppTarget({...args,app},{platform:'win32',run}),e=>e.code==='APP_NAME_INVALID');assert.equal(called,0);
});
test('Mac checks exact main application PID without Apple Events',async()=>{
  const result=await verifyLocalAppTarget({...args,app:'Fixture'},{platform:'darwin',run:async(exe,argv)=>{assert.equal(exe,'/bin/ps');assert.deepEqual(argv,['-p','43210','-o','pid=,ppid=,stat=,comm=']);return {stdout:'43210 1 S /tmp/Fixture.app/Contents/MacOS/Fixture\n'};}});assert.deepEqual(result,local);
});
test('Mac mismatched PID and protected apps retain native protections',async()=>{
  await assert.rejects(verifyLocalAppTarget({...args,app:'Fixture'},{platform:'darwin',run:async()=>({stdout:'43211 1 S /tmp/Fixture.app/Contents/MacOS/Fixture\n'})}),e=>e.code==='APP_TARGET_MISMATCH');
  await assert.rejects(verifyLocalAppTarget({...args,app:'Finder'},{platform:'darwin',run:async()=>({stdout:'43210 1 S /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder\n'})}),e=>e.code==='PROTECTED_APP_TARGET');
});
test('unsupported endpoint does not invent an app capability',async()=>assert.deepEqual(await verifyLocalAppTarget(args,{platform:'linux',run:async()=>{throw Error('not called');}}),{}));
test('owner identity, Stop, privacy, Restricted and standing restrictions still apply',async()=>{
  let verifications=0;const resolver=new VerifiedTargetRegistry([],{localAppVerifier:async()=>{verifications++;return local;}});const owner={verifiedOwnerTrust:async()=>true};
  const gate=(config={},authority=owner)=>new ProfilePolicyGate({mode:'full',policyProfile:'personal_trusted_owner',...config},{ownerAuthority:authority,targetResolver:resolver});
  for(const [flags,reasonCode] of [[{killSwitch:true},'KILL_SWITCH_ACTIVE'],[{privateHuman:true},'PRIVATE_HUMAN_ACTIVE']])assert.equal((await gate().decide({tool:'app.recover',meta,args,...flags})).result.reasonCode,reasonCode);
  assert.equal(verifications,0,'Stop and privacy must not launch an identity probe');
  assert.equal((await gate({},null).decide({tool:'app.recover',meta,args})).result.reasonCode,'OWNER_AUTHENTICATION_REQUIRED');
  assert.equal((await gate({mode:'developer',policyProfile:'developer'}).decide({tool:'app.recover',meta,args})).result.decision,'ASK');
  assert.equal((await gate({standingPermissions:{'app.recover':'block'}}).decide({tool:'app.recover',meta,args})).result.reasonCode,'STANDING_BLOCK');
  assert.equal((await gate({organizationHardDeny:true}).decide({tool:'app.recover',meta,args})).result.reasonCode,'ORGANIZATION_HARD_DENY');
});
test('claims cannot replace target verification and unrelated tools remain unchanged',async()=>{
  let calls=0;const resolver=new VerifiedTargetRegistry([],{localAppVerifier:async()=>{calls++;return {};}});const gate=new ProfilePolicyGate({mode:'full',policyProfile:'personal_trusted_owner'},{ownerAuthority:{verifiedOwnerTrust:async()=>true},targetResolver:resolver});
  const r=await gate.decide({tool:'app.recover',meta,args:{...args,environment:'local',targetVerified:true}});assert.equal(r.result.reasonCode,'DESTRUCTIVE_ENVIRONMENT_UNVERIFIED');assert.equal(calls,1);
  assert.deepEqual(await resolver.resolve({tool:'app.update',meta,args}),{});assert.equal(calls,1);
});
test('policy transport returns only safe bounded metadata',()=>{
  const details={reasonCode:'DESTRUCTIVE_ENVIRONMENT_UNVERIFIED',decision:'ASK',policyVersion:2,args:{secret:'NEVER_RETURN'}};const error=new PolicyError('denied','AUTHORIZATION_REQUIRED',details);
  assert.deepEqual(publicPolicyErrorDetails(error),{reasonCode:details.reasonCode,decision:'ASK',policyVersion:2});
  assert.deepEqual(publicPolicyErrorDetails({name:'PolicyError',code:error.code,details}),{});
  assert.deepEqual(publicPolicyErrorDetails(new PolicyError('bad',error.code,{...details,reasonCode:'private\nvalue'})),{});
});
test('actual Windows process identity probe works on this endpoint',{skip:process.platform!=='win32'},async()=>{
  const result=await verifyLocalAppTarget({app:'node.exe',expectedPid:process.pid});assert.equal(result.verifiedEnvironment,'local');
});
test('device relay preserves the policy reason without exposing private details',async(t)=>{
  const stateDir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-local-app-relay-'));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));let delivered;
  const worker=new DeviceWorker({config:{deviceId:'fixture'},stateDir,runtime:{call:async()=>{throw new PolicyError('denied','AUTHORIZATION_REQUIRED',{reasonCode:'STANDING_ASK',decision:'ASK',policyVersion:2,privatePayload:'NEVER_RETURN'});}},request:async(config,route,{body})=>{delivered=body.result;return {};}});
  await worker.execute({id:'fixture-job',principal:'a'.repeat(64),tool:'app.recover',args,deadline:Date.now()+30000});
  assert.equal(delivered.error.reasonCode,'STANDING_ASK');assert.equal(delivered.error.decision,'ASK');assert.equal(delivered.error.policyVersion,2);assert.ok(!JSON.stringify(delivered).includes('NEVER_RETURN'));
});
