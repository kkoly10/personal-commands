import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {fileURLToPath} from 'node:url';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=await fs.readFile(path.join(root,'SOURCE.json'));
if(!/^[a-f0-9]{64}$/.test(process.argv[2]??'')||sha(bytes)!==process.argv[2])throw Error('FROZEN_SOURCE_MANIFEST_CHANGED');
const m=JSON.parse(bytes),same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
if(process.platform!=='win32'||os.hostname()!==m.hostname||!same(os.homedir(),m.userProfile)||!same(root,m.remoteRoot))throw Error('UPDATE_TARGET_CHANGED');
if(!/^[a-f0-9]{40}$/.test(m.sourceCommit)||m.expectedInstalledSource!=='1c4e7cebdd3ad5bfea8f2e9240d499fdde1063b4'||m.expectedInstalledTreeDigest!=='92473429a9a78ec2e613a6121756a3640190a69a697c561c6cabed7359d427a1')throw Error('UPDATE_SOURCE_INVALID');
if(sha(await fs.readFile(fileURLToPath(import.meta.url)))!==m.builderSha256)throw Error('FROZEN_BUILDER_CHANGED');
const seen=new Set();
for(const f of m.inventory){
 if(!/^agent\/(?:src\/|scripts\/|cli\/|protocol\/|package(?:-lock)?\.json$|native\/windows\/[^/]+\.(?:cs|ps1)$)/.test(f.path)||f.path.split('/').some(p=>!p||p==='..'||p==='.')||seen.has(f.path))throw Error('FROZEN_SOURCE_PATH_INVALID');
 seen.add(f.path);const file=path.join(root,'source',f.path),st=await fs.lstat(file),data=await fs.readFile(file);
 if(!st.isFile()||st.isSymbolicLink()||data.length!==f.bytes||sha(data)!==f.sha256)throw Error('FROZEN_SOURCE_CHANGED');
}
const previous=path.join(m.userProfile,'PersonalCommands/releases',m.expectedInstalledSource,'agent');
const {verifyCompanion,buildCompanion}=await import('./source/agent/src/companion/package.mjs');
const before=await verifyCompanion(previous);if(before.sourceCommit!==m.expectedInstalledSource||before.treeDigest!==m.expectedInstalledTreeDigest)throw Error('INSTALLED_SOURCE_CHANGED');
const digest=async file=>sha(await fs.readFile(file));
if(await digest(path.join(previous,'package-lock.json'))!==await digest(path.join(root,'source/agent/package-lock.json')))throw Error('DEPENDENCY_LOCK_CHANGED');
for(const name of ['ProcessHost.cs','UtilityAgent.cs'])if(await digest(path.join(previous,'native/windows',name))!==await digest(path.join(root,'source/agent/native/windows',name)))throw Error('PRESERVED_NATIVE_SOURCE_CHANGED');
const desktopSourceUnchanged=await digest(path.join(previous,'native/windows/DesktopAgent.cs'))===await digest(path.join(root,'source/agent/native/windows/DesktopAgent.cs'));
const nativeNames=desktopSourceUnchanged?['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe']:['ProcessHost.exe','UtilityAgent.exe'],preserved={};
for(const name of [...nativeNames.map(n=>'bin/windows/'+n),'runtime/node.exe','runtime/LICENSE'])preserved[name]=await digest(path.join(previous,name));
const composition=path.join(root,'composition');await fs.mkdir(composition);
// Build a clean tree: preserve only verified dependencies/runtime/native bytes,
// never obsolete source, config, metadata or state from the previous release.
for(const name of ['node_modules','runtime','bin/windows'])await fs.cp(path.join(previous,name),path.join(composition,name),{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
for(const f of m.inventory){const target=path.join(composition,f.path.slice(6));await fs.mkdir(path.dirname(target),{recursive:true});await fs.copyFile(path.join(root,'source',f.path),target);}
const powerShell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
let compiled='DesktopAgent source unchanged: verified native bytes retained.\n';if(!desktopSourceUnchanged)try{compiled=execFileSync(powerShell,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(composition,'scripts/build-windows-native.ps1'),'-Components','DesktopAgent'],{windowsHide:true,timeout:120000,encoding:'utf8',stdio:['ignore','pipe','pipe']});}
catch(e){await fs.writeFile(path.join(root,'native-build.stderr.log'),String(e.stderr??''),{flag:'wx'});throw Error('DESKTOP_NATIVE_BUILD_FAILED');}
await fs.writeFile(path.join(root,'native-build.stdout.log'),compiled,{flag:'wx'});
for(const [name,expected]of Object.entries(preserved))if(await digest(path.join(composition,name))!==expected)throw Error('PRESERVED_NATIVE_OR_RUNTIME_CHANGED');
const {preflightWindowsNative}=await import('./source/agent/scripts/preflight-windows-native.mjs');
const nativePreflight=await preflightWindowsNative(composition,{node:path.join(composition,'runtime/node.exe'),recordManifest:true});
const nativeManifest=JSON.parse(await fs.readFile(path.join(composition,'bin/windows/NATIVE-FEATURES.json'),'utf8'));
if(!nativePreflight.ok||!nativeManifest.desktopFeatures.includes('authorized-local-control-input-v1')||nativeManifest.desktopFeatures.includes('owner-control-ui-guard'))throw Error('AUTHORIZED_CONTROL_NATIVE_CONTRACT_MISSING');
// Check the reusable installed base again before packaging copied dependencies.
const after=await verifyCompanion(previous);if(after.treeDigest!==before.treeDigest)throw Error('INSTALLED_BASE_CHANGED_DURING_BUILD');
const output=path.join(root,'companion');
const built=await buildCompanion({root:composition,output,node:path.join(composition,'runtime/node.exe'),nodeLicense:path.join(composition,'runtime/LICENSE'),sourceCommit:m.sourceCommit,sourceDirty:false,windowsService:true});
const checked=await verifyCompanion(output);if(checked.sourceCommit!==m.sourceCommit)throw Error('BUILT_SOURCE_CHANGED');
for(const f of m.inventory){const file=path.join(output,f.path.slice(6));if(await fs.access(file).then(()=>true,()=>false)&&await digest(file)!==f.sha256)throw Error('PACKAGED_SOURCE_CHANGED');}
for(const name of ['native/windows/open-device-control.ps1','native/windows/device-lifecycle.ps1','native/windows/local-control.ps1','scripts/device-control.ps1','scripts/install-windows-device.ps1'])if(!seen.has('agent/'+name)||await digest(path.join(output,name))!==m.inventory.find(f=>f.path==='agent/'+name).sha256)throw Error('CONTROL_LAUNCH_DEPENDENCY_MISSING');
for(const [name,expected]of Object.entries(preserved))if(await digest(path.join(output,name))!==expected)throw Error('PACKAGED_PRESERVED_COMPONENT_CHANGED');
const result={sourceCommit:m.sourceCommit,sourceFilesVerified:m.inventory.length,previousSource:m.expectedInstalledSource,previousTreeDigest:before.treeDigest,nativePreflight,nativeComposition:{rebuilt:desktopSourceUnchanged?[]:['DesktopAgent.exe'],preserved,desktopSha256:await digest(path.join(output,'bin/windows/DesktopAgent.exe')),desktopSourceSha256:await digest(path.join(output,'native/windows/DesktopAgent.cs'))},protectedMaintenanceTouched:false,...built};
await fs.writeFile(path.join(root,'package-result.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({built:true,sourceCommit:m.sourceCommit,treeDigest:checked.treeDigest,nativePreflight,sourceFilesVerified:m.inventory.length}));
