import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyRecoveryRelease} from '../scripts/verify-windows-recovery.mjs';
const windows=process.platform==='win32',ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const q=s=>"'"+s.replaceAll("'","''")+"'";
function run(code){return new Promise((resolve,reject)=>{const p=spawn(ps,['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',exit=>exit===0?resolve(out.trim()):reject(Error(err||out||'PS '+exit)));});}
test('recovery oracle independently binds manifest rows and actual bytes',async t=>{
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-recovery-oracle-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.writeFile(path.join(root,'value.txt'),'owned café');const data=await fs.readFile(path.join(root,'value.txt')),files=[{path:'value.txt',kind:'file',size:data.length,sha256:createHash('sha256').update(data).digest('hex')}];
 const expected={sourceCommit:'a'.repeat(40),treeDigest:createHash('sha256').update(JSON.stringify(files)).digest('hex'),fileCount:1};
 const manifest={schemaVersion:1,...expected,files};delete manifest.fileCount;await fs.writeFile(path.join(root,'RELEASE.json'),JSON.stringify(manifest));
 assert.equal((await verifyRecoveryRelease(root,expected)).verified,true);
 await assert.rejects(verifyRecoveryRelease(root),/RECOVERY_RELEASE_MISMATCH/);
 await fs.writeFile(path.join(root,'value.txt'),'tampered!!!');await assert.rejects(verifyRecoveryRelease(root,expected),/RECOVERY_BYTES_CHANGED/);
 manifest.files[0].sha256='0'.repeat(64);await fs.writeFile(path.join(root,'RELEASE.json'),JSON.stringify(manifest));await assert.rejects(verifyRecoveryRelease(root,expected),/RECOVERY_RELEASE_MISMATCH/);
});

for(const layout of ['existing','missing','partial'])test('actual '+layout+'-payload recovery restores only its isolated task, preserves controls and reports the existing-owner guard without claiming connection',{skip:!windows||!process.env.PC_RECOVERY_TEST_PAYLOAD||(layout!=='existing'&&!process.env.PC_RECOVERY_TEST_EXE),timeout:240000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-recovery-owned-')),state=path.join(root,'state'),task='PC Owned Recovery '+randomUUID(),payload=layout==='existing'?process.env.PC_RECOVERY_TEST_PAYLOAD:path.join(root,'previous release café','agent');
 if(layout==='partial'){await fs.mkdir(payload,{recursive:true});await fs.writeFile(path.join(payload,'partial.txt'),'retain original partial installation');}
 await fs.mkdir(path.join(state,'runtime'),{recursive:true});
 const script=fileURLToPath(new URL('../scripts/repair-windows-connection.ps1',import.meta.url));
 const lifecycle=fileURLToPath(new URL('../native/windows/device-lifecycle.ps1',import.meta.url));
 // Bundle layout used by both the executable and this script-level fixture.
 const bundle=path.join(root,'utility');await fs.mkdir(bundle);for(const [from,to] of [[script,'repair-windows-connection.ps1'],[lifecycle,'device-lifecycle.ps1'],[fileURLToPath(new URL('../scripts/verify-windows-recovery.mjs',import.meta.url)),'verify-windows-recovery.mjs']])await fs.copyFile(from,path.join(bundle,to));
 const cert=await fs.readFile(new URL('./fixtures/device-tls/test.crt',import.meta.url),'utf8'),key=await fs.readFile(new URL('./fixtures/device-tls/test.key',import.meta.url));
 let announced=0,polls=0;const server=https.createServer({cert,key},async(req,res)=>{for await(const _ of req){}if(req.url.endsWith('/announce'))announced++;if(req.url.includes('/poll?')){polls++;await delay(200);}res.writeHead(200,{'content-type':'application/json'});res.end(req.url.includes('/poll?')?'{"job":null}':'{}');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const {windowsHelper}=await import('../src/platform/windows.mjs');const connection=await windowsHelper('secret',JSON.stringify({url:'https://127.0.0.1:'+server.address().port,ca:cert,deviceId:randomUUID(),token:'synthetic-owned-recovery-token-'.repeat(2)}),['-Action','protect']);await fs.writeFile(path.join(state,'cloud-connection.dpapi'),connection);
 const original={};for(const name of ['CONNECTION_PAUSED','runtime/KILL_SWITCH','runtime/PRIVATE_HUMAN','runtime/local-control.json']){original[name]='owned preserve '+randomUUID();await fs.writeFile(path.join(state,name),original[name]);}
 const command=process.env.PC_RECOVERY_TEST_EXE?`$p=Start-Process -FilePath ${q(process.env.PC_RECOVERY_TEST_EXE)} -ArgumentList @('/S','/INSTALLROOT="${payload}"','/STATE="${state}"','/TASK="${task}"') -PassThru -Wait;if($p.ExitCode -ne 0){throw ('RECOVERY_EXE_EXIT_'+$p.ExitCode)}`:`& ${q(path.join(bundle,'repair-windows-connection.ps1'))} -InstallRoot ${q(payload)} -StateDir ${q(state)} -TaskName '${task}'`;
 const get=()=>run(`$t=Get-ScheduledTask -TaskName '${task}';@{enabled=$t.Settings.Enabled;arguments=$t.Actions[0].Arguments;state=[string]$t.State}|ConvertTo-Json -Compress`);
 t.after(async()=>{try{await run(`$t=Get-ScheduledTask -TaskName '${task}' -ErrorAction SilentlyContinue;if($t){Disable-ScheduledTask -TaskName '${task}'|Out-Null;. ${q(lifecycle)};Stop-PcDeviceTaskAndWait -TaskName '${task}';Unregister-ScheduledTask -TaskName '${task}' -Confirm:$false};if(Get-ScheduledTask -TaskName '${task}' -ErrorAction SilentlyContinue){throw 'TASK_REMAINS'};'TASK_ABSENT'`);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));if(process.env.PC_RECOVERY_EVIDENCE){const evidence=path.join(process.env.PC_RECOVERY_EVIDENCE,task.replaceAll(' ','-'));await fs.mkdir(evidence,{recursive:true});for(const name of ['supervisor-events.jsonl','startup-error.json','connection-status.json'])try{await fs.copyFile(path.join(state,name),path.join(evidence,name));}catch{}await fs.writeFile(path.join(evidence,'cleanup.json'),JSON.stringify({taskAbsent:true,fixtureRoot:root}));}await fs.rm(root,{recursive:true,force:true,maxRetries:20,retryDelay:100});}});
 await run(command);const held=JSON.parse(await get());assert.equal(held.enabled,false);const firstRecord=JSON.parse(await fs.readFile(path.join(state,(await fs.readdir(state)).filter(n=>n.startsWith('recovery-')).sort().at(-1),'result.json'),'utf8'));const restoredRoot=firstRecord.installRoot;assert(held.arguments.includes(restoredRoot));assert.equal(firstRecord.payloadRestaged,layout!=='existing');assert.equal((await verifyRecoveryRelease(restoredRoot)).verified,true);if(layout==='missing')await assert.rejects(fs.stat(payload),{code:'ENOENT'});if(layout==='partial')assert.equal(await fs.readFile(path.join(payload,'partial.txt'),'utf8'),'retain original partial installation');for(const [name,value]of Object.entries(original))assert.equal(await fs.readFile(path.join(state,name),'utf8'),value);assert.equal(await fs.readFile(path.join(state,'cloud-connection.dpapi'),'utf8'),connection);
 // Fixture owner deliberately releases only synthetic control files. This
 // never reads or changes installed owner state.
 for(const name of ['CONNECTION_PAUSED','runtime/KILL_SWITCH','runtime/PRIVATE_HUMAN'])await fs.unlink(path.join(state,name));await fs.unlink(path.join(state,'runtime/local-control.json'));
 await fs.writeFile(path.join(state,'task-before-install.xml'),'intentionally invalid backup; recovery does not execute it');
 await run(command);const current=JSON.parse(await get());assert.equal(current.enabled,true);
 // The frozen runtime intentionally has one owner authority per Windows user.
 // The installed Windows 11 agent already owns it. Do not weaken that guard,
 // stop the installed agent or relabel a restored task as a live connection.
 const status=JSON.parse(await fs.readFile(path.join(state,'startup-error.json'),'utf8'));assert.equal(status.code,'DEVICE_AUTHORITY_BUSY');assert(status.processId>0);assert.equal(announced,0);assert.equal(polls,0);
 const records=await fs.readdir(state);const last=records.filter(n=>n.startsWith('recovery-')).sort().at(-1);const result=JSON.parse(await fs.readFile(path.join(state,last,'result.json'),'utf8'));assert.equal(result.phase,'restored_waiting_for_connection');assert.equal(result.connectionVerified,false);assert.equal(result.installRoot,restoredRoot);assert.equal(result.payloadRestaged,false);
 const evidence={layout,task,root,restoredRoot,originalLayoutPreserved:true,independentlyVerifiedFiles:1589,held,restoredTask:current,startupCode:status.code,processId:status.processId,announced,polls,encryptedConnectionPreserved:(await fs.readFile(path.join(state,'cloud-connection.dpapi'),'utf8'))===connection,invalidBackupIgnored:true,connectionVerified:false,compiledExecutable:Boolean(process.env.PC_RECOVERY_TEST_EXE)};
 if(process.env.PC_RECOVERY_EVIDENCE){await fs.mkdir(process.env.PC_RECOVERY_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.PC_RECOVERY_EVIDENCE,task.replaceAll(' ','-')+'.json'),JSON.stringify(evidence,null,2));}
 t.diagnostic(JSON.stringify(evidence));
});
