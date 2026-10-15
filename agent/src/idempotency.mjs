import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AgentError } from './errors.mjs';
import { jsonStable, sha256 } from './utils.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class IdempotencyStore {
  constructor(config) {
    this.file = config.idempotencyFile;
    this.lockDir = config.idempotencyFile + '.lock';
    this.ttlMs = config.idempotencyTtlHours * 60 * 60 * 1000;
    this.entries = new Map();
    this.maxEntries = 5000;
    this.lockTimeoutMs = 5000;
    this.staleLockMs = 60_000;
  }

  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await this._withLock(async () => this._reloadUnlocked());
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

  async _reloadUnlocked() {
    const raw = await fs.readFile(this.file, 'utf8').catch((error) => {
      if (error?.code === 'ENOENT') return '';
      throw error;
    });
    const now = Date.now();
    const fresh = new Map();
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      try {
        const e = JSON.parse(line);
        if (e?.operationId && now - new Date(e.ts).getTime() <= this.ttlMs) fresh.set(e.operationId, e);
      } catch {}
    }
    this.entries = fresh;
  }

  async _appendUnlocked(entry) {
    this.entries.set(entry.operationId, entry);
    await fs.appendFile(this.file, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(this.file, 0o600).catch(() => {});
    if (this.entries.size > this.maxEntries) await this._compactUnlocked();
  }

  async _compactUnlocked() {
    const now = Date.now();
    const live = [...this.entries.values()]
      .filter((e) => now - new Date(e.ts).getTime() <= this.ttlMs)
      .slice(-this.maxEntries);
    this.entries = new Map(live.map((e) => [e.operationId, e]));
    const body = live.map((e) => JSON.stringify(e)).join('\n') + (live.length ? '\n' : '');
    const temporary = this.file + '.tmp-' + randomUUID();
    await fs.writeFile(temporary, body, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporary, this.file);
    await fs.chmod(this.file, 0o600).catch(() => {});
  }

  async _withLock(fn) {
    await fs.mkdir(path.dirname(this.lockDir), { recursive: true, mode: 0o700 });
    const owner = `${process.pid}-${randomUUID()}`;
    const ownerFile = path.join(this.lockDir, 'owner');
    const started = Date.now();

    while (true) {
      try {
        await fs.mkdir(this.lockDir, { mode: 0o700 });
        await fs.writeFile(ownerFile, owner, { mode: 0o600 });
        break;
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error;
        const stat = await fs.stat(this.lockDir).catch(() => null);
        if (stat && Date.now() - stat.mtimeMs > this.staleLockMs) {
          await fs.rm(this.lockDir, { recursive: true, force: true }).catch(() => {});
          continue;
        }
        if (Date.now() - started >= this.lockTimeoutMs) {
          throw new AgentError('Idempotency state is busy. Refusing side-effect execution rather than racing another agent process.', 'IDEMPOTENCY_BUSY');
        }
        await sleep(25);
      }
    }

    try {
      return await fn();
    } finally {
      const currentOwner = await fs.readFile(ownerFile, 'utf8').catch(() => '');
      if (currentOwner === owner) await fs.rm(this.lockDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async reserve(tool, args) {
    const operationId = args?.operationId;
    if (!operationId) return { reserved: false, replay: null };
    return this._withLock(async () => {
      await this._reloadUnlocked();
      let existing = this.entries.get(operationId);
      if (existing && Date.now() - new Date(existing.ts).getTime() > this.ttlMs) {
        this.entries.delete(operationId);
        existing = null;
      }
      if (existing) {
        this._validateExisting(existing, tool, args);
        if (existing.status === 'completed') {
          return { reserved: false, replay: existing.resultStored ? existing.result : { operationId, idempotentReplay: true, priorResultUnavailable: true } };
        }
        throw new AgentError(`operationId ${operationId} has prior state "${existing.status}". Refusing automatic re-execution because the previous side effect may be uncertain. Use a new operationId only after checking state.`, 'IDEMPOTENCY_UNCERTAIN');
      }
      const entry = { operationId, tool, fingerprint: this.fingerprint(tool, args), ts: new Date().toISOString(), status: 'reserved' };
      await this._appendUnlocked(entry);
      return { reserved: true, replay: null };
    });
  }

  async complete(tool, args, result, { storeResult = false } = {}) {
    const operationId = args?.operationId;
    if (!operationId) return;
    await this._withLock(async () => {
      await this._reloadUnlocked();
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
      await this._appendUnlocked(entry);
    });
  }

  async fail(tool, args, error) {
    const operationId = args?.operationId;
    if (!operationId) return;
    await this._withLock(async () => {
      await this._reloadUnlocked();
      const existing = this.entries.get(operationId);
      if (!existing) return;
      this._validateExisting(existing, tool, args);
      if (existing.status === 'completed') return;
      await this._appendUnlocked({ ...existing, ts: new Date().toISOString(), status: 'failed_or_uncertain', errorCode: error?.code ?? 'EXECUTION_ERROR' });
    });
  }

  async compact() {
    await this._withLock(async () => {
      await this._reloadUnlocked();
      await this._compactUnlocked();
    });
  }
}
