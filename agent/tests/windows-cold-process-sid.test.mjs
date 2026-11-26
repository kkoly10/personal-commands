import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {verifyWindowsColdSnapshot,validateWindowsCoordinatorProof} from '../src/companion/windows-cold-boundary.mjs';

const ownerSid='S-1-5-21-111-222-333-1001';
const serviceSids=['S-1-5-18','S-1-5-19','S-1-5-20'];
function fixture(){
 const oldRoot='C:\\Users\\Owner\\old',targetRoot='C:\\Users\\Owner\\new';
 const stateDir='C:\\Users\\Owner\\.pc\\runtime',connectionStateDir='C:\\Users\\Owner\\.pc';
 const system=path.join(process.env.SystemRoot??'C:\\Windows','System32');
 const powershell=path.join(system,'WindowsPowerShell','v1.0','powershell.exe');
 const proof={schemaVersion:2,kind:'windows-already-offline-coordinator-proof-v2',ownerSid,sessionId:1,
  repairId:'11111111-2222-4333-8444-555555555555',deviceId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  accountId:'a'.repeat(64),oldRoot,trampolineRoot:oldRoot,targetRoot,channelSha256:'b'.repeat(64),
  offerSha256:'c'.repeat(64),requestSha256:'d'.repeat(64),coordinatorSha256:'e'.repeat(64)};
 const row=(pid,parentPid,executable,owner=ownerSid)=>({pid,parentPid,ownerSid:owner,sessionId:1,
  creationTicks:'638997123456789012',executable,commandKind:'other',entrypoint:null,
  oldCodeReference:false,targetCodeReference:false,profileReference:false,terminalReference:false});
 const runtime=row(100,90,path.join(targetRoot,'runtime','node.exe'));runtime.targetCodeReference=true;
 const helper=row(101,100,powershell);helper.commandKind='cold_helper';
 helper.entrypoint=path.join(targetRoot,'src','platform','windows-cold-boundary.ps1');helper.targetCodeReference=true;
 const coordinator=row(90,80,powershell);
 // A successful native coordinator proof can include Scheduler's SYSTEM
 // parent in the observed ancestry. This row conveys no execution authority.
 const service=row(80,4,path.join(system,'svchost.exe'),'S-1-5-18');service.sessionId=0;
 const snapshot={schemaVersion:1,kind:'windows-kernel-process-snapshot-v1',ownerSid,helperPid:101,
  oldRoot,targetRoot,additionalCodeRoots:[],connectionStateDir,
  visibleTerminalRoot:path.join(stateDir,'visible-terminal'),meshSocketBlockers:0,
  processes:[runtime,helper,coordinator,service],
  coordinator:{repairId:proof.repairId,requestSha256:proof.requestSha256,
   coordinatorSha256:proof.coordinatorSha256,phase:'commit',sessionId:1}};
 return {snapshot,proof,runtime,helper,service,targetRoot,oldRoot,
  options:{config:{stateDir,deviceConnectionStateDir:connectionStateDir},oldRoot,targetRoot,proof,selfPid:100}};
}
const verify=f=>verifyWindowsColdSnapshot(f.snapshot,f.options);
const rejects=(f,code)=>assert.throws(()=>verify(f),error=>error.code===code);

test('cold snapshot retains a Scheduler SYSTEM ancestry row without granting it owner authority',()=>{
 const f=fixture();
 assert.equal(verify(f).kind,'observed-windows-cold-boundary');
});

test('cold snapshot accepts only the three exact additional service-account SIDs',()=>{
 for(const sid of serviceSids){const f=fixture();f.service.ownerSid=sid;assert.equal(verify(f).kind,'observed-windows-cold-boundary');}
 for(const sid of [null,18,['S-1-5-18'],{},'S-1-5','S-1-5-99','S-1-5-018','s-1-5-18','S-1-5-18suffix']){
  const f=fixture();f.service.ownerSid=sid;rejects(f,'WINDOWS_COLD_OBSERVATION_UNAVAILABLE');
 }
});

test('service accounts cannot substitute for the signed proof owner, runtime or helper',()=>{
 for(const sid of serviceSids){
  const owner=fixture();owner.proof.ownerSid=sid;
  assert.throws(()=>validateWindowsCoordinatorProof(owner.proof),error=>error.code==='WINDOWS_COLD_COORDINATOR_PROOF_REQUIRED');
  const runtime=fixture();runtime.runtime.ownerSid=sid;rejects(runtime,'WINDOWS_COLD_EXECUTABLE_MISMATCH');
  const helper=fixture();helper.helper.ownerSid=sid;rejects(helper,'WINDOWS_COLD_HELPER_MISMATCH');
 }
});

test('service-owned ancestry still blocks old or target code, browser profiles and visible terminals',()=>{
 for(const [field,code] of [
  ['oldCodeReference','WINDOWS_COLD_OWNED_PROCESS_ALIVE'],
  ['targetCodeReference','WINDOWS_COLD_OWNED_PROCESS_ALIVE'],
  ['profileReference','WINDOWS_COLD_PROFILE_PROCESS_ALIVE'],
  ['terminalReference','WINDOWS_COLD_TERMINAL_PROCESS_ALIVE']
 ]){const f=fixture();f.service[field]=true;rejects(f,code);}
 const executable=fixture();executable.service.executable=path.join(executable.oldRoot,'runtime','node.exe');
 rejects(executable,'WINDOWS_COLD_OWNED_PROCESS_ALIVE');
});

test('an accepted service SID does not relax the remaining process-row checks',()=>{
 const duplicate=fixture();duplicate.service.pid=duplicate.runtime.pid;rejects(duplicate,'WINDOWS_COLD_OBSERVATION_UNAVAILABLE');
 const unprojected=fixture();unprojected.service.commandLine='never accepted';rejects(unprojected,'WINDOWS_COLD_OBSERVATION_UNAVAILABLE');
 const malformed=fixture();malformed.service.oldCodeReference=0;rejects(malformed,'WINDOWS_COLD_OBSERVATION_UNAVAILABLE');
});
