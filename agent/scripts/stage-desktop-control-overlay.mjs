// Authorized updater composition: preserve the installed executor and its
// permissions; alter only recognized integration points. Never export its
// protected config/source through a remote filesystem read.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {inventory,sha256,atomicPrivateWrite,verifyRelease,currentManagedInstallRoot,fail} from '../src/installation/release-kit.mjs';
import {replaceExactlyOnce as replacements} from '../src/installation/source-overlay.mjs';
if(process.platform!=='darwin')fail('MACOS_REQUIRED');
const source=fileURLToPath(new URL('../',import.meta.url)),repo=path.dirname(source);
const git=args=>execFileSync('git',args,{cwd:repo,encoding:'utf8'}).trim();
if(git(['status','--porcelain']))fail('SOURCE_CHECKPOINT_REQUIRED');
const commit=git(['rev-parse','HEAD']),expected=process.argv[2];
if(!/^[a-f0-9]{40}$/.test(expected??''))fail('EXACT_BASE_SOURCE_REQUIRED');
const home=os.homedir(),base=path.join(home,'Library/Application Support/PersonalCommandsReleases');
const original=await fs.readFile(path.join(home,'Library/LaunchAgents/com.komlan.computer-agent.plist'));
const previous=currentManagedInstallRoot(original.toString('utf8'),base,path.join(home,'Library/Application Support/KomlanComputerAgent'));
const prior=await verifyRelease(previous);if(prior.sourceCommit!==expected)fail('INSTALLED_SOURCE_CHANGED');
const release=path.join(base,'releases',commit);if(await fs.stat(release).catch(()=>null))fail('RELEASE_ALREADY_STAGED');
// Validate the patch anchors before staging any candidate.
const registryFile=path.join(previous,'src/registry.mjs'),macFile=path.join(previous,'src/tools/mac.mjs'),runtimeFile=path.join(previous,'src/runtime.mjs');
let registry=await fs.readFile(registryFile,'utf8'),mac=await fs.readFile(macFile,'utf8'),runtime=await fs.readFile(runtimeFile,'utf8');
const fresh=await fs.readFile(path.join(source,'src/registry.mjs'),'utf8');
const definitions=fresh.split('\n').filter(line=>line.includes("def('ui.system_dialogs'")||line.includes("def('ui.cancel_system_dialog'"));
if(definitions.length!==2||registry.includes("def('ui.system_dialogs'"))fail('DIALOG_REGISTRY_OVERLAY_CHANGED');
registry="import {createSystemDialogTools} from './tools/system-dialogs.mjs';\n"+replacements(registry,'export function buildRegistry(config, processManager) {','export function buildRegistry(config, processManager) {\n  const systemDialogs=createSystemDialogTools(config);','DIALOG_REGISTRY_FACTORY_CHANGED');
registry=replacements(registry,'  return new Map([','  return new Map([\n'+definitions.join('\n'),'DIALOG_REGISTRY_MAP_CHANGED');
registry=registry.replace('Disabled in developer mode unless ALLOW_COORDINATE_CLICKS=true.','Requires ALLOW_COORDINATE_CLICKS=true in every mode, including Full Control.');
const oldCapture="    const st = await fs.stat(target);\n    const result = { path: target, bytes: st.size, mimeType: 'image/png' };\n    if (args.returnBase64) {\n      if (st.size > config.maxReadBytes) throw new AgentError('Screenshot exceeds MAX_READ_BYTES for base64 return.', 'FILE_TOO_LARGE');\n      result.data = (await fs.readFile(target)).toString('base64');\n    }\n    return result;";
mac="import {captureImageResult} from './screen-preview.mjs';\n"+replacements(mac,oldCapture,"    return captureImageResult(target,{returnBase64:args.returnBase64===true,maxReadBytes:config.maxReadBytes,run:execFile});",'CAPTURE_OVERLAY_TARGET_CHANGED');
runtime="import {desktopControlLimits} from './desktop-control-limits.mjs';\n"+replacements(runtime,'mode:effective.mode,configuredMode:this.config.mode','controlLimits:desktopControlLimits(effective),mode:effective.mode,configuredMode:this.config.mode','HEALTH_OVERLAY_TARGET_CHANGED');
await fs.cp(previous,release,{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
const added=['src/tools/system-dialogs.mjs','src/tools/screen-preview.mjs','src/desktop-control-limits.mjs','native/SystemDialogs.swift','scripts/build-system-dialogs.mjs'];
for(const relative of added)await fs.copyFile(path.join(source,relative),path.join(release,relative));
await fs.writeFile(path.join(release,'src/registry.mjs'),registry);await fs.writeFile(path.join(release,'src/tools/mac.mjs'),mac);await fs.writeFile(path.join(release,'src/runtime.mjs'),runtime);
for(const relative of ['src/registry.mjs','src/tools/mac.mjs','src/runtime.mjs',...added.filter(p=>p.endsWith('.mjs'))])execFileSync(process.execPath,['--check',path.join(release,relative)],{stdio:'inherit'});
execFileSync(process.execPath,[path.join(release,'scripts/build-system-dialogs.mjs')],{stdio:'inherit'});
for(const relative of ['native/Accessibility.swift','bin/komlan-ax','bin/Personal Commands Control.app/Contents/MacOS/PersonalCommandsControl']){
 const before=sha256(await fs.readFile(path.join(previous,relative))),after=sha256(await fs.readFile(path.join(release,relative)));if(before!==after)fail('EXISTING_EXECUTOR_CHANGED');
}
const changed=[...added,'src/registry.mjs','src/tools/mac.mjs','src/runtime.mjs','bin/komlan-dialogs','bin/system-dialog-build.json'];
await atomicPrivateWrite(path.join(release,'DESKTOP-CONTROL-OVERLAY.json'),JSON.stringify({schemaVersion:1,baseInstalledSource:prior.sourceCommit,baseTreeDigest:prior.treeDigest,overlaySource:commit,changed,existingNativeAndControlPreserved:true,permissionConfigurationChanged:false,at:new Date().toISOString()},null,2));
const files=await inventory(release);
await atomicPrivateWrite(path.join(release,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit:commit,createdAt:new Date().toISOString(),treeDigest:sha256(JSON.stringify(files)),files},null,2));await verifyRelease(release);
const originalConfig=await fs.readFile(path.join(previous,'.env'));
await atomicPrivateWrite(path.join(base,'rollouts',commit+'.plan.json'),JSON.stringify({schemaVersion:1,sourceCommit:commit,releaseRoot:release,originalInstallRoot:previous,originalPlistSha256:sha256(original),originalConfigSha256:sha256(originalConfig),preparedAt:new Date().toISOString(),phase:'staged',localConsentRequired:true},null,2));
console.log(JSON.stringify({staged:true,baseInstalledSource:prior.sourceCommit,overlaySource:commit,existingNativeAndControlPreserved:true,permissionConfigurationChanged:false,serviceChanged:false}));
