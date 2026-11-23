import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawn} from 'node:child_process';
import {validateWindowsColdProof,validateWindowsCoordinatorProof,verifyWindowsColdSnapshot,observeWindowsColdProcesses} from '../src/companion/windows-cold-boundary.mjs';
const sid='S-1-5-21-1-2-3-1001',old='C:\\owned\\old',target='C:\\owned\\new',state='C:\\owned\\state\\runtime',ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const row=(pid,parentPid,executable,command,extra={})=>({pid,parentPid,executable,commandKind:command.includes('windows-cold-boundary.ps1')?'cold_helper':command.includes('launch-device.ps1')?'target_launcher':command.includes('start-device.mjs')?'target_monitor':'other',entrypoint:command.includes('windows-cold-boundary.ps1')?path.join(target,'src','platform','windows-cold-boundary.ps1'):command.includes('launch-device.ps1')?path.join(target,'native','windows','launch-device.ps1'):command.includes('start-device.mjs')?path.join(target,'scripts','start-device.mjs'):null,oldCodeReference:command.includes(old),targetCodeReference:command.includes(target),profileReference:command.includes(path.join(state,'managed-browser')),terminalReference:command.includes(path.join(state,'visible-terminal')),ownerSid:sid,sessionId:1,creationTicks:'638900000000000000',...extra});
function fixture(startup=false){const proof={schemaVersion:1,kind:'windows-cold-process-proof-v1',ownerSid:sid,sessionId:1,retiredProcesses:[{pid:999991,creationTicks:'638900000000000000',ownerSid:sid,executable:path.join(old,'runtime','node.exe'),role:'monitor'},{pid:999992,creationTicks:'638900000000000001',ownerSid:sid,executable:path.join(old,'runtime','node.exe'),role:'runtime'}]},node=path.join(target,'runtime','node.exe'),processes=[row(100,startup?99:10,node,'"'+node+'" "'+path.join(target,'src','companion','supervisor-entry.mjs')+'"'),row(101,100,ps,'"'+ps+'" -NoProfile -NonInteractive -File "'+path.join(target,'src','platform','windows-cold-boundary.ps1')+'"')];if(startup){processes.push(row(99,98,node,'"'+node+'" "'+path.join(target,'scripts','start-device.mjs')+'"'));const tail='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+path.join(target,'native','windows','launch-device.ps1')+'" -NodePath "'+node+'" -WorkerPath "'+path.join(target,'scripts','start-device.mjs')+'" -StateDir "'+path.dirname(state)+'"';processes.push(row(98,1,ps,'"'+ps+'" '+tail));}return {snapshot:{schemaVersion:1,kind:'windows-kernel-process-snapshot-v1',ownerSid:sid,helperPid:101,meshSocketBlockers:0,oldRoot:old,targetRoot:target,connectionStateDir:path.dirname(state),visibleTerminalRoot:path.join(state,'visible-terminal'),processes},args:{config:{stateDir:state,deviceConnectionStateDir:path.dirname(state)},oldRoot:old,targetRoot:target,proof,startup,selfPid:100}};}
test('strict Windows snapshot verifies SID, executable, generation and exact real service startup chain',()=>{for(const startup of [false,true]){const f=fixture(startup);assert.equal(verifyWindowsColdSnapshot(f.snapshot,f.args).kind,'observed-windows-cold-boundary');}});
test('wrong SID, session, old live generation, proof code, actor path or browser profile is never waived',()=>{for(const mutate of [f=>f.snapshot.ownerSid='S-1-5-21-9-8-7-1001',f=>f.snapshot.meshSocketBlockers=1,f=>f.snapshot.processes[0].sessionId=2,f=>f.snapshot.processes.push(row(999991,1,path.join(old,'runtime','node.exe'),'old owned actor')),f=>f.args.proof.retiredProcesses[0].executable='C:\\foreign\\node.exe',f=>f.snapshot.processes.push(row(200,1,path.join(old,'bin','windows','MeshKvmHost.exe'),'retained Mesh actor')),f=>f.snapshot.processes.push(row(200,1,'C:\\Chrome\\chrome.exe','chrome --user-data-dir="'+path.join(state,'managed-browser','profile')+'"'))]){const f=fixture();mutate(f);assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args));}});
test('startup rejects Mac remote entry, changed launcher, mismatched state or foreign ancestor identity',()=>{for(const mutate of [f=>Object.assign(f.snapshot.processes.find(r=>r.pid===99),{commandKind:'other',entrypoint:path.join(target,'cli','personal-commands.mjs')}),f=>f.snapshot.processes.find(r=>r.pid===98).commandKind='other',f=>f.args.config.deviceConnectionStateDir='C:\\otherstate',f=>f.snapshot.processes.find(r=>r.pid===98).ownerSid='S-1-5-21-9-8-7-1001']){const f=fixture(true);mutate(f);assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args));}});
test('proof requires exact captured generations, no force/custody assertion or duplicate PID',()=>{const f=fixture();assert.throws(()=>validateWindowsColdProof({...f.args.proof,clean:true}));const g=structuredClone(f.args.proof);g.retiredProcesses[1].pid=g.retiredProcesses[0].pid;assert.throws(()=>validateWindowsColdProof(g));});

function coordinatorFixture(startup=false){
 const f=fixture(startup);
 const proof={schemaVersion:2,kind:'windows-already-offline-coordinator-proof-v2',ownerSid:sid,sessionId:1,
  repairId:'a11a1111-a111-4111-8111-a11111111111',deviceId:'d11d1111-d111-4111-8111-d11111111111',accountId:'a'.repeat(64),
  oldRoot:old,trampolineRoot:old,targetRoot:target,channelSha256:'c'.repeat(64),offerSha256:'d'.repeat(64),requestSha256:'e'.repeat(64),coordinatorSha256:'f'.repeat(64)};
 f.args.proof=proof;
 f.snapshot.additionalCodeRoots=[];
 f.snapshot.coordinator={repairId:proof.repairId,requestSha256:proof.requestSha256,coordinatorSha256:proof.coordinatorSha256,phase:startup?'startup':'commit',sessionId:proof.sessionId};
 return f;
}
test('v2 needs protected coordinator evidence and a selected root matching the exact retired launcher root',()=>{
 for(const startup of [false,true]){
  const f=coordinatorFixture(startup),proof=f.args.proof;
  assert.equal(validateWindowsCoordinatorProof(proof,{repairId:proof.repairId,oldRoot:old,targetRoot:target}),proof);
  assert.throws(()=>validateWindowsColdProof(proof),{code:'WINDOWS_COLD_PROOF_REQUIRED'});
  const boundary=verifyWindowsColdSnapshot(f.snapshot,f.args);
  assert.equal(boundary.coordinatorMode,'already-offline');
  assert.deepEqual(boundary.retiredProcesses,[]);
  assert.equal(boundary.cleanRuntimeCustodyClaimed,false);
 }
 for(const mutate of [
  f=>delete f.snapshot.coordinator,
  f=>f.snapshot.coordinator.phase='startup',
  f=>f.snapshot.coordinator.requestSha256='0'.repeat(64),
  f=>f.snapshot.additionalCodeRoots=['C:\\foreign'],
  f=>f.snapshot.processes.push(row(222,1,path.join(old,'runtime','node.exe'),'old monitor again')),
  f=>f.args.proof.trampolineRoot='C:\\owned\\other-launcher',
  f=>f.snapshot.processes.push(row(222,1,'C:\\Chrome\\chrome.exe','chrome --user-data-dir="'+path.join(state,'managed-browser','profile')+'"')),
  f=>f.snapshot.meshSocketBlockers=1,
  f=>f.args.proof.retiredProcesses=[],
  f=>f.args.proof.trampolineRoot='C:\\owned\\..\\outside',
 ]){
  const f=coordinatorFixture();mutate(f);assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args));
 }
 const f=coordinatorFixture(true);f.snapshot.processes.find(r=>r.pid===99).commandKind='other';
 assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args),{code:'WINDOWS_COLD_PARENT_NOT_VERIFIED'});
});

test('only exact v2 target startup can use a new interactive owner session after commit',()=>{
 const startup=coordinatorFixture(true),freshSession=3;
 startup.snapshot.coordinator.sessionId=freshSession;
 for(const actor of startup.snapshot.processes)actor.sessionId=freshSession;
 assert.equal(verifyWindowsColdSnapshot(startup.snapshot,startup.args).sessionId,freshSession);
 assert.equal(startup.args.proof.sessionId,1);
 for(const pid of [98,99,100,101]){
  const drift=structuredClone(startup);
  drift.snapshot.processes.find(r=>r.pid===pid).sessionId=7;
  assert.throws(()=>verifyWindowsColdSnapshot(drift.snapshot,drift.args));
 }
 for(const drift of [f=>f.snapshot.coordinator.sessionId=0,f=>f.snapshot.processes.find(r=>r.pid===98).ownerSid='S-1-5-21-9-8-7-1001']){
  const denied=structuredClone(startup);drift(denied);assert.throws(()=>verifyWindowsColdSnapshot(denied.snapshot,denied.args));
 }
 const commit=coordinatorFixture();
 commit.snapshot.coordinator.sessionId=freshSession;
 for(const actor of commit.snapshot.processes)actor.sessionId=freshSession;
 assert.throws(()=>verifyWindowsColdSnapshot(commit.snapshot,commit.args),{code:'WINDOWS_COLD_COORDINATOR_OBSERVATION_REQUIRED'});
 const original=fixture(true);
 for(const actor of original.snapshot.processes)actor.sessionId=freshSession;
 assert.throws(()=>verifyWindowsColdSnapshot(original.snapshot,original.args),{code:'WINDOWS_COLD_EXECUTABLE_MISMATCH'});
});

test('a separately installed retired trampoline expands cold observation without granting a live exemption',()=>{
 const f=fixture(),trampoline='C:\\owned\\bootstrap';
 Object.assign(f.args.proof.retiredProcesses[0],{role:'trampoline_monitor',executable:path.join(trampoline,'runtime','node.exe')});
 f.snapshot.additionalCodeRoots=[trampoline];
 assert.equal(verifyWindowsColdSnapshot(f.snapshot,f.args).kind,'observed-windows-cold-boundary');
 const incomplete=structuredClone(f.snapshot);delete incomplete.additionalCodeRoots;
 assert.throws(()=>verifyWindowsColdSnapshot(incomplete,f.args),{code:'WINDOWS_COLD_IDENTITY_MISMATCH'});
 f.snapshot.processes.push(row(200,1,path.join(trampoline,'runtime','node.exe'),'retired-root replacement'));
 assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args),{code:'WINDOWS_COLD_OWNED_PROCESS_ALIVE'});
 const bad=structuredClone(f.args.proof);bad.retiredProcesses[0].executable='C:\\owned\\ignored\\..\\bootstrap\\runtime\\node.exe';
 assert.throws(()=>validateWindowsColdProof(bad),{code:'WINDOWS_COLD_PROOF_REQUIRED'});
});

test('a retired trampoline runtime junction cannot redirect native code observation', {skip:process.platform!=='win32',timeout:20000},async t=>{
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-trampoline-alias-'));
 t.after(async()=>{assert.equal(path.dirname(await fs.realpath(root)),parent);assert(path.basename(root).startsWith('pc-trampoline-alias-'));await fs.rm(root,{recursive:true,force:true});});
 const targetRoot=path.join(root,'target'),trampoline=path.join(root,'trampoline'),physical=path.join(root,'physical-runtime');
 await fs.mkdir(path.join(targetRoot,'runtime'),{recursive:true});await fs.copyFile(process.execPath,path.join(targetRoot,'runtime','node.exe'));
 await fs.mkdir(trampoline);await fs.mkdir(physical);await fs.writeFile(path.join(physical,'node.exe'),'owned non-executable fixture');
 await fs.symlink(physical,path.join(trampoline,'runtime'),'junction');
 const proof=fixture().args.proof;Object.assign(proof.retiredProcesses[0],{role:'trampoline_monitor',executable:path.join(trampoline,'runtime','node.exe')});
 const input={config:{stateDir:path.join(root,'state','runtime')},oldRoot:old,targetRoot,proof};
 const moduleUrl=new URL('../src/companion/windows-cold-boundary.mjs',import.meta.url).href;
 const entry=path.join(root,'check.mjs');await fs.writeFile(entry,`import {verifyWindowsColdBoundary} from ${JSON.stringify(moduleUrl)};try{await verifyWindowsColdBoundary({...${JSON.stringify(input)},observe:async()=>{throw Object.assign(Error(),{code:'OBSERVATION_MUST_NOT_RUN'});}});}catch(error){console.log(JSON.stringify({code:error.code}));}`);
 const result=await new Promise((resolve,reject)=>{const child=spawn(path.join(targetRoot,'runtime','node.exe'),[entry],{windowsHide:true,stdio:['ignore','pipe','pipe']});let output='',diagnostic='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>diagnostic+=b);child.once('error',reject);child.once('exit',code=>{try{assert.equal(code,0,diagnostic);resolve(JSON.parse(output));}catch(error){reject(error);}});});
 assert.equal(result.code,'WINDOWS_COLD_PROOF_CODE_MISMATCH');
});
test('opaque owner captures are retired-only, never invented executable observations or live exemptions',()=>{const f=fixture(),opaque={pid:999993,creationTicks:'638900000000000002',ownerSid:sid,executable:null,role:'opaque_owner_actor'};f.args.proof.retiredProcesses.push(opaque);assert.equal(validateWindowsColdProof(f.args.proof),f.args.proof);assert.equal(verifyWindowsColdSnapshot(f.snapshot,f.args).kind,'observed-windows-cold-boundary');for(const change of [{pid:0},{pid:f.args.proof.retiredProcesses[0].pid},{ownerSid:'S-1-5-21-9-8-7-1001'},{creationTicks:'not-kernel-time'},{executable:ps},{unexpected:true}]){const proof=structuredClone(f.args.proof);Object.assign(proof.retiredProcesses[2],change);assert.throws(()=>validateWindowsColdProof(proof),{code:'WINDOWS_COLD_PROOF_REQUIRED'});}f.snapshot.processes.push(row(opaque.pid,1,'','opaque unavailable actor',{creationTicks:opaque.creationTicks}));assert.throws(()=>verifyWindowsColdSnapshot(f.snapshot,f.args),{code:'WINDOWS_COLD_OLD_GENERATION_ALIVE'});});

test('actual isolated Windows CIM/SID/creation negative proof retains global production Mesh port fence', {skip:process.platform!=='win32'||process.env.PC_TEST_WINDOWS_COLD_KERNEL!=='1',timeout:60000},async t=>{
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-win-kernel-')),oldRoot=path.join(root,'old'),targetRoot=path.join(root,'new'),runtime=path.join(root,'state','runtime');
 const owned=new Set();t.after(async()=>{for(const child of owned)if(child.exitCode===null)child.kill();await Promise.all([...owned].map(c=>c.exitCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));assert.equal(path.dirname(await fs.realpath(root)),parent);assert(path.basename(root).startsWith('pc-win-kernel-'));await fs.rm(root,{recursive:true,force:true});});
 for(const r of [oldRoot,targetRoot]){await fs.mkdir(path.join(r,'runtime'),{recursive:true});await fs.copyFile(process.execPath,path.join(r,'runtime','node.exe'));}await fs.mkdir(runtime,{recursive:true});
 const agentRoot=fileURLToPath(new URL('..',import.meta.url));for(const name of ['src/companion/windows-cold-boundary.mjs','src/platform/windows-cold-boundary.ps1','src/platform/windows-powershell-environment.mjs','src/updates/prototype-manifest.mjs']){await fs.mkdir(path.dirname(path.join(targetRoot,name)),{recursive:true});await fs.copyFile(path.join(agentRoot,name),path.join(targetRoot,name));}
 async function launchOld(){const child=spawn(path.join(oldRoot,'runtime','node.exe'),['-e','console.log("READY");setInterval(()=>{},1000)','COLD_PRIVATE_ARG_MUST_NOT_BE_PROJECTED'],{windowsHide:true,stdio:['ignore','pipe','ignore']});owned.add(child);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Owned fixture did not start')),5000);child.once('error',reject);child.stdout.once('data',()=>{clearTimeout(timer);resolve();});});return child;}
 const a=await launchOld(),b=await launchOld(),input={schemaVersion:1,callerPid:process.pid,oldRoot,targetRoot,connectionStateDir:path.dirname(runtime),managedRoot:path.join(runtime,'managed-browser'),legacyBrowserRoot:path.join(runtime,'browsers'),visibleTerminalRoot:path.join(runtime,'visible-terminal'),retiredPids:[a.pid,b.pid]},snapshot=await observeWindowsColdProcesses(input).catch(e=>{assert.fail(JSON.stringify({code:e.code,diagnostic:e.details??null}));}),captured=[a,b].map((c,i)=>{const r=snapshot.processes.find(r=>r.pid===c.pid);assert(r);assert.equal(Object.hasOwn(r,'commandLine'),false);return {pid:r.pid,creationTicks:r.creationTicks,ownerSid:r.ownerSid,executable:r.executable,role:i?'runtime':'monitor'};});
 assert.equal(JSON.stringify(snapshot).includes('COLD_PRIVATE_ARG_MUST_NOT_BE_PROJECTED'),false);const caller=snapshot.processes.find(r=>r.pid===process.pid),proof={schemaVersion:1,kind:'windows-cold-process-proof-v1',ownerSid:snapshot.ownerSid,sessionId:caller.sessionId,retiredProcesses:captured};
 await fs.writeFile(path.join(root,'input.json'),JSON.stringify({config:{stateDir:runtime},oldRoot,targetRoot,proof}));await fs.writeFile(path.join(targetRoot,'check.mjs'),"import fs from 'node:fs/promises';import {verifyWindowsColdBoundary} from './src/companion/windows-cold-boundary.mjs';try{const input=JSON.parse(await fs.readFile(process.argv[2],'utf8'));console.log(JSON.stringify(await verifyWindowsColdBoundary(input)));}catch(e){console.log(JSON.stringify({code:e.code,diagnostic:e.details??null}));process.exitCode=1;}");
 async function check(){return new Promise((resolve,reject)=>{const c=spawn(path.join(targetRoot,'runtime','node.exe'),[path.join(targetRoot,'check.mjs'),path.join(root,'input.json')],{windowsHide:true,stdio:['ignore','pipe','ignore']});owned.add(c);let out='';c.stdout.on('data',b=>out+=b);c.once('error',reject);c.once('exit',code=>{try{resolve({code,value:JSON.parse(out)});}catch(e){reject(e);}});});}
 const live=await check();assert.equal(live.code,1);assert.equal(live.value.code,'WINDOWS_COLD_OLD_GENERATION_ALIVE',JSON.stringify(live.value));
 for(const c of [a,b]){const exit=new Promise(r=>c.once('exit',r));c.kill();await exit;}const blocked=await check();assert.equal(blocked.code,1,JSON.stringify(blocked.value));assert.equal(blocked.value.code,'WINDOWS_COLD_GLOBAL_PORT_ACTIVE',JSON.stringify(blocked.value));
});

test('cold boundary refuses an owned visible terminal or native ProcessHost descendant manager',()=>{
 const terminal=fixture(),script=path.join(state,'visible-terminal','old-command.ps1');
 terminal.snapshot.processes.push(row(220,1,ps,'"'+ps+'" -File "'+script+'"'));
 assert.throws(()=>verifyWindowsColdSnapshot(terminal.snapshot,terminal.args),{code:'WINDOWS_COLD_TERMINAL_PROCESS_ALIVE'});
 const native=fixture();
 native.snapshot.processes.push(row(221,1,path.join(old,'bin','windows','ProcessHost.exe'),'old ProcessHost job'));
 assert.throws(()=>verifyWindowsColdSnapshot(native.snapshot,native.args),{code:'WINDOWS_COLD_OWNED_PROCESS_ALIVE'});
 const missing=fixture();delete missing.snapshot.visibleTerminalRoot;
 assert.throws(()=>verifyWindowsColdSnapshot(missing.snapshot,missing.args),{code:'WINDOWS_COLD_IDENTITY_MISMATCH'});
});
