import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {WindowsMaintenance} from '../src/platform/windows-maintenance.mjs';
import {tempConfig} from './helpers.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const owner={ownerClientId:'upgrade-fixture-owner',actorKind:'ai',assertActive:async()=>{},recheckAuthorization:async()=>{}};
const operation={operationId:'upgrade-diagnostics-owned-001',plan:'upgrade_diagnostics'};
const library=fileURLToPath(new URL('../src/platform/windows-upgrade-evidence.ps1',import.meta.url));

async function fixture(t,{old=false}={}){
 const config=await tempConfig({platform:'win32',mode:'full',enableHostShell:true});
 const storage=path.join(config.__root,'protected-fixture');await fs.mkdir(path.join(storage,'runs'),{recursive:true});
 const host=path.join(config.__root,'host.exe');await fs.writeFile(host,'synthetic fixture');
 const broker={ready:true,storageVerified:true,installRoot:storage,sourceSha256:digest(await fs.readFile(new URL('../src/platform/windows-maintenance.ps1',import.meta.url))),portableLibrarySha256:digest(await fs.readFile(new URL('../src/platform/windows-portable-os.ps1',import.meta.url))),processHostSha256:digest(await fs.readFile(host)),supportsUpgradeDiagnostics:!old,upgradeLibrarySha256:old?null:digest(await fs.readFile(library))};
 let launches=0;
 const manager=new WindowsMaintenance(config,{hostPath:host,probe:async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker}),launch:()=>{launches++;return {pid:null,stopLauncher:()=>{}};}});
 t.after(async()=>{manager.close();await fs.rm(config.__root,{recursive:true,force:true});});
 return {manager,broker,launches:()=>launches};
}

const evidence=()=>({version:1,captureTime:'2026-10-26T17:30:00.000Z',firmware:'uefi',secureBoot:{capability:'supported',state:'enabled',reasonCode:'OS_READBACK'},tpm:{state:'present',present:true,ready:true,version:'2.0',reasonCode:'OS_READBACK'},bitlocker:{state:'read',volumes:[{drive:'C:',protection:'on',conversion:'encrypted',encryptionPercentage:100}]},drivers:{state:'read',truncated:false,items:[{hardwareModel:'PCI\\VEN_8086&DEV_A3A1',class:'System',inf:'oem1.inf',provider:'Intel',version:'10.1.1',signed:true,signer:'Microsoft Windows Hardware Compatibility Publisher'}]},problemDevices:{state:'read',items:[]},logs:[{name:'panther_setuperr',state:'sampled',tailBytes:123,truncated:false,lines:['2026-10-26 Error 0xC1900101']},{name:'panther_setupact',state:'unavailable',tailBytes:0,truncated:false,lines:[]},{name:'rollback_setupact',state:'sampled',tailBytes:100,truncated:false,lines:['2026-10-26 Rollback 0x20017']},{name:'rollback_setupapi_dev',state:'unavailable',tailBytes:0,truncated:false,lines:[]},{name:'setupapi_dev',state:'unavailable',tailBytes:0,truncated:false,lines:[]}],receiptTruncated:false});

test('read-only diagnostics requires the enrolled broker update but no per-task elevation handoff',async t=>{
 const f=await fixture(t,{old:true});
 await assert.rejects(f.manager.run(operation,owner),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED'});
 assert.equal(f.launches(),0);
 assert.equal(await fs.stat(f.manager.root(f.manager.key(operation.operationId,owner))).catch(()=>null),null);
});

test('diagnostics dispatch is exact, replay stable, and preserves a protected snapshot scope',async t=>{
 const f=await fixture(t);await f.manager.run(operation,owner);
 const {id,request}=await f.manager.request(operation.operationId,owner);
 assert.equal(request.upgradeLibrarySha256,f.broker.upgradeLibrarySha256);
 assert.equal(request.executorBasis,'existing_enrolled_executor');
 assert.equal((await f.manager.run(operation,owner)).idempotentReplay,true);
 assert.equal(f.launches(),1);
 const output=await f.manager.receiptRoot(request,id);await fs.mkdir(output,{recursive:true});
 const step={index:0,command:'windows.upgrade_diagnostics',exitCode:0,restartRequired:false,evidence:evidence()};
 const receipt={version:1,id,fingerprint:request.fingerprint,plan:request.plan,state:'completed',elevatedObserved:true,steps:[step],requestedOutcomeVerified:true};
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify(receipt));
 const result=await f.manager.status(operation,owner);
 assert.equal(result.state,'completed');assert.equal(result.completionScope,'WINDOWS_UPGRADE_DIAGNOSTIC_SNAPSHOT');assert.equal(result.requestedOutcomeVerified,false);
 assert.equal(result.steps[0].evidence.tpm.version,'2.0');
});

test('unavailable privileged observations remain valid unknowns, not false failures or readiness claims',async t=>{
 const f=await fixture(t);await f.manager.run(operation,owner);
 const {id,request}=await f.manager.request(operation.operationId,owner),output=await f.manager.receiptRoot(request,id);await fs.mkdir(output,{recursive:true});
 const unknown=evidence();unknown.secureBoot={capability:'unknown',state:'unknown',reasonCode:'QUERY_UNAVAILABLE'};
 unknown.tpm={state:'absent',present:false,ready:false,version:'unknown',reasonCode:'OS_READBACK'};
 unknown.bitlocker={state:'unavailable',volumes:[]};
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify({version:1,id,fingerprint:request.fingerprint,plan:request.plan,state:'completed',elevatedObserved:true,steps:[{index:0,command:'windows.upgrade_diagnostics',exitCode:0,restartRequired:false,evidence:unknown}]}));
 const result=await f.manager.status(operation,owner);
 assert.equal(result.state,'completed');assert.equal(result.steps[0].evidence.secureBoot.state,'unknown');assert.equal(result.requestedOutcomeVerified,false);
});

test('corrupt, misleading, and secret-bearing diagnostic receipts do not report success',async t=>{
 const f=await fixture(t);await f.manager.run(operation,owner);
 const {id,request}=await f.manager.request(operation.operationId,owner),output=await f.manager.receiptRoot(request,id);await fs.mkdir(output,{recursive:true});
 const saved=evidence();
 const cases=[
  {...saved,tpm:undefined},
  {...saved,tpm:{...saved.tpm,version:'9.9'}},
  {...saved,tpm:{...saved.tpm,state:'absent',present:false,version:'2.0'}},
  {...saved,tpm:{...saved.tpm,state:'unknown',present:null,ready:null,reasonCode:'OS_READBACK'}},
  {...saved,secureBoot:{capability:'supported',state:'unknown',reasonCode:'OS_READBACK'}},
  {...saved,secureBoot:{capability:'unknown',state:'enabled',reasonCode:'QUERY_UNAVAILABLE'}},
  {...saved,logs:saved.logs.slice(1)},
  {...saved,logs:[{...saved.logs[0],lines:['Bearer secret123']},...saved.logs.slice(1)]},
  {...saved,logs:[{...saved.logs[0],lines:['Recovery-Key: 123456-123456-123456-123456']},...saved.logs.slice(1)]},
  {...saved,drivers:{...saved.drivers,items:[{...saved.drivers.items[0],signed:'yes'}]}},
  {...saved,drivers:{...saved.drivers,items:[{...saved.drivers.items[0],hardwareModel:'PCI\\VEN_8086&DEV_A3A1\\4&ABC'}]}},
  {...saved,bitlocker:{...saved.bitlocker,volumes:[{...saved.bitlocker.volumes[0],recoveryPassword:'unexpected'}]}},
  {...saved,receiptTruncated:'false'}
 ];
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify({version:1,id,fingerprint:request.fingerprint,plan:request.plan,state:'completed',elevatedObserved:true,steps:[]}));
 await assert.rejects(f.manager.status(operation,owner),{code:'MAINTENANCE_RECEIPT_INVALID'});
 await fs.writeFile(path.join(output,'result.json'),JSON.stringify({version:1,id,fingerprint:request.fingerprint,plan:request.plan,state:'completed',elevatedObserved:false,steps:[{index:0,command:'windows.upgrade_diagnostics',exitCode:0,restartRequired:false,evidence:saved}]}));
 await assert.rejects(f.manager.status(operation,owner),{code:'MAINTENANCE_RECEIPT_INVALID'});
 for(const candidate of cases){
  const step={index:0,command:'windows.upgrade_diagnostics',exitCode:0,restartRequired:false,evidence:candidate};
  const receipt={version:1,id,fingerprint:request.fingerprint,plan:request.plan,state:'completed',elevatedObserved:true,steps:[step]};
  await fs.writeFile(path.join(output,'result.json'),JSON.stringify(receipt));
  await assert.rejects(f.manager.status(operation,owner),{code:'MAINTENANCE_RECEIPT_INVALID'});
 }
});

test('diagnostics source and installer contain no task-time arbitrary path, command, or RunAs',async()=>{
 const source=await fs.readFile(library,'utf8');
 const broker=await fs.readFile(new URL('../src/platform/windows-maintenance-broker.ps1',import.meta.url),'utf8');
 const installer=await fs.readFile(new URL('../scripts/install-windows-maintenance.ps1',import.meta.url),'utf8');
 const updater=await fs.readFile(new URL('../scripts/update-windows-maintenance.ps1',import.meta.url),'utf8');
 for(const value of [broker,installer,updater])assert.match(value,/windows-upgrade-evidence\.ps1/);
 assert.match(source,/Get-WindowsUpgradeEvidence/);
 assert.match(source,/Get-UpgradeLogSample/);
 assert.doesNotMatch(source,/-Verb\s+RunAs|Get-BitLockerKeyProtector|RecoveryPassword|KeyProtector/i);
 assert.doesNotMatch(source,/Invoke-Expression|Start-Process|Remove-Item|Set-ItemProperty|reg\.exe|bcdedit/i);
});

test('native Windows parser and sanitization fixture uses only owned files and no broker install',{skip:process.platform!=='win32'},async()=>{
 const script=fileURLToPath(new URL('./fixtures/windows-upgrade-evidence-fixture.ps1',import.meta.url));
 const result=spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-AgentRoot',fileURLToPath(new URL('../',import.meta.url))],{encoding:'utf8',windowsHide:true,timeout:20000});
 assert.equal(result.status,0,result.stderr||result.stdout);
 const output=JSON.parse(result.stdout.trim());
 assert.equal(output.scriptsParsed,true);assert.equal(output.sensitiveLinesRedacted,true);assert.equal(output.userPathRedacted,true);assert.equal(output.boundedSamples,true);assert.equal(output.conversionMappingCorrect,true);assert.equal(output.noAdminInstallation,true);
});
