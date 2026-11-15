import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const continuation=path.join(root,'scripts','continue-native-upgrade.ps1');
const platform=name=>path.join(root,'src','platform',name);

test('expired and cross-session refusal restore only the exact old broker under current owner controls',async()=>{
 const source=await fs.readFile(continuation,'utf8');
 const expiry=source.slice(source.indexOf('if([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge [long]$go.recoveryUntil)'),source.indexOf('$pending=Get-PendingUpdaterJournal $plan $root $sid $manifestPath'));
 const refusedStart=source.indexOf('if($plan.sessionId -ne ([Diagnostics.Process]::GetCurrentProcess().SessionId))');
 const refused=source.slice(refusedStart,source.indexOf('$refused|ConvertTo-Json -Compress;exit 0',refusedStart));
 const pending=source.slice(source.indexOf('if($null -ne $pending){'),source.indexOf('if(-not (Test-Path -LiteralPath $manifestPath)'));
 const ticketStart=source.indexOf('$ticket=Join-Path $root');
 const mainStart=source.lastIndexOf('CheckOwnerControl $context $state',ticketStart);
 const main=source.slice(mainStart,source.indexOf('if($null -eq $resultFile)',mainStart));
 for(const branch of [expiry,refused]){
  assert.match(branch,/Assert-AdminControlActive \$state/);
  assert.match(branch,/ConfirmOldBrokerAvailable \$plan \$state \$manifestPath \$oldTask/);
  assert.doesNotMatch(branch,/CheckOwnerControl \$context \$state/);
 }
 assert.match(pending,/AssertColdBatchCommitted[^\n]*\n(?:[^\n]*\n)*?\s*CheckOwnerControl \$context \$state\s*\n\s*\$null=ReserveAttempt[^\n]*\n\s*CheckOwnerControl \$context \$state/,
  'pending updater must check original Full before reserving an attempt and recheck after');
 assert.match(main,/CheckOwnerControl \$context \$state\s*\n[\s\S]*?\$attempt=ReserveAttempt/,
  'initial attempt must have a control check before reservation');
 assert.match(main,/\$attempt=ReserveAttempt[^\n]*\n[\s\S]*?do \{\s*\n\s*CheckOwnerControl \$context \$state/,
  'initial attempt rechecks controls before any target work');
 assert.match(source,/\$expired\|ConvertTo-Json -Compress;exit 0\s*}\s*\$pending=Get-PendingUpdaterJournal/,
  'an old-broker session refusal must not be preempted by a stale control hash');
 assert.match(source,/\$refused\|ConvertTo-Json -Compress;exit 0\s*}\s*CheckOwnerControl \$context \$state\s*\$ticket=/,
  'the same-session target path still requires the original control snapshot');
 assert.match(source,/function ConfirmOldBrokerAvailable\([^)]*\)\s*\{[\s\S]*?Assert-AdminControlActive \$State[\s\S]*?\$Task\.Run\(\$null\)/);
});

test('PS5.1 current Full can restore exact old broker after owner reselect; Stop and Private still refuse',{skip:process.platform!=='win32'},async t=>{
 const owned=await fs.mkdtemp(path.join(os.tmpdir(),'pc-terminal-control-owned-'));
 t.after(()=>fs.rm(owned,{recursive:true,force:true}));
 const ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const fixture=fileURLToPath(new URL('./fixtures/windows-terminal-control-recovery-fixture.ps1',import.meta.url));
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fixture,
  '-ContinuationSource',continuation,'-ReadinessSource',platform('windows-maintenance-readiness.ps1'),
  '-TicketSource',platform('windows-admin-ticket.ps1'),'-FixtureRoot',owned],{encoding:'utf8',windowsHide:true,timeout:20000});
 const result=JSON.parse(out.replace(/^\uFEFF/,''));
 for(const name of ['changedFullRecovered','stopBlocked','privateBlocked','remotePrivateBlocked','restrictedBlocked','changedBrokerBlocked','pendingAttemptsPreserved'])assert.equal(result[name],true,name);
 assert.equal(result.targetUpdaterContacted,false);
});
