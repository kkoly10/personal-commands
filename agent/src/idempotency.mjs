import fs from 'node:fs/promises';
import path from 'node:path';
import { AgentError } from './errors.mjs';
import { jsonStable, sha256 } from './utils.mjs';

export class IdempotencyStore {
  constructor(config) {
    this.file = config.idempotencyFile;
    this.ttlMs = config.idempotencyTtlHours * 60 * 60 * 1000;
    this.entries = new Map();
    this.maxEntries = 5000;
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const raw = await fs.readFile(this.file, 'utf8').catch(() => '');
    const now = Date.now();
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      try {
        const e = JSON.parse(line);
        if (now - new Date(e.ts).getTime() <= this.ttlMs) this.entries.set(e.operationId, e);
      } catch {}
    }
  }

  fingerprint(tool, args) {
    const clone = { ...(args ?? {}) };
    delete clone.operationId;
    return sha256(`${tool}:${jsonStable(clone)}`);
  }

  _validateExisting(existing, tool, args) {
    const fp = this.fingerprint(tool, args);
    if (existing.tool !== tool || existing.fingerprint !== fp) {
      throw new AgentError(`operationId ${args.operationId} was already used for a different operation.`, 'IDEMPOTENCY_CONFLICT');
    }
  }

  async _append(entry) {
    this.entries.set(entry.operationId, entry);
    await fs.appendFile(this.file, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(this.file, 0o600).catch(() => {});
    if (this.entries.size > this.maxEntries) await this.compact();
  }

  async reserve(tool, args) {
    const operationId = args?.operationId;
    if (!operationId) return { reserved: false, replay: null };
    let existing = this.entries.get(operationId);
    if(existing && Date.now()-new Date(existing.ts).getTime()>this.ttlMs) {this.entries.delete(operationId);existing=null;}
    if (existing) {
      this._validateExisting(existing, tool, args);
      if (existing.status === 'completed') {
        return { reserved: false, replay: existing.resultStored ? existing.result : { operationId, idempotentReplay: true, priorResultUnavailable: true } };
      }
      throw new AgentError(`operationId ${operationId} has prior state "${existing.status}". Refusing automatic re-execution because the previous side effect may be uncertain. Use a new operationId only after checking state.`, 'IDEMPOTENCY_UNCERTAIN');
    }
    const entry = { operationId, tool, fingerprint: this.fingerprint(tool, args), ts: new Date().toISOString(), status: 'reserved' };
    await this._append(entry);
    return { reserved: true, replay: null };
  }

  async complete(tool, args, result, { storeResult = false } = {}) {
    const operationId = args?.operationId;
    if (!operationId) return;
    const existing = this.entries.get(operationId);
    if (!existing) throw new AgentError('Idempotency reservation missing.', 'IDEMPOTENCY_INTERNAL');
    this._validateExisting(existing, tool, args);
    const entry = {
      ...existing,
      ts: new Date().toISOString(),
      status: 'completed',
      resultStored: Boolean(storeResult),
      result: storeResult ? result : undefined,
      resultHash: sha256(result)
    };
    await this._append(entry);
  }

  async fail(tool, args, error) {
    const operationId = args?.operationId;
    if (!operationId) return;
    const existing = this.entries.get(operationId);
    if (!existing) return;
    this._validateExisting(existing, tool, args);
    await this._append({ ...existing, ts: new Date().toISOString(), status: 'failed_or_uncertain', errorCode: error?.code ?? 'EXECUTION_ERROR' });
  }

  async compact() {
    const now = Date.now();
    const live = [...this.entries.values()].filter((e) => now - new Date(e.ts).getTime() <= this.ttlMs).slice(-this.maxEntries);
    this.entries = new Map(live.map((e) => [e.operationId, e]));
    const body = live.map((e) => JSON.stringify(e)).join('\n') + (live.length ? '\n' : '');
    await fs.writeFile(this.file, body, { encoding: 'utf8', mode: 0o600 });
  }
}
