import test from 'node:test';
import assert from 'node:assert/strict';
import {createWindowsProtectedUpgradeVerifier} from '../src/updates/windows-protected-upgrade-readback.mjs';
import {protectedWindowsComponentPaths} from '../src/updates/protected-windows-paths.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const baseline={schemaVersion:1,kind:'installed-protected-components-v1',deviceId,sourceCommit:'a'.repeat(40),files:protectedWindowsComponentPaths.map(path=>({path,sha256:'a'.repeat(64),size:10}))};
const targetFiles=protectedWindowsComponentPaths.map(path=>({path,sha256:path.endsWith('ProcessHost.exe')?'b'.repeat(64):'a'.repeat(64),size:10}));
const context={sourceCommit:'c'.repeat(40),platform:'win32',arch:'x64',treeDigest:'d'.repeat(64),baseline,changedPaths:['bin/windows/ProcessHost.exe'],targetFiles};
function readback(){return {schemaVersion:1,kind:'windows-protected-installed-readback-v1',deviceId,observedAt:Date.now(),manifest:{sha256:'f'.repeat(64),previousManifestSha256:'e'.repeat(64),ownerSid:'S-1-5-21-1234',adminDeviceId:deviceId,adminTicketVersion:1,processHostContractVersion:2},journal:{state:'committed',oldManifestSha256:'e'.repeat(64),newManifestSha256:'f'.repeat(64),rollbackAvailable:true},files:targetFiles.map(row=>({...row,administratorOwned:true,canonicalPath:true}))};}
test('a live independent readback of every target byte and committed rollback journal qualifies the protected change',async()=>{
 let queries=0;const verify=createWindowsProtectedUpgradeVerifier({readInstalled:async query=>{queries++;assert.deepEqual(query,{deviceId,sourceCommit:context.sourceCommit,treeDigest:context.treeDigest});return readback();}});
 assert.equal(await verify(context),true);assert.equal(queries,1);
});
test('a saved assertion, missing readback, mismatched byte, torn journal or missing rollback refuses qualification',async()=>{
 assert.throws(()=>createWindowsProtectedUpgradeVerifier(),TypeError);
 assert.equal(await createWindowsProtectedUpgradeVerifier({readInstalled:async()=>{throw Error('offline');}})(context),false);
 for(const mutate of [
  r=>{r.files[0].sha256='0'.repeat(64);},
  r=>{r.files[0].administratorOwned=false;},
  r=>{r.files.pop();},
  r=>{r.journal.state='pending';},
  r=>{r.journal.newManifestSha256='0'.repeat(64);},
  r=>{r.journal.rollbackAvailable=false;},
  r=>{r.observedAt=1;},
  r=>{r.manifest.adminTicketVersion=0;},
  r=>{r.deviceId='00000000-0000-0000-0000-000000000000';}
 ]){const verify=createWindowsProtectedUpgradeVerifier({readInstalled:async()=>{const r=readback();mutate(r);return r;}});assert.equal(await verify(context),false);}
 const verify=createWindowsProtectedUpgradeVerifier({readInstalled:async()=>readback()});
 assert.equal(await verify({...context,targetFiles:targetFiles.slice(1)}),false);
 assert.equal(await verify({...context,changedPaths:['src/platform/windows-maintenance.ps1']}),false);
});
