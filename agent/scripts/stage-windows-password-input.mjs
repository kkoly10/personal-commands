// Stage only. Activation uses the existing task/lifecycle/rollback path separately.
// Copy the exact installed composition; never replace it with the main checkout.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const receiptName='PASSWORD-INPUT-STAGING.json';
export const baselineMetadata=['previous-task.xml','previous-mesh-kvm-task.xml'];
const sourceRoot=fileURLToPath(new URL('../',import.meta.url)),repoRoot=path.dirname(sourceRoot);
const sourcePaths=['scripts/stage-windows-password-input.mjs','scripts/activate-windows-password-input.ps1','native/windows/device-lifecycle.ps1','native/windows/DesktopAgent.cs','src/platform/windows.mjs'];
const runtimeParts=['native','bin','src','scripts','protocol','node_modules','package.json','package-lock.json','RUNTIME-OVERLAY.json'];
const allowedChanges=['native/windows/DesktopAgent.cs','src/platform/windows.mjs','bin/windows/DesktopAgent.exe','bin/windows/NATIVE-FEATURES.json','RUNTIME-OVERLAY.json'];
const hashPattern=/^[a-f0-9]{64}$/,commitPattern=/^[a-f0-9]{40}$/;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{throw Object.assign(Error(code),{code});};
const order=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
export const inventoryDigest=files=>sha(JSON.stringify([...files].sort(order)));
const normalize=text=>text.replace(/\r\n/g,'\n');
function replaceOnce(text,needle,replacement,code){if(!needle||text.split(needle).length!==2)fail(code);return text.replace(needle,()=>replacement);}
function line(text,prefix,code){const found=text.split('\n').filter(value=>value.startsWith(prefix));if(found.length!==1)fail(code);return found[0];}
function restoreLines(text,original){return original.includes('\r\n')?text.replace(/\n/g,'\r\n'):text;}
function safeRelative(relative){return typeof relative==='string'&&relative.split('/').every(value=>value&&value!=='.'&&value!=='..')&&!/[\\\x00-\x1f:]/.test(relative);}
async function regular(file){const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())fail('PASSWORD_STAGE_NONREGULAR_FILE');return fs.readFile(file);}
async function json(file,maximum=64*1024*1024){const b=await regular(file);if(b.length>maximum)fail('PASSWORD_STAGE_METADATA_TOO_LARGE');try{return JSON.parse(b.toString('utf8').replace(/^\uFEFF/,''));}catch{fail('PASSWORD_STAGE_METADATA_INVALID');}}
function list(entries){if(!Array.isArray(entries)||!entries.length)fail('PASSWORD_STAGE_INVENTORY_INVALID');const seen=new Set();for(const entry of entries){if(!entry||!safeRelative(entry.path)||seen.has(entry.path.toLowerCase())||!Number.isSafeInteger(entry.size)||entry.size<0||!hashPattern.test(entry.sha256))fail('PASSWORD_STAGE_INVENTORY_INVALID');seen.add(entry.path.toLowerCase());}return [...entries].sort(order);}
function same(expected,actual,code){if(JSON.stringify(list(expected))!==JSON.stringify(list(actual)))fail(code);}

// All staged files are covered, including dependencies. No links are followed.
export async function inventoryRuntime(root,{exclude=[]}={}){
 const files=[],omitted=new Set(exclude);
 async function walk(relative){
  if(omitted.has(relative))return;
  if(!safeRelative(relative))fail('PASSWORD_STAGE_PATH_INVALID');
  const file=path.join(root,...relative.split('/')),s=await fs.lstat(file);
  if(s.isSymbolicLink())fail('PASSWORD_STAGE_LINK_DENIED');
  if(s.isDirectory())for(const name of (await fs.readdir(file)).sort())await walk(relative+'/'+name);
  else if(s.isFile()){const bytes=await regular(file);files.push({path:relative,size:bytes.length,sha256:sha(bytes)});}
  else fail('PASSWORD_STAGE_NONREGULAR_FILE');
 }
 for(const name of (await fs.readdir(root)).sort())await walk(name);
 return files.sort(order);
}
export async function validateRuntimeRoots(root,{candidate=false}={}){
 const expected=new Set([...runtimeParts,...(candidate?[receiptName]:baselineMetadata)]);
 const names=await fs.readdir(root);
 // Refuse unknown root contents before reading/copying any configuration.
 if(names.some(name=>!expected.has(name))||runtimeParts.some(name=>!names.includes(name)))fail('PASSWORD_STAGE_RUNTIME_LAYOUT_CHANGED');
}
export async function baselineMetadataInventory(root){
 const files=[];
 for(const relative of baselineMetadata){
  const file=path.join(root,relative),present=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  if(present){const bytes=await regular(file);files.push({path:relative,size:bytes.length,sha256:sha(bytes)});}
 }
 return files.sort(order);
}
async function managedRoot(value,{existing=true}={}){
 if(typeof value!=='string'||!path.isAbsolute(value))fail('PASSWORD_STAGE_ABSOLUTE_ROOT_REQUIRED');
 const root=path.resolve(value),base=path.resolve(os.homedir(),'PersonalCommands/releases');
 const relative=path.relative(base,root),parts=relative.split(path.sep);
 if(parts.length!==2||parts[1].toLowerCase()!=='agent'||!/^[-A-Za-z0-9_.]{1,120}$/.test(parts[0])||parts[0]==='.'||parts[0]==='..')fail('PASSWORD_STAGE_UNMANAGED_ROOT');
 let current=base;for(const part of ['',...parts]){
  if(part)current=path.join(current,part);
  const s=await fs.lstat(current).catch(error=>{if(error.code==='ENOENT'&&!existing)return null;throw error;});
  if(s&&(s.isSymbolicLink()||!s.isDirectory()))fail('PASSWORD_STAGE_ROOT_LINK_DENIED');
 }
 return root;
}
async function checkpoint(){
 let commit;try{commit=execFileSync('git',['rev-parse','HEAD'],{cwd:repoRoot,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();}catch{fail('PASSWORD_STAGE_SOURCE_CHECKPOINT_REQUIRED');}
 if(!commitPattern.test(commit))fail('PASSWORD_STAGE_SOURCE_CHECKPOINT_REQUIRED');
 const files=[];
 for(const relative of sourcePaths){
  const bytes=await regular(path.join(sourceRoot,...relative.split('/')));let committed;
  try{committed=execFileSync('git',['show',commit+':agent/'+relative],{cwd:repoRoot,windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:4*1024*1024});}catch{fail('PASSWORD_STAGE_SOURCE_NOT_COMMITTED');}
  // Git may normalize line endings. Hash actual bytes as well for activation.
  if(normalize(bytes.toString('utf8'))!==normalize(committed.toString('utf8')))fail('PASSWORD_STAGE_SOURCE_CHANGED');
  files.push({path:relative,size:bytes.length,sha256:sha(bytes)});
 }
 return {commit,files:files.sort(order)};
}
export function composePasswordProviderActions(installedActions,candidateActions){
 let composed=replaceOnce(installedActions,',execute:async args=>{',',execute:async (args,context={})=>{','PASSWORD_STAGE_PROVIDER_CONTEXT_CHANGED');
 composed=replaceOnce(composed,'${targeting} Snapshot',"${targeting} ${['ui.set_text','ui.type'].includes(tool)?passwordInput:''} Snapshot",'PASSWORD_STAGE_PROVIDER_DESCRIPTION_CHANGED');
 // The verified Windows 10 baseline adds this exact semantic-click note.
 // Preserve it; accept only either complete known line, including its schema
 // and execute signature. Unknown description or behavior changes still fail.
 const clickNote="${tool==='ui.click_element'?'This semantically invokes/selects/toggles/expands a control; use ui.focus_element for an Edit field such as a browser address bar. ':''}";
 const noteCount=candidateActions.split(clickNote).length-1;
 if(noteCount>1)fail('PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 const canonical=noteCount?replaceOnce(candidateActions,clickNote,'','PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'):candidateActions;
 const withClickNote=replaceOnce(canonical,'${targeting}',clickNote+'${targeting}','PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 if(candidateActions!==canonical&&candidateActions!==withClickNote)fail('PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 if(composed!==canonical&&composed!==withClickNote)fail('PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 return composed;
}
export function composePasswordOverlay({installedDesktop,installedWindows,candidateDesktop,candidateWindows}){
 let native=normalize(installedDesktop),windows=normalize(installedWindows);const freshNative=normalize(candidateDesktop),freshWindows=normalize(candidateWindows);
 if(native.includes('authorized-password-input-v1')||native.includes('PasswordInputAllowed')||windows.includes('allowPasswordInput'))fail('PASSWORD_STAGE_ALREADY_PATCHED');
 const start=freshNative.indexOf(' // The runtime supplies this private flag from its fresh effective Full mode.');
 const end=freshNative.indexOf(' static bool ProviderReadFailure',start);
 if(start<0||end<start)fail('PASSWORD_STAGE_NATIVE_HELPERS_CHANGED');
 const helpers=freshNative.slice(start,end);
 if(!helpers.includes('static object InputTargetIdentity')||!helpers.includes('var targetIdentity=InputTargetIdentity(target);')||helpers.includes('target=Window(target)'))fail('PASSWORD_STAGE_NATIVE_HELPERS_CHANGED');
 native=replaceOnce(native,' static bool ProviderReadFailure',helpers+' static bool ProviderReadFailure','PASSWORD_STAGE_NATIVE_ANCHOR_CHANGED');
 native=replaceOnce(native,'if(e.Current.IsPassword)throw Fail("PASSWORD_CONTROL_UNAVAILABLE");','if(e.Current.IsPassword)return SetPasswordText(e,target,a);','PASSWORD_STAGE_SET_TEXT_CHANGED');
 const oldType=line(native,' if(action=="type")','PASSWORD_STAGE_TYPE_CHANGED'),newType=line(freshNative,' if(action=="type")','PASSWORD_STAGE_TYPE_CHANGED');
 if(!oldType.includes('if(focused.Current.IsPassword)throw Fail("PASSWORD_CONTROL_UNAVAILABLE");')||!newType.includes('SameFocus(target,a,identity);if(secure)')||newType.includes('if(secure){try{'))fail('PASSWORD_STAGE_TYPE_CHANGED');
 native=replaceOnce(native,oldType,newType,'PASSWORD_STAGE_TYPE_CHANGED');
 const contract=line(native,' static object Execute','PASSWORD_STAGE_CONTRACT_CHANGED');
 const feature=/features=new\[\]\{([^}]+)\}/.exec(contract);if(!feature||!feature[1].includes('"credential"'))fail('PASSWORD_STAGE_CONTRACT_CHANGED');
 native=replaceOnce(native,contract,contract.replace(feature[0],()=>feature[0].slice(0,-1)+',"authorized-password-input-v1"}'),'PASSWORD_STAGE_CONTRACT_CHANGED');
 windows=replaceOnce(windows,"export function windowsProviders(config){\n  if(process.platform!=='win32')return [];", "export function windowsProviders(config,{desktop=windowsDesktop,platform=process.platform}={}){\n  if(platform!=='win32')return [];",'PASSWORD_STAGE_PROVIDER_FACTORY_CHANGED');
 windows=replaceOnce(windows,'windowsExtendedProviders(config,{desktop:windowsDesktop})','windowsExtendedProviders(config,{desktop})','PASSWORD_STAGE_PROVIDER_DESKTOP_CHANGED');
 const passwordDescription=line(freshWindows,'  const passwordInput=','PASSWORD_STAGE_PROVIDER_DESCRIPTION_CHANGED');
 windows=replaceOnce(windows,'  const legacyCompatible=',passwordDescription+'\n  const legacyCompatible=','PASSWORD_STAGE_PROVIDER_DESCRIPTION_CHANGED');
 const oldActions=line(windows,'  }})),...Object.entries(actions)','PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 const newActions=composePasswordProviderActions(oldActions,line(freshWindows,'  }})),...Object.entries(actions)','PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'));
 windows=replaceOnce(windows,oldActions,newActions,'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED');
 const oldReturn='    return windowsDesktop({...args,action});';
 const newReturn="    return desktop({...args,action,...(['set_text','type'].includes(action)?{allowPasswordInput:context.effectiveConfig?.mode==='full'}:{})});";
 if(!freshWindows.includes(newReturn))fail('PASSWORD_STAGE_PRIVATE_FLAG_CHANGED');
 windows=replaceOnce(windows,oldReturn,newReturn,'PASSWORD_STAGE_PROVIDER_RETURN_CHANGED');
 return {desktop:restoreLines(native,installedDesktop),windows:restoreLines(windows,installedWindows)};
}
async function expectedOverlay(installedRoot){return composePasswordOverlay({installedDesktop:(await regular(path.join(installedRoot,'native/windows/DesktopAgent.cs'))).toString('utf8'),installedWindows:(await regular(path.join(installedRoot,'src/platform/windows.mjs'))).toString('utf8'),candidateDesktop:(await regular(path.join(sourceRoot,'native/windows/DesktopAgent.cs'))).toString('utf8'),candidateWindows:(await regular(path.join(sourceRoot,'src/platform/windows.mjs'))).toString('utf8')});}
async function verifyProvenance(root){
 const m=await json(path.join(root,'RUNTIME-OVERLAY.json'),6*1024*1024),files=await inventoryRuntime(root,{exclude:[...baselineMetadata,receiptName]});
 if(m.schemaVersion!==2||!commitPattern.test(m.sourceCommit)||!['source-overlay-with-preserved-native','source-overlay-with-rebuilt-native'].includes(m.composition))fail('PASSWORD_STAGE_BASE_PROVENANCE_INVALID');
 const source=files.filter(f=>['src/','scripts/','protocol/'].some(prefix=>f.path.startsWith(prefix))||['package.json','package-lock.json'].includes(f.path));
 const native=files.filter(f=>f.path.startsWith('native/')||f.path.startsWith('bin/windows/'));
 same(m.sourceFiles,source,'PASSWORD_STAGE_SOURCE_PROVENANCE_MISMATCH');same(m.nativeFiles,native,'PASSWORD_STAGE_NATIVE_PROVENANCE_MISMATCH');return m;
}
function changes(before,after){const a=new Map(before.map(f=>[f.path,f])),b=new Map(after.map(f=>[f.path,f]));const result=[];for(const name of new Set([...a.keys(),...b.keys()]))if(a.get(name)?.sha256!==b.get(name)?.sha256||a.get(name)?.size!==b.get(name)?.size)result.push({path:name,beforeSha256:a.get(name)?.sha256??null,afterSha256:b.get(name)?.sha256??null});return result.sort(order);}
function verifyChanges(before,after){const changed=changes(before,after);if(changed.length!==allowedChanges.length||changed.some(f=>!allowedChanges.includes(f.path)||!f.beforeSha256||!f.afterSha256))fail('PASSWORD_STAGE_UNEXPECTED_RUNTIME_CHANGE');return changed;}
async function manifest(root){const m=await json(path.join(root,'bin/windows/NATIVE-FEATURES.json'));if(m.schemaVersion!==1||m.profile!=='extended'||!Array.isArray(m.desktopFeatures))fail('PASSWORD_STAGE_NATIVE_MANIFEST_INVALID');for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe'])if(m.sha256?.[name]!==sha(await regular(path.join(root,'bin/windows',name))))fail('PASSWORD_STAGE_NATIVE_MANIFEST_MISMATCH');return m;}
function run(executable,args,code){try{return execFileSync(executable,args,{cwd:sourceRoot,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:4*1024*1024});}catch{fail(code);}}
export async function verifyStaged({installedRoot,candidateRoot}){
 const previousRoot=await managedRoot(installedRoot),candidate=await managedRoot(candidateRoot);
 if(previousRoot.toLowerCase()===candidate.toLowerCase())fail('PASSWORD_STAGE_SAME_ROOT');
 await validateRuntimeRoots(previousRoot);await validateRuntimeRoots(candidate,{candidate:true});
 const r=await json(path.join(candidate,receiptName));
 if(r.schemaVersion!==1||r.kind!=='windows-authorized-password-input'||r.phase!=='staged'||r.previousRoot!==previousRoot||r.candidateRoot!==candidate||r.activationPerformed!==false||r.inventoryAlgorithm!=='sha256-json-path-size-sha256-v1')fail('PASSWORD_STAGE_RECEIPT_INVALID');
 const source=await checkpoint();if(r.sourceCommit!==source.commit)fail('PASSWORD_STAGE_SOURCE_CHECKPOINT_CHANGED');same(r.sourceFiles,source.files,'PASSWORD_STAGE_SOURCE_CHANGED');
 const before=await inventoryRuntime(previousRoot,{exclude:baselineMetadata}),after=await inventoryRuntime(candidate,{exclude:[receiptName]});
 if(JSON.stringify(r.excludedBaselineMetadata)!==JSON.stringify(baselineMetadata)||JSON.stringify(r.baselineMetadataFiles)!==JSON.stringify(await baselineMetadataInventory(previousRoot)))fail('PASSWORD_STAGE_BASE_METADATA_CHANGED');
 if(inventoryDigest(before)!==r.baselineDigest||inventoryDigest(after)!==r.candidateDigest)fail('PASSWORD_STAGE_DIGEST_CHANGED');
 same(r.baselineFiles,before,'PASSWORD_STAGE_BASE_CHANGED');same(r.candidateFiles,after,'PASSWORD_STAGE_CANDIDATE_CHANGED');
 if(JSON.stringify(verifyChanges(before,after))!==JSON.stringify(r.changes))fail('PASSWORD_STAGE_CHANGES_INVALID');
 const overlay=await expectedOverlay(previousRoot);
 if((await regular(path.join(candidate,'native/windows/DesktopAgent.cs'))).toString('utf8')!==overlay.desktop||(await regular(path.join(candidate,'src/platform/windows.mjs'))).toString('utf8')!==overlay.windows)fail('PASSWORD_STAGE_OVERLAY_CHANGED');
 const baseProvenance=await verifyProvenance(previousRoot),provenance=await verifyProvenance(candidate),baseManifest=await manifest(previousRoot),nextManifest=await manifest(candidate);
 if(r.baselineSourceCommit!==baseProvenance.sourceCommit||provenance.sourceCommit!==r.sourceCommit||provenance.nativeBase!==previousRoot||provenance.composition!=='source-overlay-with-rebuilt-native')fail('PASSWORD_STAGE_PROVENANCE_CHANGED');
 for(const name of ['ProcessHost.exe','UtilityAgent.exe'])if(nextManifest.sha256[name]!==baseManifest.sha256[name]||r.preservedNative?.[name]!==baseManifest.sha256[name])fail('PASSWORD_STAGE_PRESERVED_NATIVE_CHANGED');
 if(JSON.stringify([...nextManifest.desktopFeatures].sort())!==JSON.stringify([...baseManifest.desktopFeatures,'authorized-password-input-v1'].sort()))fail('PASSWORD_STAGE_FEATURES_CHANGED');
 return {ok:true,verified:true,phase:'staged',sourceCommit:r.sourceCommit,baselineDigest:r.baselineDigest,candidateDigest:r.candidateDigest,unchangedFilesVerified:after.length-allowedChanges.length,activationPerformed:false};
}
export async function stage({installedRoot,candidateRoot,expectedBaselineDigest}){
 if(process.platform!=='win32')fail('WINDOWS_REQUIRED');
 if(!hashPattern.test(expectedBaselineDigest??''))fail('PASSWORD_STAGE_EXPECTED_BASELINE_DIGEST_REQUIRED');
 const previousRoot=await managedRoot(installedRoot),candidate=await managedRoot(candidateRoot,{existing:false});
 if(previousRoot.toLowerCase()===candidate.toLowerCase())fail('PASSWORD_STAGE_SAME_ROOT');
 if(await fs.lstat(candidate).catch(e=>{if(e.code==='ENOENT')return null;throw e;}))fail('PASSWORD_STAGE_CANDIDATE_EXISTS');
 await validateRuntimeRoots(previousRoot);const source=await checkpoint(),baselineProvenance=await verifyProvenance(previousRoot),baseManifest=await manifest(previousRoot);
 const before=await inventoryRuntime(previousRoot,{exclude:baselineMetadata}),baselineDigest=inventoryDigest(before),metadataBefore=await baselineMetadataInventory(previousRoot);
 if(baselineDigest!==expectedBaselineDigest)fail('PASSWORD_STAGE_BASELINE_CHANGED');
 const overlay=await expectedOverlay(previousRoot);
 await fs.mkdir(path.dirname(candidate),{recursive:true});await fs.mkdir(candidate);
 for(const part of runtimeParts)await fs.cp(path.join(previousRoot,part),path.join(candidate,part),{recursive:true,errorOnExist:true,force:false,verbatimSymlinks:true});
 same(before,await inventoryRuntime(candidate),'PASSWORD_STAGE_COPY_MISMATCH');
 await fs.writeFile(path.join(candidate,'native/windows/DesktopAgent.cs'),overlay.desktop);
 await fs.writeFile(path.join(candidate,'src/platform/windows.mjs'),overlay.windows);
 run(process.execPath,['--check',path.join(candidate,'src/platform/windows.mjs')],'PASSWORD_STAGE_JAVASCRIPT_INVALID');
 const ps=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 run(ps,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(candidate,'scripts/build-windows-native.ps1'),'-Components','DesktopAgent'],'PASSWORD_STAGE_DESKTOP_BUILD_FAILED');
 // Execute copied baseline-compatible qualification; main requires newer,
 // unrelated native contracts and must not replace this preserved bundle.
 run(process.execPath,[path.join(candidate,'scripts/preflight-windows-native.mjs'),'--record-manifest'],'PASSWORD_STAGE_NATIVE_PREFLIGHT_FAILED');
 await fs.unlink(path.join(candidate,'RUNTIME-OVERLAY.json'));
 run(process.execPath,[path.join(candidate,'scripts/write-runtime-provenance.mjs'),candidate,source.commit,previousRoot,'--rebuilt-native'],'PASSWORD_STAGE_PROVENANCE_FAILED');
 const after=await inventoryRuntime(candidate),changed=verifyChanges(before,after);
 same(before,await inventoryRuntime(previousRoot,{exclude:baselineMetadata}),'PASSWORD_STAGE_BASE_CHANGED_DURING_STAGING');
 if(JSON.stringify(metadataBefore)!==JSON.stringify(await baselineMetadataInventory(previousRoot)))fail('PASSWORD_STAGE_BASE_METADATA_CHANGED');
 const current=await checkpoint();if(current.commit!==source.commit)fail('PASSWORD_STAGE_SOURCE_CHECKPOINT_CHANGED');same(source.files,current.files,'PASSWORD_STAGE_SOURCE_CHANGED');
 const receipt={schemaVersion:1,kind:'windows-authorized-password-input',phase:'staged',previousRoot,candidateRoot:candidate,sourceCommit:source.commit,baselineSourceCommit:baselineProvenance.sourceCommit,baselineDigest,candidateDigest:inventoryDigest(after),inventoryAlgorithm:'sha256-json-path-size-sha256-v1',baselineFiles:before,candidateFiles:after,changes:changed,unchangedFilesVerified:after.length-changed.length,baselineUnchangedVerified:true,preservedNative:Object.fromEntries(['ProcessHost.exe','UtilityAgent.exe'].map(name=>[name,baseManifest.sha256[name]])),nativeRebuilt:['DesktopAgent'],sourceFiles:source.files,excludedBaselineMetadata:baselineMetadata,baselineMetadataFiles:metadataBefore,activationPerformed:false,configurationRead:false,immutableRelease:false,publisherAuthenticated:false,createdAt:new Date().toISOString()};
 await fs.writeFile(path.join(candidate,receiptName),JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
 return verifyStaged({installedRoot:previousRoot,candidateRoot:candidate});
}
async function main(args){
 const options={};let verify=false;
 for(let i=0;i<args.length;i++){const flag=args[i];if(flag==='--verify-staged'){if(verify)fail('PASSWORD_STAGE_ARGUMENTS_INVALID');verify=true;continue;}const key={'--installed-root':'installedRoot','--candidate-root':'candidateRoot','--expected-baseline-digest':'expectedBaselineDigest'}[flag];if(!key||options[key]!==undefined||!args[i+1]||args[i+1].startsWith('--'))fail('PASSWORD_STAGE_ARGUMENTS_INVALID');options[key]=args[++i];}
 if(verify&&options.expectedBaselineDigest!==undefined)fail('PASSWORD_STAGE_ARGUMENTS_INVALID');
 if(process.platform!=='win32')fail('WINDOWS_REQUIRED');
 console.log(JSON.stringify(await (verify?verifyStaged(options):stage(options))));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({ok:false,code:/^[A-Z][A-Z0-9_]+$/.test(error.code??'')?error.code:'PASSWORD_STAGE_FAILED',activationPerformed:false}));process.exitCode=1;});
