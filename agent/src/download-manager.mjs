import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { assertAllowedPath } from './path-policy.mjs';
import { AgentError } from './errors.mjs';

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
  constructor(config) { this.config = config; this.jobs = new Map(); this.sessionId = randomUUID(); this.downloadStateDir = path.join(config.stateDir, 'downloads'); }

  #public(job) {
    return {
      id: job.id, status: job.status, url: job.url, destination: job.destination,
      bytesReceived: job.bytesReceived, totalBytes: job.totalBytes,
      startedAt: job.startedAt, completedAt: job.completedAt ?? null,
      sha256: job.sha256 ?? null, contentType: job.contentType ?? null,
      error: job.error ?? null, quarantineApplied: job.quarantineApplied ?? false
    };
  }

  async #persist(job) {
    await fs.mkdir(this.downloadStateDir, { recursive: true, mode: 0o700 });
    const state = { ...this.#public(job), sessionId: job.sessionId, tempPath: job.tempPath, expectedSha256: job.expectedSha256 };
    await fs.writeFile(path.join(this.downloadStateDir, `${job.id}.json`), JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  }

  async #loadPersisted(id) {
    try { return JSON.parse(await fs.readFile(path.join(this.downloadStateDir, `${id}.json`), 'utf8')); } catch { return null; }
  }

  async start(args) {
    const parsed = new URL(String(args.url));
    const allowed = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && this.config.allowInsecureHttpDownloads);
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
      id, url: parsed.toString(), destination, tempPath, maxBytes,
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
      const response = await fetch(job.url, { redirect: 'follow', signal: job.controller.signal });
      if (!response.ok) throw new AgentError(`HTTP ${response.status} downloading ${job.url}`, 'DOWNLOAD_HTTP_ERROR');
      const len = Number(response.headers.get('content-length'));
      if (Number.isFinite(len) && len > job.maxBytes) throw new AgentError(`Download is ${len} bytes; limit is ${job.maxBytes}.`, 'DOWNLOAD_TOO_LARGE');
      job.totalBytes = Number.isFinite(len) ? len : null;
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
      await fs.rename(job.tempPath, job.destination);
      await fs.chmod(job.destination, 0o644).catch(() => {});
      if (this.config.quarantineDownloads && process.platform === 'darwin') {
        const stamp = Math.floor(Date.now() / 1000).toString(16);
        const quarantineOrigin = new URL(job.url).origin;
        const quarantine = `0081;${stamp};KomlanComputerAgent;${quarantineOrigin}`;
        const { spawn } = await import('node:child_process');
        await new Promise((resolve) => {
          const child = spawn('/usr/bin/xattr', ['-w', 'com.apple.quarantine', quarantine, job.destination], { shell: false, stdio: 'ignore' });
          child.on('error', () => resolve()); child.on('close', () => resolve());
        });
        job.quarantineApplied = true;
      }
      job.status = 'completed';
      job.completedAt = new Date().toISOString();
      await this.#persist(job);
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(job.tempPath, { force: true }).catch(() => {});
      job.status = job.controller.signal.aborted ? 'cancelled' : 'failed';
      job.error = { code: error.code ?? 'DOWNLOAD_FAILED', message: error.message ?? String(error) };
      job.completedAt = new Date().toISOString();
      await this.#persist(job).catch(() => {});
    }
  }

  async status(args) {
    const id = String(args.id);
    const live = this.jobs.get(id);
    if (live) return this.#public(live);
    const persisted = await this.#loadPersisted(id);
    if (!persisted) throw new AgentError(`Unknown download id: ${args.id}`, 'DOWNLOAD_NOT_FOUND');
    if (persisted.status === 'running' && persisted.sessionId !== this.sessionId) {
      if (persisted.destination && await fileExists(persisted.destination)) {
        const digest = await sha256File(persisted.destination);
        const expectedOk = !persisted.expectedSha256 || digest === persisted.expectedSha256;
        if (expectedOk) return { ...persisted, status: 'completed_recovered', sha256: digest, error: null };
      }
      return { ...persisted, status: 'interrupted', error: { code: 'DOWNLOAD_INTERRUPTED', message: 'Agent restarted while this download was running.' } };
    }
    return persisted;
  }

  async list(args = {}) {
    const limit = Math.max(1, Math.min(Number(args.limit) || 100, 500));
    await fs.mkdir(this.downloadStateDir, { recursive: true, mode: 0o700 }).catch(() => {});
    let names = []; try { names = await fs.readdir(this.downloadStateDir); } catch {}
    const rows = [];
    for (const name of names.filter((n) => n.endsWith('.json')).slice(-limit * 2)) {
      try { rows.push(JSON.parse(await fs.readFile(path.join(this.downloadStateDir, name), 'utf8'))); } catch {}
    }
    for (const job of this.jobs.values()) { const pub = this.#public(job); const i = rows.findIndex((r) => r.id === pub.id); if (i >= 0) rows[i] = pub; else rows.push(pub); }
    rows.sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return { downloads: rows.slice(0, limit) };
  }

  async cancel(args) {
    const job = this.jobs.get(String(args.id));
    if (!job) throw new AgentError(`Unknown download id: ${args.id}`, 'DOWNLOAD_NOT_FOUND');
    if (job.status !== 'running') return this.#public(job);
    job.controller.abort();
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
