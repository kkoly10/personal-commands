import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import { assertAllowedPath, assertNoProtectedDescendants } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {nativeUI} from '../native-ui.mjs';
import { truncateUtf8 } from '../utils.mjs';

function lineSlice(text, offset = 0, length = 1000) {
  const lines = text.split(/\r?\n/);
  const start = offset < 0 ? Math.max(0, lines.length + offset) : Math.max(0, offset);
  const count = Math.max(1, Math.min(Number(length) || 1000, 5000));
  return { lines: lines.slice(start, start + count), start, total: lines.length };
}

export function createFilesystemTools(config) {
  async function list(args) {
    const dir = await assertAllowedPath(args.path, config, { mustExist: true });
    const depth = Math.max(1, Math.min(Number(args.depth) || 1, 5));
    const limit = Math.max(1, Math.min(Number(args.limit) || 500, 5000));
    const results = [];
    async function walk(current, level) {
      if (results.length >= limit || level > depth) return;
      const entries = await fs.readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        if (results.length >= limit) break;
        const full = path.join(current, entry.name);
        try { await assertAllowedPath(full, config, {mustExist:true}); } catch { continue; }
        const st = await fs.lstat(full).catch(() => null);
        results.push({ path: full, relativePath: path.relative(dir, full) || '.', type: entry.isDirectory() ? 'directory' : entry.isSymbolicLink() ? 'symlink' : 'file', size: st?.size ?? null, modifiedAt: st?.mtime?.toISOString?.() ?? null });
        if (entry.isDirectory()) await walk(full, level + 1);
      }
    }
    await walk(dir, 1);
    return { root: dir, depth, count: results.length, truncated: results.length >= limit, entries: results };
  }

  async function info(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    const st = await fs.lstat(target);
    return { path: target, type: st.isDirectory() ? 'directory' : st.isSymbolicLink() ? 'symlink' : 'file', size: st.size, mode: (st.mode & 0o777).toString(8), createdAt: st.birthtime.toISOString(), modifiedAt: st.mtime.toISOString(), accessedAt: st.atime.toISOString() };
  }

  async function read(args) {
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    const st = await fs.stat(target);
    if (!st.isFile()) throw new AgentError('filesystem.read requires a file.', 'NOT_A_FILE');
    if (st.size > config.maxReadBytes) throw new AgentError(`File exceeds MAX_READ_BYTES (${config.maxReadBytes}).`, 'FILE_TOO_LARGE');
    if (args.encoding === 'base64') return { path: target, encoding: 'base64', size: st.size, data: (await fs.readFile(target)).toString('base64') };
    const raw = await fs.readFile(target, 'utf8');
    const sliced = lineSlice(raw, Number(args.offset ?? 0), Number(args.length ?? 1000));
    const rendered = truncateUtf8(sliced.lines.join('\n'), config.maxToolOutputBytes);
    return { path: target, encoding: 'utf8', offset: sliced.start, lineCount: sliced.lines.length, totalLines: sliced.total, content: rendered.text, truncated: rendered.truncated || sliced.start + sliced.lines.length < sliced.total };
  }

  async function readMultiple(args) {
    const paths = Array.isArray(args.paths) ? args.paths : [];
    if (paths.length > 50) throw new AgentError('At most 50 files per read_multiple call.', 'TOO_MANY_FILES');
    const files = [];
    for (const p of paths) {
      try { files.push({ ok: true, ...(await read({ path: p, offset: args.offset, length: args.length })) }); }
      catch (error) { files.push({ ok: false, path: p, error: { code: error.code ?? 'READ_ERROR', message: error.message } }); }
    }
    return { count: files.length, files };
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
    const source = await assertAllowedPath(args.source, config, { mustExist: true });
    assertNoProtectedDescendants(source, config);
    const destination = await assertAllowedPath(args.destination, config, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && !args.overwrite) throw new AgentError('Destination exists. Set overwrite=true explicitly.', 'TARGET_EXISTS');
    if (exists && (execution.effectiveConfig??config).mode !== 'full') throw new AgentError('Overwriting an existing move destination requires AGENT_MODE=full. Use a new destination in developer mode.', 'FULL_MODE_REQUIRED');
    if (exists) { assertNoProtectedDescendants(destination, config); await fs.rm(destination, { recursive: true, force: true }); }
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.rename(source, destination);
    return { source, destination, moved: true };
  }

  async function copy(args) {
    const source = await assertAllowedPath(args.source, config, { mustExist: true });
    assertNoProtectedDescendants(source, config);
    const destination = await assertAllowedPath(args.destination, config, { mustExist: false });
    const exists = await fs.access(destination).then(() => true).catch(() => false);
    if (exists && !args.overwrite) throw new AgentError('Destination exists. Set overwrite=true explicitly.', 'TARGET_EXISTS');
    await fs.mkdir(path.dirname(destination), { recursive: true });
    assertNoProtectedDescendants(destination, config);
    await fs.cp(source, destination, { recursive: true, force: Boolean(args.overwrite), errorOnExist: !args.overwrite });
    return { source, destination, copied: true };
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
    while (queue.length && filesScanned < config.searchMaxFiles && results.length < maxResults) {
      const current = queue.shift();
      const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (results.length >= maxResults || filesScanned >= config.searchMaxFiles) break;
        if ((entry.name.startsWith('.') || ['node_modules', '.git', '.next', 'dist', 'build'].includes(entry.name)) && args.includeGenerated !== true) continue;
        const full = path.join(current, entry.name);
        try { await assertAllowedPath(full, config, {mustExist:true}); } catch { continue; }
        if (entry.isDirectory()) { queue.push(full); continue; }
        if (!entry.isFile()) continue;
        filesScanned++;
        if (exts && !exts.has(path.extname(entry.name).toLowerCase())) continue;
        if (mode === 'name') {
          const hay = args.caseSensitive ? entry.name : entry.name.toLowerCase();
          if (hay.includes(needle)) results.push({ path: full, match: entry.name });
          continue;
        }
        const st = await fs.stat(full).catch(() => null);
        if (!st || st.size > config.searchMaxFileBytes) continue;
        const content = await fs.readFile(full, 'utf8').catch(() => null);
        if (content == null || content.includes('\u0000')) continue;
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length && results.length < maxResults; i++) {
          const hay = args.caseSensitive ? lines[i] : lines[i].toLowerCase();
          if (hay.includes(needle)) results.push({ path: full, line: i + 1, text: lines[i].slice(0, 500) });
        }
      }
    }
    return { root, mode, pattern, filesScanned, resultCount: results.length, truncated: filesScanned >= config.searchMaxFiles || results.length >= maxResults, results };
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
