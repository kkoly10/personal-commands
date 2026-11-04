import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {protectedWindowsComponentPaths} from '../../../agent/src/updates/fleet-release-publication.mjs';
import {parseProtectedBaseline,verifyProtectedInputs,preserveProtectedProcessHost,verifyPreparedProtectedComponents} from '../scripts/windows-protected-build.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const deviceId='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf';
const sourceCommit='1e73dad2bcf4611f4ab1659b68e2923d9b397adf';
async function fixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-protected-build-')),sourceAgent=path.join(root,'candidate'),protectedRoot=path.join(root,'protected'),buildRoot=path.join(root,'build');
 await fs.mkdir(buildRoot);
 const files=[];
 for(const name of protectedWindowsComponentPaths){
  const bytes=Buffer.from('trusted '+name),live=path.join(protectedRoot,name),candidate=path.join(sourceAgent,name);
  await fs.mkdir(path.dirname(live),{recursive:true});await fs.writeFile(live,bytes);
  await fs.mkdir(path.dirname(candidate),{recursive:true});await fs.writeFile(candidate,name==='bin/windows/ProcessHost.exe'?'new compiler bytes':bytes);
  files.push({path:name,sha256:hash(bytes),size:bytes.length});
 }
 const baseline={schemaVersion:1,kind:'installed-protected-components-v1',deviceId,sourceCommit,files};
 const bytes=Buffer.from(JSON.stringify(baseline));
 return {root,sourceAgent,protectedRoot,buildRoot,baseline,bytes,baselineSha256:hash(bytes)};
}

test('baseline pin, device and complete protected path set are required',async()=>{
 const f=await fixture();try{
  assert.deepEqual(parseProtectedBaseline(f.bytes,{expectedSha256:f.baselineSha256,deviceId}),f.baseline);
  assert.throws(()=>parseProtectedBaseline(f.bytes,{expectedSha256:'0'.repeat(64),deviceId}),{code:'RELEASE_PROTECTED_BASELINE_CHANGED'});
  assert.throws(()=>parseProtectedBaseline(f.bytes,{expectedSha256:f.baselineSha256,deviceId:'00000000-0000-0000-0000-000000000000'}),{code:'RELEASE_PROTECTED_BASELINE_INVALID'});
  const incomplete=Buffer.from(JSON.stringify({...f.baseline,files:f.baseline.files.slice(1)}));
  assert.throws(()=>parseProtectedBaseline(incomplete,{expectedSha256:hash(incomplete),deviceId}),{code:'RELEASE_PROTECTED_BASELINE_INVALID'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});

test('installed and source protected PowerShell drift fails before native byte reuse',async()=>{
 const f=await fixture();try{
  assert.equal((await verifyProtectedInputs(f)).length,11);
  const name=f.baseline.files[1].path;
  await fs.writeFile(path.join(f.sourceAgent,name),'changed');
  await assert.rejects(verifyProtectedInputs(f),{code:'RELEASE_SOURCE_PROTECTED_DRIFT'});
  await fs.writeFile(path.join(f.sourceAgent,name),await fs.readFile(path.join(f.protectedRoot,name)));
  await fs.writeFile(path.join(f.protectedRoot,name),'changed');
  await assert.rejects(verifyProtectedInputs(f),{code:'RELEASE_INSTALLED_PROTECTED_DRIFT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});

test('recompiled ProcessHost is retained as diagnostic and trusted installed bytes are inventoried',async()=>{
 const f=await fixture();try{
  const receipt=await preserveProtectedProcessHost(f);
  assert.equal(receipt.installedBytesReused,true);
  assert.equal(receipt.sha256,f.baseline.files[0].sha256);
  assert.equal(hash(await fs.readFile(path.join(f.sourceAgent,receipt.path))),receipt.sha256);
  assert.equal((await fs.readFile(receipt.recompiledPath,'utf8')),'new compiler bytes');
  const release={files:f.baseline.files.map(row=>({path:row.path,kind:'file',sha256:row.sha256,size:row.size}))};
  await fs.writeFile(path.join(f.sourceAgent,'RELEASE.json'),JSON.stringify(release));
  assert.equal(await verifyPreparedProtectedComponents(f.sourceAgent,f.baseline),11);
  release.files[0].sha256='0'.repeat(64);await fs.writeFile(path.join(f.sourceAgent,'RELEASE.json'),JSON.stringify(release));
  await assert.rejects(verifyPreparedProtectedComponents(f.sourceAgent,f.baseline),{code:'RELEASE_PREPARED_PROTECTED_DRIFT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
