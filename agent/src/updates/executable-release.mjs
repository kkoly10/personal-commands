// The executable profile is authenticated by RELEASE.json's signed tree digest.
// Tar metadata is never authority to grant execution. The inspection extractor
// remains regular-files-only and mode0600; this module restores an explicit,
// complete owner-only mode table only after archive and tree verification.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {inventory,verifyRelease,sha256} from '../installation/release-kit.mjs';
import {ownerModeMatches,syncDirectory} from '../state-file-platform.mjs';
import {assertVerifiedReleaseOffer,verifyReleaseTree} from './release-offer.mjs';
import {withVerifiedReleaseArchive} from './release-archive.mjs';
import {updateError} from './prototype-manifest.mjs';

const fail=code=>{throw updateError(code);};
const profileName='personal-commands-executable-v1';
const profileFile='EXECUTABLE.json';
const hex=/^[a-f0-9]{64}$/;
const source=/^[a-f0-9]{40}$/;
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const contained=(root,file)=>{const r=path.relative(root,file);return r!==''&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);};
const identity=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
const windowsNative=['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe'].map(n=>'bin/windows/'+n);
const macNative=['bin/komlan-ax','bin/native-build.json','native/Accessibility.swift','bin/komlan-dialogs','bin/system-dialog-build.json','native/SystemDialogs.swift','bin/pc-document-ocr','bin/document-ocr-build.json','native/DocumentOCR.swift'];
const executableNames=platform=>new Set(platform==='win32'?['runtime/node.exe',...windowsNative]:platform==='linux'?['runtime/node','personal-commands']:['runtime/node','personal-commands','Start Personal Commands.command','bin/komlan-ax','bin/komlan-dialogs','bin/pc-document-ocr']);
const nativeNames=platform=>platform==='win32'?[...windowsNative,'bin/windows/NATIVE-FEATURES.json']:platform==='linux'?[]:macNative;
const linuxHostFiles=['src/companion/supervisor-entry.mjs','src/companion/supervisor-bootstrap.mjs','src/companion/supervisor-handoff.mjs','src/companion/installed-host.mjs','src/companion/browser-installed-entry.mjs'];
const validTarget=(platform,arch)=>['win32','darwin','linux'].includes(platform)&&['x64','arm64'].includes(arch)&&(platform!=='linux'||arch==='x64');

function safeName(name){
 if(typeof name!=='string'||!name||Buffer.byteLength(name)>4096||/[\\\x00-\x1f\x7f<>:"|?*]/.test(name)||path.posix.isAbsolute(name)||path.win32.isAbsolute(name))fail('RELEASE_EXECUTABLE_PATH_INVALID');
 const parts=name.split('/');
 if(parts.length>64||parts.some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||Buffer.byteLength(part)>255||/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))fail('RELEASE_EXECUTABLE_PATH_INVALID');
 return name;
}

async function privateDirectory(directory){
 if(typeof directory!=='string'||!path.isAbsolute(directory))fail('RELEASE_EXECUTABLE_DIRECTORY_INVALID');
 const stat=await fs.lstat(directory),real=await fs.realpath(directory);
 if(!stat.isDirectory()||stat.isSymbolicLink()||!ownerModeMatches(stat))fail('RELEASE_EXECUTABLE_DIRECTORY_INVALID');
 return real;
}

async function readRegular(file,max=512*1024*1024){
 const before=await fs.lstat(file);
 if(!before.isFile()||before.isSymbolicLink()||before.size>max)fail('RELEASE_EXECUTABLE_FILE_INVALID');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 try{
  const opened=await handle.stat();if(identity(opened)!==identity(before)||!opened.isFile())fail('RELEASE_EXECUTABLE_FILE_CHANGED');
  const bytes=await handle.readFile(),after=await handle.stat(),current=await fs.lstat(file);
  if(bytes.length!==opened.size||identity(after)!==identity(opened)||identity(current)!==identity(opened)||current.isSymbolicLink())fail('RELEASE_EXECUTABLE_FILE_CHANGED');
  return bytes;
 }finally{await handle.close();}
}

async function copyVerified(file,target,expected){
 const before=await fs.lstat(file);
 if(!before.isFile()||before.isSymbolicLink()||before.size!==expected.size||before.size>512*1024*1024)fail('RELEASE_EXECUTABLE_FILE_CHANGED');
 const input=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
 let output,primaryError;
 try{
 const opened=await input.stat();if(!opened.isFile()||identity(opened)!==identity(before))fail('RELEASE_EXECUTABLE_FILE_CHANGED');
 await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
 output=await fs.open(target,'wx',0o600);const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let size=0;
 for(;;){const chunk=await input.read(buffer,0,buffer.length,null);if(!chunk.bytesRead)break;size+=chunk.bytesRead;if(size>expected.size)fail('RELEASE_EXECUTABLE_FILE_CHANGED');const bytes=buffer.subarray(0,chunk.bytesRead);hash.update(bytes);await output.writeFile(bytes);}
 const after=await input.stat(),current=await fs.lstat(file);
 if(size!==expected.size||hash.digest('hex')!==expected.sha256||identity(after)!==identity(opened)||identity(current)!==identity(opened)||current.isSymbolicLink())fail('RELEASE_EXECUTABLE_FILE_CHANGED');
 await output.sync();
 }catch(error){primaryError=error;throw error;}
 finally{const closed=await Promise.allSettled([input,output].map(handle=>Promise.resolve().then(()=>handle?.close())));const rejected=closed.find(result=>result.status==='rejected');if(!primaryError&&rejected)throw rejected.reason;}
}

function validateRows(rows,{allowEmpty=false}={}){
 if(!Array.isArray(rows)||!allowEmpty&&!rows.length||rows.length>20000)fail('RELEASE_EXECUTABLE_PROFILE_INVALID');
 const seen=new Set(),spellings=new Map();
 for(const row of rows){
  safeName(row.path);const key=row.path.normalize('NFC').toLowerCase();if(seen.has(key))fail('RELEASE_EXECUTABLE_PATH_COLLISION');seen.add(key);
  const parts=row.path.split('/');for(let i=1;i<=parts.length;i++){const spelling=parts.slice(0,i).join('/'),canonical=spelling.normalize('NFC').toLowerCase();if(spellings.has(canonical)&&spellings.get(canonical)!==spelling)fail('RELEASE_EXECUTABLE_PATH_COLLISION');spellings.set(canonical,spelling);}
 }
}

async function readProfile(root,verified,platform,arch){
 if(!validTarget(platform,arch))fail('RELEASE_EXECUTABLE_PROFILE_INVALID');
 const bytes=await readRegular(path.join(root,profileFile),2*1024*1024);let profile;
 try{profile=JSON.parse(bytes.toString('utf8'));}catch{fail('RELEASE_EXECUTABLE_PROFILE_INVALID');}
 if(!exact(profile,['schemaVersion','profile','sourceCommit','platform','arch','files','native'])||profile.schemaVersion!==1||profile.profile!==profileName||profile.sourceCommit!==verified.sourceCommit||profile.platform!==platform||profile.arch!==arch)fail('RELEASE_EXECUTABLE_PROFILE_INVALID');
 validateRows(profile.files);validateRows(profile.native,{allowEmpty:platform==='linux'});
 if(profile.files.some(row=>!exact(row,['path','mode'])||![0o600,0o700].includes(row.mode)||row.path==='RELEASE.json')||profile.native.some(row=>!exact(row,['path','sha256','size'])||!hex.test(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0))fail('RELEASE_EXECUTABLE_PROFILE_INVALID');
 const manifest=JSON.parse((await readRegular(path.join(root,'RELEASE.json'),5*1024*1024)).toString('utf8'));
 if(manifest.files.some(row=>row.kind!=='file'))fail('RELEASE_EXECUTABLE_LINK_DENIED');
 const modeMap=new Map(profile.files.map(row=>[row.path,row.mode])),actual=new Map(manifest.files.map(row=>[row.path,row]));
 if(modeMap.size!==actual.size||[...actual.keys()].some(name=>!modeMap.has(name))||modeMap.get(profileFile)!==0o600)fail('RELEASE_EXECUTABLE_MODE_TABLE_INVALID');
 if(!actual.get('src/devices/runtime-child.mjs')?.size)fail('RELEASE_ENTRYPOINT_INVALID');
 if(platform==='linux'&&linuxHostFiles.some(name=>!actual.get(name)?.size))fail('RELEASE_EXECUTABLE_REQUIRED_FILE');
 if(platform==='linux'&&[...actual.keys()].some(name=>name.startsWith('bin/windows/')||macNative.filter(file=>file.startsWith('bin/')).includes(name)))fail('RELEASE_EXECUTABLE_NATIVE_INVALID');
 const native=nativeNames(platform);
 if(profile.native.length!==native.length||native.some(name=>!profile.native.some(row=>row.path===name)))fail('RELEASE_EXECUTABLE_NATIVE_INVALID');
 for(const row of profile.native){const entry=actual.get(row.path);if(!entry||entry.sha256!==row.sha256||entry.size!==row.size)fail('RELEASE_EXECUTABLE_NATIVE_INVALID');}
 const required=executableNames(platform);
 for(const name of required){if(!actual.has(name)||modeMap.get(name)!==0o700)fail('RELEASE_EXECUTABLE_REQUIRED_FILE');}
 if(platform==='win32'){
  let nativeManifest;try{nativeManifest=JSON.parse((await readRegular(path.join(root,'bin/windows/NATIVE-FEATURES.json'),65536)).toString('utf8'));}catch{fail('RELEASE_EXECUTABLE_NATIVE_INVALID');}
  if(nativeManifest.schemaVersion!==1||nativeManifest.profile!=='extended'||windowsNative.some(name=>nativeManifest.sha256?.[path.posix.basename(name)]!==actual.get(name)?.sha256))fail('RELEASE_EXECUTABLE_NATIVE_INVALID');
 }else if(platform==='darwin'){
  for(const [meta,binary,code,version] of [['bin/native-build.json','bin/komlan-ax','native/Accessibility.swift',null],['bin/system-dialog-build.json','bin/komlan-dialogs','native/SystemDialogs.swift',null],['bin/document-ocr-build.json','bin/pc-document-ocr','native/DocumentOCR.swift',1]]){
   let data;try{data=JSON.parse((await readRegular(path.join(root,meta),65536)).toString('utf8'));}catch{fail('RELEASE_EXECUTABLE_NATIVE_INVALID');}
   if(version!==null&&data.version!==version||data.sourceSha256!==actual.get(code)?.sha256||data.binarySha256!==actual.get(binary)?.sha256)fail('RELEASE_EXECUTABLE_NATIVE_INVALID');
  }
 }
 return profile;
}

// Native pins are trusted local bootstrap configuration, never supplied by the
// offer. A Mac JS release can reuse existing signed native identities only when
// all native source/build/binary bytes agree. Relocation is not qualification.
async function verifyNativePins(profile,nativePins){
 if(profile.platform==='linux'&&nativePins!==undefined&&nativePins!==null)fail('RELEASE_NATIVE_PIN_INVALID');
 if(profile.platform!=='darwin')return null;
 if(!exact(nativePins,['root','files'])||typeof nativePins.root!=='string'||!path.isAbsolute(nativePins.root))fail('RELEASE_NATIVE_PINS_REQUIRED');
 validateRows(nativePins.files);
 if(nativePins.files.length!==profile.native.length||nativePins.files.some(row=>!exact(row,['path','sha256','size'])))fail('RELEASE_NATIVE_PIN_MISMATCH');
 const pinMap=new Map(nativePins.files.map(row=>[row.path,row]));
 const root=await fs.realpath(nativePins.root),rootStat=await fs.lstat(nativePins.root);
 if(!rootStat.isDirectory()||rootStat.isSymbolicLink())fail('RELEASE_NATIVE_PIN_INVALID');
 for(const row of profile.native){
  const pin=pinMap.get(row.path);if(!pin||pin.sha256!==row.sha256||pin.size!==row.size)fail('RELEASE_NATIVE_PIN_MISMATCH');
  let current=root;
  for(const part of row.path.split('/').slice(0,-1)){current=path.join(current,part);const stat=await fs.lstat(current);if(!stat.isDirectory()||stat.isSymbolicLink())fail('RELEASE_NATIVE_PIN_INVALID');}
  const target=path.join(root,row.path),bytes=await readRegular(target);
  if(bytes.length!==pin.size||sha256(bytes)!==pin.sha256)fail('RELEASE_NATIVE_PIN_MISMATCH');
  if(executableNames('darwin').has(row.path)&&process.platform!=='win32'&&((await fs.lstat(target)).mode&0o111)===0)fail('RELEASE_NATIVE_PIN_INVALID');
 }
 return {root,files:structuredClone(profile.native)};
}

async function assertModes(root,profile){
 if(process.platform==='win32')return;
 for(const row of [...profile.files,{path:'RELEASE.json',mode:0o600}]){const stat=await fs.lstat(path.join(root,row.path));if((stat.mode&0o777)!==row.mode)fail('RELEASE_EXECUTABLE_MODE_DRIFT');}
}

// Producer-side validation before signing. This is deliberately not a verified
// offer capability and cannot authorize activation or download of this tree.
export async function verifyExecutablePackage(root,{sourceCommit,platform,arch,nativePins}={}){
 if(!source.test(sourceCommit??'')||!validTarget(platform,arch))fail('RELEASE_EXECUTABLE_BUILD_INVALID');
 const verified=await verifyRelease(root);
 if(verified.sourceCommit!==sourceCommit)fail('RELEASE_EXECUTABLE_SOURCE_MISMATCH');
 if(await fs.lstat(path.join(root,'.env')).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))fail('RELEASE_UNEXPECTED_CONFIG');
 const runtimeRoot=await fs.realpath(root),profile=await readProfile(runtimeRoot,verified,platform,arch),pins=await verifyNativePins(profile,nativePins);
 await assertModes(runtimeRoot,profile);
 return {...verified,runtimeRoot,executableProfile:profileName,nativePins:pins};
}

export async function verifyExecutableReleaseTree(root,accepted,{nativePins}={}){
 assertVerifiedReleaseOffer(accepted);
 const verified=await verifyReleaseTree(root,accepted),profile=await readProfile(verified.runtimeRoot,verified,accepted.artifact.platform,accepted.artifact.arch);
 const pins=await verifyNativePins(profile,nativePins);await assertModes(verified.runtimeRoot,profile);
 // Retained roots are verified through the same authenticated content and modes;
 // no extraction or chmod can repair unexpected drift during activation.
 return {...verified,executableProfile:profileName,nativePins:pins};
}

async function removeOwned(stage,parent,prefix){
 const stat=await fs.lstat(stage),real=await fs.realpath(stage);
 if(stat.isSymbolicLink()||!stat.isDirectory()||real!==stage||path.dirname(real)!==parent||!path.basename(real).startsWith(prefix))fail('RELEASE_EXECUTABLE_STAGE_INVALID');
 await fs.rm(real,{recursive:true,force:true});
}

// Normalize a previously inventoried platform package into a new private tree.
// Only file links below node_modules with exact inventoried internal targets are
// materialized; arbitrary links, directory links and untracked bytes are denied.
export async function prepareExecutableReleasePackage(sourceRoot,{directory,sourceCommit,platform=process.platform,arch=process.arch}={}){
 if(!source.test(sourceCommit??'')||!validTarget(platform,arch))fail('RELEASE_EXECUTABLE_BUILD_INVALID');
 const verified=await verifyRelease(sourceRoot),real=await fs.realpath(sourceRoot);
 if(verified.sourceCommit!==sourceCommit)fail('RELEASE_EXECUTABLE_SOURCE_MISMATCH');
 if(await fs.lstat(path.join(real,'.env')).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))fail('RELEASE_UNEXPECTED_CONFIG');
 const manifest=JSON.parse((await readRegular(path.join(real,'RELEASE.json'),5*1024*1024)).toString('utf8'));
 validateRows(manifest.files);
 if(manifest.files.some(row=>row.path===profileFile))fail('RELEASE_EXECUTABLE_ALREADY_PREPARED');
 const originals=new Map(manifest.files.map(row=>[row.path,row]));
 const parent=await privateDirectory(directory);
 if(parent===real||contained(real,parent))fail('RELEASE_EXECUTABLE_BUILD_INSIDE_SOURCE');
 const stage=await fs.mkdtemp(path.join(parent,'pc-executable-build-'));let complete=false;
 try{
  await fs.chmod(stage,0o700);const modes=[];
  for(const row of manifest.files){
   let file=path.join(real,row.path),expected=row;
   if(row.kind==='link'){
    if(!row.path.startsWith('node_modules/')||await fs.readlink(file)!==row.target)fail('RELEASE_EXECUTABLE_LINK_DENIED');
    const resolved=await fs.realpath(file);if(!contained(real,resolved))fail('RELEASE_EXECUTABLE_LINK_DENIED');
    const relative=path.relative(real,resolved).split(path.sep).join('/');expected=originals.get(relative);
    if(!expected||expected.kind!=='file'||!relative.startsWith('node_modules/'))fail('RELEASE_EXECUTABLE_LINK_DENIED');
    file=resolved;
   }else if(row.kind!=='file')fail('RELEASE_EXECUTABLE_LINK_DENIED');
   await copyVerified(file,path.join(stage,row.path),expected);
   const mode=executableNames(platform).has(row.path)||((await fs.lstat(file)).mode&0o111)!==0?0o700:0o600;
   modes.push({path:row.path,mode});
  }
  modes.push({path:profileFile,mode:0o600});modes.sort((a,b)=>a.path.localeCompare(b.path));
  const before=await inventory(stage),fileMap=new Map(before.map(row=>[row.path,row])),native=nativeNames(platform).map(name=>{
   const row=fileMap.get(name);if(!row||row.kind!=='file')fail('RELEASE_EXECUTABLE_NATIVE_INVALID');return {path:name,sha256:row.sha256,size:row.size};
  });
  const profile={schemaVersion:1,profile:profileName,sourceCommit,platform,arch,files:modes,native};
  await fs.writeFile(path.join(stage,profileFile),JSON.stringify(profile)+'\n',{flag:'wx',mode:0o600});
  const files=await inventory(stage),treeDigest=sha256(JSON.stringify(files));
  await fs.writeFile(path.join(stage,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit,createdAt:new Date().toISOString(),treeDigest,files})+'\n',{flag:'wx',mode:0o600});
  for(const row of modes)await fs.chmod(path.join(stage,row.path),row.mode);
  await fs.chmod(path.join(stage,'RELEASE.json'),0o600);
  const result=await verifyRelease(stage);await readProfile(stage,result,platform,arch);await assertModes(stage,profile);
  const repeated=await verifyRelease(real);if(repeated.sourceCommit!==verified.sourceCommit||repeated.treeDigest!==verified.treeDigest)fail('RELEASE_EXECUTABLE_FILE_CHANGED');
  await syncDirectory(stage);complete=true;return {root:stage,...result,platform,arch,executableProfile:profileName,normalizedLinks:manifest.files.filter(row=>row.kind==='link').length};
 }finally{if(!complete)await removeOwned(stage,parent,'pc-executable-build-');}
}

export async function stageExecutableRelease(file,accepted,{directory,nativePins}={}){
 assertVerifiedReleaseOffer(accepted);
 const parent=await privateDirectory(directory),prefix=accepted.artifact.treeDigest+'-';
 const entries=await fs.readdir(parent,{withFileTypes:true});
 if(entries.length>10000)fail('RELEASE_EXECUTABLE_STAGE_LIMIT');
 let rejectedRetainedCandidates=0;
 for(const entry of entries.filter(row=>row.name.startsWith(prefix)).sort((a,b)=>a.name.localeCompare(b.name))){
  try{
   if(!new RegExp('^'+prefix+'[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$').test(entry.name)||!entry.isDirectory()||entry.isSymbolicLink())fail('RELEASE_EXECUTABLE_STAGE_INVALID');
   const published=path.join(parent,entry.name),stat=await fs.lstat(published);
   if(!ownerModeMatches(stat))fail('RELEASE_EXECUTABLE_STAGE_INVALID');
   const verified=await verifyExecutableReleaseTree(published,accepted,{nativePins});return {root:published,...verified,alreadyStaged:true,rejectedRetainedCandidates};
  }catch(error){
   if(error.code==='RELEASE_EXPIRED'||error.code?.startsWith('RELEASE_NATIVE_PIN'))throw error;
   // A stale or corrupt candidate never masks another verified copy. Preserve
   // it for host diagnostics; this function neither repairs nor deletes it.
   rejectedRetainedCandidates++;
  }
 }
 return withVerifiedReleaseArchive(file,accepted,async(tree,verified)=>{
  const profile=await readProfile(tree,verified,accepted.artifact.platform,accepted.artifact.arch);await verifyNativePins(profile,nativePins);
  const stage=await fs.mkdtemp(path.join(parent,'pc-executable-stage-'));let ownsStage=true;
  try{
   await fs.chmod(stage,0o700);
   const manifest=JSON.parse((await readRegular(path.join(tree,'RELEASE.json'),5*1024*1024)).toString('utf8'));
   for(const row of manifest.files)await copyVerified(path.join(tree,row.path),path.join(stage,row.path),row);
   const releaseBytes=await readRegular(path.join(tree,'RELEASE.json'),5*1024*1024);await fs.writeFile(path.join(stage,'RELEASE.json'),releaseBytes,{flag:'wx',mode:0o600});
   for(const row of profile.files)await fs.chmod(path.join(stage,row.path),row.mode);
   await fs.chmod(path.join(stage,'RELEASE.json'),0o600);
   await verifyExecutableReleaseTree(stage,accepted,{nativePins});
   // A complete root appears in one rename. The random suffix prevents a
   // crashed publisher's partial claim from blocking this content digest and
   // lets concurrent stages retain both copies without replacing a root. A
   // repeated offer reuses a fully verified completed copy above. Temporary
   // trees are never considered runnable, and their GC belongs to the host.
   const published=path.join(parent,prefix+randomUUID());
   if(await fs.lstat(published).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;}))fail('RELEASE_EXECUTABLE_STAGE_BUSY');
   await fs.rename(stage,published);ownsStage=false;await syncDirectory(parent);
   const result=await verifyExecutableReleaseTree(published,accepted,{nativePins});
   return {root:published,...result,alreadyStaged:false,rejectedRetainedCandidates};
  }finally{
   if(ownsStage)await removeOwned(stage,parent,'pc-executable-stage-');
  }
 });
}

export const executableReleaseProfile=profileName;
