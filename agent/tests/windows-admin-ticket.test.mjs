import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,generateKeyPairSync,randomUUID} from 'node:crypto';
import {issueAdminJobTicket} from '../../cloud/connection/src/admin-job-ticket.mjs';
import {WindowsAdmin} from '../src/platform/windows-admin.mjs';
import {jsonStable} from '../src/utils.mjs';
import {tempConfig} from './helpers.mjs';

const isWindows=process.platform==='win32';
const platform=path.resolve(import.meta.dirname,'../src/platform');
const ps=isWindows?path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):null;
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";

test('old fixed-plan enrollment refuses signed administrator job before queue dispatch',async t=>{
 const config=await tempConfig({platform:'win32'});t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
 const host=path.join(config.__root,'ProcessHost.exe');await fs.writeFile(host,'fixture only');
 const admin=new WindowsAdmin(config,{hostPath:host,probe:async()=>({platform:'win32',subjectPid:process.pid,subjectStartTicks:'123456789012345678',broker:{ready:true,storageVerified:true,installRoot:config.__root,adminTicketEnabled:false}})});
 t.after(()=>admin.close());
 const principal='a'.repeat(64),args={operationId:'owned-admin-probe',executable:'C:\\Windows\\System32\\whoami.exe',expectedExecutableSha256:'a'.repeat(64),arguments:[]};
 const requestId=randomUUID(),deviceId=randomUUID();
 await assert.rejects(admin.run(args,{ownerClientId:'hub-'+principal,actorKind:'ai',adminJob:{requestId,deviceId,principal,
  fingerprint:'b'.repeat(64),dispatchDeadline:Date.now()+30000,deadline:Date.now()+60000,
  adminTicket:'a.b',adminArgsCanonical:jsonStable(args)},assertActive:async()=>{},recheckAuthorization:async()=>{}}),{code:'ADMIN_EXECUTOR_NOT_ENROLLED'});
 assert.deepEqual(await fs.readdir(path.join(config.stateDir,'maintenance')).catch(e=>e.code==='ENOENT'?[]:Promise.reject(e)),[]);
});

test('native Windows parser accepts protected ticket, broker, helper, and enrollment scripts',{skip:!isWindows},()=>{
 for(const file of ['windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1']){
  const source=path.join(platform,file);
  const output=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',
   `$tokens=$null;$errors=$null;[Management.Automation.Language.Parser]::ParseFile(${quote(source)},[ref]$tokens,[ref]$errors)|Out-Null;if($errors.Count){$errors|Out-String;exit 1}`],{encoding:'utf8'});
  assert.equal(output.trim(),'');
 }
});

test('native ticket binds exact command and protected owner controls ignore forged stopPaths',{skip:!isWindows,timeout:30000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-admin-native-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const state=path.join(root,'state');await fs.mkdir(state);
 await fs.writeFile(path.join(state,'full-control.json'),JSON.stringify({version:1,mode:'full',noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}));
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const now=Date.now(),deviceId=randomUUID(),requestId=randomUUID(),principal='c'.repeat(64);
 const args={operationId:'owned-admin-native',executable:path.join(process.env.SystemRoot,'System32','whoami.exe'),expectedExecutableSha256:createHash('sha256').update(await fs.readFile(path.join(process.env.SystemRoot,'System32','whoami.exe'))).digest('hex'),arguments:[]};
 const job={id:requestId,deviceId,principal,tool:'system.admin.exec',args,dispatchDeadline:now+45000,deadline:now+120000};
 const ticket=issueAdminJobTicket(job,{privateKey,now});
 const request={version:2,id:createHash('sha256').update('hub-'+principal+'\0'+args.operationId).digest('hex'),ownerHash:createHash('sha256').update('hub-'+principal).digest('hex'),tool:job.tool,cloudRequestId:requestId,deviceId,principal,cloudFingerprint:'e'.repeat(64),
  adminTicket:ticket,adminArgsCanonical:jsonStable(args),dispatchDeadline:job.dispatchDeadline,deadline:job.deadline,
  stopPaths:[path.join(root,'harmless-marker')]};
 // Recompute the ticket fingerprint from the issuer's stable contract.
 const decoded=JSON.parse(Buffer.from(ticket.split('.')[0],'base64url').toString());request.cloudFingerprint=decoded.fingerprint;
 const manifest={adminTicketVersion:1,adminDeviceId:deviceId,adminPublicKey:{...publicKey.export({format:'jwk'}),alg:'RS256'}};
 const requestFile=path.join(root,'request.json'),manifestFile=path.join(root,'manifest.json'),runner=path.join(root,'check.ps1');
 await fs.writeFile(manifestFile,JSON.stringify(manifest));
 await fs.writeFile(runner,`param([string]$RequestFile,[string]$ManifestFile,[string]$State)
. ${quote(path.join(platform,'windows-maintenance-readiness.ps1'))}
. ${quote(path.join(platform,'windows-admin-ticket.ps1'))}
$request=ConvertFrom-Json (Get-Content -LiteralPath $RequestFile -Raw)
$manifest=ConvertFrom-Json (Get-Content -LiteralPath $ManifestFile -Raw)
try{$verified=Assert-AdminTicket $request $manifest ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds());Assert-AdminControlActive $State;'ACCEPT'}catch{$_.Exception.Message;exit 1}\n`);
 const run=()=>execFileSync(ps,['-NoProfile','-NonInteractive','-File',runner,'-RequestFile',requestFile,'-ManifestFile',manifestFile,'-State',state],{encoding:'utf8',timeout:10000});
 await fs.writeFile(requestFile,JSON.stringify(request));assert.match(run(),/ACCEPT/);
 const rejected=code=>{try{run();assert.fail('native check unexpectedly accepted invalid request');}catch(error){assert.match(String(error.stdout??error.message),new RegExp(code));}};
 await fs.writeFile(requestFile,JSON.stringify({...request,cloudRequestId:requestId.replace(/-[a-f0-9]{4}-[a-f0-9]{12}$/,'-'+requestId.slice(-12))}));
 rejected('ADMIN_TICKET_INVALID');
 await fs.writeFile(requestFile,JSON.stringify(request));
 await fs.writeFile(path.join(state,'KILL_SWITCH'),'owner stop');
 rejected('OWNER_CONTROL_STOPPED');
 await fs.rm(path.join(state,'KILL_SWITCH'));
 await fs.writeFile(path.join(state,'PRIVATE_HUMAN'),'owner private');rejected('OWNER_CONTROL_STOPPED');
 await fs.rm(path.join(state,'PRIVATE_HUMAN'));
 await fs.writeFile(requestFile,JSON.stringify({...request,adminArgsCanonical:jsonStable({...args,expectedExecutableSha256:'a'.repeat(64),arguments:['/priv']})}));
 rejected('ADMIN_TICKET_INVALID');
});
