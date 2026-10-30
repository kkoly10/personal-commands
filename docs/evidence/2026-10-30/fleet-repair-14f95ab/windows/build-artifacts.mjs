import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';

const sourceCommit='14f95ab880e44c37c0513ad767d16d2220e2d550';
const buildRoot=path.dirname(fileURLToPath(import.meta.url)),sourceRoot=path.join(buildRoot,'source'),agentRoot=path.join(sourceRoot,'agent');
const vendor='C:/Users/Komlan/Documents/New project/outputs/shared-fleet-node-v24.22.2/windows/node-v24.22.2-win-x64';
const node=path.join(vendor,'node.exe'),nodeLicense=path.join(vendor,'LICENSE');
const installed='C:/Users/Komlan/PersonalCommands/releases/1e73dad2bcf4611f4ab1659b68e2923d9b397adf/agent';
const protectedRoot='C:/Program Files/PersonalCommandsMaintenance/S-1-5-21-1140182799-2732214060-109182170-1001';
const baselineFile='C:/Users/Komlan/Documents/New project/outputs/shared-fleet-release-readiness-20261030/win11-protected-components-1e73dad2.json';
const makensis='C:/Users/Komlan/PersonalCommands/qa/windows-installer-20261023/build-tools/nsis-3.13/makensis.exe';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const save=async(name,value)=>fs.writeFile(path.join(buildRoot,name),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
const emit=(stage,value={})=>console.log(JSON.stringify({stage,...value}));
const git=(...args)=>execFileSync('git',['-C',sourceRoot,...args],{encoding:'utf8'}).trim();
const fileRow=async(file)=>{const bytes=await fs.readFile(file);return {path:file,size:bytes.length,sha256:sha(bytes)};};
const importSource=relative=>import(pathToFileURL(path.join(sourceRoot,relative)).href);
const requireTrue=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{code});};
const commands=[];
function run(executable,args,logName,{cwd=sourceRoot}={}){
 commands.push({executable,args,cwd});
 const result=spawnSync(executable,args,{cwd,env:{...process.env,PATH:vendor+path.delimiter+process.env.PATH},encoding:'utf8',windowsHide:true,timeout:600000,maxBuffer:8*1024*1024});
 return fs.writeFile(path.join(buildRoot,logName),(result.stdout??'')+(result.stderr??''),{flag:'wx'}).then(()=>{requireTrue(!result.error&&result.status===0,'BUILD_SUBPROCESS_FAILED');return result.stdout;});
}

try{
 requireTrue(process.version==='v24.22.2'&&process.platform==='win32'&&process.arch==='x64','BUILD_RUNTIME_MISMATCH');
 requireTrue(git('rev-parse','HEAD')===sourceCommit&&!git('status','--porcelain'),'BUILD_SOURCE_NOT_FROZEN');
 const {protectedWindowsComponentPaths}=await importSource('agent/src/updates/fleet-release-publication.mjs');
 const baselineBytes=await fs.readFile(baselineFile);requireTrue(sha(baselineBytes)==='42ceee36f01ebaa05c839fef6898a74bd442120a85ecbabfe42fca9d61d8ae63','BUILD_BASELINE_CHANGED');
 const baseline=JSON.parse(baselineBytes);requireTrue(baseline.files.length===protectedWindowsComponentPaths.length,'BUILD_BASELINE_INCOMPLETE');
 const protectedRows=[];
 for(const previous of baseline.files){
  requireTrue(protectedWindowsComponentPaths.includes(previous.path),'BUILD_BASELINE_PATH_INVALID');
  const live=await fileRow(path.join(protectedRoot,previous.path)),source=await fileRow(path.join(agentRoot,previous.path));
  requireTrue(live.sha256===previous.sha256&&live.size===previous.size&&source.sha256===previous.sha256&&source.size===previous.size,'BUILD_PROTECTED_COMPONENT_DRIFT');
  protectedRows.push({...previous,actualInstalledMatched:true,sourceMatched:true});
 }
 const native=[];for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe','NATIVE-FEATURES.json']){
  const trusted=await fileRow(path.join(installed,'bin/windows',name)),copied=await fileRow(path.join(agentRoot,'bin/windows',name));requireTrue(trusted.sha256===copied.sha256,'BUILD_TRUSTED_NATIVE_DRIFT');native.push({path:'bin/windows/'+name,size:copied.size,sha256:copied.sha256,trustedInstalledMatch:true});
 }
 const input={schemaVersion:1,sourceCommit,sourceRoot,buildNodeVersion:process.version,node:await fileRow(node),nodeLicense:await fileRow(nodeLicense),packageLock:await fileRow(path.join(agentRoot,'package-lock.json')),package:await fileRow(path.join(agentRoot,'package.json')),npmCi:{command:[node,path.join(vendor,'node_modules/npm/bin/npm-cli.js'),'ci','--ignore-scripts','--no-audit','--fund=false'],log:await fileRow(path.join(buildRoot,'npm-ci.log')),exitCode:0},baselineFile,baselineSha256:sha(baselineBytes),componentBaseline:baseline,protectedRows,native};
 await save('build-inputs.json',input);emit('inputs-verified',{protectedComponents:protectedRows.length,nativeFiles:native.length});
 const payload=path.join(buildRoot,'payload');
 const built=JSON.parse(await run(node,[path.join(agentRoot,'scripts/build-companion.mjs'),'--windows-service','--output',payload,'--node',node,'--node-license',nodeLicense],'build-companion.log'));
 requireTrue(built.sourceCommit===sourceCommit&&built.sourceDirty===false&&built.nodeVersion==='v24.22.2','BUILD_COMPANION_BINDING_INVALID');await save('companion-build.json',built);emit('companion-built',{treeDigest:built.treeDigest});
 const {prepareExecutableReleasePackage,verifyExecutablePackage}=await importSource('agent/src/updates/executable-release.mjs');
 const preparation=path.join(buildRoot,'prepared');await fs.mkdir(preparation,{mode:0o700});
 const prepared=await prepareExecutableReleasePackage(payload,{directory:preparation,sourceCommit,platform:'win32',arch:'x64'});
 const verified=await verifyExecutablePackage(prepared.root,{sourceCommit,platform:'win32',arch:'x64',nativePins:null});requireTrue(verified.treeDigest===prepared.treeDigest,'BUILD_PREPARED_DRIFT');
 const release=JSON.parse(await fs.readFile(path.join(prepared.root,'RELEASE.json'),'utf8')),rows=new Map(release.files.map(row=>[row.path,row]));
 for(const previous of baseline.files){const row=rows.get(previous.path);requireTrue(row?.kind==='file'&&row.sha256===previous.sha256&&row.size===previous.size,'BUILD_PREPARED_PROTECTED_DRIFT');}
 requireTrue(rows.has('EXECUTABLE.json')&&rows.has('scripts/adopt-existing-fleet.mjs')&&rows.has('protocol/fleet-release-trust.json')&&rows.has('scripts/repair-offline-fleet.mjs')&&rows.has('src/companion/offline-fleet-repair.mjs'),'BUILD_REQUIRED_UPDATER_FILES_MISSING');
 await save('prepared-package.json',{...prepared,verified,componentBaselineDeviceId:baseline.deviceId,protectedComponentsMatched:11,profile:await fileRow(path.join(prepared.root,'EXECUTABLE.json')),release:await fileRow(path.join(prepared.root,'RELEASE.json'))});emit('prepared',{root:prepared.root,treeDigest:prepared.treeDigest});
 const {archiveCompanion}=await importSource('agent/src/companion/package.mjs'),archivePath=path.join(buildRoot,'personal-commands-14f95ab880e4-win32-x64.tar.gz');
 const archive=await archiveCompanion({root:prepared.root,output:archivePath});requireTrue(archive.treeDigest===prepared.treeDigest&&archive.sourceCommit===sourceCommit,'BUILD_ARCHIVE_BINDING_INVALID');
 const tar=path.join(process.env.SystemRoot??'C:/Windows','System32/tar.exe'),names=execFileSync(tar,['-tzf',archivePath],{encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024}).trim().split(/\r?\n/),prefix=path.basename(prepared.root);
 requireTrue(names.length>0&&names.every(name=>name===prefix+'/'||name.startsWith(prefix+'/')&&!name.split('/').includes('..')&&!name.includes('\\')),'BUILD_ARCHIVE_PATH_INVALID');
 const readback=path.join(buildRoot,'archive-readback');await fs.mkdir(readback,{mode:0o700});execFileSync(tar,['-xzf',archivePath,'-C',readback],{timeout:120000,stdio:'pipe'});
 const archiveVerified=await verifyExecutablePackage(path.join(readback,prefix),{sourceCommit,platform:'win32',arch:'x64',nativePins:null});requireTrue(archiveVerified.treeDigest===prepared.treeDigest,'BUILD_ARCHIVE_READBACK_DRIFT');
 await save('archive-build.json',{...archive,executableProfileAndTreeReadbackVerified:true,archiveEntries:names.length,readbackRoot:path.join(readback,prefix),readback:archiveVerified});emit('archive-built',{bytes:archive.bytes,sha256:archive.sha256});
 const installerOutput=path.join(buildRoot,'installer');
 const installer=JSON.parse(await run(node,[path.join(sourceRoot,'cloud/connection/scripts/build-windows-installer.mjs'),'--payload',prepared.root,'--output',installerOutput,'--makensis',makensis],'build-installer.log'));
 requireTrue(installer.sourceCommit===sourceCommit&&installer.payloadTreeDigest===prepared.treeDigest,'BUILD_INSTALLER_BINDING_INVALID');
 const installerBytes=await fileRow(installer.installer);requireTrue(installerBytes.size===installer.bytes&&installerBytes.sha256===installer.sha256,'BUILD_INSTALLER_CHANGED');
 const finalVerified=await verifyExecutablePackage(prepared.root,{sourceCommit,platform:'win32',arch:'x64',nativePins:null});requireTrue(finalVerified.treeDigest===prepared.treeDigest&&!git('status','--porcelain'),'BUILD_FINAL_SOURCE_OR_TREE_DRIFT');
 const report={schemaVersion:1,kind:'windows-shared-fleet-artifact-build-v1',sourceCommit,sourceRoot,buildRoot,nodeVersion:process.version,platform:'win32',arch:'x64',runtimeRoot:prepared.root,treeDigest:prepared.treeDigest,archivePath,...{archive:{bytes:archive.bytes,sha256:archive.sha256,treeReadbackVerified:true}},installer,componentBaseline:baseline,protectedComponentsMatched:11,sourceClean:true,lockedDependencies:true,executableProfileVerified:true,installerCompiledFromExactPreparedRoot:true,installerEmbeddedPayloadReadbackVerified:false,installed:false,published:false,localQualificationReceiptBound:false,commands,limits:['Unsigned owner-development installer; publisherAuthenticated=false.','Compiled installer has not been run, staged or installed.','Embedded installer payload extraction/readback and native installation acceptance remain pending.','Full frozen-source local qualification is owned by separate root lanes.']};
 await save('windows-artifact-build-receipt.json',report);emit('complete',{receipt:path.join(buildRoot,'windows-artifact-build-receipt.json'),runtimeRoot:prepared.root,treeDigest:prepared.treeDigest,archive,installer});
}catch(error){await save('build-failure.json',{sourceCommit,code:error.code??'BUILD_FAILED',message:String(error.message).slice(0,1000),commands});console.error(JSON.stringify({code:error.code??'BUILD_FAILED',message:String(error.message).slice(0,1000)}));process.exitCode=1;}
