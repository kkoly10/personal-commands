import fs from 'node:fs/promises';
import {isShippingSource} from '../installation/shipping-source.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {create as createTar} from 'tar';
import {inventory,sha256,verifyRelease} from '../installation/release-kit.mjs';
import {assertNativeBuild} from '../native-build-state.mjs';
import {assertPtyBuild} from '../pty-build-state.mjs';
import {verifyDialogBuild} from '../tools/system-dialogs.mjs';
import {verifyOcrBuild} from '../documents/ocr-build.mjs';
import {nativeBundleReady} from '../platform/windows-native-bundle.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const agentRoot=fileURLToPath(new URL('../../',import.meta.url));
export const companionTarArguments=({file,temporary,name,platform=process.platform})=>[...(platform==='darwin'?['--no-xattrs']:[]),'-czf',file,'-C',temporary,'--',name];
export async function archiveCompanion({root,output}){
 const input=await fs.realpath(root),verified=await verifyCompanion(input);
 if(!path.isAbsolute(output)||/[\x00-\x1f]/.test(output)||!output.endsWith('.tar.gz'))fail('COMPANION_ARCHIVE_PATH_INVALID');
 const parent=await fs.realpath(path.dirname(output)),target=path.join(parent,path.basename(output)),relative=path.relative(input,target);
 if(relative===''||!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep))fail('COMPANION_ARCHIVE_INSIDE_PACKAGE');
 if(await fs.lstat(target).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))fail('COMPANION_ARCHIVE_EXISTS');
 const temporary=await fs.mkdtemp(path.join(parent,'.pc-archive-'));
 try{
  // Windows' bundled tar.exe cannot extract a PAX header whose entry name
  // contains characters outside its console code page. Keep the verified
  // payload intact and use a stable ASCII directory name in that archive.
  const archiveRootName=process.platform==='win32'&&/[^\x20-\x7e]/.test(path.basename(input))?'personal-commands':path.basename(input);
  const snapshot=path.join(temporary,archiveRootName);
  await fs.cp(input,snapshot,{recursive:true,verbatimSymlinks:true,errorOnExist:true,force:false});
  const copied=await verifyCompanion(snapshot);
  if(copied.sourceCommit!==verified.sourceCommit||copied.treeDigest!==verified.treeDigest)fail('COMPANION_ARCHIVE_COPY_CHANGED');
  const file=path.join(temporary,'companion.tar.gz');
  // COPYFILE_DISABLE prevents AppleDouble files; --no-xattrs additionally
  // prevents opaque provenance PAX attributes in macOS libarchive output.
  // These affect archive construction, never Gatekeeper or source attributes.
  if(process.platform==='win32'){
   await createTar({file,cwd:temporary,gzip:true,portable:true,strict:true},[archiveRootName]);
  }else{
   execFileSync('/usr/bin/tar',companionTarArguments({file,temporary,name:archiveRootName}),{env:{...process.env,COPYFILE_DISABLE:'1'},timeout:120000,stdio:'pipe'});
  }
  const data=await fs.readFile(file);
  await fs.link(file,target); // publish without replacing a concurrent file
  return {archive:target,archiveRootName,bytes:data.length,sha256:sha256(data),sourceCommit:verified.sourceCommit,treeDigest:verified.treeDigest,publisherAuthenticated:false};
 }finally{await fs.rm(temporary,{recursive:true,force:true});}
}
export async function verifyCompanion(root){
 // The release kit intentionally excludes local .env during installed upgrades.
 // A portable distribution must contain no such untracked configuration.
 if(await fs.lstat(path.join(root,'.env')).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))fail('COMPANION_UNEXPECTED_CONFIG');
 const verified=await verifyRelease(root),meta=JSON.parse(await fs.readFile(path.join(root,'COMPANION.json'),'utf8'));
 if(meta.schemaVersion!==1||meta.sourceCommit!==verified.sourceCommit||meta.platform!==process.platform||meta.arch!==process.arch||meta.distribution!=='development'||!/^v24\./.test(meta.nodeVersion))fail('COMPANION_METADATA_INVALID');
 for(const name of process.platform==='win32'?['personal-commands.cmd','runtime/node.exe','bin/windows/DesktopAgent.exe','bin/windows/ProcessHost.exe','bin/windows/UtilityAgent.exe','bin/windows/MeshKvmHost.exe']:['personal-commands','runtime/node','bin/komlan-ax','bin/komlan-dialogs','bin/pc-document-ocr']){
  const s=await fs.lstat(path.join(root,name));if(!s.isFile()||s.isSymbolicLink()||process.platform!=='win32'&&!(s.mode&0o111))fail('COMPANION_EXECUTABLE_INVALID');
 }
 if(process.platform==='win32'){if(!nativeBundleReady(path.join(root,'bin/windows')))fail('COMPANION_NATIVE_BUILD_REQUIRED');}
 else{await assertNativeBuild(root);await assertPtyBuild(root);await verifyDialogBuild(root);await verifyOcrBuild(root);}
 return {...verified,distribution:'development',publisherAuthenticated:false,sourceDirty:meta.sourceDirty,platform:meta.platform,arch:meta.arch,nodeVersion:meta.nodeVersion};
}

export async function buildCompanion({root=agentRoot,output,node=process.execPath,nodeLicense,sourceCommit,sourceDirty=false,windowsService=false}){
 if(!['darwin','win32'].includes(process.platform))fail('COMPANION_PLATFORM_BUILD_REQUIRED');
 if(windowsService&&process.platform!=='win32')fail('COMPANION_WINDOWS_REQUIRED');
 if(!path.isAbsolute(output)||/[\x00-\x1f]/.test(output)||!/^[a-f0-9]{40}$/.test(sourceCommit)||!nodeLicense)fail('COMPANION_BUILD_INPUT_INVALID');
 const relative=path.relative(path.resolve(root),output);
 if(relative===''||!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep))fail('COMPANION_OUTPUT_INSIDE_SOURCE');
 if(await fs.lstat(output).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))fail('COMPANION_OUTPUT_EXISTS');
 const info=JSON.parse(execFileSync(node,['-p','JSON.stringify({version:process.version,platform:process.platform,arch:process.arch})'],{encoding:'utf8',timeout:10000}));
 if(!/^v24\./.test(info.version)||info.platform!==process.platform||info.arch!==process.arch)fail('COMPANION_NODE_INCOMPATIBLE');
 if(process.platform==='win32'){if(!nativeBundleReady(path.join(root,'bin/windows')))fail('COMPANION_NATIVE_BUILD_REQUIRED');}
 else{await assertNativeBuild(root);await assertPtyBuild(root);await verifyDialogBuild(root);await verifyOcrBuild(root);}
 const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
 for(const [name,version]of Object.entries(pkg.dependencies)){
  if(!/^\d+\.\d+\.\d+$/.test(version)||JSON.parse(await fs.readFile(path.join(root,'node_modules',name,'package.json'),'utf8')).version!==version)fail('COMPANION_DEPENDENCY_DRIFT');
 }
 const license=await fs.readFile(nodeLicense,'utf8');if(!license.includes('Node.js')||license.length<1000)fail('COMPANION_NODE_LICENSE_REQUIRED');
 await fs.mkdir(path.dirname(output),{recursive:true});
 const stage=output+'.staging-'+randomUUID();await fs.mkdir(stage,{mode:0o700});
 try{
  // No checkout, tests, state, .env, owner keys, old enrollment scripts, QA
  // evidence or build tools are distributed. Native source is retained only
  // for the existing source/binary consistency checks, never recipient builds.
  const windowsFiles=[...['DesktopAgent.cs','ProcessHost.cs','UtilityAgent.cs','system.ps1','secret.ps1','capture.ps1','device-lifecycle.ps1','process-job.ps1','launch-device.ps1','launch-mesh-kvm-sidecar.ps1','local-control.ps1','maintenance-setup.ps1','installer-handoff.ps1','installer-watchdog.ps1','open-device-control.ps1'].map(n=>'native/windows/'+n),...['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe','NATIVE-FEATURES.json'].map(n=>'bin/windows/'+n)];
  const names=['src','cli','protocol','apps/mcp-http/src','apps/mcp-stdio/src','scripts/adopt-existing-fleet.mjs','scripts/repair-offline-fleet.mjs',...(process.platform==='win32'?['scripts/recover-windows-custody.mjs','scripts/windows-cold-fleet-bootstrap.mjs','scripts/adopt-windows-existing-fleet.ps1','scripts/launch-windows-existing-fleet.ps1','scripts/watch-windows-existing-fleet.ps1']:['scripts/mac-cold-fleet-adoption.mjs','scripts/mac-repair-offline-fleet.mjs','scripts/mcp-client.mjs','scripts/mcp-loopback-proxy.mjs']),'node_modules','package.json','package-lock.json',...(process.platform==='win32'?windowsFiles:['native/Accessibility.swift','native/SystemDialogs.swift','native/DocumentOCR.swift','native/macos/PtyRelay.c','bin/pc-pty-relay','bin/pty-build.json','bin/pc-document-ocr','bin/document-ocr-build.json','bin/komlan-ax','bin/native-build.json','bin/komlan-dialogs','bin/system-dialog-build.json'])];
  const include=source=>isShippingSource(path.relative(root,source))&&!/(^|\/)(tests?|__tests__|coverage|\.github|\.DS_Store)(\/|$)/.test(path.relative(root,source).split(path.sep).join('/'));
  for(const name of names){await fs.mkdir(path.dirname(path.join(stage,name)),{recursive:true});await fs.cp(path.join(root,name),path.join(stage,name),{recursive:true,verbatimSymlinks:true,errorOnExist:true,force:false,filter:include});}
  if(windowsService){
   // The installer uses the same worker, supervisor and local controls. Ship
   // this bounded list, never the checkout's build scripts or QA evidence.
   await fs.mkdir(path.join(stage,'scripts'),{recursive:true});
   for(const name of ['start-device.mjs','start-mesh-kvm-sidecar.mjs','cloud-device.mjs','device-worker.mjs','mcp-client.mjs','device-control.ps1','enroll-cloud-device.mjs','preflight-windows-native.mjs','verify-windows-service.mjs','verify-mesh-kvm-release.mjs','install-windows-device.ps1','uninstall-windows-device.ps1','install-windows-mesh-kvm-sidecar.ps1','uninstall-windows-mesh-kvm-sidecar.ps1','setup-windows-maintenance.ps1','install-windows-maintenance.ps1','update-windows-maintenance.ps1','read-windows-protected-upgrade.ps1','prepare-windows-protected-upgrade.ps1','arm-native-upgrade.ps1','continue-native-upgrade.ps1','coordinate-windows-cold-recovery.ps1'])await fs.copyFile(path.join(root,'scripts',name),path.join(stage,'scripts',name));
  }
  const runtimeName=process.platform==='win32'?'runtime/node.exe':'runtime/node';await fs.mkdir(path.join(stage,'runtime'));await fs.copyFile(node,path.join(stage,runtimeName));await fs.chmod(path.join(stage,runtimeName),0o755);await fs.writeFile(path.join(stage,'runtime/LICENSE'),license);
  if(process.platform==='win32'){
   await fs.writeFile(path.join(stage,'personal-commands.cmd'),'@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0cli\\personal-commands.mjs" %*\r\n');
   await fs.writeFile(path.join(stage,'Start Personal Commands.cmd'),'@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0cli\\personal-commands.mjs" remote\r\npause\r\n');
  }else{
  await fs.writeFile(path.join(stage,'personal-commands'),'#!/bin/sh\nset -eu\npc_companion_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec "$pc_companion_root/runtime/node" "$pc_companion_root/cli/personal-commands.mjs" "$@"\n',{mode:0o755});
  await fs.writeFile(path.join(stage,'Start Personal Commands.command'),'#!/bin/sh\nset -eu\npc_companion_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nif [ -f "$pc_companion_root/../connection.pcdevice" ]; then\n  exec "$pc_companion_root/personal-commands" remote "$pc_companion_root/../connection.pcdevice"\nfi\nexec "$pc_companion_root/personal-commands" remote\n',{mode:0o755});
  }
  await fs.writeFile(path.join(stage,'README.txt'),`Personal Commands — development companion\n\nOpen a terminal here and run: ./personal-commands connect /path/to/connection.pcdevice\nThen open Start Personal Commands.command, or run ./personal-commands remote.\nAlternatively place connection.pcdevice BESIDE this folder, never inside it, then open Start Personal Commands.command.\nKeep that window open. No Node, npm, Git or Xcode installation is needed to start.\nUse ./personal-commands local for an alternative local stdio MCP executor.\nUse ./personal-commands client-config to print its mcpServers configuration without credentials.\nOne executor per computer: local and remote foreground modes are alternatives. Use the existing authenticated service if an executor is already running.\nUse ./personal-commands doctor to inspect package and cached connection status.\n\nThis archive is not a signed/notarized public installer. Do not disable Gatekeeper.\nNo command changes Full Control, emergency Stop, Private Human or macOS permissions.\nThe existing authenticated runtime is reused; a running installation is never replaced.\nPublic account pairing, automatic updates and new-machine GUI acceptance remain open.\nOptional development tools (for example Git) are separate from the runtime.\n`);
  if(process.platform==='win32'){await fs.writeFile(path.join(stage,'README.txt'),'Personal Commands development companion — Windows\n\nRun personal-commands.cmd connect C:\\path\\to\\connection.pcdevice once using your existing setup file. Then open Start Personal Commands.cmd. Keep the window open. Closing it disconnects this computer. No recipient Node, npm, Git or C# compiler is needed. Run personal-commands.cmd client-config for a direct node.exe MCP entry. local and remote are alternative executors, not simultaneous. doctor checks package integrity and cached state; it does not certify desktop permissions. This is not a publisher-signed public installer. Do not change App Control or other security policy to run it. Use the existing authenticated service if already running.\n\nOffice/Python backends, account pairing, service installation, automatic update delivery and managed version selection are separate qualifications. No bundled command enables Full Control, clears Stop, changes privacy or grants permissions.\n');}
  else await fs.appendFile(path.join(stage,'README.txt'),'\nOptional managed development installation:\n./personal-commands install-local /absolute/path/to/this-package /absolute/new-or-managed-directory\nUse the managed directory/personal-commands launcher and its client-config so future selections keep the same path.\ninstall-status <directory>, rollback-local <directory> and recover-install <directory> inspect or recover executable selection.\nUpdates take effect on the next start. Running processes, services, permissions, credentials and runtime state are unchanged.\nThis is not an automatic downloader, signed public updater, GUI installer or cross-version state migration.\n');
  if(process.platform==='darwin')await fs.appendFile(path.join(stage,'README.txt'),'\nExisting Mac HTTP service: use personal-commands attach-config for your local MCP client; attach reuses its native Keychain authentication and never starts another executor. It only works on a local loopback service, not the cloud connector.\n');
  if(windowsService)await fs.appendFile(path.join(stage,'README.txt'),'\nWindows installer payload: includes the existing per-user background worker and local connection controls. Setup uses a connection.pcdevice file from your signed-in device page. The companion stays connected when the browser is closed. No recipient npm or compiler is used. Shared connection/privacy/Stop state is retained across updates and uninstall. Signing and clean-machine qualification remain separate.\n');
  await fs.writeFile(path.join(stage,'COMPANION.json'),JSON.stringify({schemaVersion:1,distribution:'development',sourceCommit,sourceDirty,platform:info.platform,arch:info.arch,nodeVersion:info.version,publisherAuthenticated:false,...(windowsService?{windowsService:true}:{})}));
  const files=await inventory(stage);await fs.writeFile(path.join(stage,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(files)),files}));
  await verifyCompanion(stage);await fs.rename(stage,output);return {output,...await verifyCompanion(output)};
 }finally{await fs.rm(stage,{recursive:true,force:true});}
}
