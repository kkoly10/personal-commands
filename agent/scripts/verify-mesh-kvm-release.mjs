import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyCompanion} from '../src/companion/package.mjs';
import {readRuntimeProvenance} from '../src/installation/runtime-provenance.mjs';

const root=path.resolve(process.argv[2]??fileURLToPath(new URL('../',import.meta.url)));
const required=['scripts/start-mesh-kvm-sidecar.mjs','native/windows/launch-mesh-kvm-sidecar.ps1','bin/windows/MeshKvmHost.exe',
 'src/devices/mesh-kvm-sidecar.mjs','src/devices/optional-mesh-listener.mjs'];
try{
 if(process.platform!=='win32')throw Error('WINDOWS_REQUIRED');
 for(const name of required){const stat=await fs.lstat(path.join(root,name));if(!stat.isFile()||stat.isSymbolicLink())throw Error('MESH_KVM_RELEASE_INCOMPLETE');}
 const overlay=await readRuntimeProvenance(root);
 if(overlay.state==='verified'){
  if(!overlay.sourceVerified||!overlay.nativeVerified)throw Error('MESH_KVM_RELEASE_UNVERIFIED');
  console.log(JSON.stringify({ok:true,kind:'verified_runtime_overlay',sourceCommit:overlay.sourceCommit}));
 }else if(overlay.state==='unrecorded'){
  const checked=await verifyCompanion(root),meta=JSON.parse(await fs.readFile(path.join(root,'COMPANION.json'),'utf8'));
  if(meta.windowsService!==true)throw Error('MESH_KVM_RELEASE_UNVERIFIED');
  console.log(JSON.stringify({ok:true,kind:'verified_companion',sourceCommit:checked.sourceCommit??meta.sourceCommit}));
 }else throw Error('MESH_KVM_RELEASE_UNVERIFIED');
}catch(error){console.error(JSON.stringify({ok:false,code:error.message??'MESH_KVM_RELEASE_UNVERIFIED'}));process.exitCode=1;}
