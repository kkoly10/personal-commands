import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {windowsPowerShellChildEnv} from '../src/platform/windows-powershell-environment.mjs';

const source=fileURLToPath(new URL('../src/platform/windows-maintenance-cold-task.ps1',import.meta.url));
const ps=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');

test('cold task registration retains a fixed protected action and read-only owner DACL',async()=>{
 const script=await fs.readFile(source,'utf8');
 assert.match(script,/RegisterTaskDefinition\(\$TaskName,\$definition,2,\$OwnerSid,\$null,3,/);
 assert.match(script,/GetSecurityDescriptor\(7\)/);
 assert.match(script,/MAINTENANCE_COLD_TASK_ACL_CHANGED/);
 assert.match(script,/Test-AdministratorOwnedPath \$ContinuationPath/);
 assert.match(script,/Get-FileHash -LiteralPath \$ContinuationPath/);
 assert.match(script,/RestartCount=3/);
 assert.match(script,/-ExecutionPolicy Bypass -File/);
 assert.doesNotMatch(script,/Stop-Process|\.Kill\(|Set-ExecutionPolicy/);
});

test('PowerShell 5.1 rejects writable or extra Task Scheduler ACEs',{skip:process.platform!=='win32'},()=>{
 const fixture=fileURLToPath(new URL('./fixtures/windows-cold-task-acl.ps1',import.meta.url));
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-Source',source],
  {encoding:'utf8',windowsHide:true,timeout:15000,env:windowsPowerShellChildEnv(ps)});
 assert.deepEqual(JSON.parse(out.replace(/^\uFEFF/,'')),{acceptedNormalized:true,negativeCases:5});
});

test('PowerShell 5.1 accepts only the matching partial-upgrade journal for recovery',{skip:process.platform!=='win32'},()=>{
 const fixture=fileURLToPath(new URL('./fixtures/qa-windows-cold-recovery-journal.ps1',import.meta.url));
 const continuation=fileURLToPath(new URL('../scripts/continue-native-upgrade.ps1',import.meta.url));
 const scratch=path.join(os.tmpdir(),'pc-cold-journal-'+randomUUID());
 const out=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
  '-File',fixture,'-Source',continuation,'-Scratch',scratch],
 {encoding:'utf8',windowsHide:true,timeout:30000,env:windowsPowerShellChildEnv(ps)});
 assert.deepEqual(JSON.parse(out.replace(/^\uFEFF/,'')),{
  mixedJournalAccepted:true,corruptTargetRejected:true,foreignJournalRejected:true,
  ambiguousJournalRejected:true,recoveredJournalIgnored:true,matchingBatchAccepted:true,
  tamperedBatchRejected:true,ownerControlStopRejected:true,oldBrokerRestartVerified:true,changedOldBrokerRejected:true,
  rollbackCatchAccepted:true,recoveryGuidAccepted:true,failedTargetTamperRejected:true,
  targetBrokerReadyAccepted:true,stoppedTargetBrokerRejected:true,
 });
});
