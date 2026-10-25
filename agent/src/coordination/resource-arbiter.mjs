import path from 'node:path';
import fs from 'node:fs';
import { AgentError } from '../errors.mjs';

// One arbiter per running AgentRuntime. No user-supplied clientId, taskId or
// tool arguments may grant access; the authenticated adapter owns identity.
// This coordinates semantic operations in one process. Host shell child
// processes and additional agent processes require stronger mediation.
function canonicalPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) return null;
  // Lock keys use the existing real ancestor so symlink aliases refer to the
  // same resource even when creating a new file. If canonicalization fails for
  // a reason other than nonexistence, fall back to the global filesystem lock.
  const raw = path.resolve(value);
  let cursor = raw;
  const suffix = [];
  for (let i = 0; i < 128; i++) {
    try {
      const real = fs.realpathSync.native(cursor);
      const resolved = path.resolve(real, ...suffix);
      // Over-locking on a case-sensitive macOS disk is safe. Under-locking on
      // default case-insensitive APFS volumes is not.
      return ['darwin','win32'].includes(process.platform) ? resolved.toLowerCase() : resolved;
    } catch (error) {
      if (error?.code !== 'ENOENT') return null;
      const parent = path.dirname(cursor);
      if (parent === cursor) return null;
      suffix.unshift(path.basename(cursor));
      cursor = parent;
    }
  }
  return null;
}
function smallMetadataFile(file) {
  // O_NONBLOCK plus fstat avoids hanging on a FIFO, including one substituted
  // between path inspection and open. No repository metadata is returned.
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NONBLOCK);
  try {
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.size>8192)throw Error('Unusable Git metadata');
    const bytes=Buffer.alloc(8193),length=fs.readSync(fd,bytes,0,bytes.length,0);
    if(length>8192)throw Error('Oversized Git metadata');
    return bytes.subarray(0,length).toString('utf8');
  }finally{fs.closeSync(fd);}
}
function gitResources(cwd) {
  const root = canonicalPath(cwd);
  if (!root) return [opaqueHost()];
  // Inspect actual case-preserving paths, then canonicalize only lock keys.
  let candidate;
  try{candidate=fs.realpathSync.native(cwd);}catch(error){if(error.code!=='ENOENT')return [opaqueHost()];candidate=path.resolve(cwd);}
  while (true) {
    try {
      fs.lstatSync(path.join(candidate, '.git'));
    } catch (error) {
      if (error?.code !== 'ENOENT') return [opaqueHost()];
      const parent=path.dirname(candidate);
      if(parent===candidate)return [resource('path',root,'subtree')];
      candidate=parent;continue;
    }
    try {
      const workspace=fs.realpathSync.native(candidate),entry=path.join(workspace,'.git');
      let gitDir;
      const stat=fs.statSync(entry);
      if(stat.isDirectory())gitDir=entry;
      else {
        const pointer=smallMetadataFile(entry).match(/^gitdir: ([^\0\r\n]+)(?:\r?\n)?$/);
        if(!pointer)throw Error('Invalid Git pointer');
        gitDir=fs.realpathSync.native(path.resolve(workspace,pointer[1]));
      }
      if(!fs.statSync(gitDir).isDirectory())throw Error('Invalid Git directory');
      const commonFile=path.join(gitDir,'commondir');
      let commonPresent=false;
      try{fs.lstatSync(commonFile);commonPresent=true;}catch(error){if(error.code!=='ENOENT')throw error;}
      let commonDir=gitDir;
      if(commonPresent){
        const pointer=smallMetadataFile(commonFile).match(/^([^\0\r\n]+)(?:\r?\n)?$/);
        if(!pointer)throw Error('Invalid common Git directory');
        commonDir=fs.realpathSync.native(path.resolve(gitDir,pointer[1]));
        if(!fs.statSync(commonDir).isDirectory())throw Error('Invalid common Git directory');
      }
      const keys=[canonicalPath(workspace),canonicalPath(commonDir)];
      if(keys.some(key=>!key))throw Error('Unresolved Git lock key');
      return [...new Set(keys)].map(key=>resource('path',key,'subtree'));
    }catch{return [opaqueHost()];}
  }
}
export function workspaceLease(cwd){const p=canonicalPath(cwd);return p?[{kind:'path',key:p,scope:'subtree'}]:[{kind:'host',key:'host:opaque'}];}
function resource(kind, key, scope = 'exact') { return Object.freeze({ kind, key, scope }); }
const foreground = () => resource('named', 'device:foreground');
const opaqueHost = () => resource('host', 'host:opaque');

export function resourcesForAction(toolName, meta = {}, args = {}) {
  const tool = String(toolName ?? '');
  const readOnly = !meta.sideEffect;
  // Lock foreground reads too: their expected app/window can change while an
  // unrelated AI is clicking. Ordinary API/filesystem reads remain concurrent.
  if (/^(?:ui\.|screen\.|credential\.|facetime\.|settings\.|finder\.|clipboard\.)/.test(tool)) {
    if (tool === 'system.health') return [];
    return [foreground()];
  }
  if (/^browser\.session\./.test(tool)) return [...(tool==='browser.session.open'||!readOnly&&!meta.browserIsolatedInput?[foreground()]:[]),resource('named',args.sessionId?'browser:session:'+args.sessionId:'browser:profile:'+String(args.profileId??'default'))];
  if (['browser.executors','browser.profiles'].includes(tool)) return [];
  if (/^browser\./.test(tool)) return [foreground()];
  if (/^mail\.(?:accounts|mailboxes|search|read)$/.test(tool))return [resource('named','mail:read')];
  if (/^mail\./.test(tool)) return [foreground(), resource('named', 'mail:outbox')];
  if (readOnly) return [];
  if(tool==='system.maintenance.cancel')return [];
  if(tool==='system.maintenance.run')return [resource('named','device:maintenance')];
  if(tool==='documents.generate')return [opaqueHost(),...([args.outputDirectory,args.spec?.template].map(canonicalPath).filter(Boolean).map(p=>resource('path',p,'subtree')))];
  // Actual ownership is checked in AgentRuntime before these control calls.
  if(['process.input','process.terminate','terminal.input','terminal.terminate'].includes(tool))return [];
  if (/^(?:shell\.|terminal\.(?:exec|start|input)|process\.(?:exec|start|input))/.test(tool)) return [opaqueHost()];
  if (/^(?:filesystem\.|archive\.)/.test(tool)) {
    const paths = [args.path, args.source, args.destination].map(canonicalPath).filter(Boolean);
    if (!paths.length) return [resource('named', 'files:unknown')];
    return [...new Set(paths)].map(p => resource('path', p, /(?:\.trash|\.move|\.copy|\.extract_zip|\.mkdir)$/.test(tool) ? 'subtree' : 'exact'));
  }
  if (/^git\./.test(tool)) {
    return gitResources(args.cwd);
  }
  if (tool === 'download.start') {
    const destination = canonicalPath(args.destination);
    return destination ? [resource('path', destination)] : [resource('named', 'downloads:default')];
  }
  if (/^app\./.test(tool)) return [foreground(), resource('named', 'device:app-management')];
  // Cloud operations require verified target details before selection.
  // Unknown cloud targets share a conservative service-level lock.
  if (/^(?:vercel|supabase|cloud)\./.test(tool)) return [resource('named', 'cloud:unverified')];
  return [foreground()];
}
function isAncestor(parent, candidate) {
  const rel = path.relative(parent, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
function conflict(a, b) {
  if (a.kind === 'host' || b.kind === 'host') return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'named') return a.key === b.key;
  return a.key === b.key ||
    a.scope === 'subtree' && isAncestor(a.key, b.key) ||
    b.scope === 'subtree' && isAncestor(b.key, a.key);
}
function clashes(resourcesA, resourcesB) {
  return resourcesA.some(a => resourcesB.some(b => conflict(a, b)));
}
function err(message, code) { return new AgentError(message, code); }

export class ResourceArbiter {
  constructor({ maxQueued = 100, maxWaitMs = 30000 } = {}) {
    this.maxQueued = maxQueued;
    this.maxWaitMs = maxWaitMs;
    this.waiters = [];
    this.active = new Map();
    this.nextId = 0;
    this.epoch = 0;
    this.idleWaiters=new Set();
  }

  whenIdle(){if(this.active.size===0&&this.waiters.length===0)return Promise.resolve();return new Promise(resolve=>this.idleWaiters.add(resolve));}

  get status() {
    return {
      active: this.active.size,
      queued: this.waiters.length,
      epoch: this.epoch
    };
  }

  invalidateQueued(reason = 'ACTION_COORDINATION_REVOKED', { foregroundOnly = false, nonHumanOnly = false } = {}) {
    this.epoch += 1;
    const pending = this.waiters.splice(0);
    for (const waiter of pending) {
      const foreground = waiter.resources.some(r => r.kind === 'named' && r.key === 'device:foreground');
      if (nonHumanOnly && waiter.actorKind==='human' || foregroundOnly && !foreground) {
        this.waiters.push(waiter);
        continue;
      }
      waiter.reject(err('Pending computer operation was cancelled by a control change.', reason));
    }
    this._drain();
  }

  _drain() {
    const preceding = [];
    for (const waiter of [...this.waiters]) {
      if (waiter.finished) continue;
      const ownsContinuation=active=>active.allowOwnerContinuation===true&&active.clientId===waiter.clientId&&active.actorKind===waiter.actorKind;
      const blockedByActive = [...this.active.values()].some(active => !ownsContinuation(active)&&clashes(waiter.resources, active.resources));
      // A client waiting for this owner's background job must not deadlock the
      // owner's continuation behind that waiter. Ordinary FIFO conflicts stay.
      const blockedByEarlier = preceding.some(other => clashes(waiter.resources, other.resources)&&
        ![...this.active.values()].some(active=>ownsContinuation(active)&&clashes(other.resources,active.resources)));
      if (blockedByActive || blockedByEarlier) {
        preceding.push(waiter);
        continue;
      }
      this.waiters.splice(this.waiters.indexOf(waiter), 1);
      this.active.set(waiter.id, waiter);
      waiter.resolve();
    }
    if(this.active.size===0&&this.waiters.length===0){for(const resolve of this.idleWaiters)resolve();this.idleWaiters.clear();}
  }

  async run({ tool, meta = {}, args = {}, clientId = 'legacy-mcp', actorKind='ai', waitMs = this.maxWaitMs, signal, resourcesOverride } = {}, work) {
    if (typeof work !== 'function') throw new TypeError('work must be a function');
    if (signal?.aborted) throw err('Computer operation cancelled before execution.', 'ACTION_CANCELLED');
    if (this.waiters.length >= this.maxQueued) throw err('Computer work queue is full.', 'ACTION_QUEUE_FULL');

    // The runtime supplies the authenticated owner, never tool arguments. It
    // affects only explicit background continuation, never normal lock keys.
    const id = ++this.nextId;
    const resources = resourcesOverride ?? resourcesForAction(tool, meta, args);
    const entry = {
      id, clientId: String(clientId), actorKind, resources,
      finished: false, reject: null, resolve: null
    };
    let resolveWait, rejectWait;
    const wait = new Promise((resolve, reject) => { resolveWait = resolve; rejectWait = reject; });
    let timer, removeAbort = () => {};
    const finishWait = (error = null) => {
      if (entry.finished) return;
      entry.finished = true;
      if (timer) clearTimeout(timer);
      removeAbort();
      if (error) rejectWait(error); else resolveWait();
    };
    entry.resolve = () => finishWait();
    entry.reject = error => finishWait(error);
    if (signal) {
      const onAbort = () => {
        if (!this.waiters.includes(entry)) return;
        this.waiters.splice(this.waiters.indexOf(entry), 1);
        entry.reject(err('Computer operation cancelled while waiting.', 'ACTION_CANCELLED'));
        this._drain();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      removeAbort = () => signal.removeEventListener('abort', onAbort);
    }
    const timeout = Math.min(this.maxWaitMs, Math.max(1, Number(waitMs) || this.maxWaitMs));
    timer = setTimeout(() => {
      if (!this.waiters.includes(entry)) return;
      this.waiters.splice(this.waiters.indexOf(entry), 1);
      entry.reject(err('Computer operation resource is busy; no action was executed.', 'ACTION_RESOURCE_BUSY'));
      this._drain();
    }, timeout);
    this.waiters.push(entry);
    this._drain();
    await wait;
    let retained;
    const release=()=>{this.active.delete(entry.id);this._drain();};
    const lease=Object.freeze({retainUntil:(completion,nextResources,{allowOwnerContinuation=false}={})=>{entry.resources=nextResources??entry.resources;entry.allowOwnerContinuation=allowOwnerContinuation===true;retained=Promise.resolve(completion).catch(()=>{});this._drain();}});
    try {
      if (signal?.aborted) throw err('Computer operation cancelled before execution.', 'ACTION_CANCELLED');
      if(!resourcesOverride&&/^git\./.test(tool)&&JSON.stringify(resourcesForAction(tool,meta,args))!==JSON.stringify(resources))
        throw err('Repository resources changed while waiting; no action was executed.','ACTION_RESOURCE_CHANGED');
      return await work(lease);
    } finally {
      if(retained)retained.finally(release);else release();
    }
  }
}
