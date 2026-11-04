import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {protectedWindowsComponentPaths} from '../../../agent/src/updates/fleet-release-publication.mjs';

const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const source=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);

export async function protectedFileReceipt(file){
 const stat=await fs.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>16*1024*1024)fail('RELEASE_PROTECTED_FILE_INVALID');
 return {size:stat.size,sha256:sha256(await fs.readFile(file))};
}

export function parseProtectedBaseline(bytes,{expectedSha256,deviceId}){
 if(!hex(expectedSha256)||sha256(bytes)!==expectedSha256)fail('RELEASE_PROTECTED_BASELINE_CHANGED');
 let baseline;try{baseline=JSON.parse(bytes.toString('utf8'));}catch{fail('RELEASE_PROTECTED_BASELINE_INVALID');}
 if(baseline?.schemaVersion!==1||baseline.kind!=='installed-protected-components-v1'||!uuid(deviceId)||baseline.deviceId!==deviceId||!source(baseline.sourceCommit)||!Array.isArray(baseline.files)||baseline.files.length!==protectedWindowsComponentPaths.length)fail('RELEASE_PROTECTED_BASELINE_INVALID');
 const paths=new Set(protectedWindowsComponentPaths),seen=new Set();
 for(const row of baseline.files){
  if(!row||Object.keys(row).sort().join(',')!=='path,sha256,size'||!paths.has(row.path)||seen.has(row.path)||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<1)fail('RELEASE_PROTECTED_BASELINE_INVALID');
  seen.add(row.path);
 }
 return baseline;
}

export async function verifyProtectedInputs({baseline,sourceAgent,protectedRoot}){
 const checked=[];
 for(const row of baseline.files){
  const live=await protectedFileReceipt(path.join(protectedRoot,row.path));
  if(live.sha256!==row.sha256||live.size!==row.size)fail('RELEASE_INSTALLED_PROTECTED_DRIFT');
  if(row.path!=='bin/windows/ProcessHost.exe'){
   const candidate=await protectedFileReceipt(path.join(sourceAgent,row.path));
   if(candidate.sha256!==row.sha256||candidate.size!==row.size)fail('RELEASE_SOURCE_PROTECTED_DRIFT');
  }
  checked.push(row.path);
 }
 return checked;
}

export async function preserveProtectedProcessHost({baseline,sourceAgent,protectedRoot,buildRoot}){
 const expected=baseline.files.find(row=>row.path==='bin/windows/ProcessHost.exe');
 if(!expected)fail('RELEASE_PROTECTED_BASELINE_INVALID');
 const output=path.join(sourceAgent,expected.path),live=path.join(protectedRoot,expected.path),compiled=path.join(buildRoot,'recompiled-ProcessHost.exe');
 const before=await protectedFileReceipt(live);
 if(before.sha256!==expected.sha256||before.size!==expected.size)fail('RELEASE_INSTALLED_PROTECTED_DRIFT');
 const rebuilt=await protectedFileReceipt(output);
 await fs.rename(output,compiled);
 await fs.copyFile(live,output,fs.constants.COPYFILE_EXCL);
 const copied=await protectedFileReceipt(output),liveAfter=await protectedFileReceipt(live);
 if(copied.sha256!==expected.sha256||copied.size!==expected.size||liveAfter.sha256!==expected.sha256||liveAfter.size!==expected.size)fail('RELEASE_PROTECTED_COPY_CHANGED');
 return {path:expected.path,sha256:expected.sha256,size:expected.size,recompiledSha256:rebuilt.sha256,recompiledSize:rebuilt.size,recompiledPath:compiled,installedBytesReused:true};
}

export async function verifyPreparedProtectedComponents(root,baseline){
 const inventory=JSON.parse(await fs.readFile(path.join(root,'RELEASE.json'),'utf8'));
 const rows=new Map(inventory.files?.map(row=>[row.path,row]));
 for(const expected of baseline.files){const row=rows.get(expected.path);if(row?.kind!=='file'||row.sha256!==expected.sha256||row.size!==expected.size)fail('RELEASE_PREPARED_PROTECTED_DRIFT');}
 return baseline.files.length;
}
