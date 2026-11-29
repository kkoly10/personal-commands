import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {launchWindowsFleetAdoption} from '../src/platform/windows-fleet-adoption-handoff.mjs';
import {windowsExtendedProviders} from '../src/platform/windows-extended.mjs';
import {buildRegistry} from '../src/registry.mjs';
import {tempConfig} from './helpers.mjs';

const agent=fileURLToPath(new URL('../',import.meta.url));
const fixture={offer:'C:\\Users\\Owner\\Downloads\\signed-offer.json',accountId:'a'.repeat(64),expectedOfferSha256:'b'.repeat(64),operationId:'owned-adoption-fixture'};

test('fixed Windows fleet adoption handoff binds the exact offer and one operation',async()=>{
 const systemRoot=process.env.SystemRoot;process.env.SystemRoot??=os.tmpdir();
 try{
  const config={deviceConnectionStateDir:'C:\\Users\\Owner\\.personal-commands-device'};
  const key=createHash('sha256').update('owned-client\0'+fixture.operationId).digest('hex');
  const receipt={schemaVersion:1,operationKey:key,phase:'queued',taskName:'PersonalCommands.FleetAdopt.'+key,result:null};
  let calls=0;
  const invoke=(value=receipt,extra={})=>launchWindowsFleetAdoption(config,fixture,{clientId:'owned-client',processManager:{exec:async input=>{
   calls++;assert.equal(path.basename(input.executable).toLowerCase(),'powershell.exe');
   assert(input.args.includes(fileURLToPath(new URL('../scripts/launch-windows-existing-fleet.ps1',import.meta.url))));
   for(const bound of [fixture.offer,fixture.accountId,fixture.expectedOfferSha256,key,config.deviceConnectionStateDir])assert(input.args.includes(bound));
   return {exitCode:0,lines:[{text:JSON.stringify(value)}],...extra};
  }}});
  assert.equal((await invoke()).phase,'queued');
  assert.equal(calls,1);
  assert.equal((await invoke({...receipt,phase:'verified_supervised',result:{schemaVersion:1,operationKey:key,phase:'verified_supervised',taskName:'Personal Commands Device'}})).effectOutcome,'completed');
  assert.equal((await invoke({...receipt,phase:'verified_supervised',result:{schemaVersion:1,operationKey:key,phase:'recovery_required',taskName:'Personal Commands Device'},watchdog:{schemaVersion:1,operationKey:key,phase:'supervised_verified',taskName:'Personal Commands Device'}})).effectOutcome,'completed','the independent watchdog can prove a lost Start acknowledgement succeeded');
  assert.equal((await invoke({...receipt,phase:'rolled_back',result:{schemaVersion:1,operationKey:key,phase:'rolled_back',taskName:'Personal Commands Device'}})).effectOutcome,'not_started');
  for(const value of [{...receipt,operationKey:'f'.repeat(64)},{...receipt,taskName:'other'},{...receipt,phase:'claimed_success'},{...receipt,phase:'verified_supervised',result:{schemaVersion:1,phase:'rolled_back',taskName:'Personal Commands Device'}}])await assert.rejects(invoke(value),error=>error.code==='FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'&&error.details.operationKey===key&&error.details.effectOutcome==='unknown');
  await assert.rejects(invoke(receipt,{timedOut:true}),{code:'FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'});
  await assert.rejects(invoke('truncated JSON'),error=>error.code==='FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'&&error.details.operationKey===key);
  await assert.rejects(launchWindowsFleetAdoption(config,fixture,{clientId:'owned-client',processManager:{exec:async()=>{throw Error('ack lost after dispatch');}}}),error=>error.code==='FLEET_COLD_LAUNCH_OUTCOME_UNCERTAIN'&&error.details.operationKey===key);
  assert.equal((await invoke({...receipt,phase:'verified_supervised',result:{schemaVersion:1,operationKey:key,phase:'verified_supervised',taskName:'Personal Commands Device'}})).effectOutcome,'completed','same operation can reconcile after lost acknowledgement');
  await assert.rejects(invoke({error:{code:'FLEET_COLD_TASK_CHANGED'}},{exitCode:1}),{code:'FLEET_COLD_TASK_CHANGED'});
  await assert.rejects(launchWindowsFleetAdoption(config,{...fixture,expectedOfferSha256:'wrong'},{clientId:'owned-client',processManager:{exec:()=>{throw Error('must not launch');}}}),{code:'FLEET_COLD_EXPECTATION_INVALID'});
 }finally{if(systemRoot===undefined)delete process.env.SystemRoot;else process.env.SystemRoot=systemRoot;}
});

test('the adoption provider accepts only an allowed offer path and the registry exposes it on Windows',async()=>{
 const config=await tempConfig({platform:'win32',experimentalFleetAdoption:true,deviceConnectionStateDir:'C:\\Users\\Owner\\.personal-commands-device'});
 try{
  const provider=windowsExtendedProviders(config,{desktop:()=>{}}).find(entry=>entry.tool==='app.fleet_adopt');
  assert(provider);
  assert.equal(buildRegistry(config,{}).has('app.fleet_adopt'),true);
  assert.equal(buildRegistry({...config,platform:'darwin'},{}).has('app.fleet_adopt'),false);
  assert.equal(buildRegistry({...config,experimentalFleetAdoption:false},{}).has('app.fleet_adopt'),false);
  await assert.rejects(provider.execute({...fixture,offer:path.join(config.__root,'absent-signed-offer.json')},{processManager:{exec:()=>{throw Error('must not launch');}}}));
 }finally{await fs.rm(config.__root,{recursive:true,force:true});}
});

test('the ordinary configuration does not advertise cold adoption in agent capabilities',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-fleet-catalog-'));
 try{
  const code=`import assert from 'node:assert/strict';
   import {loadConfig} from './src/config.mjs';
   import {buildRegistry} from './src/registry.mjs';
   import {windowsExtendedProviders} from './src/platform/windows-extended.mjs';
   const config=await loadConfig();
   assert.equal(Object.hasOwn(config,'experimentalFleetAdoption'),false);
   const windows={...config,platform:'win32'};
   assert.equal(buildRegistry(windows,{}).has('app.fleet_adopt'),false);
   assert.equal(windowsExtendedProviders(windows,{desktop:()=>{}}).some(p=>p.tool==='app.fleet_adopt'),false);
   process.stdout.write('GATED');`;
  const env={...process.env,ACCESS_SCOPE:'custom',ALLOWED_ROOTS:directory,AGENT_STATE_DIR:path.join(directory,'state')};
  delete env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE;
  assert.equal(execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:agent,env,encoding:'utf8'}),'GATED');
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('cold adoption stages a watchdog before stopping the old task and retains exact rollback evidence',async()=>{
 const launch=await fs.readFile(path.join(agent,'scripts/launch-windows-existing-fleet.ps1'),'utf8');
 const adopt=await fs.readFile(path.join(agent,'scripts/adopt-windows-existing-fleet.ps1'),'utf8');
 const watch=await fs.readFile(path.join(agent,'scripts/watch-windows-existing-fleet.ps1'),'utf8');
 assert(launch.indexOf("Register-ScheduledTask -TaskName $watchName")<launch.indexOf("Start-ScheduledTask -TaskName $taskName"));
 assert(adopt.indexOf('Assert-WatchdogReady $definition')<adopt.indexOf('Disable-ScheduledTask -TaskName $taskName'));
 assert(adopt.indexOf("Write-DurableText (Join-Path $receipt 'preflight.json')")<adopt.indexOf("Invoke-Bootstrap 'commit'"));
 assert.match(launch,/New-ScheduledTaskSettingsSet -StartWhenAvailable/);
 assert.match(launch,/ExecutionTimeLimit \(\[TimeSpan\]::FromMinutes\(3\)\)/);
 assert.match(launch,/New-ScheduledTaskTrigger -Once -At \(\[DateTime\]::Now\.AddMinutes\(5\)\)/);
 assert.match(watch,/Assert-NoSelection/);
 assert.match(watch,/FLEET_COLD_WATCH_ORPHAN_UNVERIFIED/);
 assert.match(adopt,/FLEET_COLD_RUNNER_CHANGED/);
 assert.match(adopt,/GetRunningTasks\(0\)/);
 assert.match(adopt,/EnginePID/);
 assert.match(adopt,/Assert-ScheduledCaller/);
});

test('an admin-registered Limited adoption task proves its own scheduler engine despite an exited system ancestor',{skip:process.platform!=='win32'||process.env.PC_FLEET_CALLER_SCHEDULER_NATIVE!=='1',timeout:60000},()=>{
 const powershell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const script=path.join(agent,'tests/fixtures/windows-fleet-caller-scheduler.ps1');
 const result=JSON.parse(execFileSync(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script],{windowsHide:true,encoding:'utf8',timeout:55000}));
 assert.equal(result.phase,'passed');assert.equal(result.childElevated,false);
 assert.equal(result.checks.missingSystemAncestorAccepted,true);
 assert.equal(result.checks.workerAncestorRejected,true);
 assert.equal(result.checks.workerMarkerRejected,true);
 assert.equal(result.checks.spoofedTaskRejected,true);
});

test('Windows parses all three cold adoption PowerShell scripts without executing a live task',{skip:process.platform!=='win32'},()=>{
 const powershell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 for(const name of ['adopt-windows-existing-fleet.ps1','launch-windows-existing-fleet.ps1','watch-windows-existing-fleet.ps1']){
  const file=path.join(agent,'scripts',name),quoted="'"+file.replaceAll("'","''")+"'";
  const command='$tokens=$null;$errors=$null;[void][Management.Automation.Language.Parser]::ParseFile('+quoted+',[ref]$tokens,[ref]$errors);if($errors.Count){throw ($errors|Out-String)};'+ "'PARSE_OK'";
  const result=execFileSync(powershell,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,encoding:'utf8'}).trim();
  assert.equal(result,'PARSE_OK',name);
 }
});

test('Windows cold adoption function paths reject changed identity, controls and stale supervision in an owned fixture',{skip:process.platform!=='win32'},async()=>{
 const powershell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-adoption-owned-'));
 try{
  const output=execFileSync(powershell,[
   '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
   path.join(agent,'tests/fixtures/windows-fleet-cold-functions.ps1'),
   '-Runner',path.join(agent,'scripts/adopt-windows-existing-fleet.ps1'),
   '-Watchdog',path.join(agent,'scripts/watch-windows-existing-fleet.ps1'),
   '-FixtureRoot',root
  ],{windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
  const result=JSON.parse(output.trim());
  assert.equal(result.status,'PASS');
  assert.equal(result.checks,23);
  for(const name of ['supervised_accepts_exact_signed_digest','legacy_refuses_stale_old_pid','owner_controls_preserve_stop','watchdog_refuses_selected_release','watchdog_refuses_dead_child','watchdog_refuses_wrong_child_parent','watchdog_refuses_stale_status_generation'])assert(result.names.includes(name),name);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
