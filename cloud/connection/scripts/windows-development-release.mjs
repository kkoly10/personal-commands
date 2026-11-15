// Owner development release: build from one clean Windows commit, inspect a
// nonactivating stage, prepare static files, then verify their public bytes.
// No command here activates or updates a connected device.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {installerDownload} from '../public/setup/windows-release.mjs';
import {parseProtectedBaseline,verifyProtectedInputs,preserveProtectedProcessHost,verifyPreparedProtectedComponents} from './windows-protected-build.mjs';

const scriptRoot=fileURLToPath(new URL('../../../',import.meta.url));
const sourcePattern=/^[a-f0-9]{40}$/;
const digestPattern=/^[a-f0-9]{64}$/;
const maximumInstallerBytes=100*1024*1024;
const controlNames=['cloud-connection.dpapi','cloud-service.dpapi','connection.dpapi','mesh-recovery.dpapi','CONNECTION_PAUSED','runtime/full-control.json','runtime/owner-settings.json','runtime/KILL_SWITCH','runtime/PRIVATE_HUMAN','runtime/PRIVATE_REMOTE.json','runtime/CONNECTION_PAUSED'];
const fail=(code,message=code)=>{throw Object.assign(Error(message),{code});};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const isContained=(parent,child)=>child===parent||child.startsWith(parent+path.sep);

function requireAbsolute(value,name){if(typeof value!=='string'||!path.isAbsolute(value)||/[\x00-\x1f]/.test(value))fail('RELEASE_PATH_INVALID',name+' must be an absolute path.');return path.resolve(value);}
function run(executable,args,{cwd,timeout=600000}={}){
 const result=spawnSync(executable,args,{cwd,encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024});
 if(result.error||result.status!==0)fail('RELEASE_COMMAND_FAILED',`${path.basename(executable)} exited ${result.status??result.error?.code??'unknown'}: ${String(result.stderr??result.stdout??'').slice(-1200)}`);
 return result.stdout.trim();
}
async function readJson(file){return JSON.parse(await fs.readFile(file,'utf8'));}
async function exists(file){return fs.lstat(file).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});}
async function fileReceipt(file){
 const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maximumInstallerBytes)fail('RELEASE_FILE_INVALID');
 const hash=createHash('sha256');for await(const chunk of (await fs.open(file)).createReadStream())hash.update(chunk);
 return {bytes:stat.size,sha256:hash.digest('hex')};
}
async function writeReceipt(file,value){await fs.writeFile(file,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});}
function assertWindows(){if(process.platform!=='win32'||process.arch!=='x64')fail('WINDOWS_X64_BUILD_HOST_REQUIRED');}
function git(source,gitExe,...args){return run(gitExe,['-C',source,...args],{cwd:source,timeout:30000});}
async function assertSource(source,expected,gitExe){
 if(!sourcePattern.test(expected)||git(source,gitExe,'rev-parse','HEAD')!==expected||git(source,gitExe,'status','--porcelain','--untracked-files=normal'))fail('RELEASE_SOURCE_NOT_FROZEN');
 if(await fs.realpath(source)!==await fs.realpath(scriptRoot))fail('RELEASE_SCRIPT_SOURCE_MISMATCH');
}
function assertProtectedRoot(protectedRoot,powershell,source,files){
 // The protected bytes are read from the actual administrator-owned broker,
 // never from a caller-controlled copy of an EXE or a development checkout.
 const paths=[protectedRoot,path.join(protectedRoot,'bin'),path.join(protectedRoot,'bin/windows'),path.join(protectedRoot,'src'),path.join(protectedRoot,'src/platform'),...files.map(row=>path.join(protectedRoot,row.path))];
 const input=Buffer.from(JSON.stringify({root:protectedRoot,readiness:path.join(source,'agent/src/platform/windows-maintenance-readiness.ps1'),paths})).toString('base64');
 const script=`$ErrorActionPreference='Stop'; $i=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${input}')) | ConvertFrom-Json; . $i.readiness; $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $expected=Join-Path ([Environment]::GetFolderPath([Environment+SpecialFolder]::ProgramFiles)) ('PersonalCommandsMaintenance\\'+$sid); if([IO.Path]::GetFullPath($i.root) -ine $expected){throw 'RELEASE_PROTECTED_ROOT_INVALID'}; foreach($p in $i.paths){if(-not (Test-AdministratorOwnedPath $p)){throw 'RELEASE_PROTECTED_ACL_INVALID'}}; 'RELEASE_PROTECTED_ACL_VERIFIED'`;
 if(run(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')])!=='RELEASE_PROTECTED_ACL_VERIFIED')fail('RELEASE_PROTECTED_ACL_INVALID');
}
function assertInstaller(report,sourceCommit,treeDigest){
 if(report?.sourceCommit!==sourceCommit||report.payloadTreeDigest!==treeDigest||report.publisherAuthenticated!==false||report.distribution!=='development'||!digestPattern.test(report.sha256)||!Number.isSafeInteger(report.bytes)||report.bytes<1||report.bytes>maximumInstallerBytes||path.basename(report.installer)!==`PersonalCommands-Setup-${sourceCommit.slice(0,12)}-x64.exe`)fail('RELEASE_INSTALLER_RECEIPT_INVALID');
}
async function verifyInstaller(report,sourceCommit,treeDigest){
 assertInstaller(report,sourceCommit,treeDigest);
 const actual=await fileReceipt(report.installer);
 if(actual.bytes!==report.bytes||actual.sha256!==report.sha256)fail('RELEASE_INSTALLER_BYTES_CHANGED');
 const handle=await fs.open(report.installer);try{const header=Buffer.alloc(128);await handle.read(header,0,128,0);const offset=header.readUInt32LE(0x3c);if(header.toString('ascii',0,2)!=='MZ'||offset>1024*1024)fail('RELEASE_INSTALLER_PE_INVALID');const pe=Buffer.alloc(4);await handle.read(pe,0,4,offset);if(pe.toString('ascii')!=='PE\0\0')fail('RELEASE_INSTALLER_PE_INVALID');}finally{await handle.close();}
}

export async function buildWindowsDevelopmentRelease({source=scriptRoot,expectedSource,buildRoot,node,nodeLicense,makensis,npmCli,powershell,gitExe,protectedBaseline,protectedBaselineSha256,protectedRoot,baselineSourceRepo,expectedDeviceId}={}){
 assertWindows();source=requireAbsolute(source,'source');buildRoot=requireAbsolute(buildRoot,'buildRoot');node=requireAbsolute(node,'node');nodeLicense=requireAbsolute(nodeLicense,'nodeLicense');makensis=requireAbsolute(makensis,'makensis');
 if(isContained(source,buildRoot)||isContained(buildRoot,source)||await exists(buildRoot))fail('RELEASE_BUILD_ROOT_UNSAFE');
 gitExe=gitExe??path.join(process.env.ProgramFiles??'C:\\Program Files','Git/cmd/git.exe');
 gitExe=requireAbsolute(gitExe,'git');
 await assertSource(source,expectedSource,gitExe);
 npmCli=requireAbsolute(npmCli??path.join(path.dirname(node),'node_modules/npm/bin/npm-cli.js'),'npmCli');
 powershell=requireAbsolute(powershell??path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),'powershell');
 for(const file of [node,nodeLicense,makensis,npmCli,powershell])if(!await exists(file))fail('RELEASE_BUILD_TOOL_MISSING',file);
 if(run(node,['--version'])!==process.version||!/^v24\./.test(process.version)||!/^v3\.\d+$/.test(run(makensis,['/VERSION'])))fail('RELEASE_BUILD_TOOL_VERSION');
 protectedBaseline=requireAbsolute(protectedBaseline,'protectedBaseline');protectedRoot=requireAbsolute(protectedRoot,'protectedRoot');baselineSourceRepo=requireAbsolute(baselineSourceRepo,'baselineSourceRepo');
 const baselineBytes=await fs.readFile(protectedBaseline),baseline=parseProtectedBaseline(baselineBytes,{expectedSha256:protectedBaselineSha256,deviceId:expectedDeviceId});
 assertProtectedRoot(protectedRoot,powershell,source,baseline.files);
 const agent=path.join(source,'agent');
 const protectedChecked=await verifyProtectedInputs({baseline,sourceAgent:agent,protectedRoot});
 if(git(baselineSourceRepo,gitExe,'cat-file','-t',baseline.sourceCommit)!=='commit')fail('RELEASE_BASELINE_SOURCE_MISSING');
 const processHostSource='agent/native/windows/ProcessHost.cs';
 const baselineSourceBlob=git(baselineSourceRepo,gitExe,'rev-parse',`${baseline.sourceCommit}:${processHostSource}`);
 const candidateSourceBlob=git(source,gitExe,'hash-object',path.join(source,processHostSource));
 if(!sourcePattern.test(baselineSourceBlob)||candidateSourceBlob!==baselineSourceBlob)fail('RELEASE_PROTECTED_SOURCE_CHANGED');
 await fs.mkdir(buildRoot,{mode:0o700});
 run(node,[npmCli,'ci','--ignore-scripts','--no-audit','--fund=false'],{cwd:agent});
 // This module loads the locked `tar` dependency. Import only after npm ci in
 // a clean producer checkout; an installed agent's node_modules is not input.
 const {prepareExecutableReleasePackage,verifyExecutablePackage}=await import('../../../agent/src/updates/executable-release.mjs');
 run(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(agent,'scripts/build-windows-native.ps1')],{cwd:agent});
 const processHost=await preserveProtectedProcessHost({baseline,sourceAgent:agent,protectedRoot,buildRoot});
 run(node,[path.join(agent,'scripts/preflight-windows-native.mjs'),'--record-manifest'],{cwd:agent});
 await assertSource(source,expectedSource,gitExe);
 const payload=path.join(buildRoot,'payload');
 const companion=JSON.parse(run(node,[path.join(agent,'scripts/build-companion.mjs'),'--windows-service','--output',payload,'--node',node,'--node-license',nodeLicense],{cwd:agent}));
 if(companion.sourceCommit!==expectedSource||companion.sourceDirty!==false)fail('RELEASE_COMPANION_BINDING_INVALID');
 const preparedDirectory=path.join(buildRoot,'prepared');await fs.mkdir(preparedDirectory,{mode:0o700});
 const prepared=await prepareExecutableReleasePackage(payload,{directory:preparedDirectory,sourceCommit:expectedSource,platform:'win32',arch:'x64'});
 const verified=await verifyExecutablePackage(prepared.root,{sourceCommit:expectedSource,platform:'win32',arch:'x64',nativePins:null});
 if(verified.treeDigest!==prepared.treeDigest)fail('RELEASE_PREPARED_TREE_CHANGED');
 const protectedPrepared=await verifyPreparedProtectedComponents(prepared.root,baseline);
 const installer=JSON.parse(run(node,[path.join(source,'cloud/connection/scripts/build-windows-installer.mjs'),'--payload',prepared.root,'--output',path.join(buildRoot,'installer'),'--makensis',makensis],{cwd:source}));
 await verifyInstaller(installer,expectedSource,prepared.treeDigest);
 if((await verifyExecutablePackage(prepared.root,{sourceCommit:expectedSource,platform:'win32',arch:'x64',nativePins:null})).treeDigest!==prepared.treeDigest)fail('RELEASE_PREPARED_TREE_CHANGED');
 await assertSource(source,expectedSource,gitExe);
 const receipt={schemaVersion:1,kind:'windows-development-build-v1',sourceCommit:expectedSource,nodeVersion:process.version,preparedRoot:prepared.root,preparedTreeDigest:prepared.treeDigest,installer,protectedReuse:{schemaVersion:1,kind:'windows-protected-byte-reuse-v1',deviceId:expectedDeviceId,baselineSourceCommit:baseline.sourceCommit,baselineSha256:protectedBaselineSha256,processHostSourceBlob:baselineSourceBlob,processHost,checkedComponents:protectedChecked.length,preparedComponents:protectedPrepared,protectedRoot,baselineFile:protectedBaseline,liveProtectedRootChanged:false},sourceClean:true,installed:false,published:false};
 await writeReceipt(path.join(buildRoot,'windows-build-receipt.json'),receipt);
 return receipt;
}

export function verifiedTaskSnapshot(result){
 if(result.error||result.status!==0||typeof result.stdout!=='string'||!/<Task(?:\s|>)/.test(result.stdout))fail('RELEASE_TASK_SNAPSHOT_FAILED');
 return {xmlSha256:digest(Buffer.from(result.stdout,'utf8'))};
}
async function taskAndControls(){
 const schtasks=path.join(process.env.SystemRoot??'C:\\Windows','System32/schtasks.exe');
 const task=spawnSync(schtasks,['/Query','/TN','Personal Commands Device','/XML'],{encoding:'utf8',windowsHide:true,timeout:30000});
 const verifiedTask=verifiedTaskSnapshot(task);
 if(!process.env.USERPROFILE)fail('RELEASE_USER_PROFILE_MISSING');
 const state=path.join(process.env.USERPROFILE,'.personal-commands-device');
 const files={};
 for(const name of controlNames){const file=path.join(state,name);if(!await exists(file)){files[name]=null;continue;}const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail('RELEASE_CONTROL_SNAPSHOT_INVALID');files[name]=(await fileReceipt(file)).sha256;}
 return {task:verifiedTask,controls:files};
}

export async function stageWindowsDevelopmentRelease({buildReceipt,stageRoot}={}){
 assertWindows();buildReceipt=requireAbsolute(buildReceipt,'buildReceipt');stageRoot=requireAbsolute(stageRoot,'stageRoot');
 const [{verifyExecutablePackage},{verifyCompanion}]=await Promise.all([import('../../../agent/src/updates/executable-release.mjs'),import('../../../agent/src/companion/package.mjs')]);
 const built=await readJson(buildReceipt),sourceCommit=built.sourceCommit;
 if(built.kind!=='windows-development-build-v1'||!sourcePattern.test(sourceCommit)||!digestPattern.test(built.preparedTreeDigest)||built.sourceClean!==true)fail('RELEASE_BUILD_RECEIPT_INVALID');
 if(built.protectedReuse?.kind!=='windows-protected-byte-reuse-v1'||built.protectedReuse.checkedComponents!==11||built.protectedReuse.preparedComponents!==11||built.protectedReuse.processHost?.installedBytesReused!==true||built.protectedReuse.liveProtectedRootChanged!==false)fail('RELEASE_PROTECTED_REUSE_RECEIPT_INVALID');
 await verifyInstaller(built.installer,sourceCommit,built.preparedTreeDigest);
 const prepared=await verifyExecutablePackage(built.preparedRoot,{sourceCommit,platform:'win32',arch:'x64',nativePins:null});
 if(prepared.treeDigest!==built.preparedTreeDigest)fail('RELEASE_PREPARED_TREE_CHANGED');
 const baseline=parseProtectedBaseline(await fs.readFile(built.protectedReuse.baselineFile),{expectedSha256:built.protectedReuse.baselineSha256,deviceId:built.protectedReuse.deviceId});
 await verifyPreparedProtectedComponents(built.preparedRoot,baseline);
 if(!process.env.USERPROFILE)fail('RELEASE_USER_PROFILE_MISSING');
 const defaultRoot=path.join(process.env.USERPROFILE,'PersonalCommands','releases',sourceCommit);
 if(await exists(stageRoot)||stageRoot!==defaultRoot&&await exists(defaultRoot))fail('RELEASE_STAGE_ROOT_EXISTS');
 const before=await taskAndControls();
 const result=spawnSync(built.installer.installer,['/S','/STAGEONLY',`/D=${stageRoot}`],{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4*1024*1024});
 if(result.error||result.status!==0)fail('RELEASE_STAGE_FAILED',`Installer stage exited ${result.status??result.error?.code??'unknown'}`);
 const roots=[...new Set([stageRoot,defaultRoot])],created=[];
 for(const root of roots)if(await exists(path.join(root,'agent')))created.push(root);
 if(created.length!==1)fail('RELEASE_STAGE_LOCATION_UNCERTAIN');
 const actualRoot=path.join(created[0],'agent');
 const verified=await verifyExecutablePackage(actualRoot,{sourceCommit,platform:'win32',arch:'x64',nativePins:null});
 const companion=await verifyCompanion(actualRoot);
 if(verified.treeDigest!==built.preparedTreeDigest||companion.sourceCommit!==sourceCommit||companion.sourceDirty!==false)fail('RELEASE_STAGE_TREE_MISMATCH');
 await verifyPreparedProtectedComponents(actualRoot,baseline);
 const after=await taskAndControls();if(JSON.stringify(after)!==JSON.stringify(before))fail('RELEASE_STAGE_CHANGED_LIVE_CONTROL');
 const receipt={schemaVersion:1,kind:'windows-development-stage-v1',sourceCommit,installerSha256:built.installer.sha256,preparedTreeDigest:built.preparedTreeDigest,requestedRoot:stageRoot,actualRoot,protectedComponentsMatched:baseline.files.length,protectedBaselineSha256:built.protectedReuse.baselineSha256,taskAndControlsUnchanged:true,stageOnly:true,qualified:true,installed:false};
 await writeReceipt(path.join(path.dirname(buildReceipt),'windows-stage-receipt.json'),receipt);
 return receipt;
}

export function developmentManifest(built,stage){
 if(built?.kind!=='windows-development-build-v1'||built.sourceClean!==true||built.installed!==false||built.protectedReuse?.kind!=='windows-protected-byte-reuse-v1'||built.protectedReuse.checkedComponents!==11||built.protectedReuse.preparedComponents!==11||built.protectedReuse.processHost?.installedBytesReused!==true||stage?.kind!=='windows-development-stage-v1'||stage.qualified!==true||stage.stageOnly!==true||stage.installed!==false||stage.taskAndControlsUnchanged!==true||stage.protectedComponentsMatched!==11||stage.protectedBaselineSha256!==built.protectedReuse.baselineSha256||built.sourceCommit!==stage.sourceCommit||built.preparedTreeDigest!==stage.preparedTreeDigest||built.installer.sha256!==stage.installerSha256)fail('RELEASE_STAGE_EVIDENCE_INVALID');
 const {sourceCommit,preparedTreeDigest,installer,nodeVersion}=built;assertInstaller(installer,sourceCommit,preparedTreeDigest);
 return {schemaVersion:1,channel:'development',file:path.basename(installer.installer),sourceCommit,payloadTreeDigest:preparedTreeDigest,bytes:installer.bytes,sha256:installer.sha256,architecture:'x64',minimumOS:'Windows 10',nodeVersion:nodeVersion.replace(/^v/,''),publisherAuthenticated:false,windows10Qualified:false,graphicalInstallationQualified:false};
}

function replaceExactlyOnce(value,needle,replacement){
 const first=value.indexOf(needle);if(first<0||value.indexOf(needle,first+needle.length)>=0)fail('RELEASE_PAGE_TEMPLATE_DRIFT');
 return value.slice(0,first)+replacement+value.slice(first+needle.length);
}
export function updatedDownloadPage(page,previous,next){
 let result=page;
 result=replaceExactlyOnce(result,`href="/setup/${previous.file}"`,`href="/setup/${next.file}"`);
 result=replaceExactlyOnce(result,previous.sha256,next.sha256);
 result=replaceExactlyOnce(result,`Source ${previous.sourceCommit.slice(0,12)}`,`Source ${next.sourceCommit.slice(0,12)}`);
 result=replaceExactlyOnce(result,`${(previous.bytes/1e6).toFixed(1)} MB · Windows 10 or later, 64-bit`,`${(next.bytes/1e6).toFixed(1)} MB · Windows 10 or later, 64-bit`);
 const paragraph=/<p><strong>This is an unsigned development installer\.<\/strong>[^<]*<\/p>/;
 if(!paragraph.test(result))fail('RELEASE_PAGE_TEMPLATE_DRIFT');
 return result.replace(paragraph,'<p><strong>This is an unsigned development installer.</strong> The exact installer payload passed a nonactivating stage-only check on Windows 10. This does not qualify a graphical installation, a completed Windows 10 installation, publisher signing, or automatic update delivery. If Windows blocks it, keep the exact message for diagnosis; this page does not ask you to disable protections.</p>');
}

async function optionalText(file){return fs.readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});}
async function removeOwned(file,{sha256}={}){
 if(!await exists(file))return;
 const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())fail('RELEASE_PUBLICATION_CONFLICT');
 if(sha256&&(await fileReceipt(file)).sha256!==sha256)fail('RELEASE_PUBLICATION_CONFLICT');
 await fs.unlink(file);
}
async function restoreText(file,contents,suffix){
 const temporary=file+'.rollback-'+suffix;
 await removeOwned(temporary);
 await fs.writeFile(temporary,contents,{flag:'wx'});
 await fs.rename(temporary,file);
}
function publicationPaths(publicDir,receiptDir,next){
 const setup=path.join(publicDir,'setup'),current=path.join(setup,'windows-development-release.json'),page=path.join(publicDir,'download/windows/index.html'),suffix=next.sourceCommit.slice(0,12);
 return {current,page,destination:path.join(setup,next.file),versioned:path.join(setup,`windows-development-release-${suffix}.json`),copyPending:path.join(setup,`.pc-${suffix}-installer.pending`),manifestPending:current+'.pc-'+suffix+'.pending',pagePending:page+'.pc-'+suffix+'.pending',journal:path.join(receiptDir,'windows-publication-journal.json'),receipt:path.join(receiptDir,'windows-publication-receipt.json'),suffix};
}
function publicationReceipt(journal){return {schemaVersion:1,kind:'windows-development-publication-v1',sourceCommit:journal.manifest.sourceCommit,manifest:journal.manifest,previous:journal.previous,localBytesVerified:true,httpsVerified:false,productionPublished:false};}
async function processCreationIdentity(pid){
 if(!Number.isSafeInteger(pid)||pid<1)fail('RELEASE_PROCESS_IDENTITY_INVALID');
 if(process.platform==='win32'){
  const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const command=`$ErrorActionPreference='Stop';try{$p=[System.Diagnostics.Process]::GetProcessById(${pid});$p.StartTime.ToUniversalTime().Ticks.ToString()}catch [System.ArgumentException]{'ABSENT'}`;
  const result=spawnSync(powershell,['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true,timeout:30000});
  if(result.error||result.status!==0)fail('RELEASE_PROCESS_IDENTITY_UNAVAILABLE');
  const value=result.stdout.trim();if(value==='ABSENT')return null;
  if(!/^\d{15,20}$/.test(value))fail('RELEASE_PROCESS_IDENTITY_UNAVAILABLE');
  return 'windows-start-ticks:'+value;
 }
 const result=spawnSync('/bin/ps',['-p',String(pid),'-o','lstart='],{encoding:'utf8',timeout:30000});
 if(result.error||result.status!==0&&result.status!==1)fail('RELEASE_PROCESS_IDENTITY_UNAVAILABLE');
 if(result.status===1)return null;
 const value=result.stdout.trim();if(!value)fail('RELEASE_PROCESS_IDENTITY_UNAVAILABLE');
 return 'ps-start:'+value;
}
async function verifyLocalPublication(paths,journal){
 if(await fs.readFile(paths.current,'utf8')!==journal.afterManifest||await fs.readFile(paths.page,'utf8')!==journal.afterPage||await fs.readFile(paths.versioned,'utf8')!==journal.afterManifest)fail('RELEASE_PUBLICATION_INCOMPLETE');
 const actual=await fileReceipt(paths.destination);if(actual.bytes!==journal.manifest.bytes||actual.sha256!==journal.manifest.sha256)fail('RELEASE_PUBLICATION_INCOMPLETE');
}
async function reconcilePublication(paths,journal){
 const current=await optionalText(paths.current),page=await optionalText(paths.page);
 if(![journal.beforeManifest,journal.afterManifest].includes(current)||![journal.beforePage,journal.afterPage].includes(page))fail('RELEASE_PUBLICATION_CONFLICT');
 const published=await exists(paths.receipt);
 if(published){
  const receipt=await readJson(paths.receipt);
  if(JSON.stringify(receipt)!==JSON.stringify(publicationReceipt(journal)))fail('RELEASE_PUBLICATION_CONFLICT');
  await verifyLocalPublication(paths,journal);return receipt;
 }
 const complete=current===journal.afterManifest&&page===journal.afterPage&&await optionalText(paths.versioned)===journal.afterManifest&&await exists(paths.destination);
 if(complete){await verifyLocalPublication(paths,journal);await writeReceipt(paths.receipt,publicationReceipt(journal));await removeOwned(paths.copyPending);await removeOwned(paths.manifestPending);await removeOwned(paths.pagePending);return publicationReceipt(journal);}
 if(current===journal.afterManifest)await restoreText(paths.current,journal.beforeManifest,paths.suffix);
 if(page===journal.afterPage)await restoreText(paths.page,journal.beforePage,paths.suffix);
 await removeOwned(paths.destination,{sha256:journal.manifest.sha256});
 for(const file of [paths.versioned,paths.copyPending,paths.manifestPending,paths.pagePending])await removeOwned(file);
 return null;
}

// The journal lives beside the external build receipt, not in the website.
// All static candidates are preflighted before it is written. On retry an
// interrupted publication is either completed from exact bytes or rolled back
// to its original pointers before another copy begins.
export async function prepareStaticPublication({publicDir,receiptDir,candidate,manifest,beforePublish=async()=>{},onStep=async()=>{},processIdentity=processCreationIdentity}){
 publicDir=requireAbsolute(publicDir,'publicDir');receiptDir=requireAbsolute(receiptDir,'receiptDir');candidate=requireAbsolute(candidate,'candidate');
 if(!sourcePattern.test(manifest?.sourceCommit??'')||!digestPattern.test(manifest?.sha256??'')||manifest.file!==`PersonalCommands-Setup-${manifest.sourceCommit.slice(0,12)}-x64.exe`||!Number.isSafeInteger(manifest.bytes)||manifest.bytes<1||manifest.bytes>maximumInstallerBytes)fail('RELEASE_PUBLICATION_INPUT_INVALID');
 installerDownload(manifest);
 const actualCandidate=await fileReceipt(candidate);if(actualCandidate.bytes!==manifest.bytes||actualCandidate.sha256!==manifest.sha256)fail('RELEASE_PUBLIC_COPY_CHANGED');
 const paths=publicationPaths(publicDir,receiptDir,manifest);
 let journal;
 if(await exists(paths.journal)){
  journal=await readJson(paths.journal);
  if(journal.schemaVersion!==1||journal.kind!=='windows-development-publication-journal-v1'||!Number.isSafeInteger(journal.ownerPid)||journal.ownerPid<1||typeof journal.ownerIdentity!=='string'||!journal.ownerIdentity||JSON.stringify(journal.manifest)!==JSON.stringify(manifest)||journal.candidate!==candidate||journal.afterManifest!==JSON.stringify(manifest,null,2)+'\n'||JSON.stringify(JSON.parse(journal.beforeManifest))!==JSON.stringify(journal.previous)||journal.afterPage!==updatedDownloadPage(journal.beforePage,journal.previous,manifest))fail('RELEASE_PUBLICATION_JOURNAL_CONFLICT');
  installerDownload(journal.previous);
  const priorBytes=await fileReceipt(path.join(publicDir,'setup',journal.previous.file));
  if(priorBytes.bytes!==journal.previous.bytes||priorBytes.sha256!==journal.previous.sha256)fail('RELEASE_PREVIOUS_ARTIFACT_CHANGED');
  if(!await exists(paths.receipt)){
   const observed=await processIdentity(journal.ownerPid);
   if(observed===journal.ownerIdentity&&journal.ownerPid!==process.pid)fail('RELEASE_PUBLICATION_IN_PROGRESS');
  }
  const completed=await reconcilePublication(paths,journal);if(completed)return completed;
 }else{
  const beforeManifest=await fs.readFile(paths.current,'utf8'),previous=JSON.parse(beforeManifest),beforePage=await fs.readFile(paths.page,'utf8');
  installerDownload(previous);
  const priorBytes=await fileReceipt(path.join(publicDir,'setup',previous.file));
  if(priorBytes.bytes!==previous.bytes||priorBytes.sha256!==previous.sha256)fail('RELEASE_PREVIOUS_ARTIFACT_CHANGED');
  const afterManifest=JSON.stringify(manifest,null,2)+'\n',afterPage=updatedDownloadPage(beforePage,previous,manifest);
  for(const file of [paths.destination,paths.versioned,paths.copyPending,paths.manifestPending,paths.pagePending,paths.receipt])if(await exists(file))fail('RELEASE_PUBLIC_ARTIFACT_EXISTS');
  await beforePublish();
  const ownerIdentity=await processIdentity(process.pid);
  if(typeof ownerIdentity!=='string'||!ownerIdentity)fail('RELEASE_PROCESS_IDENTITY_UNAVAILABLE');
  journal={schemaVersion:1,kind:'windows-development-publication-journal-v1',ownerPid:process.pid,ownerIdentity,candidate,manifest,previous,beforeManifest,beforePage,afterManifest,afterPage};
  await writeReceipt(paths.journal,journal);
 }
 // Reconciliation may have restored the old pointers; prove the checkout is
 // back at the independently reviewed source before restarting publication.
 await beforePublish();
 if(await fs.readFile(paths.current,'utf8')!==journal.beforeManifest||await fs.readFile(paths.page,'utf8')!==journal.beforePage)fail('RELEASE_PUBLICATION_CONFLICT');
 for(const file of [paths.destination,paths.versioned,paths.copyPending,paths.manifestPending,paths.pagePending,paths.receipt])if(await exists(file))fail('RELEASE_PUBLICATION_CONFLICT');
 try{
  await fs.copyFile(candidate,paths.copyPending,fs.constants.COPYFILE_EXCL);
  if((await fileReceipt(paths.copyPending)).sha256!==manifest.sha256)fail('RELEASE_PUBLIC_COPY_CHANGED');
  await onStep('copy');
  await fs.link(paths.copyPending,paths.destination);await removeOwned(paths.copyPending,{sha256:manifest.sha256});
  await onStep('artifact');
  await fs.writeFile(paths.versioned,journal.afterManifest,{flag:'wx'});await onStep('versioned');
  await fs.writeFile(paths.manifestPending,journal.afterManifest,{flag:'wx'});
  await fs.writeFile(paths.pagePending,journal.afterPage,{flag:'wx'});
  await fs.rename(paths.manifestPending,paths.current);await onStep('manifest');
  await fs.rename(paths.pagePending,paths.page);await onStep('page');
  await verifyLocalPublication(paths,journal);
  const receipt=publicationReceipt(journal);await writeReceipt(paths.receipt,receipt);return receipt;
 }catch(error){
  try{await reconcilePublication(paths,journal);}catch(rollback){fail('RELEASE_PUBLICATION_ROLLBACK_FAILED',`${error.code??error.message}; ${rollback.code??rollback.message}`);}
  throw error;
 }
}

export async function prepareWindowsDevelopmentPublication({buildReceipt,stageReceipt,publicDir}={}){
 assertWindows();
 const {verifyExecutablePackage}=await import('../../../agent/src/updates/executable-release.mjs');
 buildReceipt=requireAbsolute(buildReceipt,'buildReceipt');stageReceipt=requireAbsolute(stageReceipt,'stageReceipt');publicDir=requireAbsolute(publicDir,'publicDir');
 if(publicDir!==path.join(scriptRoot,'cloud/connection/public'))fail('RELEASE_PUBLIC_DIR_MISMATCH');
 const built=await readJson(buildReceipt),stage=await readJson(stageReceipt),next=developmentManifest(built,stage);
 await verifyInstaller(built.installer,built.sourceCommit,built.preparedTreeDigest);
 if(typeof stage.actualRoot!=='string'||!path.isAbsolute(stage.actualRoot))fail('RELEASE_STAGE_EVIDENCE_INVALID');
 const staged=await verifyExecutablePackage(stage.actualRoot,{sourceCommit:built.sourceCommit,platform:'win32',arch:'x64',nativePins:null});
 if(staged.treeDigest!==built.preparedTreeDigest)fail('RELEASE_STAGE_TREE_MISMATCH');
 const gitExe=path.join(process.env.ProgramFiles??'C:\\Program Files','Git/cmd/git.exe');
 return prepareStaticPublication({publicDir,receiptDir:path.dirname(buildReceipt),candidate:built.installer.installer,manifest:next,beforePublish:()=>assertSource(scriptRoot,built.sourceCommit,gitExe)});
}

async function fetchBound(fetcher,url,limit){
 const response=await fetcher(url,{redirect:'manual',cache:'no-store'});
 if(response.status!==200||response.url&&response.url!==url||!response.body)fail('RELEASE_HTTPS_RESPONSE_INVALID');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>limit)fail('RELEASE_HTTPS_RESPONSE_TOO_LARGE');chunks.push(chunk);}
 return {bytes:Buffer.concat(chunks),headers:response.headers};
}
export async function verifyWindowsDevelopmentHttps({publicationReceipt,baseUrl='https://personal-commands-connection.vercel.app',fetcher=fetch}={}){
 const receipt=typeof publicationReceipt==='string'?await readJson(requireAbsolute(publicationReceipt,'publicationReceipt')):publicationReceipt;
 if(receipt?.kind!=='windows-development-publication-v1'||receipt.localBytesVerified!==true)fail('RELEASE_PUBLICATION_RECEIPT_INVALID');
 const base=new URL(baseUrl);if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||base.pathname!=='/')fail('RELEASE_PUBLIC_ORIGIN_INVALID');
 const origin=base.origin,expected=receipt.manifest;
 const manifestResponse=await fetchBound(fetcher,origin+'/setup/windows-development-release.json',64*1024);
 const live=JSON.parse(manifestResponse.bytes.toString('utf8'));
 if(JSON.stringify(live)!==JSON.stringify(expected))fail('RELEASE_HTTPS_MANIFEST_MISMATCH');
 const page=(await fetchBound(fetcher,origin+'/download/windows/',256*1024)).bytes.toString('utf8');
 if(!page.includes(`href="/setup/${expected.file}"`)||!page.includes(expected.sha256)||!page.includes(`Source ${expected.sourceCommit.slice(0,12)}`))fail('RELEASE_HTTPS_PAGE_MISMATCH');
 const exe=await fetchBound(fetcher,origin+'/setup/'+expected.file,maximumInstallerBytes);
 if(exe.bytes.length!==expected.bytes||digest(exe.bytes)!==expected.sha256||!String(exe.headers.get('content-disposition')??'').toLowerCase().includes('attachment'))fail('RELEASE_HTTPS_INSTALLER_MISMATCH');
 const prior=receipt.previous;
 const old=await fetchBound(fetcher,origin+'/setup/'+prior.file,maximumInstallerBytes);
 if(old.bytes.length!==prior.bytes||digest(old.bytes)!==prior.sha256)fail('RELEASE_HTTPS_ROLLBACK_MISSING');
 return {schemaVersion:1,kind:'windows-development-https-verification-v1',sourceCommit:expected.sourceCommit,url:origin+'/setup/'+expected.file,bytes:exe.bytes.length,sha256:digest(exe.bytes),previousFile:prior.file,previousBytesVerified:true,httpsVerified:true};
}

function parseCli(argv){
 const [command,...rest]=argv,options={};
 if(!['build','stage','prepare-public','verify-public'].includes(command))fail('RELEASE_USAGE');
 const allowed={build:['source','expected-source','build-root','node','node-license','makensis','npm','powershell','git','protected-baseline','protected-baseline-sha256','protected-root','baseline-source-repo','expected-device-id'],stage:['build-receipt','stage-root'],'prepare-public':['build-receipt','stage-receipt','public-dir'],'verify-public':['publication-receipt','base-url']}[command];
 while(rest.length){const flag=rest.shift();if(!/^--[a-z][a-z0-9-]*$/.test(flag)||!allowed.includes(flag.slice(2))||!rest.length||rest[0].startsWith('--')||Object.hasOwn(options,flag.slice(2)))fail('RELEASE_USAGE');options[flag.slice(2)]=rest.shift();}
 return {command,options};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const {command,options}=parseCli(process.argv.slice(2));
  const result=command==='build'?await buildWindowsDevelopmentRelease({source:options.source,expectedSource:options['expected-source'],buildRoot:options['build-root'],node:options.node,nodeLicense:options['node-license'],makensis:options.makensis,npmCli:options.npm,powershell:options.powershell,gitExe:options.git,protectedBaseline:options['protected-baseline'],protectedBaselineSha256:options['protected-baseline-sha256'],protectedRoot:options['protected-root'],baselineSourceRepo:options['baseline-source-repo'],expectedDeviceId:options['expected-device-id']})
   :command==='stage'?await stageWindowsDevelopmentRelease({buildReceipt:options['build-receipt'],stageRoot:options['stage-root']})
   :command==='prepare-public'?await prepareWindowsDevelopmentPublication({buildReceipt:options['build-receipt'],stageReceipt:options['stage-receipt'],publicDir:options['public-dir']})
   :await verifyWindowsDevelopmentHttps({publicationReceipt:options['publication-receipt'],baseUrl:options['base-url']});
  console.log(JSON.stringify(result,null,2));
 }catch(error){console.error(JSON.stringify({error:{code:error.code??'WINDOWS_RELEASE_FAILED',message:error.message}}));process.exitCode=1;}
}
