import {commandOutcome,validCommandOutcome,replayCommandOutcome} from './command-outcome.mjs';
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
      if (error?.code === 'ENOENT' && this.entries.size===0) return '';
      if(error?.code==='ENOENT')throw new AgentError('Execution history unexpectedly disappeared.','IDEMPOTENCY_HISTORY_CORRUPT');
      throw error;
    });
    const now = Date.now();
    const fresh = new Map();
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
      try {
        const e = JSON.parse(line);
        if(typeof e?.operationId!=='string'||typeof e.tool!=='string'||typeof e.fingerprint!=='string'||!Number.isFinite(Date.parse(e.ts))||!['reserved','completed','failed_or_uncertain'].includes(e.status))throw Error('Invalid journal record');
        if(e.executionOutcome!==undefined&&!validCommandOutcome(e.executionOutcome))throw Error('Invalid command outcome');
        if(now-new Date(e.ts).getTime()>this.ttlMs&&e.status==='completed'){delete e.result;e.resultStored=false;}
        fresh.set(e.operationId,e);
      } catch {throw new AgentError('Execution history is corrupt; reconcile before further effects.','IDEMPOTENCY_HISTORY_CORRUPT');}
    }
    if(!raw.trim()&&this.entries.size>0)throw new AgentError('Execution history was truncated.','IDEMPOTENCY_HISTORY_CORRUPT');
    this.entries = fresh;
  }

  async _appendUnlocked(entry) {
    const handle=await fs.open(this.file,'a',0o600);
    try{await handle.writeFile(JSON.stringify(entry)+'\n');await handle.sync();}finally{await handle.close();}
    this.entries.set(entry.operationId, entry);
    await fs.chmod(this.file, 0o600).catch(() => {});
    if (this.entries.size > this.maxEntries) await this._compactUnlocked();
  }

  async _compactUnlocked() {
    const now = Date.now();
    const live = [...this.entries.values()].map(e=>{
      if(now-new Date(e.ts).getTime()>this.ttlMs){const {result,...rest}=e;return {...rest,resultStored:false};}return e;
    });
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

  async receipt(tool,args) {
    return this._withLock(async()=>{await this._reloadUnlocked();const e=this.entries.get(args.operationId);if(!e)return null;this._validateExisting(e,tool,args);return {status:e.status,resultHash:e.resultHash??null,...(e.executionOutcome?{executionOutcome:e.executionOutcome}:{})};});
  }

  async reserve(tool, args) {
    const operationId = args?.operationId;
    if (!operationId) return { reserved: false, replay: null };
    return this._withLock(async () => {
      await this._reloadUnlocked();
      let existing = this.entries.get(operationId);
      // Attempt tombstones never expire into a new automatically executable operation.
      if (existing) {
        this._validateExisting(existing, tool, args);
        if (existing.status === 'completed') {
          return { reserved: false, replay: existing.resultStored ? existing.result : { operationId, idempotentReplay: true, priorResultUnavailable: true, ...replayCommandOutcome(existing.executionOutcome) } };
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
        resultHash: sha256(result),
        executionOutcome: commandOutcome(tool,result)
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
