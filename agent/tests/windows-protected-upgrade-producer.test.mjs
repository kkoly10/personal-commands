import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const source=path.join(root,'src','platform','windows-maintenance-cold-producer.ps1');
const runner=path.join(root,'scripts','prepare-windows-protected-upgrade.ps1');
const fixture=fileURLToPath(new URL('./fixtures/windows-protected-upgrade-producer-fixture.ps1',import.meta.url));
const retiredFixture=fileURLToPath(new URL('./fixtures/windows-retired-handoff-producer-fixture.ps1',import.meta.url));

test('producer pins exact 11 native files and cold operator package members',async()=>{
 const text=await fs.readFile(source,'utf8');
 const names=[...text.matchAll(/'payload\/(?:src\/platform|bin\/windows|scripts)\/[^']+'/g)].map(x=>x[0].slice(1,-1));
 const unique=new Set(names.filter(x=>x.includes('.ps1')||x.endsWith('.exe')));
 for(const file of ['payload/bin/windows/ProcessHost.exe','payload/src/platform/windows-maintenance-cold-task.ps1','payload/scripts/arm-native-upgrade.ps1','payload/scripts/continue-native-upgrade.ps1','payload/scripts/update-windows-maintenance.ps1'])assert.ok(unique.has(file),file);
 assert.match(text,/if\(\$names\.Count -ne 19/);
 const run=await fs.readFile(runner,'utf8');
 for(const field of ['oldManifestSha256','originalHistorySha256','ownerSid','deviceId','localId','requestId','operationId','preservationSnapshotSha256','nativeRecovery','readback-config.json','scriptSha256'])assert.ok(run.includes(field),field);
 assert.match(run,/'-NonInteractive','-WindowStyle','Hidden','-ExecutionPolicy','Bypass','-File'/);
 assert.match(run,/Assert-MaintenanceColdInitiatorGrammar/);
 const companion=await fs.readFile(path.join(root,'src','companion','package.mjs'),'utf8');
 for(const script of ['prepare-windows-protected-upgrade.ps1','arm-native-upgrade.ps1','continue-native-upgrade.ps1'])assert.ok(companion.includes(`'${script}'`),script);
 assert.match(companion,/const names=\['src'/);
});

test('PowerShell 5.1 native package readback and identity fixture',{skip:process.platform!=='win32'},async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'pc-producer-qa-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const out=execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-File',fixture,'-ProducerSource',source,'-FixtureRoot',temp],{encoding:'utf8',windowsHide:true,timeout:30000});
 const row=JSON.parse(out.replace(/^\uFEFF/,''));
 assert.equal(row.packageRows,19);assert.equal(row.invalidLocalIds,3);assert.equal(row.sourceMissingRejected,true);assert.equal(row.createOnlyPreserved,true);assert.equal(row.historyClassified,3);assert.equal(row.zeroMembersClassified,true);assert.equal(row.queueOnlyFenced,true);assert.equal(row.unexpiredUnclaimedRejected,true);assert.equal(row.existingInitiatorRejected,true);assert.equal(row.tornHistoryRejected,true);assert.equal(row.orphanClaimFrozen,true);assert.equal(row.changedOrphanRejected,true);assert.equal(row.extraOrphanFileRejected,true);assert.equal(row.targetContacted,false);assert.match(row.zipSha256,/^[a-f0-9]{64}$/);
});

test('PowerShell 5.1 retains only a verified terminal expired handoff',{skip:process.platform!=='win32'},async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'pc-retired-handoff-qa-'));t.after(()=>fs.rm(temp,{recursive:true,force:true}));
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const out=execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-File',retiredFixture,'-ProducerSource',runner,'-FixtureRoot',path.join(temp,'scratch')],{encoding:'utf8',windowsHide:true,timeout:30000});
 const row=JSON.parse(out.replace(/^\uFEFF/,''));
 for(const key of ['expiredAccepted','enabledTaskRejected','unreadyBrokerRejected','pendingOutcomeRejected','manifestDriftRejected','pendingUpdaterRejected','recoveredJournalAccepted','missingJournalRejected','priorEvidenceRetained'])assert.equal(row[key],true,key);
});
