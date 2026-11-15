import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {effectiveAuthorizationConfig} from '../src/authorization/effective-config.mjs';
import {classifyDirectProcess} from '../src/authorization/direct-process-classification.mjs';

const baseConfig={mode:'developer',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent',allowedExecutables:new Set(['git'])};
const owner={verifiedOwnerTrust:async()=>true};
const revoked={verifiedOwnerTrust:async()=>false};

test('private executable grant is derived from verified local Full and reset on every other configuration path',async()=>{
  const active=await effectiveAuthorizationConfig(baseConfig,owner);
  assert.equal(active.mode,'full');
  assert.equal(active.allowUnlistedExecutables,true);
  assert.equal(baseConfig.allowUnlistedExecutables,undefined,'effective config must not mutate the stored configuration');
  assert.deepEqual([...baseConfig.allowedExecutables],['git']);
  const inactive={...baseConfig,authorizationPolicyEnforced:false};
  const unchanged=await effectiveAuthorizationConfig(inactive,owner);
  assert.equal(unchanged,inactive,'inactive policy without a grant remains a no-op');
  assert.notEqual(unchanged.allowUnlistedExecutables,true);
  const staleInactive={...inactive,allowUnlistedExecutables:true};
  const cleared=await effectiveAuthorizationConfig(staleInactive,owner);
  assert.notEqual(cleared,staleInactive,'a stale grant must be cleared even when enforcement is inactive');
  assert.equal(cleared.allowUnlistedExecutables,false);
  assert.equal(staleInactive.allowUnlistedExecutables,true,'clearing must not mutate stored input');
  for(const changes of [
    {mode:'observe'},
    {policyProfile:'developer'},
    {policyProfile:'commercial_guarded'},
    {authorizationPolicyEnforced:false},
    {controlBasis:'restricted'},
    {controlBasis:undefined}
  ]){
    const result=await effectiveAuthorizationConfig({...active,...changes,allowUnlistedExecutables:true},owner);
    assert.equal(result.allowUnlistedExecutables,false,JSON.stringify(changes));
  }
  for(const authority of [revoked,null,{verifiedOwnerTrust:async()=>'true'}]){
    const result=await effectiveAuthorizationConfig({...active,allowUnlistedExecutables:true},authority);
    assert.equal(result.allowUnlistedExecutables,false,'revocation or an unverified authority must clear stale derived state');
  }
  const disabled=await effectiveAuthorizationConfig({...baseConfig,enableProcessExecution:false},owner);
  assert.equal(disabled.enableProcessExecution,false,'Full delegation does not enable an explicitly disabled capability');
});

test('Windows installer Full selection delegates ordinary executables while revocation clears the grant',async()=>{
  const installed={...baseConfig,controlBasis:'owner_selected_windows_install',platform:'win32'};
  const active=await effectiveAuthorizationConfig(installed,owner);
  assert.equal(active.mode,'full');
  assert.equal(active.allowUnlistedExecutables,true);
  assert.equal(active.allowCatastrophic,false);
  const inactive=await effectiveAuthorizationConfig(installed,revoked);
  assert.equal(inactive.allowUnlistedExecutables,false);
  assert.notEqual(inactive.mode,'full');
});

test('direct process classifier recognizes hazardous primitives without executing any fixture',()=>{
  const posix={platform:'darwin',cwd:'/tmp/fixture',homeDir:'/Users/fixture'};
  for(const [exe,args,expected]of [
    ['sudo',['anything'],'privileged'],
    ['/usr/bin/sudo',['anything'],'privileged'],
    ['C:\\Windows\\System32\\runas.exe',['anything'],'privileged'],
    ['reboot',[],'catastrophic'],
    ['C:\\Windows\\System32\\shutdown.exe',['/r','/t','0'],'catastrophic'],
    ['mkfs.ext4',['/dev/fixture'],'catastrophic'],
    ['diskutil',['eraseDisk','APFS','fixture','disk99'],'catastrophic'],
    ['diskutil',['apfs','deleteVolume','fixture'],'catastrophic'],
    ['dd',['if=/dev/zero','of=/dev/fixture'],'catastrophic'],
    ['launchctl',['bootout','system/com.example.fixture'],'catastrophic'],
    ['rm',['-rf','/'],'catastrophic'],
    ['rm',['-rf','/Users/fixture'],'catastrophic'],
    ['rm',['-rf','--','/'],'catastrophic']
  ])assert.equal(classifyDirectProcess(exe,args,posix).level,expected,JSON.stringify([exe,args]));
  assert.equal(classifyDirectProcess('remove-item',['C:\\'],{platform:'win32',cwd:'C:\\fixture',homeDir:'C:\\Users\\fixture'}).level,'catastrophic');
});

test('direct process classifier keeps arbitrary operands as data and permits benign primitive operations',()=>{
  const options={platform:'darwin',cwd:'/tmp/fixture',homeDir:'/Users/fixture'};
  for(const [exe,args]of [
    ['fd',['reboot','sudo','mkfs']],
    ['rg',['shutdown','agent/src']],
    ['docker',['inspect','reboot']],
    ['az',['vm','show','--name','reboot']],
    ['psql',['-c',"SELECT 'sudo reboot mkfs' AS sample"]],
    ['pnpm',['test','--test-name-pattern','sudo reboot']],
    ['diskutil',['list','reboot']],
    ['launchctl',['print','system']],
    ['dd',['--help']],
    ['rm',['-f','fixture.txt']],
    ['rm',['-f','~']]
  ])assert.equal(classifyDirectProcess(exe,args,options).level,'normal',JSON.stringify([exe,args]));
});

test('direct process classifier recognizes Windows disk primitives across executable names and paths',()=>{
  const windows={platform:'win32',cwd:'C:\\fixture',homeDir:'C:\\Users\\fixture'};
  for(const [exe,args]of [
    ['format',['E:']],
    ['format.com',['E:','/Q']],
    ['C:\\Windows\\System32\\FORMAT.COM',['E:','/FS:NTFS']],
    ['C:/Windows/System32/format.com',['E:']],
    ['diskpart',['/s','fixture.txt']],
    ['diskpart.exe',['/S','fixture.txt']],
    ['C:\\Windows\\System32\\DISKPART.EXE',[]]
  ])assert.equal(classifyDirectProcess(exe,args,windows).level,'catastrophic',JSON.stringify([exe,args]));
  for(const exe of ['format','diskpart']){
    assert.equal(classifyDirectProcess(exe,['fixture'],{platform:'linux',cwd:'/tmp/fixture',homeDir:'/home/fixture'}).level,'normal','Windows names do not impose Windows semantics on another host');
    assert.equal(classifyDirectProcess('fd',[exe,'E:'],windows).level,'normal','another program can inspect a disk command name as data');
  }
});

test('direct process classifier permits only exact documented Windows help forms',()=>{
  const windows={platform:'win32',cwd:'C:\\fixture',homeDir:'C:\\Users\\fixture'};
  for(const exe of ['shutdown','C:\\Windows\\System32\\SHUTDOWN.EXE','format','C:\\Windows\\System32\\FORMAT.COM','runas','C:\\Windows\\System32\\RUNAS.EXE']){
    assert.equal(classifyDirectProcess(exe,['/?'],windows).level,'normal',exe);
  }
  for(const [exe,args,expected]of [
    ['shutdown.exe',['/?','/r'],'catastrophic'],
    ['shutdown.exe',['/r','/?'],'catastrophic'],
    ['shutdown.exe',['/h'],'catastrophic'],
    ['shutdown.exe',['-h'],'catastrophic'],
    ['shutdown.exe',['--help'],'catastrophic'],
    ['format.com',['/?','E:'],'catastrophic'],
    ['format.com',['-h'],'catastrophic'],
    ['diskpart.exe',['/?','/s','fixture.txt'],'catastrophic'],
    ['runas.exe',['/?','fixture'],'privileged'],
    ['runas.exe',['-h'],'privileged'],
    ['sudo.exe',['/?'],'privileged'],
    ['reboot.exe',['/?'],'catastrophic']
  ])assert.equal(classifyDirectProcess(exe,args,windows).level,expected,JSON.stringify([exe,args]));
  for(const [exe,expected]of [['shutdown','catastrophic'],['runas','privileged']]){
    assert.equal(classifyDirectProcess(exe,['/?'],{platform:'linux',cwd:'/tmp/fixture',homeDir:'/home/fixture'}).level,expected,'Windows help semantics are host-specific');
  }
});

async function runtimeFixture(t,overrides={},authority=owner){
  // Import only for integration cases, so the pure derivation/classifier tests
  // can also run in a source-review environment without the whole runtime.
  const [{AgentRuntime},{tempConfig}]=await Promise.all([import('../src/runtime.mjs'),import('./helpers.mjs')]);
  const config=await tempConfig({...baseConfig,enableProcessExecution:true,...overrides});
  const runtime=await new AgentRuntime(config,{ownerAuthority:authority}).init();
  const calls=[];
  runtime.registry.get('process.exec').handler=async args=>{
    calls.push({executable:args.executable,args:args.args});
    return {exitCode:0,timedOut:false,outputComplete:true,output:'stubbed process dispatch only'};
  };
  t.after(async()=>{await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
  return {runtime,config,calls};
}

test('verified local Full dispatches ordinary unlisted tools and revocation prevents another effect',async(t)=>{
  let active=true;
  const {runtime,config,calls}=await runtimeFixture(t,{}, {verifiedOwnerTrust:async()=>active});
  const activeStatus=await runtime.call('policy.status',{});
  assert.equal(activeStatus.allowUnlistedExecutables,true);
  assert.ok(activeStatus.allowedExecutables.includes('supabase'),'status reports the effective executable list');
  for(const executable of ['psql','docker','az','pnpm','bun']){
    await runtime.call('process.exec',{executable,args:['--version'],cwd:config.__root,operationId:'full-executable-'+executable});
  }
  await runtime.call('process.exec',{executable:'fd',args:['reboot'],cwd:config.__root,operationId:'full-executable-data-operands'});
  assert.equal(calls.length,6);
  assert.notEqual(runtime.config.allowUnlistedExecutables,true,'the stored config does not acquire a persistent grant');
  active=false;
  const revokedStatus=await runtime.call('policy.status',{});
  assert.equal(revokedStatus.allowUnlistedExecutables,false,'status immediately reflects revocation of the derived grant');
  await assert.rejects(runtime.call('process.exec',{executable:'psql',args:['--version'],cwd:config.__root,operationId:'full-executable-revoked'}),{code:'EXECUTABLE_DENIED'});
  assert.equal(calls.length,6);
});

test('verified Windows installer Full dispatches an unlisted compiler and revocation denies it',async(t)=>{
  let selected=true;
  const {runtime,config,calls}=await runtimeFixture(t,{controlBasis:'owner_selected_windows_install',platform:'win32'},{verifiedOwnerTrust:async()=>selected});
  await runtime.call('process.exec',{executable:'csc.exe',args:['/help'],cwd:config.__root,operationId:'windows-owner-compiler'});
  assert.equal(calls.length,1);
  selected=false;
  await assert.rejects(runtime.call('process.exec',{executable:'csc.exe',args:['/help'],cwd:config.__root,operationId:'windows-owner-compiler-revoked'}),{code:'EXECUTABLE_DENIED'});
  assert.equal(calls.length,1);
});

test('restricted callers cannot grant unlisted execution using public arguments or environment variables',async(t)=>{
  const {runtime,config,calls}=await runtimeFixture(t,{controlBasis:'restricted',policyProfile:'developer'});
  const args={executable:'psql',args:['--version'],cwd:config.__root};
  await assert.rejects(runtime.call('process.exec',{...args,env:{ALLOW_UNLISTED_EXECUTABLES:'true'}}),{code:'EXECUTABLE_DENIED'});
  await assert.rejects(runtime.call('process.exec',{...args,allowUnlistedExecutables:true}));
  assert.equal(calls.length,0);
});

test('capability disable, standing restrictions and owner Stop win over executable delegation',async(t)=>{
  for(const [overrides,code,reason]of [
    [{enableProcessExecution:false},'CAPABILITY_DISABLED',null],
    [{standingPermissions:{'process.exec':'block'}},'POLICY_BLOCKED','STANDING_BLOCK'],
    [{standingPermissions:{'process.exec':'ask'}},'AUTHORIZATION_REQUIRED','STANDING_ASK']
  ]){
    const {runtime,config,calls}=await runtimeFixture(t,overrides);
    await assert.rejects(runtime.call('process.exec',{executable:'psql',args:['--version'],cwd:config.__root}),error=>error.code===code&&(!reason||error.details?.reasonCode===reason));
    assert.equal(calls.length,0);
  }
  const stopped=await runtimeFixture(t);
  await fs.writeFile(stopped.config.killSwitchFile,JSON.stringify({version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',confirmedOnDevice:true,createdAt:new Date().toISOString()}),{mode:0o600});
  await assert.rejects(stopped.runtime.call('process.exec',{executable:'psql',args:['--version'],cwd:stopped.config.__root}),{code:'KILL_SWITCH_ACTIVE'});
  assert.equal(stopped.calls.length,0);
  const privateFixture=await runtimeFixture(t);
  await fs.writeFile(path.join(privateFixture.config.stateDir,'PRIVATE_HUMAN'),'fixture',{mode:0o600});
  await assert.rejects(privateFixture.runtime.call('process.exec',{executable:'psql',args:['--version'],cwd:privateFixture.config.__root}),{code:'PRIVATE_HUMAN_ACTIVE'});
  assert.equal(privateFixture.calls.length,0);
});

test('dangerous direct primitives and generic shell routes are denied before the stubbed handler',async(t)=>{
  const {runtime,config,calls}=await runtimeFixture(t);
  for(const [executable,args,code]of [
    ['sudo',['anything'],'PRIVILEGED_DISABLED'],
    ['reboot',[],'CATASTROPHIC_DISABLED'],
    ['diskutil',['eraseDisk','APFS','fixture','disk99'],'CATASTROPHIC_DISABLED'],
    ['dd',['if=/dev/zero','of=/dev/fixture'],'CATASTROPHIC_DISABLED'],
    ['launchctl',['bootout','system/com.example.fixture'],'CATASTROPHIC_DISABLED'],
    ['rm',['-rf',path.parse(config.__root).root],'CATASTROPHIC_DISABLED'],
    ['bash',['-lc','fixture text'],'EXECUTABLE_DENIED'],
    ...(process.platform==='win32'?[
      ['format.com',['E:'],'CATASTROPHIC_DISABLED'],
      ['C:\\Windows\\System32\\DISKPART.EXE',['/s','fixture.txt'],'CATASTROPHIC_DISABLED']
    ]:[])
  ]){
    await assert.rejects(runtime.call('process.exec',{executable,args,cwd:config.__root}),{code});
    assert.equal(calls.length,0,JSON.stringify([executable,args]));
  }
});
