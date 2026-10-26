import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {execFile} from 'node:child_process';
import {WindowsMaintenance,readWindowsPrivileges} from '../src/platform/windows-maintenance.mjs';import {windowsProcessHostPath} from '../src/platform/windows-process-preflight.mjs';import {shellInvocation} from '../src/platform/contracts.mjs';import {AgentRuntime} from '../src/runtime.mjs';import {tempConfig} from './helpers.mjs';
const invoke=(executable,args,options)=>new Promise((resolve,reject)=>{const child=execFile(executable,args,options,(error,stdout,stderr)=>error?reject(Object.assign(error,{stdout,stderr})):resolve({stdout,stderr}));child.stdin.on('error',()=>{});child.stdin.end();}),context={ownerClientId:'fixture-owner',actorKind:'ai',assertActive:async()=>{}};
async function fixture(t,{protectedExecutor=false}={}){
 const c=await tempConfig({mode:'full',enableHostShell:true,platform:'win32'}),host=path.join(c.__root,'test-host');
 await fs.writeFile(host,'fixture only, never executed');
 const protectedRoot=path.join(c.__root,'synthetic-protected-storage');await fs.mkdir(path.join(protectedRoot,'runs'),{recursive:true});
 const {createHash}=await import('node:crypto');const digest=value=>createHash('sha256').update(value).digest('hex');const sourceSha256=digest(await fs.readFile(new URL('../src/platform/windows-maintenance.ps1',import.meta.url)));
 const broker={ready:true,storageVerified:true,installRoot:protectedRoot,sourceSha256,portableLibrarySha256:digest(await fs.readFile(new URL('../src/platform/windows-portable-os.ps1',import.meta.url))),processHostSha256:digest(await fs.readFile(host)),driverLibrarySha256:digest(await fs.readFile(new URL('../src/platform/windows-signed-driver.ps1',import.meta.url))),driverUpdateSha256:digest(await fs.readFile(new URL('../src/platform/windows-driver-update.ps1',import.meta.url))),supportsSignedDriver:true},launches=[];
 // Synthetic OS evidence for manager unit tests only. Native tests below
 // independently inspect the real token and never certify these fake ACLs.
 const m=new WindowsMaintenance(c,{hostPath:host,probe:async()=>({elevated:true,subjectPid:process.pid,subjectStartTicks:'123456789012345',...(protectedExecutor?{broker}:{})}),launch:args=>{launches.push(args);return {pid:null,stopLauncher:()=>{}};}});
 t.after(async()=>{m.close();await fs.rm(c.__root,{recursive:true,force:true});});return {c,m,launches,protectedRoot,broker};
}
const request={operationId:'maintenance-owned-001',plan:'probe'};
test('a maintenance task uses one already-authorized executor dispatch and reuses its durable request',async t=>{const {m,launches}=await fixture(t);const first=await m.run(request,context);assert.equal(first.elevation,'existing_elevated_token');assert.equal(first.requestedOutcomeVerified,false);const again=await m.run(request,context);assert.equal(again.idempotentReplay,true);assert.equal(launches.length,1);assert.match(launches[0].requestSha256,/^[a-f0-9]{64}$/);assert.equal('command' in launches[0],false);});
test('changed plans and invalid identities fail before another elevation',async t=>{const {m,launches}=await fixture(t);await m.run(request,context);await assert.rejects(m.run({...request,plan:'image_scan'},context),{code:'MAINTENANCE_CONFLICT'});await assert.rejects(m.run({...request,operationId:'../escape'},context),{code:'INVALID_ARGUMENT'});await assert.rejects(m.run(request,{}),{code:'CLIENT_AUTHENTICATION_REQUIRED'});await assert.rejects(m.run({...request,plan:'arbitrary-command'},context),{code:'INVALID_ARGUMENT'});assert.equal(launches.length,1);});
test('another client cannot read or cancel the original repair receipt',async t=>{const {m}=await fixture(t);await m.run(request,context);for(const action of ['status','cancel'])await assert.rejects(m[action](request,{...context,ownerClientId:'other-client'}),{code:'MAINTENANCE_NOT_FOUND'});});
test('request status never replays an unconfirmed operation or elevation',async t=>{const {m,launches}=await fixture(t);await m.run(request,context);for(let i=0;i<3;i++)assert.equal((await m.status(request,context)).effectOutcome,'unconfirmed');assert.equal(launches.length,1);});
test('cancellation remains a request until the elevated worker confirms it',async t=>{const {m}=await fixture(t);await m.run(request,context);const result=await m.cancel(request,context);assert.equal(result.cancellationRequested,true);assert.equal(result.cancellationConfirmed,false);const id=m.key(request.operationId,context);assert.equal(await fs.readFile(path.join(m.root(id),'cancel'),'utf8'),'cancelled');});
test('revocation and runtime close write only owned task cancellation markers',async t=>{const {m}=await fixture(t);await m.run(request,context);m.cancelOwner('different-owner');const root=m.root(m.key(request.operationId,context));assert.equal(await fs.stat(path.join(root,'cancel')).catch(()=>null),null);m.cancelOwner(context.ownerClientId);assert(await fs.stat(path.join(root,'cancel')));m.close();await assert.rejects(m.run({...request,operationId:'new-operation-002'},context),{code:'AGENT_CLOSED'});});
test('a control-state change during preflight prevents any repair launch',async t=>{const {m,launches}=await fixture(t);let checks=0;await assert.rejects(m.run(request,{...context,assertActive:async()=>{if(++checks>1)throw Object.assign(Error('Stopped'),{code:'KILL_SWITCH_ACTIVE'});}}),{code:'KILL_SWITCH_ACTIVE'});assert.equal(launches.length,0);});
test('forged completion data cannot certify a repair',async t=>{const {m}=await fixture(t,{protectedExecutor:true});const request2={...request,plan:'image_scan'};await m.run(request2,context);const {id,request:stored}=await m.request(request.operationId,context);const root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id:stored.id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[]}));await assert.rejects(m.status(request2,context),{code:'MAINTENANCE_RECEIPT_INVALID'});});
test('a valid OS receipt reports command exit scope, not problem resolution',async t=>{const {m}=await fixture(t);await m.run(request,context);const {root,request:stored}=await m.request(request.operationId,context);await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id:stored.id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[],requestedOutcomeVerified:true}));const value=await m.status(request,context);assert.equal(value.state,'completed');assert.equal(value.requestedOutcomeVerified,false);assert.equal(value.completionScope,'OS_COMMAND_EXIT');});
test('Restricted mode and forged schema privileges cannot launch the administrative tool',async t=>{const c=await tempConfig({mode:'observe',platform:'win32',enableHostShell:true});const r=await new AgentRuntime(c).init();let calls=0;r.registry.maintenance.run=async()=>{calls++;return {};};t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});await assert.rejects(r.call('system.maintenance.run',request),{code:'MODE_READ_ONLY'});await assert.rejects(r.call('system.maintenance.run',{...request,administrator:true}),{code:'INVALID_ARGUMENT'});assert.equal(calls,0);});
test('privilege observation on other platforms never pretends Windows elevation exists',async()=>{assert.equal((await readWindowsPrivileges({platform:'darwin'})).administratorExecution,'not_applicable');});

test('native Windows token inspection and fixed helper execution preserve actual OS elevation requirements',{skip:process.platform!=='win32'},async t=>{
 const c=await tempConfig({mode:'full',enableHostShell:true,platform:'win32'});let launch;const m=new WindowsMaintenance(c,{probe:async()=>({...await readWindowsPrivileges(),elevated:true}),launch:args=>{launch=args;return {pid:null,stopLauncher:()=>{}};}});t.after(async()=>{m.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const observed=await readWindowsPrivileges();assert.equal(observed.subjectPid,process.pid);assert.equal(typeof observed.elevated,'boolean');assert.equal(observed.connectionLoginGrantsAdministrator,false);
 await m.run(request,context);const helper=fileURLToPath(new URL('../src/platform/windows-maintenance.ps1',import.meta.url));
 // Execute the read-only probe in the EXISTING token, without showing UAC.
 // This tests denial on a standard token; an already elevated test process
 // additionally qualifies the fixed helper's successful probe path.
 await invoke(shellInvocation('', 'win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-Mode','Execute','-TaskRoot',launch.taskRoot,'-RequestSha256',launch.requestSha256],{windowsHide:true,timeout:15000});
 const actual=await m.status(request,context);assert.equal(actual.elevatedObserved,observed.elevated);assert.equal(actual.state,observed.elevated?'completed':'failed');if(!observed.elevated)assert.equal(actual.reasonCode,'WINDOWS_ADMINISTRATOR_TOKEN_REQUIRED');assert.deepEqual(actual.steps,[]);
});


test('an unenrolled standard token never launches a repair, UAC, or a second login',async t=>{const {m,launches}=await fixture(t);m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{ready:false}});await assert.rejects(m.run(request,context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});assert.equal(launches.length,0);assert.equal(await fs.stat(m.root(m.key(request.operationId,context))).catch(()=>null),null);});
test('an existing verified executor is reused without prompting or forging a process token',async t=>{const {m,launches,broker}=await fixture(t,{protectedExecutor:true});m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker});const value=await m.run(request,context);assert.equal(value.elevation,'existing_enrolled_executor');assert.equal(launches[0].brokerReady,true);assert.equal(launches.length,1);});
test('an enrolled but mismatched executor cannot run a different source version',async t=>{const {m,launches}=await fixture(t);m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{ready:true,sourceSha256:'0'.repeat(64)}});await assert.rejects(m.run(request,context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_VERSION_MISMATCH'});assert.equal(launches.length,0);});
test('a verified legacy broker keeps old plans and refuses a new driver plan',async t=>{
 const {m,c,broker,launches}=await fixture(t,{protectedExecutor:true});const oldSha='0'.repeat(64);broker.sourceSha256=oldSha;broker.supportsSignedDriver=false;broker.driverLibrarySha256=null;
 const a={operationId:'legacy-image-scan-001',plan:'image_scan'};await m.run(a,context);
 const stored=(await m.request(a.operationId,context)).request;assert.equal(stored.helperSha256,oldSha);assert.equal(stored.portableLibrarySha256,broker.portableLibrarySha256);assert.equal(stored.processHostSha256,broker.processHostSha256);
 await assert.rejects(m.run(driverRequest(c.hostname),context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_UPGRADE_REQUIRED'});assert.equal(launches.length,1);
});
test('permission revalidation revokes the live authority lease and requests owned cancellation',async t=>{const {m}=await fixture(t);let revoked=false;await m.run(request,{...context,recheckAuthorization:async()=>{if(revoked)throw Object.assign(Error('Restricted'),{code:'MODE_READ_ONLY'});}});revoked=true;await m.renewLeases();const root=m.root(m.key(request.operationId,context));assert.equal(await fs.readFile(path.join(root,'cancel'),'utf8'),'cancelled');assert.equal(m.active.size,0);});
test('already-revoked permission cannot publish an initial lease or dispatch',async t=>{const {m,launches}=await fixture(t);await assert.rejects(m.run(request,{...context,recheckAuthorization:async()=>{throw Object.assign(Error('Restricted'),{code:'MODE_READ_ONLY'});}}),{code:'MODE_READ_ONLY'});assert.equal(launches.length,0);const root=m.root(m.key(request.operationId,context));assert.equal(await fs.stat(root).catch(()=>null),null);await assert.rejects(m.status(request,context),{code:'MAINTENANCE_NOT_FOUND'});});
test('portable OS repair requires the exact selected computer, not an arbitrary registry target',async t=>{const {m,c}=await fixture(t,{protectedExecutor:true});await assert.rejects(m.run({...request,plan:'portable_os_reset'},context),{code:'MAINTENANCE_TARGET_REQUIRED'});await assert.rejects(m.run({...request,plan:'portable_os_reset',expectedHostname:'other-device'},context),{code:'MAINTENANCE_TARGET_REQUIRED'});await m.run({...request,plan:'portable_os_reset',expectedHostname:c.hostname},context);assert.equal((await m.request(request.operationId,context)).request.expectedHostname,c.hostname);});
test('asynchronous maintenance cannot be hidden inside a synchronous task sequence',async t=>{const c=await tempConfig({mode:'full',platform:'win32',enableHostShell:true});const r=await new AgentRuntime(c).init();t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});let invoked=false;r.registry.maintenance.run=async()=>{invoked=true;return {};};await assert.rejects(r.runTask({operationId:'no-nested-maintenance',steps:[{tool:'system.maintenance.run',args:request}]}),{code:'TASK_ASYNC_STEP_UNSUPPORTED'});assert.equal(invoked,false);});
test('the runtime and installer contain no task-time RunAs handoff',async()=>{for(const relative of ['../src/platform/windows-maintenance.ps1','../src/platform/windows-maintenance-broker.ps1','../scripts/install-windows-maintenance.ps1'])assert.doesNotMatch(await fs.readFile(new URL(relative,import.meta.url),'utf8'),/-Verb\s+RunAs/i);});
test('native registry fixture backs up and verifies a single owned value without touching HKLM',{skip:process.platform!=='win32'},async t=>{const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const script=fileURLToPath(new URL('./fixtures/windows-portable-os-fixture.ps1',import.meta.url)),library=fileURLToPath(new URL('../src/platform/windows-portable-os.ps1',import.meta.url));const {stdout}=await invoke(shellInvocation('', 'win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-Library',library,'-OutputRoot',c.__root],{windowsHide:true,timeout:15000,encoding:'utf8'});const result=JSON.parse(stdout.trim());assert.equal(result.systemRegistryTouched,false);for(const [name,value] of Object.entries(result))if(name!=='systemRegistryTouched')assert.equal(value,true,name);});
test('native setup refuses an unprivileged token before changing system enrollment',{skip:process.platform!=='win32'},async t=>{const observed=await readWindowsPrivileges();if(observed.elevated){t.skip('No real privileged enrollment is performed by the test suite.');return;}const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));const script=fileURLToPath(new URL('../scripts/install-windows-maintenance.ps1',import.meta.url));await assert.rejects(invoke(shellInvocation('', 'win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-StateDirectory',c.stateDir],{windowsHide:true,timeout:15000,encoding:'utf8'}),error=>String(error.stderr).includes('WINDOWS_ADMINISTRATOR_SETUP_REQUIRED'));assert.equal(await fs.stat(path.join(c.stateDir,'maintenance-executor.json')).catch(()=>null),null);});


test('forged queue output is ignored when the task uses protected receipt storage',async t=>{
 const {m}=await fixture(t,{protectedExecutor:true});await m.run(request,context);
 const {id,root,request:stored}=await m.request(request.operationId,context);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[]}));
 assert.equal((await m.status(request,context)).state,'submitted');
 const protectedRoot=await m.receiptRoot(stored,id);await fs.mkdir(protectedRoot,{recursive:true});
 await fs.writeFile(path.join(protectedRoot,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[]}));
 assert.equal((await m.status(request,context)).state,'completed');
});
test('a protected orphan receipt preserves unknown effects and does not retry',async t=>{
 const {m,launches}=await fixture(t,{protectedExecutor:true});const a={operationId:'orphan-driver-unconfirmed',plan:'image_scan'};await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'failed',reasonCode:'MAINTENANCE_WORKER_EXIT_UNCONFIRMED',elevatedObserved:true,steps:[],effectOutcome:'unconfirmed',orphanReadback:[]}));
 const status=await m.status(a,context);assert.equal(status.state,'failed');assert.equal(status.effectOutcome,'unconfirmed');assert.equal(status.requestedOutcomeVerified,false);
 assert.equal((await m.run(a,context)).idempotentReplay,true);assert.equal(launches.length,1);
});
test('a protected incomplete broker claim is explicit and never retried',async t=>{
 const {m,launches}=await fixture(t,{protectedExecutor:true});const a={operationId:'orphan-claim-incomplete',plan:'image_scan'};await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 await fs.writeFile(path.join(root,'orphan-claim.json'),JSON.stringify({version:1,id,state:'reconciliation_required',reasonCode:'MAINTENANCE_BROKER_CLAIM_INCOMPLETE',effectOutcome:'unconfirmed'}));
 const status=await m.status(a,context);assert.equal(status.state,'reconciliation_required');assert.equal(status.pending,false);assert.equal(status.effectOutcome,'unconfirmed');
 assert.equal((await m.run(a,context)).idempotentReplay,true);assert.equal(launches.length,1);
});
test('a stopped broker can expose verified historical storage without authorizing new repairs',async t=>{
 const {m,broker}=await fixture(t,{protectedExecutor:true});await m.run(request,context);
 const {id,request:stored}=await m.request(request.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[]}));
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{...broker,ready:false}});
 assert.equal((await m.status(request,context)).state,'completed');
 await assert.rejects(m.run({...request,operationId:'new-repair-blocked-001',plan:'image_scan'},context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});
});
test('unverified protected storage cannot produce success but still permits a cancellation request',async t=>{
 const {m,broker}=await fixture(t,{protectedExecutor:true});await m.run(request,context);
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{...broker,ready:false,storageVerified:false}});
 await assert.rejects(m.status(request,context),{code:'MAINTENANCE_RECEIPT_STORAGE_UNVERIFIED'});
 assert.equal((await m.cancel(request,context)).cancellationRequested,true);
});
test('a bare elevated token cannot dispatch a repair through an unprotected spool',async t=>{
 const {m,launches}=await fixture(t);await assert.rejects(m.run({...request,plan:'system_verify'},context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});assert.equal(launches.length,0);
});
test('portable repair completion must contain the original backup and exact readback',async t=>{
 const {m,c}=await fixture(t,{protectedExecutor:true});const a={...request,plan:'portable_os_reset',expectedHostname:c.hostname};await m.run(a,context);
 const {id,request:stored}=await m.request(request.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 const receipt={version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',elevatedObserved:true,steps:[{index:0,command:'registry.portable_os_reset',exitCode:0,changed:true,before:1,after:0,registryValueVerified:true,backupCreated:false}]};
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(receipt));await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 receipt.steps[0].backupCreated=true;receipt.steps[0].backupSha256='a'.repeat(64);await fs.writeFile(path.join(root,'result.json'),JSON.stringify(receipt));
 const value=await m.status(a,context);assert.equal(value.completionScope,'REGISTRY_VALUE_READBACK');assert.equal(value.steps[0].registryValueVerified,true);assert.equal(value.requestedOutcomeVerified,false);
});
test('image repair cannot silently obtain network access through the maintenance tool',async t=>{
 const {m,launches}=await fixture(t,{protectedExecutor:true});await assert.rejects(m.run({...request,plan:'image_repair'},context),{code:'NETWORK_COMMANDS_DISABLED'});assert.equal(launches.length,0);
});

const driverRequest=hostname=>({operationId:'signed-driver-owned-001',plan:'signed_driver_install',expectedHostname:hostname,driverZipPath:'C:\\Users\\Komlan\\Downloads\\chipset.zip',driverZipSha256:'fcedb37da836083325fbc614a137d265d9c209fbbdd354f610e130f8a30e67d2',driverInfPath:'INF(v10.1.18295.8201)/DriverFiles/production/Windows10-x64/CometLakePCH-VSystemThermal.inf',deviceHardwareId:'PCI\\VEN_8086&DEV_A3B1'});
test('one enrolled broker accepts new pinned signed-driver requests without a source update',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true});
 const a={...driverRequest(c.hostname),operationId:'signed-driver-other-001',driverZipPath:'C:\\Users\\Komlan\\Downloads\\device-v2.zip',driverZipSha256:'b'.repeat(64),driverInfPath:'Vendor/Device.inf',deviceHardwareId:'USB\\VID_1234&PID_5678'};
 const started=await m.run(a,context);assert.equal(started.elevation,'existing_enrolled_executor');
 const stored=(await m.request(a.operationId,context)).request;
 assert.equal(stored.driverZipSha256,a.driverZipSha256);assert.equal(stored.deviceHardwareId,a.deviceHardwareId);assert.match(stored.driverUpdateSha256,/^[a-f0-9]{64}$/);
 assert.equal(launches.length,1);assert.equal((await m.run(a,context)).idempotentReplay,true);
});
test('signed driver request freezes the exact archive, INF, hardware ID and target before dispatch',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true}),a=driverRequest(c.hostname);
 const first=await m.run(a,context);assert.equal(first.elevation,'existing_enrolled_executor');
 const stored=(await m.request(a.operationId,context)).request;assert.equal(stored.driverZipSha256,a.driverZipSha256);assert.equal(stored.deviceHardwareId,a.deviceHardwareId);assert.match(stored.fingerprint,/^[a-f0-9]{64}$/);
 for(const changed of [{driverZipSha256:'b'.repeat(64)},{driverInfPath:'INF/Windows10-x64/other.inf'},{deviceHardwareId:'PCI\\VEN_8086&DEV_A3A1'}])await assert.rejects(m.run({...a,...changed},context),{code:'MAINTENANCE_CONFLICT'});
 await assert.rejects(m.run({...a,driverZipPath:'C:\\Users\\Komlan\\Downloads\\other.zip'},context),{code:'MAINTENANCE_CONFLICT'});
 assert.equal((await m.run(a,context)).idempotentReplay,true);assert.equal(launches.length,1);
});
test('signed driver plan refuses ambiguous target, traversal and network archive paths before dispatch',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true}),a=driverRequest(c.hostname);
 for(const changed of [{expectedHostname:'OTHER-PC'},{driverZipPath:'\\\\remote\\share\\chipset.zip'},{driverZipPath:'C:\\Users\\..\\chipset.zip'},{driverZipPath:'C:\\Users\\bad?.zip'},{driverInfPath:'../escape.inf'},{driverInfPath:'INF\\unsafe.inf'},{driverInfPath:'INF/CON.inf'},{driverInfPath:'INF/driver*.inf'},{deviceHardwareId:'PCI\\VEN_8086&DEV_A3B1; exit 1'}])await assert.rejects(m.run({...a,...changed},context),{code:changed.expectedHostname?'MAINTENANCE_TARGET_REQUIRED':'INVALID_ARGUMENT'});
 assert.equal(launches.length,0);
});
test('a signed driver plan never uses an elevated token without the protected broker',async t=>{
 const {m,c,launches}=await fixture(t);await assert.rejects(m.run(driverRequest(c.hostname),context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});assert.equal(launches.length,0);
});
test('signed driver completion requires archived source, trusted catalog and exact target readback',async t=>{
 const {m,c}=await fixture(t,{protectedExecutor:true}),a=driverRequest(c.hostname);await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 const device={hardwareId:a.deviceHardwareId,instanceId:'PCI\\VEN_8086&DEV_A3B1\\FIXTURE',beforeProblemCode:28,afterProblemCode:0,beforeDriverInfName:'',beforeDriverVersion:'',beforeDriverProvider:'',afterDriverInfName:'oem24.inf',afterDriverVersion:'10.1.18295.8201',afterDriverProvider:'Intel',sourceInfBound:true,healthyAssociationPreserved:false,associationVerified:true};
 const step={index:0,command:'windows.driver_update',exitCode:0,attempted:true,restartRequired:false,driverUpdateAccepted:true,deviceHardwareId:a.deviceHardwareId,driverInfPath:a.driverInfPath,affectedDevices:[device],sourceInfSha256:'a'.repeat(64),sourceArchiveVerified:true,sourceArchiveSha256:a.driverZipSha256,catalogVerified:true,deviceVerified:true,readbackState:'verified'};
 const result={version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',effectOutcome:'verified',elevatedObserved:true,steps:[step]};
 for(const changed of [{sourceArchiveVerified:false},{sourceArchiveSha256:'b'.repeat(64)},{catalogVerified:false},{sourceInfSha256:'bad'},{deviceHardwareId:'PCI\\VEN_8086&DEV_A3A1'},{driverInfPath:'wrong.inf'},{affectedDevices:[]},{affectedDevices:[{...device,hardwareId:'PCI\\VEN_8086&DEV_A3A3'}]},{affectedDevices:[{...device,afterProblemCode:28}]},{affectedDevices:[{...device,afterDriverInfName:''}]},{affectedDevices:[{...device,sourceInfBound:false}]},{affectedDevices:[device,{...device}]},{deviceVerified:false},{driverUpdateAccepted:false},{exitCode:259}]){
  await fs.writeFile(path.join(root,'result.json'),JSON.stringify({...result,steps:[{...step,...changed}]}));await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 }
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result));const status=await m.status(a,context);assert.equal(status.state,'completed');assert.equal(status.completionScope,'DEVICE_AND_DRIVER_ASSOCIATION_READBACK');assert.equal(status.steps[0].deviceVerified,true);assert.equal(status.requestedOutcomeVerified,false);
});
test('signed driver interruption retains an attempted, unconfirmed effect without a blind retry',async t=>{
 const {m,c}=await fixture(t,{protectedExecutor:true}),a=driverRequest(c.hostname);await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 const attempted={index:0,command:'windows.driver_update',exitCode:-1,attempted:true,restartRequired:false,driverUpdateAccepted:false,deviceHardwareId:a.deviceHardwareId,driverInfPath:a.driverInfPath,affectedDevices:[],sourceInfSha256:'a'.repeat(64),sourceArchiveVerified:true,sourceArchiveSha256:a.driverZipSha256,catalogVerified:true,deviceVerified:false,readbackState:'unconfirmed'};
 const interrupted={version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'cancelled',reasonCode:'OWNER_CONTROL_STOPPED',effectOutcome:'unconfirmed',elevatedObserved:true,steps:[attempted]};
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(interrupted));
 const observed=await m.status(a,context);assert.equal(observed.pending,false);assert.equal(observed.effectOutcome,'unconfirmed');assert.equal(observed.steps[0].attempted,true);assert.equal(observed.steps[0].exitCode,-1);
 assert.equal((await m.run(a,context)).idempotentReplay,true);
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({...interrupted,effectOutcome:'not_dispatched'}));await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 const blocked={version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'failed',reasonCode:'MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED',effectOutcome:'not_dispatched',elevatedObserved:true,steps:[]};
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(blocked));const refused=await m.status(a,context);assert.equal(refused.effectOutcome,'not_dispatched');assert.equal(refused.reasonCode,'MAINTENANCE_DRIVER_RECONCILIATION_REQUIRED');assert.equal(refused.pending,false);
});

test('Mesh service recovery is fixed to this hostname and existing protected executor',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true});
 const a={operationId:'mesh-service-owned-001',plan:'mesh_service_recover',expectedHostname:c.hostname};
 await assert.rejects(m.run({...a,expectedHostname:'OTHER-PC'},context),{code:'MAINTENANCE_TARGET_REQUIRED'});
 await m.run(a,context);
 assert.equal((await m.request(a.operationId,context)).request.expectedHostname,c.hostname);
 assert.equal((await m.run(a,context)).idempotentReplay,true);
 assert.equal(launches.length,1);
});

test('Mesh service recovery binds the durable request to its original computer name',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true});
 const a={operationId:'mesh-host-bound-001',plan:'mesh_service_recover',expectedHostname:c.hostname};
 await m.run(a,context);
 const {root,request:stored}=await m.request(a.operationId,context);
 assert.equal((await m.run({...a,expectedHostname:c.hostname.toUpperCase()},context)).idempotentReplay,true);
 m.config.hostname='RENAMED-PC';
 await assert.rejects(m.run({...a,expectedHostname:'RENAMED-PC'},context),{code:'MAINTENANCE_CONFLICT'});
 for(const expectedHostname of ['RENAMED-PC',null,7,{}]){
  await fs.writeFile(path.join(root,'request.json'),JSON.stringify({...stored,expectedHostname}));
  await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 }
 const missing={...stored};delete missing.expectedHostname;
 await fs.writeFile(path.join(root,'request.json'),JSON.stringify(missing));
 await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 assert.equal(launches.length,1);
});

test('Mesh service receipt requires the exact protected service and Running readback',async t=>{
 const {m,c}=await fixture(t,{protectedExecutor:true});
 const a={operationId:'mesh-service-receipt-001',plan:'mesh_service_recover',expectedHostname:c.hostname};await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 const step={index:0,command:'service.mesh_agent_recover',exitCode:0,restartRequired:false,serviceName:'Mesh Agent',serviceIdentityVerified:true,serviceBinarySha256:'a'.repeat(64),attempted:true,beforeState:'Stopped',afterState:'Running',readbackState:'verified'};
 const result={version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'completed',effectOutcome:'verified',elevatedObserved:true,steps:[step]};
 for(const changed of [{serviceName:'Other Agent'},{serviceIdentityVerified:false},{serviceBinarySha256:'bad'},{attempted:false},{beforeState:'unknown'},{afterState:'Stopped'},{readbackState:'unconfirmed'},{restartRequired:true},{exitCode:1}]){
  await fs.writeFile(path.join(root,'result.json'),JSON.stringify({...result,steps:[{...step,...changed}]}));await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 }
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({...result,effectOutcome:'unconfirmed'}));await assert.rejects(m.status(a,context),{code:'MAINTENANCE_RECEIPT_INVALID'});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result));
 const status=await m.status(a,context);assert.equal(status.completionScope,'MESH_SERVICE_RUNNING_READBACK');assert.equal(status.steps[0].beforeState,'Stopped');assert.equal(status.steps[0].afterState,'Running');assert.equal(status.effectOutcome,'verified');
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({...result,steps:[{...step,serviceName:'KocreRecoveryAgent',attempted:false,beforeState:'Running'}]}));
 const branded=await m.status(a,context);assert.equal(branded.steps[0].serviceName,'KocreRecoveryAgent');assert.equal(branded.steps[0].attempted,false);
});

test('missing Mesh binary is a failed non-dispatch and a start attempt remains unconfirmed',async t=>{
 const {m,c,launches}=await fixture(t,{protectedExecutor:true});
 const a={operationId:'mesh-service-missing-001',plan:'mesh_service_recover',expectedHostname:c.hostname};await m.run(a,context);
 const {id,request:stored}=await m.request(a.operationId,context),root=await m.receiptRoot(stored,id);await fs.mkdir(root,{recursive:true});
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'failed',reasonCode:'MESH_AGENT_BINARY_MISSING',elevatedObserved:true,steps:[]}));
 assert.equal((await m.status(a,context)).reasonCode,'MESH_AGENT_BINARY_MISSING');
 assert.equal((await m.run(a,context)).idempotentReplay,true);assert.equal(launches.length,1);
 const step={index:0,command:'service.mesh_agent_recover',exitCode:-1,restartRequired:false,serviceName:'Mesh Agent',serviceIdentityVerified:true,serviceBinarySha256:'a'.repeat(64),attempted:true,beforeState:'Stopped',afterState:'unknown',readbackState:'unconfirmed'};
 await fs.writeFile(path.join(root,'result.json'),JSON.stringify({version:1,id,fingerprint:stored.fingerprint,plan:stored.plan,state:'cancelled',reasonCode:'OWNER_CONTROL_STOPPED',effectOutcome:'unconfirmed',elevatedObserved:true,steps:[step]}));
 const status=await m.status(a,context);assert.equal(status.effectOutcome,'unconfirmed');assert.equal(status.steps[0].attempted,true);
});

test('native parser, bounded file reads and ACL construction qualify without installing an executor',{skip:process.platform!=='win32'},async t=>{
 const c=await tempConfig();t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));
 const script=fileURLToPath(new URL('./fixtures/windows-maintenance-io.ps1',import.meta.url)),root=fileURLToPath(new URL('../',import.meta.url));
 const {stdout}=await invoke(shellInvocation('', 'win32').executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-AgentRoot',root,'-OutputRoot',c.__root],{windowsHide:true,timeout:20000,encoding:'utf8'});
 const result=JSON.parse(stdout.trim());assert.equal(result.scriptsParsed,7);assert.equal(result.administratorInstallationTested,false);
 for(const field of ['boundedRead','oversizeRejected','userSpoolRejected','administratorAclTemplate','atomicFileSecurityConstructor'])assert.equal(result[field],true,field);
});

test('a verified stopped enrollment restarts its existing task once without another approval',async t=>{
 const {m,broker,launches}=await fixture(t,{protectedExecutor:true});let ready=false,wakes=0;
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{...broker,ready,reasonCode:ready?'VERIFIED_EXISTING_ADMINISTRATOR_EXECUTOR':'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}});
 m.wake=async()=>{wakes++;ready=true;return {ready:true,newElevationRequested:false};};
 await m.run(request,context);await m.run(request,context);
 assert.equal(wakes,1);assert.equal(launches.length,1);assert.equal(launches[0].brokerReady,true);
});
test('unverified enrollment cannot invoke task restart or dispatch',async t=>{
 const {m,launches}=await fixture(t);let wakes=0;
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{ready:false,storageVerified:false,reasonCode:'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}});m.wake=async()=>{wakes++;};
 await assert.rejects(m.run(request,context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});assert.equal(wakes,0);assert.equal(launches.length,0);
});
test('a failed restart never creates a maintenance dispatch',async t=>{
 const {m,broker,launches}=await fixture(t,{protectedExecutor:true});let wakes=0;
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{...broker,ready:false,reasonCode:'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}});m.wake=async()=>{wakes++;return {ready:false};};
 await assert.rejects(m.run(request,context),{code:'WINDOWS_ADMINISTRATOR_EXECUTOR_REQUIRED'});assert.equal(wakes,1);assert.equal(launches.length,0);assert.equal(await fs.stat(m.root(m.key(request.operationId,context))).catch(()=>null),null);
});
test('revoked task authority stops automatic restart before touching the registered task',async t=>{
 const {m,broker,launches}=await fixture(t,{protectedExecutor:true});let wakes=0;
 m.probe=async()=>({elevated:false,subjectPid:process.pid,subjectStartTicks:'123456789012345',broker:{...broker,ready:false,reasonCode:'WINDOWS_ADMINISTRATOR_EXECUTOR_NOT_RUNNING'}});m.wake=async()=>{wakes++;};
 await assert.rejects(m.run(request,{...context,recheckAuthorization:async()=>{throw Object.assign(Error('revoked'),{code:'MODE_READ_ONLY'});}}),{code:'MODE_READ_ONLY'});assert.equal(wakes,0);assert.equal(launches.length,0);
});
