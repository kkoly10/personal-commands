import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {makeWindowsRestartBirthProof,proveWindowsIdleRestart,validateWindowsRestartBirth} from '../src/companion/windows-idle-restart.mjs';
import {verifyWindowsColdSnapshot} from '../src/companion/windows-cold-boundary.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';

const root='C:\\owned\\installed',ownerSid='S-1-5-21-1-2-3-1001',sessionId=1;
const servicePath=path.win32.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const scope={version:1,ownerSid,sessionId,taskSha256:'a'.repeat(64),trampolineRoot:root,bootTimeTicks:'638000000000000000',schedulerPid:199,schedulerStartTicks:'638000000000000001'};
const custodyId='cba41aaa-393d-4090-a515-9cfa3d02b216',digest='d'.repeat(64);
const stateFields={deviceId:'a0beed81-15c4-410c-a051-0bc4fb61c816',accountId:'f'.repeat(64),channel:'owner-development',highestSequence:5,highestDigest:digest};
const stateBody={...stateFields,selected:{custodyId,digest,input:{root,envelope:{payload:'owned-fixture'}}},transition:null};
const seal=body=>({...body,checksum:sha256(canonical(body))});
const state=seal(stateBody),expected={code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'};

function nativeSnapshot(){
 const node=path.win32.join(root,'runtime','node.exe');
 const row=(pid,parentPid,executable,commandKind='other',entrypoint=null)=>({pid,parentPid,ownerSid,sessionId,creationTicks:String(638000000000000000n+BigInt(pid)),executable,commandKind,entrypoint});
 return {kind:'windows-kernel-process-snapshot-v1',schemaVersion:1,ownerSid,oldRoot:root,targetRoot:root,additionalCodeRoots:[],helperPid:105,processes:[
  row(101,scope.schedulerPid,servicePath,'target_launcher',path.win32.join(root,'native','windows','launch-device.ps1')),
  row(102,101,node,'target_monitor',path.win32.join(root,'scripts','start-device.mjs')),
  row(103,102,node),row(104,103,node),row(105,103,servicePath,'cold_helper',path.win32.join(root,'src','platform','windows-cold-boundary.ps1')),
 ]};
}

test('birth evidence accepts only exact native launcher, monitor, supervisor and runtime ancestry',()=>{
 const snapshot=nativeSnapshot();
 const proof=makeWindowsRestartBirthProof(snapshot,scope,root,104,103);
 assert.deepEqual(proof.retiredProcesses.map(row=>[row.pid,row.role]),[[102,'monitor'],[103,'host'],[104,'runtime']]);
 for(const change of [
  value=>value.processes[3].parentPid=102,
  value=>value.processes[3].creationTicks='638000000000000001',
  value=>value.processes[1].entrypoint='C:\\foreign\\start-device.mjs',
  value=>value.processes[0].parentPid=5555,
  value=>value.processes[2].sessionId=2,
  value=>value.processes[4].ownerSid='S-1-5-21-9-9-9-1001',
  value=>value.processes.push(value.processes[3]),
 ]){
  const amended=structuredClone(snapshot);change(amended);
  assert.throws(()=>makeWindowsRestartBirthProof(amended,scope,root,104,103),expected);
 }
});

function evidence(){return seal({version:1,custodyId,digest,root,...stateFields,scope,trampolineRelease:null,proof:makeWindowsRestartBirthProof(nativeSnapshot(),scope,root,104,103)});}
test('birth evidence cannot authorize a different signed release, custody, or watermark',()=>{
 const birth=evidence();assert.equal(validateWindowsRestartBirth(birth,state).highestSequence,5);
 assert.throws(()=>validateWindowsRestartBirth(birth,{...state,highestSequence:6}),expected);
 assert.throws(()=>validateWindowsRestartBirth(birth,{...state,transition:{phase:'prepared'}}),expected);
 assert.throws(()=>validateWindowsRestartBirth(birth,{...state,selected:{...state.selected,digest:'a'.repeat(64)}}),expected);
 assert.throws(()=>validateWindowsRestartBirth({...birth,scope:{...scope,schedulerPid:200}},state),expected);
});

async function fixture(t){
 const stateDir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-idle-restart-owned-'));
 t.after(()=>fs.rm(stateDir,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 const channel=path.join(stateDir,'release-channel.json'),proof=path.join(stateDir,'runtime-restart-evidence',custodyId+'.json');
 const custody=path.join(stateDir,'runtime-custody',custodyId+'.json'),dispatchStore=path.join(stateDir,'runtime-dispatch');
 // The production reader requires owner-private directories on POSIX hosts.
 // Keep the Windows fixture portable without weakening that runtime guard.
 await Promise.all([fs.mkdir(path.dirname(custody),{mode:0o700}),fs.mkdir(path.dirname(proof),{mode:0o700}),fs.mkdir(dispatchStore,{mode:0o700})]);
 await Promise.all([fs.writeFile(channel,JSON.stringify(state)+'\n',{mode:0o600}),fs.writeFile(proof,JSON.stringify(evidence())+'\n',{mode:0o600})]);
 let holds=0,proofs=0,samples=0;
 const input={config:{platform:'win32'},stateDir,state,context:{},assertHeld:()=>{holds++;}};
 const observer={eligible:()=>true,readScope:async()=>scope,verifyBoundary:async args=>{
  proofs++;assert.equal(args.oldRoot,root);assert.equal(args.targetRoot,root);assert.equal(args.startup,true);assert.deepEqual(args.proof,evidence().proof);
  return {ownerSid,sessionId};
 },inspectHistory:async(...args)=>{assert.equal(args.length,2,'must not enable the operator frozen-history option');samples++;return {frozenIdempotency:[],dispatch:[]};}};
 return {input,observer,channel,custody,proof,dispatchStore,counts:()=>({holds,proofs,samples})};
}

test('automatic proof independently samples native absence and strict history twice without writing state',async t=>{
 const f=await fixture(t),channel=await fs.readFile(f.channel),birth=await fs.readFile(f.proof);
 const job='c'.repeat(64)+'.json',dispatchFile=path.join(f.dispatchStore,job),receipt=JSON.stringify({state:'completed',resultSha256:'d'.repeat(64)});
 await fs.writeFile(dispatchFile,receipt,{mode:0o600});
 const inspect=f.observer.inspectHistory;
 f.observer.inspectHistory=async(...args)=>({...await inspect(...args),dispatch:[{name:job,sha256:sha256(receipt)}]});
 assert.equal(await proveWindowsIdleRestart(f.input,f.observer),true);
 assert.deepEqual(f.counts(),{holds:4,proofs:2,samples:2});
 assert.deepEqual(await fs.readFile(f.channel),channel);assert.deepEqual(await fs.readFile(f.proof),birth);
 assert.equal(await fs.readFile(dispatchFile,'utf8'),receipt);
 await assert.rejects(fs.lstat(f.custody),{code:'ENOENT'});
});

test('automatic proof refuses nonprivate fixture directories on POSIX hosts',{skip:process.platform==='win32'},async t=>{
 const f=await fixture(t),job='9'.repeat(64)+'.json',receipt=JSON.stringify({state:'completed',resultSha256:'8'.repeat(64)});
 await fs.writeFile(path.join(f.dispatchStore,job),receipt,{mode:0o600});
 f.observer.inspectHistory=async()=>({frozenIdempotency:[],dispatch:[{name:job,sha256:sha256(receipt)}]});
 assert.equal(await proveWindowsIdleRestart(f.input,f.observer),true);
 for(const directory of [f.input.stateDir,path.dirname(f.proof),path.dirname(f.custody),f.dispatchStore]){
  await fs.chmod(directory,0o755);
  try{await assert.rejects(proveWindowsIdleRestart(f.input,f.observer),expected);}
  finally{await fs.chmod(directory,0o700);}
  assert.equal(await proveWindowsIdleRestart(f.input,f.observer),true);
 }
});

test('ambiguous boot observations, unknown work, opaque native process, and late receipt fail closed',async t=>{
 const f=await fixture(t);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,readScope:async()=>({...scope,bootTimeTicks:'638000000000000010'})}),expected);
 assert.equal(f.counts().proofs,0);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,readScope:async()=>({...scope,schedulerPid:200})}),expected);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,readScope:async()=>({...scope,sessionId:2})}),expected);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,inspectHistory:async()=>({frozenIdempotency:['unknown result'],dispatch:[]})}),expected);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,verifyBoundary:async()=>{throw Error('opaque process');}}),/opaque process/);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,inspectHistory:async()=>{
  await fs.writeFile(f.custody,'malformed',{mode:0o600});return {frozenIdempotency:[],dispatch:[]};
 }}),expected);
});

test('channel, history, and dispatch result bytes are rechecked between samples',async t=>{
 const f=await fixture(t),job='b'.repeat(64)+'.json';
 const unsettled=JSON.stringify({state:'awaiting_delivery',resultSha256:'c'.repeat(64)});
 await fs.writeFile(path.join(f.dispatchStore,job),unsettled,{mode:0o600});
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,inspectHistory:async()=>({frozenIdempotency:[],dispatch:[{name:job,sha256:sha256(unsettled)}]})}),expected);
 let samples=0;
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,inspectHistory:async()=>({frozenIdempotency:[],dispatch:[],completedRows:++samples})}),expected);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...f.observer,inspectHistory:async()=>{
  await fs.appendFile(f.channel,' ');return {frozenIdempotency:[],dispatch:[]};
 }}),expected);
});

test('stable selected B reuses only its exact separately verified scheduled A trampoline',async t=>{
 const f=await fixture(t),trampolineRoot='C:\\owned\\initial',observed={...scope,trampolineRoot};
 const snapshot=nativeSnapshot();snapshot.additionalCodeRoots=[trampolineRoot];snapshot.startupTrampolineRoot=trampolineRoot;
 snapshot.processes[0].entrypoint=path.win32.join(trampolineRoot,'native','windows','launch-device.ps1');
 snapshot.processes[1].entrypoint=path.win32.join(trampolineRoot,'scripts','start-device.mjs');
 snapshot.processes[1].executable=path.win32.join(trampolineRoot,'runtime','node.exe');
 const proof=makeWindowsRestartBirthProof(snapshot,observed,root,104,103);
 assert.equal(proof.retiredProcesses[0].role,'trampoline_monitor');
 const runtimeState=path.win32.join(root,'state'),connectionState=path.win32.join(runtimeState,'connection');
 const current={...snapshot,helperPid:205,connectionStateDir:connectionState,visibleTerminalRoot:path.win32.join(runtimeState,'visible-terminal'),meshSocketBlockers:0,
  processes:snapshot.processes.filter(row=>row.pid!==104).map(row=>({...row,pid:row.pid+100,parentPid:row.parentPid===scope.schedulerPid?scope.schedulerPid:row.parentPid+100,
   oldCodeReference:true,targetCodeReference:true,profileReference:false,terminalReference:false}))};
 const snapshotInput={config:{stateDir:runtimeState,deviceConnectionStateDir:connectionState},oldRoot:root,targetRoot:root,proof,startup:true,selfPid:203};
 assert.throws(()=>verifyWindowsColdSnapshot(current,snapshotInput),{code:'WINDOWS_COLD_IDENTITY_MISMATCH'});
 assert.equal(verifyWindowsColdSnapshot(current,{...snapshotInput,verifiedTrampolineRoot:trampolineRoot}).oldOwnedProcesses,0);
 const extra={...current,processes:[...current.processes,{...current.processes[1],pid:9999}]};
 assert.throws(()=>verifyWindowsColdSnapshot(extra,{...snapshotInput,verifiedTrampolineRoot:trampolineRoot}),{code:'WINDOWS_COLD_OWNED_PROCESS_ALIVE'});
 const {checksum,...base}=evidence(),trampolineRelease={root:trampolineRoot,digest:'e'.repeat(64),treeDigest:'b'.repeat(64),sourceCommit:'a'.repeat(40)};
 await fs.writeFile(f.proof,JSON.stringify(seal({...base,scope:observed,proof,trampolineRelease})),{mode:0o600});
 const bridge={...f.observer,readScope:async()=>observed,verifyBoundary:async value=>{
  assert.equal(value.verifiedTrampolineRoot,trampolineRoot);assert.deepEqual(value.proof,proof);return {ownerSid,sessionId};
 }};
 const input={...f.input,trampoline:{input:{root:trampolineRoot},verify:async()=>({...trampolineRelease,runtimeRoot:trampolineRoot,releaseDigest:trampolineRelease.digest})}};
 assert.equal(await proveWindowsIdleRestart(input,bridge),true);
 await assert.rejects(proveWindowsIdleRestart({...input,trampoline:undefined},bridge),expected);
 await assert.rejects(proveWindowsIdleRestart({...input,trampoline:{...input.trampoline,input:{root:'C:\\foreign'}}},bridge),expected);
 const mismatched={...input,trampoline:{...input.trampoline,verify:async()=>({...trampolineRelease,sourceCommit:'f'.repeat(40),runtimeRoot:trampolineRoot,releaseDigest:trampolineRelease.digest})}};
 await assert.rejects(proveWindowsIdleRestart(mismatched,bridge),expected);
});

test('a later observed boot with unchanged owner and task admits settled history without fabricating retirement',async t=>{
 const f=await fixture(t),channel=await fs.readFile(f.channel),birth=await fs.readFile(f.proof);
 const later={...scope,sessionId:3,bootTimeTicks:'638000000100000000',schedulerPid:299,schedulerStartTicks:'638000000100000001'};
 const verifyBoundary=async args=>{
  assert.deepEqual(args.proof,evidence().proof);assert.deepEqual(args.restartScope,later);
  return {ownerSid,sessionId:later.sessionId};
 };
 const observer={...f.observer,readScope:async()=>later,verifyBoundary};
 assert.equal(await proveWindowsIdleRestart(f.input,observer),true);
 assert.deepEqual(await fs.readFile(f.channel),channel);assert.deepEqual(await fs.readFile(f.proof),birth);
 await assert.rejects(fs.lstat(f.custody),{code:'ENOENT'});
 for(const drift of [
  {...later,ownerSid:'S-1-5-21-9-9-9-1001'},
  {...later,taskSha256:'b'.repeat(64)},
  {...later,trampolineRoot:'C:\\foreign'},
  {...later,bootTimeTicks:'638000000000000010'},
  {...later,schedulerStartTicks:'638000000000000001'}
 ])await assert.rejects(proveWindowsIdleRestart(f.input,{...observer,readScope:async()=>drift}),expected);
 let reads=0;
 await assert.rejects(proveWindowsIdleRestart(f.input,{...observer,readScope:async()=>++reads===1?later:{...later,schedulerPid:300}}),expected);
 await assert.rejects(proveWindowsIdleRestart(f.input,{...observer,inspectHistory:async()=>({frozenIdempotency:['unknown'],dispatch:[]})}),expected);
});

test('new-boot process validation uses the current native session and verifies ancestry, not just boot timestamps',()=>{
 const before=nativeSnapshot(),proof=makeWindowsRestartBirthProof(before,scope,root,104,103);
 const later={...scope,sessionId:3,bootTimeTicks:'638000000100000000',schedulerPid:299,schedulerStartTicks:'638000000100000001'};
 const runtimeState=path.win32.join(root,'state'),connectionState=path.win32.join(runtimeState,'connection');
 const rows=before.processes.filter(row=>row.pid!==104).map(row=>({...row,pid:row.pid+100,parentPid:row.parentPid===scope.schedulerPid?later.schedulerPid:row.parentPid+100,sessionId:later.sessionId,creationTicks:String(BigInt(later.bootTimeTicks)+BigInt(row.pid)),oldCodeReference:true,targetCodeReference:true,profileReference:false,terminalReference:false}));
 const snapshot={...before,processes:rows,helperPid:205,connectionStateDir:connectionState,visibleTerminalRoot:path.win32.join(runtimeState,'visible-terminal'),meshSocketBlockers:0};
 const input={config:{stateDir:runtimeState,deviceConnectionStateDir:connectionState},oldRoot:root,targetRoot:root,proof,startup:true,selfPid:203,restartScope:later};
 assert.equal(verifyWindowsColdSnapshot(snapshot,input).sessionId,3);
 assert.throws(()=>verifyWindowsColdSnapshot(snapshot,{...input,restartScope:null}),{code:'WINDOWS_COLD_EXECUTABLE_MISMATCH'});
 for(const mutate of [
  x=>x.processes.find(r=>r.pid===201).parentPid=9999,
  x=>x.processes.find(r=>r.pid===201).creationTicks=scope.bootTimeTicks,
  x=>x.processes.find(r=>r.pid===205).sessionId=1,
  x=>x.processes.push({...x.processes[1],pid:104,creationTicks:before.processes[3].creationTicks}),
  x=>x.processes.push({...x.processes[1],pid:9999,profileReference:true})
 ]){const changed=structuredClone(snapshot);mutate(changed);assert.throws(()=>verifyWindowsColdSnapshot(changed,input));}
});
