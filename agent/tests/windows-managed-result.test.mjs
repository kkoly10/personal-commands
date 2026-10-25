import test from 'node:test';
import assert from 'node:assert/strict';
import {assertWindowsNativeResult} from '../src/platform/windows-managed-result.mjs';
import {managedNative} from '../src/platform/windows-extended.mjs';
import {launchCompanionInstaller} from '../src/platform/windows-installer-handoff.mjs';
import os from 'node:os';
import path from 'node:path';
const failure=code=>({status:'exited',exitCode:125,sessionId:'owned-fixture-session',lines:[{kind:'stderr',text:'Personal Commands process host: PROCESS_CREATE_FAILED_'+code}]});
for(const number of [4551,1260,577])test('native policy code '+number+' is retained without retry or raw data',async()=>{
 let calls=0;await assert.rejects(managedNative('UtilityAgent',{action:'contract'},{processManager:{exec:async()=>{calls++;return failure(number);}}}),e=>e.code==='WINDOWS_NATIVE_POLICY_BLOCK'&&e.details.osError===number&&e.details.component==='UtilityAgent.exe'&&e.details.retryPerformed===false);assert.equal(calls,1);
});
test('missing, denied and unknown launch errors remain distinct',()=>{
 for(const [number,code] of [[2,'WINDOWS_NATIVE_COMPONENT_MISSING'],[3,'WINDOWS_NATIVE_COMPONENT_MISSING'],[5,'WINDOWS_NATIVE_LAUNCH_DENIED'],[87,'WINDOWS_NATIVE_LAUNCH_DENIED']])assert.throws(()=>assertWindowsNativeResult(failure(number),'UtilityAgent'),{code});
});
test('timeout is uncertain even when partial output resembles a native denial',()=>{assert.throws(()=>assertWindowsNativeResult({...failure(4551),timedOut:true},'UtilityAgent'),{code:'WINDOWS_OPERATION_OUTCOME_UNCERTAIN'});});
test('unrelated stdout, malformed markers and exit statuses cannot claim a typed native policy decision',()=>{
 const ordinary={...failure(4551),exitCode:1};const stdout={...failure(4551),lines:[{kind:'stdout',text:failure(4551).lines[0].text}]};const secret={...failure(4551),lines:[{kind:'stderr',text:'PRIVATE_SECRET '+failure(4551).lines[0].text}]};
 for(const value of [ordinary,stdout,secret])assert.throws(()=>assertWindowsNativeResult(value,'UtilityAgent'),e=>e.code==='WINDOWS_OPERATION_FAILED'&&!JSON.stringify(e).includes('PRIVATE_SECRET'));
});
test('valid structured native errors and successful responses retain their original semantics',async()=>{
 const run=value=>managedNative('UtilityAgent',{}, {processManager:{exec:async()=>({status:'exited',exitCode:value.error?1:0,lines:[{kind:'stdout',text:JSON.stringify(value)}]})}});
 await assert.rejects(run({error:{code:'ARCHIVE_UNSAFE'}}),{code:'ARCHIVE_UNSAFE'});assert.deepEqual(await run({protocolVersion:1}),{protocolVersion:1});
});
test('installer policy refusal is returned without a second dispatch',async()=>{
 const before=process.env.SystemRoot;process.env.SystemRoot??=os.tmpdir();let calls=0;
 try{await assert.rejects(launchCompanionInstaller({stateDir:os.tmpdir(),killSwitchFile:path.join(os.tmpdir(),'owned-stop')},{path:'C:\\owned\\PersonalCommands-Setup-123456789abc-x64.exe',operationId:'owned-installer-refusal'},{clientId:'owned-test',processManager:{exec:async()=>{calls++;return {status:'exited',exitCode:1,lines:[{text:JSON.stringify({error:{code:'WINDOWS_NATIVE_POLICY_BLOCK'}})}]};}}}),{code:'WINDOWS_NATIVE_POLICY_BLOCK'});assert.equal(calls,1);}finally{if(before===undefined)delete process.env.SystemRoot;else process.env.SystemRoot=before;}
});
