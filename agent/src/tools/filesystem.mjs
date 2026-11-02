import fs from 'node:fs/promises';
import {SearchManager} from '../search-manager.mjs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import { assertAllowedPath, assertNoProtectedDescendants } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {nativeUI} from '../native-ui.mjs';
import { truncateUtf8 } from '../utils.mjs';
import {movePath} from '../filesystem-move.mjs';
import {pathDigest,pathManifest,manifestDigest} from '../path-digest.mjs';
import {killSwitchActive} from '../policy.mjs';
import {pathIsWithin} from '../platform/contracts.mjs';

function lineSlice(text, offset = 0, length = 1000) {
  const lines = text.split(/\r?\n/);
  const start = offset < 0 ? Math.max(0, lines.length + offset) : Math.max(0, offset);
  const count = Math.max(1, Math.min(Number(length) || 1000, 5000));
  return { lines: lines.slice(start, start + count), start, total: lines.length };
}

export function createFilesystemTools(config,{moveOptions,copyImpl=fs.cp,internalSourceRoots=[]}={}) {
  const activeConfig=(execution={})=>execution.effectiveConfig??config;
  async function list(args,execution={}) {
    const active=activeConfig(execution);
    const dir = await assertAllowedPath(args.path, active, { mustExist: true });
    const depth = Math.max(1, Math.min(Number(args.depth) || 1, 5));
    const limit = Math.max(1, Math.min(Number(args.limit) || 500, 5000));
    const results = [],scanLimit=100000,skipped={unavailable:0,protected:0};
    async function walk(current, level) {
      if (results.length >= scanLimit || level > depth) return;
      const entries = await fs.readdir(current, { withFileTypes: true });
      entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      for (const entry of entries) {
        if (results.length >= scanLimit) break;
        const full = path.join(current, entry.name);
        try { await assertAllowedPath(full, active, {mustExist:true}); } catch { skipped.protected++;continue; }
        const st = await fs.lstat(full).catch(() => null);
        results.push({ path: full, relativePath: path.relative(dir, full) || '.', type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file', size: st?.size ?? null, modifiedAt: st?.mtime?.toISOString?.() ?? null });
        if (entry.isDirectory()) await walk(full, level + 1);
      }
    }
    await walk(dir, 1);
    const snapshotSha256=createHash('sha256').update(JSON.stringify({dir,depth,results,skipped})).digest('hex');
    if(args.expectedSnapshot&&args.expectedSnapshot!==snapshotSha256)throw new AgentError('Directory changed between pages.','FILESYSTEM_SOURCE_CHANGED');
    const offset=Math.max(0,Number(args.offset)||0),entries=[];let bytes=2048;
    for(const row of results.slice(offset,offset+limit)){const size=Buffer.byteLength(JSON.stringify(row))+1;if(bytes+size>config.maxToolOutputBytes)break;entries.push(row);bytes+=size;}
    if(!entries.length&&offset<results.length)throw new AgentError('One directory row exceeds the output budget.','FILESYSTEM_OUTPUT_LIMIT');
    const nextOffset=offset+entries.length,scanLimited=results.length>=scanLimit,moreAvailable=nextOffset<results.length;
    return {root:dir,depth,offset,count:entries.length,totalEntries:results.length,snapshotSha256,nextOffset:moreAvailable?nextOffset:null,moreAvailable,scanLimited,skipped,truncated:moreAvailable||scanLimited,entries};
  }

  async function info(args,execution={}) {
    const target = await assertAllowedPath(args.path, activeConfig(execution), { mustExist: true });
    const st = await fs.lstat(target);
    return { path: target, type: st.isDirectory() ? 'directory' : st.isSymbolicLink() ? 'symlink' : 'file', size: st.size, mode: (st.mode & 0o777).toString(8), createdAt: st.birthtime.toISOString(), modifiedAt: st.mtime.toISOString(), accessedAt: st.atime.toISOString() };
  }

  async function read(args,execution={}) {
    const active=activeConfig(execution),signal=execution.signal;
    const outputBudget=execution.outputBudget??active.maxToolOutputBytes??config.maxToolOutputBytes;
    const target = await assertAllowedPath(args.path, active, { mustExist: true });
    const st = await fs.stat(target);
    if (!st.isFile()) throw new AgentError('filesystem.read requires a file.', 'NOT_A_FILE');
    if(args.encoding==='base64'&&Number.isSafeInteger(args.byteLength)&&args.byteLength>0){
      // Explicit byte ranges are bounded reads, not whole-file allocations.
      // Keep ordinary text/implicit base64 MAX_READ_BYTES semantics below.
      // A finite 64 MiB hashing envelope covers original desktop captures.
      const maximumSource=Math.max(active.maxReadBytes??config.maxReadBytes,64*1024*1024);
      if(st.size>maximumSource)throw new AgentError('Byte-range source exceeds the bounded hashing envelope.','FILE_TOO_LARGE');
      const version=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
      const before=await fs.lstat(target,{bigint:true});
      if(!before.isFile())throw new AgentError('filesystem.read requires a regular file.','NOT_A_FILE');
      const handle=await fs.open(target,'r');
      try{
        const opened=await handle.stat({bigint:true}),identity=version(opened),total=Number(opened.size);
        const changed=()=>new AgentError('File changed; restart observation against the current source.','FILESYSTEM_SOURCE_CHANGED');
        if(!opened.isFile()||identity!==version(before)||total>maximumSource)throw changed();
        const fence=async()=>{if(signal?.aborted)throw new AgentError('Read cancelled.','TASK_CANCELLED');if(await killSwitchActive(config))throw new AgentError('Read interrupted.','KILL_SWITCH_ACTIVE');if(await assertAllowedPath(args.path,active,{mustExist:true})!==target)throw changed();};
        const digest=createHash('sha256'),buffer=Buffer.alloc(Math.max(1,Math.min(65536,active.maxReadBytes??config.maxReadBytes,total)));
        for(let offset=0;offset<total;){await fence();const r=await handle.read(buffer,0,Math.min(buffer.length,total-offset),offset);if(!r.bytesRead)throw changed();digest.update(buffer.subarray(0,r.bytesRead));offset+=r.bytesRead;}
        const sourceSha256=digest.digest('hex');if(args.expectedSha256&&args.expectedSha256!==sourceSha256)throw changed();
        const byteOffset=Math.min(total,Math.max(0,Number(args.byteOffset)||0)),length=Math.max(1,Math.min(args.byteLength,active.maxReadBytes??config.maxReadBytes,65536,Math.floor((outputBudget-Math.min(1536,Math.max(768,outputBudget/3)))*3/4))),data=Buffer.alloc(Math.min(length,total-byteOffset));
        for(let received=0;received<data.length;){await fence();const r=await handle.read(data,received,data.length-received,byteOffset+received);if(!r.bytesRead)throw changed();received+=r.bytesRead;}
        await fence();if(version(await handle.stat({bigint:true}))!==identity||version(await fs.lstat(target,{bigint:true}))!==identity)throw changed();
        const next=byteOffset+data.length,result={path:target,encoding:'base64',size:total,sourceSha256,byteOffset,bytesReturned:data.length,nextByteOffset:next<total?next:null,truncated:next<total,data:data.toString('base64')};
        if(Buffer.byteLength(JSON.stringify(result))>outputBudget)throw new AgentError('Byte-range metadata exceeds the output budget.','FILESYSTEM_OUTPUT_LIMIT');
        return result;
      }finally{await handle.close();}
    }
    if (st.size > (active.maxReadBytes??config.maxReadBytes)) throw new AgentError(`File exceeds MAX_READ_BYTES (${active.maxReadBytes??config.maxReadBytes}).`, 'FILE_TOO_LARGE');
    const bytes=await fs.readFile(target),after=await fs.stat(target),sourceSha256=createHash('sha256').update(bytes).digest('hex');
    if(st.size!==bytes.length||after.size!==bytes.length||st.mtimeMs!==after.mtimeMs||args.expectedSha256&&args.expectedSha256!==sourceSha256)throw new AgentError('File changed; restart observation against the current source.','FILESYSTEM_SOURCE_CHANGED');
    if(args.encoding==='base64'){
      const byteOffset=Math.max(0,Number(args.byteOffset)||0),length=Math.max(1,Math.min(Number(args.byteLength)||Number.MAX_SAFE_INTEGER,Math.floor((outputBudget-Math.min(1536,Math.max(768,outputBudget/3)))*3/4))),data=bytes.subarray(byteOffset,byteOffset+length),nextByteOffset=byteOffset+data.length;
      return {path:target,encoding:'base64',size:bytes.length,sourceSha256,byteOffset,bytesReturned:data.length,nextByteOffset:nextByteOffset<bytes.length?nextByteOffset:null,truncated:nextByteOffset<bytes.length,data:data.toString('base64')};
    }
    const sourceEncoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf8';
    let raw,decodingLossy;
    if(sourceEncoding==='utf8'){raw=bytes.toString('utf8');decodingLossy=!Buffer.from(raw,'utf8').equals(bytes);}
    else {try{raw=new TextDecoder(sourceEncoding,{fatal:true}).decode(bytes);decodingLossy=false;}catch{raw=new TextDecoder(sourceEncoding).decode(bytes);decodingLossy=true;}}
    if(raw.includes('\0'))throw new AgentError('This file contains NUL characters. Read it with encoding=base64 to preserve its bytes.','FILESYSTEM_BINARY_TEXT_UNSUPPORTED');
    const sliced = lineSlice(raw, Number(args.offset ?? 0), Number(args.length ?? 1000));
    const characterOffset=Math.max(0,Number(args.characterOffset)||0);
    if(sliced.lines.length&&characterOffset>sliced.lines[0].length)throw new AgentError('Character cursor exceeds its source line.','FILESYSTEM_CURSOR_INVALID');
    if(sliced.lines.length&&characterOffset>0&&/[\uDC00-\uDFFF]/.test(sliced.lines[0][characterOffset]??''))throw new AgentError('Character cursor splits a Unicode code point.','FILESYSTEM_CURSOR_INVALID');
    const text=[...(sliced.lines.length?[sliced.lines[0].slice(characterOffset)]:[]),...sliced.lines.slice(1)].join('\n');
    const budget=Math.max(2,outputBudget-Math.min(1536,Math.max(768,Math.floor(outputBudget/3))));let end=text.length;
    if(Buffer.byteLength(JSON.stringify(text))>budget){let lo=0,hi=text.length;while(lo<hi){const middle=Math.ceil((lo+hi)/2);if(Buffer.byteLength(JSON.stringify(text.slice(0,middle)))<=budget)lo=middle;else hi=middle-1;}end=lo;if(end&&end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;}
    if(text.length&&!end)throw new AgentError('Text output budget cannot hold one character.','FILESYSTEM_OUTPUT_LIMIT');
    const content=text.slice(0,end),partialLine=end<text.length,parts=content.split('\n');
    const lineCount=partialLine?parts.length-1:sliced.lines.length,nextOffset=partialLine?sliced.start+lineCount:sliced.start+sliced.lines.length,nextCharacterOffset=partialLine?(lineCount===0?characterOffset:0)+parts.at(-1).length:0;
    const truncated=partialLine||nextOffset<sliced.total;
    return {path:target,encoding:'utf8',sourceEncoding,decodingLossy,lineEndingNormalization:'CRLF_TO_LF',sourceSha256,sourceSize:bytes.length,offset:sliced.start,characterOffset,lineCount,totalLines:sliced.total,content,partialLine,nextOffset:truncated?nextOffset:null,nextCharacterOffset:truncated?nextCharacterOffset:null,truncated};
  }

  async function readMultiple(args,execution={}) {
    const active=activeConfig(execution);
    const paths = Array.isArray(args.paths) ? args.paths : [];
    if (paths.length > 50) throw new AgentError('At most 50 files per read_multiple call.', 'TOO_MANY_FILES');
    const files = [];
    const startIndex=Math.max(0,Number(args.startIndex)||0);let nextIndex=startIndex,used=1024;
    for (const p of paths.slice(startIndex)) {
      const remaining=(active.maxToolOutputBytes??config.maxToolOutputBytes)-used;if(remaining<3072)break;
      let item;try {item={ok:true,...await read({path:p,offset:args.offset,length:args.length},{...execution,outputBudget:remaining})};}
      catch(error){item={ok:false,path:p,error:{code:error.code??'READ_ERROR',message:error.message}};}
      // Leave room for returned-text integrity added at the output boundary.
      // A batch can contain 50 records; reserving only root metadata overflows
      // the cloud receipt budget after otherwise successful source reads.
      const cost=Buffer.byteLength(JSON.stringify(item))+321;if(used+cost>(active.maxToolOutputBytes??config.maxToolOutputBytes))break;
      files.push(item);used+=cost;nextIndex++;
    }
    if(!files.length&&startIndex<paths.length)throw new AgentError('Batch output budget is too small; read one file with filesystem.read.','FILESYSTEM_OUTPUT_LIMIT');
    return {count:files.length,startIndex,nextIndex:nextIndex<paths.length?nextIndex:null,moreFilesAvailable:nextIndex<paths.length,truncated:nextIndex<paths.length||files.some(f=>f.truncated),continuation:'Use startIndex for remaining files; each partial file has its own filesystem.read cursor.',files};
  }

  async function write(args,execution={}) {
    const active=activeConfig(execution);
    const target = await assertAllowedPath(args.path, active, { mustExist: false });
    const content = String(args.content ?? '');
    if (Buffer.byteLength(content, 'utf8') > config.maxWriteBytes) throw new AgentError(`Write exceeds MAX_WRITE_BYTES (${config.maxWriteBytes}).`, 'WRITE_TOO_LARGE');
    const exists = await fs.access(target).then(() => true).catch(() => false);
    if (exists && !args.overwrite) throw new AgentError('Target exists. Set overwrite=true explicitly.', 'TARGET_EXISTS');
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
    const priorMode = exists ? ((await fs.stat(target)).mode & 0o777) : 0o600;
    try {
      await fs.writeFile(temp, content, { encoding: 'utf8', mode: priorMode,flag:'wx' });
      await fs.chmod(temp, priorMode).catch(() => {});
      await assertAllowedPath(target,active,{mustExist:false});
      if(args.overwrite)await fs.rename(temp,target);
      else {await fs.link(temp,target);await fs.unlink(temp);}
    } finally {await fs.rm(temp,{force:true}).catch(()=>{});}
    return { path: target, bytes: Buffer.byteLength(content), overwritten: exists, atomic: true };
  }

  async function append(args,execution={}) {
    const target = await assertAllowedPath(args.path, activeConfig(execution), { mustExist: false });
    const content = String(args.content ?? '');
    if (Buffer.byteLength(content, 'utf8') > config.maxWriteBytes) throw new AgentError('Append payload too large.', 'WRITE_TOO_LARGE');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.appendFile(target, content, { encoding: 'utf8', mode: 0o600 });
    return { path: target, bytesAppended: Buffer.byteLength(content) };
  }

  async function mkdir(args,execution={}) {
    const target = await assertAllowedPath(args.path, activeConfig(execution), { mustExist: false });
    await fs.mkdir(target, { recursive: args.recursive !== false });
    return { path: target, created: true };
  }

  async function move(args,execution={}) {
    const active=activeConfig(execution);
    const source = await assertAllowedPath(args.source, active, { mustExist: false });
    assertNoProtectedDescendants(source, active);
    const destination = await assertAllowedPath(args.destination, active, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && args.overwrite && (execution.effectiveConfig??config).mode !== 'full') throw new AgentError('Overwriting an existing move destination requires AGENT_MODE=full. Use a new destination in developer mode.', 'FULL_MODE_REQUIRED');
    assertNoProtectedDescendants(destination,active);
    return movePath({source,destination,overwrite:args.overwrite,stateDir:config.stateDir,ownerClientId:execution.ownerClientId},{...moveOptions,assertActive:async()=>{if(execution.signal?.aborted)throw new AgentError('Move cancelled.','TASK_CANCELLED');if(await killSwitchActive(config))throw new AgentError('Publication stopped.','KILL_SWITCH_ACTIVE');}});
  }

  async function copy(args,execution={}) {
    const active=activeConfig(execution);
    const realSource=await fs.realpath(args.source);
    const source=internalSourceRoots.some(root=>pathIsWithin(realSource,root))?realSource:await assertAllowedPath(args.source,active,{mustExist:true});
    assertNoProtectedDescendants(source, active);
    const destination = await assertAllowedPath(args.destination, active, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && !args.overwrite) throw new AgentError('Destination exists. Set overwrite=true explicitly.', 'TARGET_EXISTS');
    assertNoProtectedDescendants(destination, active);
    if(source===destination)return {source,destination,copied:true,unchanged:true,verified:true,...await pathDigest(source)};
    const a=path.relative(source,destination),b=path.relative(destination,source);
    if(a!==''&&!a.startsWith('..'+path.sep)&&a!=='..'&&!path.isAbsolute(a)||b!==''&&!b.startsWith('..'+path.sep)&&b!=='..'&&!path.isAbsolute(b))throw new AgentError('Source/destination trees overlap.','FILESYSTEM_PATH_OVERLAP');
    if(exists&&args.overwrite&&(execution.effectiveConfig??config).mode!=='full')throw new AgentError('Replacing a copy destination requires Full mode.','FULL_MODE_REQUIRED');
    await fs.mkdir(path.dirname(destination),{recursive:true});const stage=await fs.mkdtemp(path.join(path.dirname(destination),'.pc-copy-')),artifact=path.join(stage,'artifact');
    try{
      const before=await pathManifest(source),old=exists?await pathManifest(destination):null;
      if(old)for(const [relative,entry]of Object.entries(before.entries))if(old.entries[relative]&&old.entries[relative].type!==entry.type)throw new AgentError('Copy target entry types conflict; original destination is unchanged.','FILESYSTEM_COPY_TYPE_CONFLICT');
      const expected=manifestDigest({...old?.entries,...before.entries});
      if(old)await copyImpl(destination,artifact,{recursive:true,force:false,errorOnExist:true,verbatimSymlinks:true,preserveTimestamps:true});
      await copyImpl(source,artifact,{recursive:true,force:Boolean(old),errorOnExist:!old,verbatimSymlinks:true,preserveTimestamps:true});
      const [copied,current,oldNow]=await Promise.all([pathDigest(artifact),pathDigest(source),old?pathDigest(destination):null]);if(copied.sha256!==expected||current.sha256!==before.sha256||old&&oldNow.sha256!==old.sha256)throw new AgentError('Copy does not match its frozen source/destination.','FILESYSTEM_SOURCE_CHANGED');
      if(execution.signal?.aborted||await killSwitchActive(config))throw new AgentError('Publication stopped.','KILL_SWITCH_ACTIVE');
      const published=await movePath({source:artifact,destination,overwrite:args.overwrite,stateDir:config.stateDir,ownerClientId:execution.ownerClientId},moveOptions);
      if(!published.verified)throw new AgentError('Copy publication requires reconciliation.','FILESYSTEM_COPY_OUTCOME_UNCERTAIN');
      const observed=await pathDigest(destination);if(observed.sha256!==expected)throw new AgentError('Copied target changed.','FILESYSTEM_TARGET_CHANGED');
      return {source,destination,copied:true,verified:true,...observed};
    }finally{await fs.rm(stage,{recursive:true,force:true}).catch(()=>{});}
  }

  async function replaceExact(args,execution={}) {
    const target = await assertAllowedPath(args.path, activeConfig(execution), { mustExist: true });
    const oldText = String(args.oldText ?? '');
    const newText = String(args.newText ?? '');
    if (!oldText) throw new AgentError('oldText must not be empty.', 'INVALID_ARGUMENT');
    const raw = await fs.readFile(target, 'utf8');
    const occurrences = raw.split(oldText).length - 1;
    const expected = args.expectedOccurrences == null ? 1 : Number(args.expectedOccurrences);
    if (occurrences !== expected) throw new AgentError(`Expected ${expected} exact occurrence(s), found ${occurrences}.`, 'EDIT_PRECONDITION_FAILED', { occurrences });
    const updated = raw.split(oldText).join(newText);
    if (Buffer.byteLength(updated, 'utf8') > config.maxWriteBytes) throw new AgentError('Edited file exceeds MAX_WRITE_BYTES.', 'WRITE_TOO_LARGE');
    const temp = `${target}.${process.pid}.edit.tmp`;
    const priorMode = (await fs.stat(target)).mode & 0o777;
    await fs.writeFile(temp, updated, { encoding: 'utf8', mode: priorMode });
    await fs.chmod(temp, priorMode).catch(() => {});
    await fs.rename(temp, target);
    return { path: target, replacements: occurrences, bytes: Buffer.byteLength(updated) };
  }

  const searches=new SearchManager(config);
  const search=(args,context)=>searches.search(args,context);


  async function trash(args,execution={}) {
    const active=activeConfig(execution);
    const target = await assertAllowedPath(args.path, active, { mustExist: true });
    assertNoProtectedDescendants(target, active);
    if (process.platform !== 'darwin') throw new AgentError('filesystem.trash currently requires macOS.', 'MACOS_REQUIRED');
    await nativeUI({action:'trash',path:target,killSwitchFile:config.killSwitchFile});
    return { path: target, movedToTrash: true };
  }

  return { list, info, read, readMultiple, write, append, mkdir, move, copy, replaceExact, search, searches, trash };
}
