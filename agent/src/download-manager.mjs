import fs from 'node:fs/promises';
import {syncDirectory} from './state-file-platform.mjs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { assertAllowedPath } from './path-policy.mjs';
import { AgentError } from './errors.mjs';

export function safePublicUrl(raw) { const u=new URL(raw);return u.origin+u.pathname; }
function validateId(id) {if(!/^[a-f0-9-]{36}$/.test(id))throw new AgentError('Invalid download id.','DOWNLOAD_ID_INVALID');return id;}
function safeFilename(url) {
  const parsed = new URL(url);
  let name = decodeURIComponent(path.basename(parsed.pathname || 'download')) || 'download';
  name = name.replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').slice(0, 180);
  if (!name || name === '.' || name === '..') name = 'download';
  return name;
}

async function fileExists(p) { try { await fs.access(p); return true; } catch { return false; } }

async function sha256File(p) {
  const h = crypto.createHash('sha256');
  const f = await fs.open(p, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      const { bytesRead } = await f.read(buf, 0, buf.length, null);
      if (!bytesRead) break;
      h.update(buf.subarray(0, bytesRead));
    }
  } finally { await f.close(); }
  return h.digest('hex');
}

export class DownloadManager {
  constructor(config, {fetchImpl=fetch}={}) { this.fetch=fetchImpl; this.config = config; this.jobs = new Map(); this.sessionId = randomUUID(); this.downloadStateDir = path.join(config.stateDir, 'downloads'); }

  #public(job) {
    return {
      id: job.id, ownerClientId:job.ownerClientId??'legacy-mcp', taskId:job.taskId??null, status: job.status, url: safePublicUrl(job.url), destination: job.destination,
      bytesReceived: job.bytesReceived, totalBytes: job.totalBytes,
      declaredContentLength: job.declaredContentLength ?? null, contentEncoding: job.contentEncoding ?? null,
      totalBytesBasis: job.totalBytesBasis ?? 'LEGACY_UNSPECIFIED',
      startedAt: job.startedAt, completedAt: job.completedAt ?? null,
      sha256: job.sha256 ?? null, contentType: job.contentType ?? null,
      error: job.error ?? null, quarantineApplied: job.quarantineApplied ?? false
    };
  }

  async #persist(job) {
    await fs.mkdir(this.downloadStateDir, { recursive: true, mode: 0o700 });
    const state = { ...this.#public(job), sessionId: job.sessionId, tempPath: job.tempPath, expectedSha256: job.expectedSha256 };
    const file=path.join(this.downloadStateDir,`${job.id}.json`),temporary=file+'.tmp-'+randomUUID();
    let handle;try{handle=await fs.open(temporary,'wx',0o600);await handle.writeFile(JSON.stringify(state,null,2));await handle.sync();await handle.close();handle=null;await fs.rename(temporary,file);await syncDirectory(this.downloadStateDir);}
    finally{await handle?.close();await fs.rm(temporary,{force:true}).catch(()=>{});}
  }

  async #loadPersisted(id) {
    const file=path.join(this.downloadStateDir,`${validateId(id)}.json`);
    let raw;try{const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>128*1024)throw new AgentError('Invalid download history.','DOWNLOAD_STATE_CORRUPT');raw=await fs.readFile(file,'utf8');}
    catch(e){if(e.code==='ENOENT')return null;if(e.code==='DOWNLOAD_STATE_CORRUPT')throw e;throw new AgentError('Download history cannot be read.','DOWNLOAD_STATE_UNAVAILABLE');}
    try{const value=JSON.parse(raw);if(value.id!==id||!['running','completed','failed','cancelled','interrupted'].includes(value.status)||typeof value.destination!=='string'||value.bytesReceived!==undefined&&(!Number.isFinite(value.bytesReceived)||value.bytesReceived<0))throw Error();return value.bytesReceived===undefined?{...value,bytesReceived:null,progressMetadataUnavailable:true}:value;}
    catch{throw new AgentError('Download history is corrupt; reconcile its destination before starting another transfer.','DOWNLOAD_STATE_CORRUPT');}
  }

  async start(args, context={}) {
    const parsed = new URL(String(args.url));
    const allowed = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && this.config.allowInsecureHttpDownloads);
    if(parsed.username||parsed.password)throw new AgentError('URL credentials are not accepted.','DOWNLOAD_CREDENTIAL_URL_DENIED');
    if (!allowed) throw new AgentError('Downloads require HTTPS unless ALLOW_INSECURE_HTTP_DOWNLOADS=true.', 'DOWNLOAD_SCHEME_DENIED');

    const requested = args.destination
      ? String(args.destination)
      : path.join(os.homedir(), 'Downloads', safeFilename(parsed.toString()));
    const destination = await assertAllowedPath(requested, this.config, { mustExist: false });
    await fs.mkdir(path.dirname(destination), { recursive: true });
    if (await fileExists(destination)) {
      if (!args.overwrite) throw new AgentError(`Destination exists: ${destination}`, 'DESTINATION_EXISTS');
      const st = await fs.stat(destination);
      if (st.isDirectory()) throw new AgentError('Destination is a directory.', 'DESTINATION_INVALID');
    }

    const maxBytes = Math.max(1024, Math.min(Number(args.maxBytes) || this.config.maxDownloadBytes, this.config.maxDownloadBytes));
    const id = randomUUID();
    const tempPath = `${destination}.part-${id}`;
    const controller = new AbortController();
    const job = {
      id, ownerClientId:context.ownerClientId??'legacy-mcp', taskId:context.taskId??null, url: parsed.toString(), destination, tempPath, maxBytes, overwrite:args.overwrite===true,
      expectedSha256: args.expectedSha256 ? String(args.expectedSha256).toLowerCase() : null,
      status: 'running', bytesReceived: 0, totalBytes: null,
      startedAt: new Date().toISOString(), controller, sessionId: this.sessionId
    };
    this.jobs.set(id, job);
    await this.#persist(job);
    this.#run(job).catch(() => {});
    return this.#public(job);
  }

  async #run(job) {
    let handle;
    const hash = crypto.createHash('sha256');
    try {
      let current=job.url,response;
      for(let redirects=0;redirects<=5;redirects++) {
        const url=new URL(current);
        if(url.protocol!=='https:' && !(url.protocol==='http:'&&this.config.allowInsecureHttpDownloads))throw new AgentError('Redirect changed to a disallowed scheme.','DOWNLOAD_REDIRECT_DENIED');
        if(url.username||url.password)throw new AgentError('Redirect has URL credentials.','DOWNLOAD_REDIRECT_DENIED');
        response=await this.fetch(current,{redirect:'manual',signal:job.controller.signal});
        if([301,302,303,307,308].includes(response.status)) {const location=response.headers.get('location');await response.body?.cancel();if(!location||redirects===5)throw new AgentError('Invalid or excessive redirects.','DOWNLOAD_REDIRECT_DENIED');current=new URL(location,current).href;continue;}break;
      }
      if (!response.ok) throw new AgentError(`HTTP ${response.status} downloading requested resource`, 'DOWNLOAD_HTTP_ERROR');
      const rawLength=response.headers.get('content-length');
      const len = rawLength!==null && /^\d+$/.test(rawLength) && Number.isSafeInteger(Number(rawLength)) ? Number(rawLength) : null;
      const encoding=response.headers.get('content-encoding')?.trim().toLowerCase() || null;
      const identity=encoding===null || encoding==='identity';
      // Fetch decodes encoded bodies, but Content-Length still describes their
      // encoded representation. Never compare that header with saved-byte progress.
      job.declaredContentLength=len;job.contentEncoding=encoding;job.totalBytesBasis='DECODED_BODY_BYTES';
      if (identity && len!==null && len > job.maxBytes) throw new AgentError(`Download is ${len} bytes; limit is ${job.maxBytes}.`, 'DOWNLOAD_TOO_LARGE');
      job.totalBytes = identity ? len : null;
      job.contentType = response.headers.get('content-type') || null;
      await this.#persist(job);
      handle = await fs.open(job.tempPath, 'wx', 0o600);
      const reader = response.body?.getReader();
      if (!reader) throw new AgentError('Response body is unavailable.', 'DOWNLOAD_BODY_MISSING');
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        job.bytesReceived += value.byteLength;
        if (job.bytesReceived > job.maxBytes) {
          job.controller.abort();
          throw new AgentError(`Download exceeded ${job.maxBytes} bytes.`, 'DOWNLOAD_TOO_LARGE');
        }
        hash.update(value);
        await handle.write(value);
      }
      await handle.sync();
      await handle.close();
      handle = null;
      const digest = hash.digest('hex');
      job.sha256 = digest;
      if (job.expectedSha256 && digest !== job.expectedSha256) {
        throw new AgentError(`SHA-256 mismatch. Expected ${job.expectedSha256}, got ${digest}.`, 'DOWNLOAD_HASH_MISMATCH');
      }
      await assertAllowedPath(job.destination,this.config,{mustExist:false});
      if (this.config.quarantineDownloads && process.platform === 'darwin') {
        const stamp = Math.floor(Date.now() / 1000).toString(16);
        const quarantineOrigin = new URL(job.url).origin;
        const quarantine = `0081;${stamp};KomlanComputerAgent;${quarantineOrigin}`;
        const { spawn } = await import('node:child_process');
        const applied = await new Promise((resolve) => {
          const child = spawn('/usr/bin/xattr', ['-w', 'com.apple.quarantine', quarantine, job.tempPath], { shell: false, stdio: 'ignore' });
          child.on('error', () => resolve(false)); child.on('close', code => resolve(code===0));
        });
        job.quarantineApplied = applied;
        if(!applied)throw new AgentError('Quarantine tagging failed; download is not trusted as quarantined.','DOWNLOAD_QUARANTINE_FAILED');
      }
      if(job.overwrite) await fs.rename(job.tempPath,job.destination);
      else {await fs.link(job.tempPath,job.destination);await fs.unlink(job.tempPath);}
      await fs.chmod(job.destination, 0o644).catch(() => {});
      job.totalBytes=job.bytesReceived;
      job.completedAt = new Date().toISOString();
      await this.#persist({...job,status:'completed'});
      job.status = 'completed';
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(job.tempPath, { force: true }).catch(() => {});
      const terminalStatus = job.cancelRequested ? 'cancelled' : 'failed';
      job.error = { code: error.code ?? 'DOWNLOAD_FAILED', message: 'Download failed or was cancelled; no signed URL is included.' };
      job.completedAt = new Date().toISOString();
      try{await this.#persist({...job,status:terminalStatus});job.status=terminalStatus;}
      catch{job.status='failed';job.error={code:'DOWNLOAD_STATE_UNAVAILABLE',message:'Inspect the actual destination; final history could not be persisted.'};}
    }
  }

  async status(args) {
    const id = validateId(String(args.id));
    const live = this.jobs.get(id);
    if (live) return this.#public(live);
    const persisted = await this.#loadPersisted(id);
    if (!persisted) throw new AgentError(`Unknown download id: ${args.id}`, 'DOWNLOAD_NOT_FOUND');
    if (persisted.status === 'running' && persisted.sessionId !== this.sessionId) {
      return { ...this.#public(persisted), status: 'interrupted', error: { code: 'DOWNLOAD_INTERRUPTED', message: 'Agent restarted while this download was running.' } };
    }
    return this.#public(persisted);
  }

  async list(args = {}) {
    const limit = Math.max(1, Math.min(Number(args.limit) || 100, 500));
    await fs.mkdir(this.downloadStateDir, { recursive: true, mode: 0o700 }).catch(() => {});
    let names;try{names=(await fs.readdir(this.downloadStateDir)).filter(n=>n.endsWith('.json')).sort();}catch{throw new AgentError('Download history is unavailable.','DOWNLOAD_STATE_UNAVAILABLE');}
    const rows = [],skipped=[];const candidates=names.slice(-limit*2);
    for (const name of candidates) {
      try { rows.push(await this.status({id:name.slice(0,-5)})); } catch(error){skipped.push({id:name.slice(0,-5),reasonCode:error.code??'DOWNLOAD_STATE_UNAVAILABLE'});}
    }
    for (const job of this.jobs.values()) { const pub = this.#public(job); const i = rows.findIndex((r) => r.id === pub.id); if (i >= 0) rows[i] = pub; else rows.push(pub); }
    rows.sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return {downloads:rows.slice(0,limit),skipped,recordsExamined:candidates.length,totalPersistedRecords:names.length,truncated:names.length>candidates.length||rows.length>limit,historyComplete:skipped.length===0&&names.length<=candidates.length&&rows.length<=limit};
  }

  async cancel(args) {
    const id=validateId(String(args.id));
    const job = this.jobs.get(id);
    if (!job) {
      const persisted=await this.#loadPersisted(id);
      if(!persisted)throw new AgentError('Unknown download id.','DOWNLOAD_NOT_FOUND');
      if(persisted.status==='running'&&persisted.sessionId!==this.sessionId){
        const expected=`${persisted.destination}.part-${id}`;
        if(persisted.tempPath!==expected)throw new AgentError('Unexpected persisted partial path.','DOWNLOAD_STATE_INVALID');
        await assertAllowedPath(expected,this.config,{mustExist:false});
        await fs.rm(expected,{force:true});persisted.status='cancelled';persisted.completedAt=new Date().toISOString();
        await this.#persist(persisted);return this.#public(persisted);
      }
      return this.#public(persisted);
    }
    if (job.status !== 'running') return this.#public(job);
    job.cancelRequested=true;job.controller.abort();
    await this.#persist(job).catch(() => {});
    return { ...this.#public(job), cancelRequested: true };
  }

  async verify(args) {
    const target = await assertAllowedPath(args.path, this.config, { mustExist: true });
    const st = await fs.stat(target);
    if (!st.isFile()) throw new AgentError('Path is not a file.', 'PATH_NOT_FILE');
    const digest = await sha256File(target);
    const expected = args.expectedSha256 ? String(args.expectedSha256).toLowerCase() : null;
    return { path: target, bytes: st.size, sha256: digest, ...(expected ? { expectedSha256: expected, matches: digest === expected } : {}) };
  }
}
