import fs from 'node:fs/promises';
import {constants,createReadStream} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGunzip} from 'node:zlib';
import {Transform,Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {Parser} from 'tar';
import {ownerModeMatches} from '../state-file-platform.mjs';
import {verifyReleaseTree,assertVerifiedReleaseOffer} from './release-offer.mjs';
import {updateError} from './prototype-manifest.mjs';

const fail=code=>{throw updateError(code);};
const defaults={maxEntries:50000,maxExpandedBytes:2*1024**3,maxEntryBytes:512*1024**2};
const paxFields=new Set(['path','size','mtime','atime','ctime','uid','gid','uname','gname','comment','charset','dev','ino','nlink','mode']);
const identity=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');

// Verify the exact compressed bytes that will be parsed, rather than opening
// a caller-selected path again after hashing it. The copy stays owner-private.
async function copyArchive(file,target,artifact){
 let input,output,primaryError;
 try{
  const before=await fs.lstat(file);
  if(!before.isFile()||before.isSymbolicLink()||before.size!==artifact.bytes)fail('RELEASE_ARCHIVE_CHANGED');
  input=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const opened=await input.stat();if(!opened.isFile()||identity(opened)!==identity(before))fail('RELEASE_ARCHIVE_CHANGED');
  output=await fs.open(target,'wx',0o600);const hash=createHash('sha256'),buffer=Buffer.alloc(65536);let bytes=0;
  for(;;){const chunk=await input.read(buffer,0,buffer.length,null);if(!chunk.bytesRead)break;bytes+=chunk.bytesRead;if(bytes>artifact.bytes)fail('RELEASE_ARCHIVE_CHANGED');hash.update(buffer.subarray(0,chunk.bytesRead));await output.writeFile(buffer.subarray(0,chunk.bytesRead));}
  const after=await input.stat(),current=await fs.lstat(file);
  if(bytes!==artifact.bytes||hash.digest('hex')!==artifact.sha256||identity(after)!==identity(opened)||identity(current)!==identity(opened)||current.isSymbolicLink())fail('RELEASE_ARCHIVE_CHANGED');
  await output.sync();
 }catch(error){primaryError=error;throw error;}
 finally{
  const closed=await Promise.allSettled([input,output].map(handle=>Promise.resolve().then(()=>handle?.close())));
  if(!primaryError){const failed=closed.find(result=>result.status==='rejected');if(failed)throw failed.reason;}
 }
}

function paths(limits){
 let root=null,count=0,total=0;const explicit=new Set(),types=new Map(),spellings=new Map();
 return entry=>{
  if(++count>limits.maxEntries)fail('RELEASE_ARCHIVE_ENTRY_LIMIT');
  if(!['Directory','File','OldFile'].includes(entry.type)||entry.linkpath||entry.header?.linkpath)fail('RELEASE_ARCHIVE_ENTRY_TYPE');
  for(const metadata of [entry.extended,entry.globalExtended])if(metadata&&Object.entries(metadata).some(([key,value])=>value!==undefined&&value!==null&&key!=='global'&&!paxFields.has(key)))fail('RELEASE_ARCHIVE_METADATA_INVALID');
  const raw=entry.header?.path;
  // ReadEntry normalizes Windows slashes; validate the original header/PAX
  // path too, so normalization cannot conceal a forbidden archive spelling.
  const safe=value=>{
   if(typeof value!=='string'||!value||Buffer.byteLength(value)>4096||/[\\\x00-\x1f\x7f<>:"|?*]/.test(value)||path.posix.isAbsolute(value)||path.win32.isAbsolute(value))fail('RELEASE_ARCHIVE_PATH_INVALID');
   const name=entry.type==='Directory'&&value.endsWith('/')?value.slice(0,-1):value,parts=name.split('/');
   if(parts.length>64||parts.some(part=>!part||part==='.'||part==='..'||/[. ]$/.test(part)||Buffer.byteLength(part)>255||/^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))fail('RELEASE_ARCHIVE_PATH_INVALID');
   return {name,parts};
  };
  safe(raw);const {name,parts}=safe(entry.path);
  if(root===null){if(parts.length!==1||entry.type!=='Directory')fail('RELEASE_ARCHIVE_ROOT_INVALID');root=parts[0];}
  if(parts[0]!==root||parts.length===1&&entry.type!=='Directory')fail('RELEASE_ARCHIVE_ROOT_INVALID');
  const key=name.normalize('NFC').toLowerCase();
  if(explicit.has(key))fail('RELEASE_ARCHIVE_PATH_COLLISION');explicit.add(key);
  for(let i=1;i<=parts.length;i++){const spelling=parts.slice(0,i).join('/'),canonical=spelling.normalize('NFC').toLowerCase();if(spellings.has(canonical)&&spellings.get(canonical)!==spelling)fail('RELEASE_ARCHIVE_PATH_COLLISION');spellings.set(canonical,spelling);}
  for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join('/').normalize('NFC').toLowerCase();if(types.get(parent)==='file')fail('RELEASE_ARCHIVE_PATH_COLLISION');types.set(parent,'directory');}
  const kind=entry.type==='Directory'?'directory':'file';if(types.has(key)&&types.get(key)!==kind)fail('RELEASE_ARCHIVE_PATH_COLLISION');types.set(key,kind);
  if(!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>limits.maxEntryBytes||kind==='directory'&&entry.size!==0)fail('RELEASE_ARCHIVE_ENTRY_LIMIT');
  total+=entry.size;if(total>limits.maxExpandedBytes)fail('RELEASE_ARCHIVE_EXPANDED_LIMIT');
  return parts.slice(1);
 };
}

async function extract(snapshot,destination,limits){
 const validate=paths(limits),work=[],active=new Set();let error=null,finished=false,expanded=0,entries=0,framedBytes=0;
 const parser=new Parser({strict:true,maxMetaEntrySize:65536});
 const stop=reason=>{
  error??=reason;
  for(const entry of active)entry.destroy(error);
  if(!finished)queueMicrotask(()=>{if(!finished)parser.abort(error);});
 };
 // The persistent handler also covers an asynchronously failed file writer
 // after parser completion; each such failure is awaited below.
 parser.on('error',reason=>{error??=reason;});
 parser.on('ignoredEntry',()=>stop(updateError('RELEASE_ARCHIVE_ENTRY_TYPE')));
 parser.on('meta',text=>{
  if(++entries>limits.maxEntries){stop(updateError('RELEASE_ARCHIVE_ENTRY_LIMIT'));return;}
  // node-tar deliberately ignores unknown PAX keys. Refuse them before that
  // normalization, especially sparse/link/type extensions understood by other
  // extractors. GNU long names have no key/value records and are checked again
  // through their original effective Header path on the following entry.
  if(typeof text!=='string'){stop(updateError('RELEASE_ARCHIVE_METADATA_INVALID'));return;}
  framedBytes+=512+Math.ceil(Buffer.byteLength(text)/512)*512;
  if(/^\d+ /.test(text)){
   const lines=text.split('\n');if(lines.pop()!==''){stop(updateError('RELEASE_ARCHIVE_METADATA_INVALID'));return;}
   for(const line of lines){const match=/^(\d+) ([^= ]+)=(.*)$/.exec(line),key=match?.[2].replace(/^SCHILY\.(dev|ino|nlink)$/,'$1');if(!match||Number(match[1])!==Buffer.byteLength(line)+1||line.includes('\0')||!paxFields.has(key)||['size','uid','gid','dev','ino','nlink','mode'].includes(key)&&!/^\d+$/.test(match[3])){stop(updateError('RELEASE_ARCHIVE_METADATA_INVALID'));return;}}
  }else if(/[\\\x00-\x1f\x7f]/.test(text.replace(/\0$/,'')))stop(updateError('RELEASE_ARCHIVE_METADATA_INVALID'));
 });
 parser.on('entry',entry=>{
  if(error){entry.resume();return;}
  active.add(entry);entry.on('error',()=>{});
  const operation=(async()=>{
   const parts=validate(entry);entries++;framedBytes+=512+Math.ceil(entry.size/512)*512;if(entries>limits.maxEntries)fail('RELEASE_ARCHIVE_ENTRY_LIMIT');
   const target=path.resolve(destination,...parts),relative=path.relative(destination,target);
   if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))fail('RELEASE_ARCHIVE_PATH_INVALID');
   if(entry.type==='Directory'){await fs.mkdir(target,{recursive:true,mode:0o700});entry.resume();return;}
   await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});const handle=await fs.open(target,'wx',0o600);let bytes=0;
   try{for await(const chunk of entry){bytes+=chunk.length;if(bytes>entry.size||bytes>limits.maxEntryBytes)fail('RELEASE_ARCHIVE_ENTRY_LIMIT');await handle.writeFile(chunk);}if(bytes!==entry.size)fail('RELEASE_ARCHIVE_TRUNCATED');}
   finally{await handle.close();}
  })().catch(reason=>{stop(reason);entry.resume();}).finally(()=>active.delete(entry));
  work.push(operation);
 });
 const bounded=new Transform({transform(chunk,_encoding,callback){expanded+=chunk.length;if(expanded>limits.maxExpandedBytes)callback(updateError('RELEASE_ARCHIVE_EXPANDED_LIMIT'));else callback(null,chunk);}});
 try{await pipeline(createReadStream(snapshot),createGunzip(),bounded,parser,{signal:AbortSignal.timeout(120000)});}
 catch(reason){stop(reason);}
 finally{finished=true;for(const entry of active)if(error)entry.destroy(error);await Promise.all(work);}
 if(error)throw error;if(!entries)fail('RELEASE_ARCHIVE_EMPTY');
 // A tar parser may stop at its first end marker. Reject concatenated hidden
 // archives or other nonzero trailing content, using the same immutable gzip
 // snapshot and the exact header/body framing observed by this parser.
 let readBytes=0;
 const ending=new Writable({write(chunk,_encoding,callback){const begin=Math.max(0,framedBytes-readBytes);readBytes+=chunk.length;if(readBytes>limits.maxExpandedBytes)callback(updateError('RELEASE_ARCHIVE_EXPANDED_LIMIT'));else if(begin<chunk.length&&chunk.subarray(begin).some(byte=>byte!==0))callback(updateError('RELEASE_ARCHIVE_TRAILING_DATA'));else callback();}});
 await pipeline(createReadStream(snapshot),createGunzip(),ending,{signal:AbortSignal.timeout(120000)});
 if(readBytes<framedBytes+1024)fail('RELEASE_ARCHIVE_TRUNCATED');
}

// Private archive verification: nothing extracted here is executed or installed.
// Companion builders place exactly one directory in their tar.gz archives.
// Links and unusual metadata require a separately qualified package profile.
export async function withVerifiedReleaseArchive(file,accepted,useTree,options={}){
 assertVerifiedReleaseOffer(accepted);
 if(typeof useTree!=='function')fail('RELEASE_ARCHIVE_CALLBACK_REQUIRED');
 if(typeof file!=='string'||!path.isAbsolute(file))fail('RELEASE_ARCHIVE_PATH_INVALID');
 if(accepted?.artifact?.format!=='tar.gz')fail('RELEASE_PUBLISHER_FORMAT_UNSUPPORTED');
 const limits={...defaults,...options};for(const [key,value] of Object.entries(limits))if(!Object.hasOwn(defaults,key)||!Number.isSafeInteger(value)||value<1||value>defaults[key])fail('RELEASE_ARCHIVE_LIMIT_INVALID');
 const parent=await fs.realpath(os.tmpdir()),temporary=await fs.mkdtemp(path.join(parent,'pc-release-archive-'));
 try{
  await fs.chmod(temporary,0o700);if(!ownerModeMatches(await fs.lstat(temporary)))fail('RELEASE_ARCHIVE_STAGE_INVALID');
  const snapshot=path.join(temporary,'archive.tar.gz'),tree=path.join(temporary,'tree');await fs.mkdir(tree,{mode:0o700});
  await copyArchive(file,snapshot,accepted.artifact);await extract(snapshot,tree,limits);
  const verified=await verifyReleaseTree(tree,accepted);
  let platformMetadataVerified=false;
  try{
   const metadata=path.join(tree,'COMPANION.json'),stat=await fs.lstat(metadata);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16384)fail('RELEASE_ARCHIVE_PLATFORM_MISMATCH');
   let companion;try{companion=JSON.parse(await fs.readFile(metadata,'utf8'));}catch{fail('RELEASE_ARCHIVE_PLATFORM_MISMATCH');}
   if(companion.schemaVersion!==1||companion.sourceCommit!==verified.sourceCommit||companion.platform!==accepted.artifact.platform||companion.arch!==accepted.artifact.arch)fail('RELEASE_ARCHIVE_PLATFORM_MISMATCH');
   platformMetadataVerified=true;
  }catch(error){if(error.code!=='ENOENT')throw error;}
  // Consume/copy verified bytes inside this callback. This private inspection
  // profile uses mode600 files, not runnable/preserved executable permissions.
  // A returned pathname does not extend its lifetime beyond the callback.
  return await useTree(tree,{...verified,platformMetadataVerified});
 }finally{
  // Verify this exact, newly owned target before any recursive removal.
  const actual=await fs.realpath(temporary),stat=await fs.lstat(temporary);
  if(actual!==temporary||stat.isSymbolicLink()||path.dirname(actual)!==parent||!path.basename(actual).startsWith('pc-release-archive-'))fail('RELEASE_ARCHIVE_STAGE_INVALID');
  await fs.rm(actual,{recursive:true,force:true});
 }
}
export const verifyReleaseArchive=(file,accepted,options={})=>withVerifiedReleaseArchive(file,accepted,async(_tree,verified)=>({sourceCommit:verified.sourceCommit,treeDigest:verified.treeDigest,archiveTreeVerified:true,platformMetadataVerified:verified.platformMetadataVerified}),options);
