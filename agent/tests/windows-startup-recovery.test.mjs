import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const windows=process.platform==='win32',ps=path.join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const lifecycle=fileURLToPath(new URL('../native/windows/device-lifecycle.ps1',import.meta.url));
const launcher=fileURLToPath(new URL('../native/windows/launch-device.ps1',import.meta.url));
const drainModule=new URL('../src/companion/windows-device-drain.mjs',import.meta.url).href;
const handleOwnerDrain=`const drain=(await import(${JSON.stringify(drainModule)})).watchWindowsDeviceDrain(state,()=>{clearInterval(keepAlive);});`;
const quote=s=>"'"+s.replaceAll("'","''")+"'";
function runPs(code){return new Promise((resolve,reject)=>{const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true});let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);child.on('error',reject);child.on('close',exitCode=>exitCode===0?resolve(out.trim()):reject(Error(err||out||String(exitCode))));});}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
async function until(fn,description,ms=15000){const end=Date.now()+ms;while(Date.now()<end){const value=await fn();if(value)return value;await delay(100);}throw Error('Deadline: '+description);}
async function fixture(t,code){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-recovery-')),worker=path.join(dir,'worker.mjs'),receipt=path.join(dir,'starts.jsonl');await fs.writeFile(worker,`import fs from 'node:fs';import {spawn} from 'node:child_process';const state=${JSON.stringify(dir)},receipt=${JSON.stringify(receipt)};fs.appendFileSync(receipt,JSON.stringify({pid:process.pid,at:Date.now()})+'\\n');\n${code}`);const children=[];t.after(async()=>{for(const c of children)c.kill();await delay(400);await fs.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});});return {dir,worker,receipt,start:(extra=[])=>{const c=spawn(ps,['-NoProfile','-NonInteractive','-File',launcher,'-NodePath',process.execPath,'-WorkerPath',worker,'-StateDir',dir,...extra],{windowsHide:true,stdio:['ignore','pipe','pipe']});children.push(c);return c;},starts:async()=>{try{return (await fs.readFile(receipt,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);}catch{return [];}}};}

test('Windows task has independent indefinite recovery plus owner session triggers', {skip:!windows},async()=>{
 const xml=await runPs(`. ${quote(lifecycle)}; New-PcDeviceTaskXml -InstallRoot 'C:\\PC & fixtures' -NodePath 'C:\\Program Files\\nodejs\\node.exe'`);
 assert.match(xml,/<TimeTrigger/);assert.match(xml,/<Interval>PT1M<\/Interval>/);assert.doesNotMatch(xml,/<Duration>/);
 assert.match(xml,/<LogonTrigger/);for(const value of ['SessionUnlock','ConsoleConnect','RemoteConnect'])assert.match(xml,new RegExp('<StateChange>'+value+'</StateChange>'));
 assert.match(xml,/<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);assert.match(xml,/<LogonType>InteractiveToken<\/LogonType>/);assert.match(xml,/<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
 assert.match(xml,/PC &amp; fixtures/);assert.doesNotMatch(xml,/<RunLevel>HighestAvailable/);assert.doesNotMatch(xml,/<WakeToRun>true/);
});

test('Windows supervisor recovers both clean and failed worker exits, avoids duplicates, and preserves privacy', {skip:!windows,timeout:45000},async t=>{
 const f=await fixture(t,`const starts=fs.readFileSync(receipt,'utf8').trim().split('\\n').length;if(starts===1)process.exit(0);if(starts===2)process.exit(7);setInterval(()=>{},1000);`);
 await fs.mkdir(path.join(f.dir,'runtime'));await fs.writeFile(path.join(f.dir,'runtime/PRIVATE_HUMAN'),'fixture');await fs.writeFile(path.join(f.dir,'runtime/KILL_SWITCH'),'fixture');
 const first=f.start();try{await until(async()=>{const rows=await f.starts();return rows.length===3&&alive(rows[2].pid);},'two automatic worker restarts',30000);}catch(error){t.diagnostic('Owned supervisor exit: '+first.exitCode);t.diagnostic(await fs.readFile(path.join(f.dir,'supervisor-events.jsonl'),'utf8').catch(()=>''));t.diagnostic(JSON.stringify(await f.starts()));throw error;}
 const duplicate=f.start();await until(()=>duplicate.exitCode!==null,'duplicate exits');assert.equal(duplicate.exitCode,0);await delay(500);assert.equal((await f.starts()).length,3);
 assert.equal(await fs.readFile(path.join(f.dir,'runtime/PRIVATE_HUMAN'),'utf8'),'fixture');assert.equal(await fs.readFile(path.join(f.dir,'runtime/KILL_SWITCH'),'utf8'),'fixture');
 const events=(await fs.readFile(path.join(f.dir,'supervisor-events.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);assert(events.some(e=>e.event==='worker_exited'&&e.exitCode===0));assert(events.some(e=>e.event==='worker_exited'&&e.exitCode===7));
 first.kill();await until(async()=>(await f.starts()).every(x=>!alive(x.pid)),'owned worker cleanup');
});

test('Windows persistent disconnect blocks timer/manual starts until explicit resume', {skip:!windows,timeout:20000},async t=>{
 const f=await fixture(t,`const keepAlive=setInterval(()=>{},1000);${handleOwnerDrain}`);await fs.writeFile(path.join(f.dir,'CONNECTION_PAUSED'),'fixture');const paused=f.start();await until(()=>paused.exitCode!==null,'paused launch exits');assert.equal((await f.starts()).length,0);
 await fs.unlink(path.join(f.dir,'CONNECTION_PAUSED'));const running=f.start();await until(async()=>(await f.starts()).length===1,'resumed worker');await fs.writeFile(path.join(f.dir,'CONNECTION_PAUSED'),'fixture');await until(()=>running.exitCode!==null,'disconnect stops running launcher');await until(async()=>(await f.starts()).every(x=>!alive(x.pid)),'disconnect drains owned worker');
 const retried=f.start();await until(()=>retried.exitCode!==null,'timer honors disconnect');assert.equal((await f.starts()).length,1);
});

test('Windows connection view rejects cached, malformed, future and reused-process status', {skip:!windows,timeout:20000},async t=>{
 const f=await fixture(t,'setInterval(()=>{},1000);');f.start();const pid=await until(async()=>(await f.starts())[0]?.pid,'fixture');
 const view=async value=>{await fs.writeFile(path.join(f.dir,'connection-status.json'),typeof value==='string'?value:JSON.stringify(value));return JSON.parse(await runPs(`. ${quote(lifecycle)}; Get-PcConnectionView -StateDir ${quote(f.dir)} -WorkerPath ${quote(f.worker)} | ConvertTo-Json -Compress`));};
 assert.equal((await view({status:'connected',processId:pid,updatedAt:new Date().toISOString()})).status,'connected');
 // PowerShell 7 ConvertFrom-Json may materialize an ISO timestamp as DateTime;
 // Windows PowerShell 5 keeps a string. Both must retain UTC semantics.
 const typed=JSON.parse(await runPs(`. ${quote(lifecycle)}; function Read-PcConnectionStatus {param($StateDir);return @{status='connected';processId=${pid};updatedAt=[DateTime]::UtcNow}}; Get-PcConnectionView -StateDir ${quote(f.dir)} -WorkerPath ${quote(f.worker)} | ConvertTo-Json -Compress`));assert.equal(typed.status,'connected','typed UTC timestamp lost its timezone');
 assert.equal((await view({status:'connected',processId:pid,updatedAt:new Date(Date.now()-180000).toISOString()})).status,'offline');
 assert.equal((await view({status:'connected',processId:pid,updatedAt:new Date(Date.now()+120000).toISOString()})).status,'offline');
 assert.equal((await view({status:'connected',processId:process.pid,updatedAt:new Date().toISOString()})).status,'offline');
 assert.equal((await view('{corrupt')).status,'offline');
});

test('Windows revoked or superseded worker stops automatic retry without erasing enrollment', {skip:!windows,timeout:15000},async t=>{
 const f=await fixture(t,`fs.writeFileSync(state+'/connection-status.json',JSON.stringify({status:'revoked_or_invalid',processId:process.pid,updatedAt:new Date().toISOString()}));process.exit(0);`);
 const c=f.start();await until(()=>c.exitCode!==null,'revoked worker exits');const next=f.start();await until(()=>next.exitCode!==null,'revoked state blocks timer');assert.equal((await f.starts()).length,1);
});

test('Windows supervisor recovers an unresponsive worker and caps its local event log', {skip:!windows,timeout:30000},async t=>{
 const f=await fixture(t,'setInterval(()=>{},1000);');await fs.writeFile(path.join(f.dir,'supervisor-events.jsonl'),'x'.repeat(262150));
 f.start(['-HeartbeatTimeoutSeconds','15','-WatchdogDrainTimeoutSeconds','1']);await until(async()=>(await f.starts()).length>=2,'unresponsive worker restart',25000);
 const starts=await f.starts();assert(!alive(starts[0].pid));assert(alive(starts[1].pid));assert((await fs.stat(path.join(f.dir,'supervisor-events.jsonl'))).size<262144);assert((await fs.stat(path.join(f.dir,'supervisor-events.jsonl.1'))).size>=262144);
 const events=await fs.readFile(path.join(f.dir,'supervisor-events.jsonl'),'utf8');assert.match(events,/worker_unresponsive/);
});

test('Windows independent scheduled timer recovers a killed launcher, honors Disconnect, and resumes explicitly', {skip:!windows,timeout:150000},async t=>{
 const f=await fixture(t,`const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});fs.writeFileSync(state+'/descendant.json',JSON.stringify(child.pid));const keepAlive=setInterval(()=>{},1000);const {watchWindowsDeviceDrain}=await import(${JSON.stringify(drainModule)});watchWindowsDeviceDrain(state,()=>{child.once('close',()=>clearInterval(keepAlive));child.kill();});`);
 const task='PC Recovery Acceptance '+path.basename(f.dir),native=path.join(f.dir,'native/windows');
 await fs.mkdir(native,{recursive:true});await fs.mkdir(path.join(f.dir,'scripts'));await fs.copyFile(f.worker,path.join(f.dir,'scripts/start-device.mjs'));await fs.copyFile(launcher,path.join(native,'launch-device.ps1'));await fs.copyFile(lifecycle,path.join(native,'device-lifecycle.ps1'));await fs.copyFile(fileURLToPath(new URL('../native/windows/process-job.ps1',import.meta.url)),path.join(native,'process-job.ps1'));
 const call=code=>runPs(`$ErrorActionPreference='Stop'; . ${quote(lifecycle)}; ${code}`),taskArg=quote(task),stateArg=quote(f.dir);
 try {
  await call(`$xml=New-PcDeviceTaskXml -InstallRoot ${stateArg} -NodePath ${quote(process.execPath)} -StateDir ${stateArg} -TaskName ${taskArg} -StartBoundary ([DateTime]::Now.AddSeconds(3).ToString('s')); Register-ScheduledTask -TaskName ${taskArg} -Xml $xml -Force | Out-Null`);
  const first=await until(async()=>(await f.starts())[0],'initial timer launch',25000);
  // starts.jsonl is intentionally written before the worker spawns its child.
  // Observe the child receipt separately; the first write is not child readiness.
  const descendant=await until(async()=>{try{const pid=JSON.parse(await fs.readFile(path.join(f.dir,'descendant.json'),'utf8'));assert(Number.isInteger(pid)&&pid>0,'invalid descendant receipt');return alive(pid)?pid:false;}catch(error){if(error.code==='ENOENT')return false;throw error;}},'owned descendant ready');
  const events=(await fs.readFile(path.join(f.dir,'supervisor-events.jsonl'),'utf8')).trim().split('\n').map(JSON.parse),supervisorPid=events.find(e=>e.event==='supervisor_started').supervisorPid;
  const killedAt=Date.now();process.kill(supervisorPid);await until(()=>!alive(first.pid)&&!alive(descendant),'launcher death cleans process tree');
  const second=await until(async()=>(await f.starts())[1],'independent timer recovery',80000);assert.notEqual(first.pid,second.pid);t.diagnostic('Independent timer recovery after launcher kill: '+(Date.now()-killedAt)+'ms');
  await call(`1..5 | ForEach-Object { Start-ScheduledTask -TaskName ${taskArg} }`);await delay(1000);assert.equal((await f.starts()).length,2,'repeated scheduled starts created duplicate workers');
  await call(`Set-PcConnectionAction -Action Disconnect -StateDir ${stateArg} -TaskName ${taskArg}`);await until(()=>!alive(second.pid),'disconnect stops worker');assert(await fs.stat(path.join(f.dir,'CONNECTION_PAUSED')));
  // Even a manual re-enable/start cannot overrule the persistent Disconnect.
  await call(`Enable-ScheduledTask -TaskName ${taskArg} | Out-Null; Start-ScheduledTask -TaskName ${taskArg}`);await delay(2000);assert.equal((await f.starts()).length,2);
  await call(`Set-PcConnectionAction -Action Reconnect -StateDir ${stateArg} -TaskName ${taskArg}`);await until(async()=>(await f.starts()).length===3,'explicit resume');
 }catch(error){t.diagnostic(await fs.readFile(path.join(f.dir,'supervisor-events.jsonl'),'utf8').catch(()=>''));t.diagnostic(await runPs(`Get-ScheduledTaskInfo -TaskName ${taskArg} | ConvertTo-Json -Compress`));throw error;
 }finally{await runPs(`$ErrorActionPreference='Stop'; if(Get-ScheduledTask -TaskName ${taskArg} -ErrorAction SilentlyContinue){Disable-ScheduledTask -TaskName ${taskArg}|Out-Null;Stop-ScheduledTask -TaskName ${taskArg};Unregister-ScheduledTask -TaskName ${taskArg} -Confirm:$false}`);await until(async()=>(await f.starts()).every(x=>!alive(x.pid)),'scheduled fixture cleanup');}
});
