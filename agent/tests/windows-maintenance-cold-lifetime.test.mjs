import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {observeProtectedMaintenance} from '../src/platform/windows-maintenance-observer.mjs';
import {WindowsAdmin} from '../src/platform/windows-admin.mjs';
import {jsonStable} from '../src/utils.mjs';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';
import {isShippingSource} from '../src/installation/shipping-source.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex'),id='a'.repeat(64),requestSha256='b'.repeat(64);
const input={platform:'win32',stateDir:path.resolve('owned-fixture'),requests:[{id,requestSha256}]};
test('only protected cold-boundary metadata allows truthful terminal/absent lifetime; caller dates or exemptions are rejected',async()=>{
 for(const [state,lifetimeBasis] of [['unknown','verified_cold_boundary'],['cancelled','verified_cold_boundary'],['failed','verified_cold_boundary'],['absent','verified_cold_boundary']]){
  const row={id,requestSha256,state,completed:false,executionEnded:true,lifetimeBasis};const result=await observeProtectedMaintenance(input,{invoke:async()=>({version:1,storageVerified:true,jobs:[row]})});assert.deepEqual(result.get(id),row);
 }
 for(const extra of[{boot:'2099-01-01'},{skipUnknown:true},{nativeBootAt:1}])await assert.rejects(observeProtectedMaintenance({...input,...extra},{invoke:()=>assert.fail('caller proof must not invoke native helper')}),{code:'MAINTENANCE_LIFETIME_UNAVAILABLE'});
 await assert.rejects(observeProtectedMaintenance(input,{invoke:async()=>{throw Object.assign(Error('private timeout diagnostic'),{code:'ETIMEDOUT',killed:true});}}),error=>error.code==='MAINTENANCE_LIFETIME_UNAVAILABLE'&&!JSON.stringify(error).includes('private timeout'));
 for(const change of[r=>r.lifetimeBasis='caller_said_idle',r=>r.completed=true,r=>r.state='running',r=>r.executionEnded=false,r=>r.boot='2099',r=>r.lifetimeBasis='prior_kernel_boot']){
  const row={id,requestSha256,state:'unknown',completed:false,executionEnded:true,lifetimeBasis:'verified_cold_boundary'};change(row);await assert.rejects(observeProtectedMaintenance(input,{invoke:async()=>({version:1,storageVerified:true,jobs:[row]})}),{code:'MAINTENANCE_LIFETIME_UNAVAILABLE'});
 }
});
test('real Windows PowerShell executes committed cold graph and protected broker paths with explicit synthetic trust seams',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-maintenance-priorboot-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fileURLToPath(new URL('./fixtures/windows-maintenance-cold-lifetime-fixture.ps1',import.meta.url)),'-LifetimeSource',fileURLToPath(new URL('../src/platform/windows-maintenance-lifetime.ps1',import.meta.url)),'-ReadinessSource',fileURLToPath(new URL('../src/platform/windows-maintenance-readiness.ps1',import.meta.url)),'-BrokerSource',fileURLToPath(new URL('../src/platform/windows-maintenance-broker.ps1',import.meta.url)),'-FixtureRoot',dir],{windowsHide:true,timeout:60000,maxBuffer:262144,encoding:'utf8',env:windowsPowerShellChildEnv(ps)});
 const result=JSON.parse(out.replace(/^\uFEFF/,''));assert.equal(result.failed,0,out);assert(result.passed>=48);assert.equal(result.actualOwnedFileHashes,true);assert.equal(result.deviceStateRead,false);assert.equal(result.outcomesRewritten,false);
});
test('ended-lifetime observation and replacement manager preserve original unknown result and refuse to replay the same operation',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-maintenance-priorboot-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const stateDir=path.join(dir,'state'),storage=path.join(dir,'protected'),operationId='retained_prior_boot_operation',principal='c'.repeat(64),command={operationId,executable:'C:\\Windows\\System32\\whoami.exe',expectedExecutableSha256:'d'.repeat(64),arguments:[],timeoutMs:1000},job={requestId:'ef625597-868a-4fd2-8a47-8215e37083c0',deviceId:'168acccf-016e-492c-8543-26b8b33c7049',principal,adminTicket:'payload.signature',adminArgsCanonical:jsonStable(command),fingerprint:'e'.repeat(64),dispatchDeadline:Date.now()+55000,deadline:Date.now()+60000},context={ownerClientId:'hub-'+principal,adminJob:job};let effects=0;
 const options={probe:async()=>({broker:{storageVerified:true,installRoot:storage}}),launch:()=>{effects++;throw Error('must never launch');}};
 let manager=new WindowsAdmin({platform:'win32',stateDir},options);t.after(()=>manager.close());const key=manager.key(operationId,context),queue=manager.root(key),protectedJob=path.join(storage,'runs',key);await fs.mkdir(queue,{recursive:true});await fs.mkdir(protectedJob,{recursive:true});
 const request={version:2,id:key,tool:'system.admin.exec',ownerHash:hash(context.ownerClientId),cloudRequestId:job.requestId,cloudFingerprint:job.fingerprint,adminArgsCanonical:job.adminArgsCanonical,executorBasis:'existing_enrolled_executor'},result={version:2,id:key,cloudRequestId:job.requestId,fingerprint:job.fingerprint,state:'unknown',reasonCode:'ORIGINAL_UNCERTAIN',elevatedObserved:true,updatedAt:'2026-10-29T00:00:00Z'};
 const requestBytes=Buffer.from(JSON.stringify(request)),resultBytes=Buffer.from(JSON.stringify(result));await fs.writeFile(path.join(queue,'request.json'),requestBytes);await fs.writeFile(path.join(protectedJob,'result.json'),resultBytes);
 const observed=await observeProtectedMaintenance({stateDir,platform:'win32',requests:[{id:key,requestSha256:hash(requestBytes)}]},{invoke:async()=>({version:1,storageVerified:true,jobs:[{id:key,requestSha256:hash(requestBytes),state:'unknown',completed:false,executionEnded:true,lifetimeBasis:'verified_cold_boundary'}]})});assert.equal(observed.get(key).completed,false);
 manager.close();manager=new WindowsAdmin({platform:'win32',stateDir},options);const replay=await manager.run(command,context);assert.equal(replay.state,'unknown');assert.equal(replay.idempotentReplay,true);assert.equal(effects,0);assert.equal(manager.active.size,0);assert.deepEqual(await fs.readFile(path.join(queue,'request.json')),requestBytes);assert.deepEqual(await fs.readFile(path.join(protectedJob,'result.json')),resultBytes);await assert.rejects(fs.stat(path.join(queue,'lease.json')),{code:'ENOENT'});
});
test('cold reader and protected broker use the same strict graph validator and preserve real driver ambiguity paths',async()=>{
 assert.equal(isShippingSource('src/platform/windows-maintenance-lifetime.ps1'),true);
 const updater=await fs.readFile(new URL('../scripts/update-windows-maintenance.ps1',import.meta.url),'utf8');assert(updater.includes(". (Join-Path $agentRoot 'src\\platform\\windows-maintenance-lifetime.ps1')"));assert.equal((updater.match(/Assert-MaintenanceExecutionLifetimesIdle \$state \$root \$sid/g)??[]).length,3);assert.equal((updater.match(/^Assert-NoUnfinishedJobs|^ Assert-NoUnfinishedJobs/gm)??[]).length,2);assert(!/\.state -notin @\('completed','failed','cancelled'\)/.test(updater));
 const broker=await fs.readFile(new URL('../src/platform/windows-maintenance-broker.ps1',import.meta.url),'utf8'),lifetime=await fs.readFile(new URL('../src/platform/windows-maintenance-lifetime.ps1',import.meta.url),'utf8');const core=text=>text.slice(text.indexOf('# BEGIN MAINTENANCE COLD GRAPH VALIDATOR'),text.indexOf('# END MAINTENANCE COLD GRAPH VALIDATOR'));assert.equal(core(broker),core(lifetime));assert(broker.includes('Test-UnresolvedDriverEffect'));assert(!lifetime.includes('Get-MaintenanceKernelBoot'));assert(!/prior_kernel_boot|expired_unclaimed/.test(lifetime));assert(broker.includes("$result.state -notin @('completed','failed','cancelled') -or $result.effectOutcome -eq 'unconfirmed'"));
});
