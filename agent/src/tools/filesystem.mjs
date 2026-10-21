import fs from 'node:fs/promises';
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
  async function list(args) {
    const dir = await assertAllowedPath(args.path, config, { mustExist: true });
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
        try { await assertAllowedPath(full, config, {mustExist:true}); } catch { skipped.protected++;continue; }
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

  async function info(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    const st = await fs.lstat(target);
    return { path: target, type: st.isDirectory() ? 'directory' : st.isSymbolicLink() ? 'symlink' : 'file', size: st.size, mode: (st.mode & 0o777).toString(8), createdAt: st.birthtime.toISOString(), modifiedAt: st.mtime.toISOString(), accessedAt: st.atime.toISOString() };
  }

  async function read(args,{outputBudget=config.maxToolOutputBytes}={}) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    const st = await fs.stat(target);
    if (!st.isFile()) throw new AgentError('filesystem.read requires a file.', 'NOT_A_FILE');
    if (st.size > config.maxReadBytes) throw new AgentError(`File exceeds MAX_READ_BYTES (${config.maxReadBytes}).`, 'FILE_TOO_LARGE');
    const bytes=await fs.readFile(target),after=await fs.stat(target),sourceSha256=createHash('sha256').update(bytes).digest('hex');
    if(st.size!==bytes.length||after.size!==bytes.length||st.mtimeMs!==after.mtimeMs||args.expectedSha256&&args.expectedSha256!==sourceSha256)throw new AgentError('File changed; restart observation against the current source.','FILESYSTEM_SOURCE_CHANGED');
    if(args.encoding==='base64'){
      const byteOffset=Math.max(0,Number(args.byteOffset)||0),length=Math.max(1,Math.min(Number(args.byteLength)||Number.MAX_SAFE_INTEGER,Math.floor((outputBudget-Math.min(1536,Math.max(768,outputBudget/3)))*3/4))),data=bytes.subarray(byteOffset,byteOffset+length),nextByteOffset=byteOffset+data.length;
      return {path:target,encoding:'base64',size:bytes.length,sourceSha256,byteOffset,bytesReturned:data.length,nextByteOffset:nextByteOffset<bytes.length?nextByteOffset:null,truncated:nextByteOffset<bytes.length,data:data.toString('base64')};
    }
    const raw = bytes.toString('utf8');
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
    return {path:target,encoding:'utf8',decodingLossy:!Buffer.from(raw,'utf8').equals(bytes),lineEndingNormalization:'CRLF_TO_LF',sourceSha256,sourceSize:bytes.length,offset:sliced.start,characterOffset,lineCount,totalLines:sliced.total,content,partialLine,nextOffset:truncated?nextOffset:null,nextCharacterOffset:truncated?nextCharacterOffset:null,truncated};
  }

  async function readMultiple(args) {
    const paths = Array.isArray(args.paths) ? args.paths : [];
    if (paths.length > 50) throw new AgentError('At most 50 files per read_multiple call.', 'TOO_MANY_FILES');
    const files = [];
    const startIndex=Math.max(0,Number(args.startIndex)||0);let nextIndex=startIndex,used=1024;
    for (const p of paths.slice(startIndex)) {
      const remaining=config.maxToolOutputBytes-used;if(remaining<3072)break;
      let item;try {item={ok:true,...await read({path:p,offset:args.offset,length:args.length},{outputBudget:remaining})};}
      catch(error){item={ok:false,path:p,error:{code:error.code??'READ_ERROR',message:error.message}};}
      const cost=Buffer.byteLength(JSON.stringify(item))+1;if(used+cost>config.maxToolOutputBytes)break;
      files.push(item);used+=cost;nextIndex++;
    }
    if(!files.length&&startIndex<paths.length)throw new AgentError('Batch output budget is too small; read one file with filesystem.read.','FILESYSTEM_OUTPUT_LIMIT');
    return {count:files.length,startIndex,nextIndex:nextIndex<paths.length?nextIndex:null,moreFilesAvailable:nextIndex<paths.length,truncated:nextIndex<paths.length||files.some(f=>f.truncated),continuation:'Use startIndex for remaining files; each partial file has its own filesystem.read cursor.',files};
  }

  async function write(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: false });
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
      await assertAllowedPath(target,config,{mustExist:false});
      if(args.overwrite)await fs.rename(temp,target);
      else {await fs.link(temp,target);await fs.unlink(temp);}
    } finally {await fs.rm(temp,{force:true}).catch(()=>{});}
    return { path: target, bytes: Buffer.byteLength(content), overwritten: exists, atomic: true };
  }

  async function append(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: false });
    const content = String(args.content ?? '');
    if (Buffer.byteLength(content, 'utf8') > config.maxWriteBytes) throw new AgentError('Append payload too large.', 'WRITE_TOO_LARGE');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.appendFile(target, content, { encoding: 'utf8', mode: 0o600 });
    return { path: target, bytesAppended: Buffer.byteLength(content) };
  }

  async function mkdir(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: false });
    await fs.mkdir(target, { recursive: args.recursive !== false });
    return { path: target, created: true };
  }

  async function move(args,execution={}) {
    const source = await assertAllowedPath(args.source, config, { mustExist: false });
    assertNoProtectedDescendants(source, config);
    const destination = await assertAllowedPath(args.destination, config, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && args.overwrite && (execution.effectiveConfig??config).mode !== 'full') throw new AgentError('Overwriting an existing move destination requires AGENT_MODE=full. Use a new destination in developer mode.', 'FULL_MODE_REQUIRED');
    assertNoProtectedDescendants(destination,config);
    return movePath({source,destination,overwrite:args.overwrite,stateDir:config.stateDir,ownerClientId:execution.ownerClientId},{...moveOptions,assertActive:async()=>{if(execution.signal?.aborted)throw new AgentError('Move cancelled.','TASK_CANCELLED');if(await killSwitchActive(config))throw new AgentError('Publication stopped.','KILL_SWITCH_ACTIVE');}});
  }

  async function copy(args,execution={}) {
    const realSource=await fs.realpath(args.source);
    const source=internalSourceRoots.some(root=>pathIsWithin(realSource,root))?realSource:await assertAllowedPath(args.source,config,{mustExist:true});
    assertNoProtectedDescendants(source, config);
    const destination = await assertAllowedPath(args.destination, config, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && !args.overwrite) throw new AgentError('Destination exists. Set overwrite=true explicitly.', 'TARGET_EXISTS');
    assertNoProtectedDescendants(destination, config);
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

  async function replaceExact(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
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

  async function search(args) {
    const root = await assertAllowedPath(args.path, config, { mustExist: true });
    const pattern = String(args.pattern ?? '');
    if (!pattern) throw new AgentError('pattern is required.', 'INVALID_ARGUMENT');
    const mode = args.mode === 'name' ? 'name' : 'content';
    const maxResults = Math.max(1, Math.min(Number(args.maxResults) || 100, 1000));
    const needle = args.caseSensitive ? pattern : pattern.toLowerCase();
    const exts = Array.isArray(args.extensions) && args.extensions.length ? new Set(args.extensions.map((e) => e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`)) : null;
    const queue = [root];
    const results = [];
    let filesScanned = 0;
    const skipped={generated:0,protected:0,unreadable:0,oversized:0,binary:0,extension:0};
    while (queue.length && filesScanned < config.searchMaxFiles && results.length < maxResults) {
      const current = queue.shift();
      const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => {skipped.unreadable++;return [];});
      for (const entry of entries) {
        if (results.length >= maxResults || filesScanned >= config.searchMaxFiles) break;
        if ((entry.name.startsWith('.') || ['node_modules', '.git', '.next', 'dist', 'build'].includes(entry.name)) && args.includeGenerated !== true){skipped.generated++;continue;}
        const full = path.join(current, entry.name);
        try { await assertAllowedPath(full, config, {mustExist:true}); } catch {skipped.protected++;continue;}
        if (entry.isDirectory()) { queue.push(full); continue; }
        if (!entry.isFile()) continue;
        filesScanned++;
        if (exts && !exts.has(path.extname(entry.name).toLowerCase())){skipped.extension++;continue;}
        if (mode === 'name') {
          const hay = args.caseSensitive ? entry.name : entry.name.toLowerCase();
          if (hay.includes(needle)) results.push({ path: full, match: entry.name });
          continue;
        }
        const st = await fs.stat(full).catch(() => null);
        if (!st){skipped.unreadable++;continue;}if(st.size>config.searchMaxFileBytes){skipped.oversized++;continue;}
        const content = await fs.readFile(full, 'utf8').catch(() => null);
        if(content==null){skipped.unreadable++;continue;}if(content.includes('\u0000')){skipped.binary++;continue;}
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length && results.length < maxResults; i++) {
          const hay = args.caseSensitive ? lines[i] : lines[i].toLowerCase();
          if (hay.includes(needle)) results.push({ path: full, line: i + 1, text: lines[i].slice(0, 500) });
        }
      }
    }
    const truncated=filesScanned>=config.searchMaxFiles||results.length>=maxResults;
    return {root,mode,pattern,filesScanned,resultCount:results.length,truncated,skipped,scope:{textOnly:mode==='content',includeGenerated:args.includeGenerated===true,maximumFiles:config.searchMaxFiles,maximumFileBytes:config.searchMaxFileBytes},exhaustive:!truncated&&Object.values(skipped).every(n=>n===0),results};
  }


  async function trash(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    assertNoProtectedDescendants(target, config);
    if (process.platform !== 'darwin') throw new AgentError('filesystem.trash currently requires macOS.', 'MACOS_REQUIRED');
    await nativeUI({action:'trash',path:target,killSwitchFile:config.killSwitchFile});
    return { path: target, movedToTrash: true };
  }

  return { list, info, read, readMultiple, write, append, mkdir, move, copy, replaceExact, search, trash };
}
