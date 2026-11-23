// Inspect hosted fleet packages inside the connection service. The archive is
// data only: no path from it is opened, extracted, imported or executed.
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import {Readable,Transform,Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {Parser} from 'tar';
import {windowsRecoveryFiles} from './windows-recovery-files.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const source=value=>typeof value==='string'&&/^[a-f0-9]{40}$/.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.slice().sort().join(',');
const maxArchive=128*1024*1024;
const maxExpanded=1024*1024*1024;
const maxEntry=128*1024*1024;
const maxEntries=20000;
const paxFields=new Set(['path','size','mtime','atime','ctime','uid','gid','uname','gname','comment','charset','dev','ino','nlink','mode']);
const protectedWindows=['bin/windows/ProcessHost.exe',...['windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1'].map(name=>'src/platform/'+name)];
const supervisor=['src/companion/supervisor-entry.mjs','src/companion/supervisor-bootstrap.mjs','src/companion/supervisor-handoff.mjs','src/companion/installed-host.mjs','src/companion/bootstrap-config.mjs','src/companion/fleet-updater.mjs'];
const nativeWindows=['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe'].map(name=>'bin/windows/'+name);
const nativeMac=['bin/komlan-ax','bin/native-build.json','native/Accessibility.swift','bin/komlan-dialogs','bin/system-dialog-build.json','native/SystemDialogs.swift','bin/pc-document-ocr','bin/document-ocr-build.json','native/DocumentOCR.swift'];
const executableNames=platform=>new Set(platform==='win32'?['runtime/node.exe',...nativeWindows]:platform==='linux'?['runtime/node','personal-commands']:['runtime/node','personal-commands','Start Personal Commands.command','bin/komlan-ax','bin/komlan-dialogs','bin/pc-document-ocr']);
const metadataLimit=new Map([['RELEASE.json',5*1024*1024],['EXECUTABLE.json',2*1024*1024],['COMPANION.json',16384],['bin/windows/NATIVE-FEATURES.json',65536],['bin/native-build.json',65536],['bin/system-dialog-build.json',65536],['bin/document-ocr-build.json',65536]]);

function safeName(value,{directory=false}={}){
 if(typeof value!=='string'||!value||Buffer.byteLength(value)>4096||/[\\\x00-\x1f\x7f<>:"|?*]/.test(value)||path.posix.isAbsolute(value)||path.win32.isAbsolute(value))fail('HOSTED_RELEASE_PATH_INVALID');
 const name=directory&&value.endsWith('/')?value.slice(0,-1):value,parts=name.split('/');
 if(parts.length>64||parts.some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||Buffer.byteLength(part)>255||/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))fail('HOSTED_RELEASE_PATH_INVALID');
 return {name,parts};
}

function validatePax(text){
 if(typeof text!=='string')fail('HOSTED_RELEASE_METADATA_INVALID');
 if(/^\d+ /.test(text)){
  const lines=text.split('\n');if(lines.pop()!=='')fail('HOSTED_RELEASE_METADATA_INVALID');
  for(const line of lines){
   const match=/^(\d+) ([^= ]+)=(.*)$/.exec(line),key=match?.[2].replace(/^SCHILY\.(dev|ino|nlink)$/,'$1');
   if(!match||Number(match[1])!==Buffer.byteLength(line)+1||line.includes('\0')||!paxFields.has(key)||['size','uid','gid','dev','ino','nlink','mode'].includes(key)&&!/^\d+$/.test(match[3]))fail('HOSTED_RELEASE_METADATA_INVALID');
  }
 }else if(/[\\\x00-\x1f\x7f]/.test(text.replace(/\0$/,'')))fail('HOSTED_RELEASE_METADATA_INVALID');
}

function archivePaths(){
 let root=null,count=0,total=0;const explicit=new Set(),types=new Map(),spellings=new Map();
 return entry=>{
  if(++count>maxEntries)fail('HOSTED_RELEASE_ENTRY_LIMIT');
  if(!['Directory','File','OldFile'].includes(entry.type)||entry.linkpath||entry.header?.linkpath)fail('HOSTED_RELEASE_ENTRY_TYPE');
  for(const extension of [entry.extended,entry.globalExtended])if(extension&&Object.entries(extension).some(([key,value])=>value!==undefined&&value!==null&&key!=='global'&&!paxFields.has(key)))fail('HOSTED_RELEASE_METADATA_INVALID');
  safeName(entry.header?.path,{directory:entry.type==='Directory'});
  const {name,parts}=safeName(entry.path,{directory:entry.type==='Directory'});
  if(root===null){if(parts.length!==1||entry.type!=='Directory')fail('HOSTED_RELEASE_ROOT_INVALID');root=parts[0];}
  if(parts[0]!==root||parts.length===1&&entry.type!=='Directory')fail('HOSTED_RELEASE_ROOT_INVALID');
  const canonical=name.normalize('NFC').toLowerCase();
  if(explicit.has(canonical))fail('HOSTED_RELEASE_PATH_COLLISION');explicit.add(canonical);
  for(let i=1;i<=parts.length;i++){const spelling=parts.slice(0,i).join('/'),key=spelling.normalize('NFC').toLowerCase();if(spellings.has(key)&&spellings.get(key)!==spelling)fail('HOSTED_RELEASE_PATH_COLLISION');spellings.set(key,spelling);}
  for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join('/').normalize('NFC').toLowerCase();if(types.get(parent)==='file')fail('HOSTED_RELEASE_PATH_COLLISION');types.set(parent,'directory');}
  const kind=entry.type==='Directory'?'directory':'file';if(types.has(canonical)&&types.get(canonical)!==kind)fail('HOSTED_RELEASE_PATH_COLLISION');types.set(canonical,kind);
  if(!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>maxEntry||kind==='directory'&&entry.size!==0)fail('HOSTED_RELEASE_ENTRY_LIMIT');
  total+=entry.size;if(total>maxExpanded)fail('HOSTED_RELEASE_EXPANDED_LIMIT');
  return parts.slice(1).join('/');
 };
}

async function download(artifact,fetchImpl){
 let response;
 try{response=await fetchImpl(artifact.url,{redirect:'error',signal:AbortSignal.timeout(45000)});}catch{fail('HOSTED_RELEASE_UNAVAILABLE');}
 if(!response?.ok||response.redirected||response.url&&response.url!==artifact.url||!response.body?.getReader)fail('HOSTED_RELEASE_UNAVAILABLE');
 const declared=response.headers?.get?.('content-length');if(declared!==null&&declared!==undefined&&declared!==''&&(!/^\d+$/.test(declared)||Number(declared)!==artifact.bytes))fail('HOSTED_RELEASE_SIZE_MISMATCH');
 const reader=response.body.getReader(),chunks=[],hash=createHash('sha256');let bytes=0,finished=false;
 try{
  for(;;){const {done,value}=await reader.read();if(done){finished=true;break;}if(!(value instanceof Uint8Array))fail('HOSTED_RELEASE_UNAVAILABLE');bytes+=value.byteLength;if(bytes>artifact.bytes||bytes>maxArchive)fail('HOSTED_RELEASE_SIZE_MISMATCH');const chunk=Buffer.from(value);chunks.push(chunk);hash.update(chunk);}
 }catch(error){if(error.code?.startsWith('HOSTED_RELEASE_'))throw error;fail('HOSTED_RELEASE_UNAVAILABLE');}
 finally{if(!finished)await Promise.race([reader.cancel().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,1000))]);reader.releaseLock();}
 if(bytes!==artifact.bytes)fail('HOSTED_RELEASE_SIZE_MISMATCH');
 if(hash.digest('hex')!==artifact.sha256)fail('HOSTED_RELEASE_HASH_MISMATCH');
 return Buffer.concat(chunks,bytes);
}

async function inspectTar(snapshot){
 const verifyPath=archivePaths(),files=new Map(),metadata=new Map(),active=new Set(),work=[];
 let error=null,finished=false,framed=0,entries=0,expanded=0;
 const parser=new Parser({strict:true,maxMetaEntrySize:65536});
 const stop=reason=>{error??=reason;for(const entry of active)entry.destroy(error);if(!finished)queueMicrotask(()=>{if(!finished)parser.abort(error);});};
 parser.on('error',reason=>{error??=reason;});
 parser.on('ignoredEntry',()=>stop(Object.assign(Error('HOSTED_RELEASE_ENTRY_TYPE'),{code:'HOSTED_RELEASE_ENTRY_TYPE'})));
 parser.on('meta',value=>{try{if(++entries>maxEntries)fail('HOSTED_RELEASE_ENTRY_LIMIT');framed+=512+Math.ceil(Buffer.byteLength(value)/512)*512;validatePax(value);}catch(reason){stop(reason);}});
 parser.on('entry',entry=>{
  if(error){entry.resume();return;}
  active.add(entry);entry.on('error',()=>{});
  const operation=(async()=>{
   const name=verifyPath(entry);if(++entries>maxEntries)fail('HOSTED_RELEASE_ENTRY_LIMIT');framed+=512+Math.ceil(entry.size/512)*512;
   if(entry.type==='Directory'){entry.resume();return;}
   if(!name||name==='.env'||name==='.DS_Store')fail('HOSTED_RELEASE_UNTRACKED_FILE');
   const hash=createHash('sha256'),captureLimit=metadataLimit.get(name),chunks=[];let bytes=0;
   for await(const chunk of entry){bytes+=chunk.length;if(bytes>entry.size||bytes>maxEntry)fail('HOSTED_RELEASE_ENTRY_LIMIT');hash.update(chunk);if(captureLimit!==undefined){if(bytes>captureLimit)fail('HOSTED_RELEASE_METADATA_INVALID');chunks.push(chunk);}}
   if(bytes!==entry.size)fail('HOSTED_RELEASE_TRUNCATED');
   files.set(name,{path:name,kind:'file',sha256:hash.digest('hex'),size:bytes});
   if(captureLimit!==undefined)metadata.set(name,Buffer.concat(chunks,bytes));
  })().catch(reason=>{stop(reason);entry.resume();}).finally(()=>active.delete(entry));
  work.push(operation);
 });
 const bounded=new Transform({transform(chunk,_encoding,callback){expanded+=chunk.length;if(expanded>maxExpanded)callback(Object.assign(Error('HOSTED_RELEASE_EXPANDED_LIMIT'),{code:'HOSTED_RELEASE_EXPANDED_LIMIT'}));else callback(null,chunk);}});
 try{await pipeline(Readable.from([snapshot]),createGunzip(),bounded,parser,{signal:AbortSignal.timeout(30000)});}catch(reason){stop(reason);}
 finally{finished=true;for(const entry of active)if(error)entry.destroy(error);await Promise.all(work);}
 if(error){if(error.code?.startsWith('HOSTED_RELEASE_'))throw error;fail('HOSTED_RELEASE_ARCHIVE_INVALID');}if(!entries)fail('HOSTED_RELEASE_EMPTY');
 // node-tar can stop at the first tar end marker. Inspect all decompressed
 // bytes again so concatenated archives and nonzero trailing content fail.
 let read=0;
 const ending=new Writable({write(chunk,_encoding,callback){const start=Math.max(0,framed-read);read+=chunk.length;if(read>maxExpanded)callback(Object.assign(Error('HOSTED_RELEASE_EXPANDED_LIMIT'),{code:'HOSTED_RELEASE_EXPANDED_LIMIT'}));else if(start<chunk.length&&chunk.subarray(start).some(byte=>byte!==0))callback(Object.assign(Error('HOSTED_RELEASE_TRAILING_DATA'),{code:'HOSTED_RELEASE_TRAILING_DATA'}));else callback();}});
 try{await pipeline(Readable.from([snapshot]),createGunzip(),ending,{signal:AbortSignal.timeout(30000)});}catch(error){if(error.code?.startsWith('HOSTED_RELEASE_'))throw error;fail('HOSTED_RELEASE_ARCHIVE_INVALID');}
 if(read<framed+1024)fail('HOSTED_RELEASE_TRUNCATED');
 return {files,metadata};
}

function parseMetadata(metadata,name,max){
 const bytes=metadata.get(name);if(!bytes||bytes.length>max)fail('HOSTED_RELEASE_METADATA_INVALID');
 try{return JSON.parse(bytes.toString('utf8'));}catch{fail('HOSTED_RELEASE_METADATA_INVALID');}
}

function verifyInventory(files,metadata,sourceCommit,treeDigest){
 const release=parseMetadata(metadata,'RELEASE.json',5*1024*1024);
 if(!source(release.sourceCommit)||release.sourceCommit!==sourceCommit||release.schemaVersion!==1||!hex(release.treeDigest)||release.treeDigest!==treeDigest||!Array.isArray(release.files)||release.files.length>maxEntries||sha(JSON.stringify(release.files))!==treeDigest)fail('HOSTED_RELEASE_MANIFEST_INVALID');
 if(files.size!==release.files.length+1||!files.has('RELEASE.json'))fail('HOSTED_RELEASE_CONTENT_DRIFT');
 const seen=new Set();
 for(const row of release.files){
  if(!exact(row,['path','kind','sha256','size'])||row.kind!=='file'||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0)fail('HOSTED_RELEASE_MANIFEST_INVALID');
  safeName(row.path);const key=row.path.normalize('NFC').toLowerCase();if(seen.has(key)||row.path==='RELEASE.json'||row.path==='.env')fail('HOSTED_RELEASE_MANIFEST_INVALID');seen.add(key);
  const actual=files.get(row.path);if(!actual||actual.sha256!==row.sha256||actual.size!==row.size)fail('HOSTED_RELEASE_CONTENT_DRIFT');
 }
 return release.files;
}

function verifyProfile(rows,metadata,{sourceCommit,platform,arch,requireWindowsColdCoordinator,requireWindowsRecoveryCoordinator}){
 const profile=parseMetadata(metadata,'EXECUTABLE.json',2*1024*1024),actual=new Map(rows.map(row=>[row.path,row]));
 if(!exact(profile,['schemaVersion','profile','sourceCommit','platform','arch','files','native'])||profile.schemaVersion!==1||profile.profile!=='personal-commands-executable-v1'||profile.sourceCommit!==sourceCommit||profile.platform!==platform||profile.arch!==arch||!Array.isArray(profile.files)||profile.files.length!==rows.length||!Array.isArray(profile.native))fail('HOSTED_RELEASE_PROFILE_INVALID');
 const modes=new Map();for(const row of profile.files){if(!exact(row,['path','mode'])||![0o600,0o700].includes(row.mode)||!actual.has(row.path)||modes.has(row.path))fail('HOSTED_RELEASE_PROFILE_INVALID');modes.set(row.path,row.mode);}
 if(modes.get('EXECUTABLE.json')!==0o600||!actual.get('src/devices/runtime-child.mjs')?.size)fail('HOSTED_RELEASE_PROFILE_INVALID');
 const required=executableNames(platform);for(const name of required)if(!actual.get(name)?.size||modes.get(name)!==0o700)fail('HOSTED_RELEASE_PROFILE_INVALID');
 const native=platform==='win32'?[...nativeWindows,'bin/windows/NATIVE-FEATURES.json']:platform==='darwin'?nativeMac:[];
 if(profile.native.length!==native.length||native.some(name=>!profile.native.some(row=>row.path===name)))fail('HOSTED_RELEASE_NATIVE_INVALID');
 for(const row of profile.native){if(!exact(row,['path','sha256','size'])||!hex(row.sha256)||!Number.isSafeInteger(row.size)||row.size<0||actual.get(row.path)?.sha256!==row.sha256||actual.get(row.path)?.size!==row.size)fail('HOSTED_RELEASE_NATIVE_INVALID');}
 if(platform==='linux'&&[...actual.keys()].some(name=>name.startsWith('bin/windows/')||nativeMac.filter(file=>file.startsWith('bin/')).includes(name)))fail('HOSTED_RELEASE_NATIVE_INVALID');
 const requiredSupervisor=platform==='linux'?[...supervisor,'src/companion/browser-installed-entry.mjs','src/devices/browser-hosted-runtime.mjs']:[...supervisor,'apps/mcp-http/src/index.mjs','apps/mcp-http/src/shutdown.mjs','apps/mcp-stdio/src/index.mjs'];
 const coordinatorFiles=requireWindowsRecoveryCoordinator?windowsRecoveryFiles:requireWindowsColdCoordinator?['scripts/coordinate-windows-cold-recovery.ps1']:[];
 for(const name of [...requiredSupervisor,...(platform==='win32'?['scripts/cloud-device.mjs','scripts/start-device.mjs','scripts/read-windows-protected-upgrade.ps1',...coordinatorFiles,...protectedWindows]:[])])if(!actual.get(name)?.size)fail('HOSTED_RELEASE_REQUIRED_FILE');
 if(platform==='win32'){
  const features=parseMetadata(metadata,'bin/windows/NATIVE-FEATURES.json',65536);
  if(features.schemaVersion!==1||features.profile!=='extended'||nativeWindows.some(name=>features.sha256?.[name.split('/').at(-1)]!==actual.get(name)?.sha256))fail('HOSTED_RELEASE_NATIVE_INVALID');
 }else if(platform==='darwin'){
  for(const [meta,binary,code,version] of [['bin/native-build.json','bin/komlan-ax','native/Accessibility.swift',null],['bin/system-dialog-build.json','bin/komlan-dialogs','native/SystemDialogs.swift',null],['bin/document-ocr-build.json','bin/pc-document-ocr','native/DocumentOCR.swift',1]]){
   const value=parseMetadata(metadata,meta,65536);
   if(version!==null&&value.version!==version||value.sourceSha256!==actual.get(code)?.sha256||value.binarySha256!==actual.get(binary)?.sha256)fail('HOSTED_RELEASE_NATIVE_INVALID');
  }
 }
 return true;
}

/** Verify exact hosted bytes, inventory and executable profile without executing package content. */
export async function verifyHostedReleaseArtifact(artifact,{sourceCommit,fetchImpl=fetch,requireWindowsColdCoordinator=false,requireWindowsRecoveryCoordinator=false}={}){
 if(!exact(artifact,['platform','arch','format','url','bytes','sha256','treeDigest'])||!['darwin','win32','linux'].includes(artifact.platform)||!['x64','arm64'].includes(artifact.arch)||artifact.platform==='linux'&&artifact.arch!=='x64'||artifact.format!=='tar.gz'||!source(sourceCommit)||!hex(artifact.sha256)||!hex(artifact.treeDigest)||!Number.isSafeInteger(artifact.bytes)||artifact.bytes<1||artifact.bytes>maxArchive||typeof fetchImpl!=='function'||typeof requireWindowsColdCoordinator!=='boolean'||typeof requireWindowsRecoveryCoordinator!=='boolean'||requireWindowsRecoveryCoordinator&&(artifact.platform!=='win32'||artifact.arch!=='x64'))fail('HOSTED_RELEASE_INPUT_INVALID');
 let url;try{url=new URL(artifact.url);}catch{fail('HOSTED_RELEASE_ORIGIN_DENIED');}
 if(url.protocol!=='https:'||url.origin!=='https://personal-commands-connection.vercel.app'||url.username||url.password||url.search||url.hash||url.href!==artifact.url||!url.pathname.endsWith('.tar.gz'))fail('HOSTED_RELEASE_ORIGIN_DENIED');
 const snapshot=await download(artifact,fetchImpl),{files,metadata}=await inspectTar(snapshot);
 const rows=verifyInventory(files,metadata,sourceCommit,artifact.treeDigest);
 verifyProfile(rows,metadata,{sourceCommit,platform:artifact.platform,arch:artifact.arch,requireWindowsColdCoordinator,requireWindowsRecoveryCoordinator});
 const companion=parseMetadata(metadata,'COMPANION.json',16384);
 if(companion.schemaVersion!==1||companion.sourceCommit!==sourceCommit||companion.platform!==artifact.platform||companion.arch!==artifact.arch||companion.distribution!=='development'||companion.sourceDirty!==false||!/^v24\./.test(companion.nodeVersion)||companion.publisherAuthenticated!==false||artifact.platform==='win32'&&companion.windowsService!==true||artifact.platform==='linux'&&companion.browserService!==true)fail('HOSTED_RELEASE_PLATFORM_MISMATCH');
 return {bytes:artifact.bytes,sha256:artifact.sha256,treeDigest:artifact.treeDigest,files:structuredClone(rows),executableProfileVerified:true,platformMetadataVerified:true};
}
