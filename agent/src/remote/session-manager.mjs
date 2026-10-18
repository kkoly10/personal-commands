import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AgentError, PolicyError } from '../errors.mjs';
import { resourcesForAction } from '../coordination/resource-arbiter.mjs';
import {sessionToWire} from './session-protocol.mjs';

export const SESSION_MODES = new Set(['PRIVATE_HUMAN','HUMAN_WITH_AI','AI_AGENT','SHARED_CONTROL']);
const CONTROLLERS = new Set(['none','human','ai','automation']);
const PRIVATE_SAFE_TOOLS = new Set(['system.health']);
const ALLOWED_AI_SCOPES = new Set(['screen','accessibility','files','terminal','browser','apps','clipboard','input']);
function scopeForTool(name) {
  if (name.startsWith('screen.')) return 'screen';
  if (name.startsWith('ui.')) return 'accessibility';
  if (name.startsWith('browser.')) return 'browser';
  if (name.startsWith('clipboard.')) return 'clipboard';
  if (/^(?:filesystem|archive|download)\./.test(name)) return 'files';
  if (/^(?:git|process|terminal|shell)\./.test(name)) return 'terminal';
  if (/^(?:app|mail|facetime|credential|settings|finder)\./.test(name)) return 'apps';
  return null;
}
function requiresForegroundControl(name, meta) {
  if (!meta.sideEffect) return false;
  return resourcesForAction(name, meta).some(r => r.kind === 'named' && r.key === 'device:foreground');
}

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function sameDigest(a, b) {
  return Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.length === b.length && timingSafeEqual(a, b);
}

function iso(ms) { return new Date(ms).toISOString(); }

export class RemoteSessionManager {
  constructor({ clock = () => Date.now(), onPrivateBarrier = async () => {}, onHumanTakeover = () => {}, privacyState = null } = {}) {
    this.clock = clock;
    this.privacyState = privacyState;
    this.privateLatch = privacyState?.remoteActive() ?? false;
    this.onPrivateBarrier = onPrivateBarrier;
    this.onHumanTakeover = onHumanTakeover;
    this.pairings = new Map();
    this.sessions = new Map();
    this.privacyEpoch = 0;
    this.controlEpoch = 0;
  }

  _mode(value) {
    const mode = String(value ?? 'PRIVATE_HUMAN').toUpperCase();
    if (!SESSION_MODES.has(mode)) throw new AgentError('Invalid remote session mode.', 'REMOTE_MODE_INVALID');
    return mode;
  }

  _cleanup() {
    const now = this.clock();
    for (const [key, pairing] of this.pairings) if (pairing.expiresAt <= now) this.pairings.delete(key);
    for (const [id, session] of this.sessions) if (session.expiresAt <= now || session.revokedAt) {
      this.sessions.delete(id);
      this.controlEpoch += 1;
    }
  }

  createPairing({ mode = 'PRIVATE_HUMAN', ttlMs = 120_000, sessionTtlMs = 30 * 60_000 } = {}) {
    this._cleanup();
    const normalizedMode = this._mode(mode);
    const pairingToken = randomBytes(32).toString('base64url');
    const tokenHash = digest(pairingToken).toString('hex');
    const now = this.clock();
    const boundedTtl = Math.max(15_000, Math.min(Number(ttlMs) || 120_000, 10 * 60_000));
    const boundedSessionTtl = Math.max(60_000, Math.min(Number(sessionTtlMs) || 30 * 60_000, 12 * 60 * 60_000));
    this.pairings.set(tokenHash, { mode: normalizedMode, expiresAt: now + boundedTtl, sessionTtlMs: boundedSessionTtl });
    return { pairingToken, expiresAt: iso(now + boundedTtl), mode: normalizedMode };
  }

  async redeemPairing({ pairingToken }) {
    this._cleanup();
    if (typeof pairingToken !== 'string' || pairingToken.length < 32) throw new PolicyError('Pairing token is invalid.', 'REMOTE_PAIRING_INVALID');
    const tokenHash = digest(pairingToken).toString('hex');
    const pairing = this.pairings.get(tokenHash);
    if (!pairing) throw new PolicyError('Pairing token is invalid or expired.', 'REMOTE_PAIRING_INVALID');
    this.pairings.delete(tokenHash); // single-use before any asynchronous barrier work

    const now = this.clock();
    if (pairing.expiresAt <= now) throw new PolicyError('Pairing token expired.', 'REMOTE_PAIRING_EXPIRED');

    const sessionId = randomUUID();
    const sessionCredential = randomBytes(32).toString('base64url');
    const mode = pairing.mode;
    const session = {
      sessionId,
      credentialHash: digest(sessionCredential),
      mode,
      controlOwner: 'human',
      leaseEpoch: 1,
      humanScopes: new Set(['view','input']),
      aiScopes: new Set(),
      createdAt: now,
      expiresAt: now + pairing.sessionTtlMs,
      revokedAt: null
    };
    this.sessions.set(sessionId, session);
    this.controlEpoch += 1; // New human viewer may preempt an in-flight AI foreground action.
    try { this.onHumanTakeover({sessionId, reason:'human-pairing'}); } catch { /* The foreground gate also denies stale AI leases. */ }

    if (mode === 'PRIVATE_HUMAN') {
      this.privateLatch = true;
      this.privacyState?.setRemote(true);
      this.privacyEpoch += 1;
      try { await this.onPrivateBarrier({ sessionId, leaseEpoch: session.leaseEpoch, privacyEpoch: this.privacyEpoch, reason: 'pairing' }); }
      catch (error) {
        // Fail closed: the private session remains active even if cleanup of older AI work reports an error.
        session.barrierWarning = error?.code ?? 'PRIVATE_BARRIER_ERROR';
      }
    }

    return this._public(session, { sessionCredential });
  }

  _authenticate(sessionId, sessionCredential) {
    this._cleanup();
    const session = this.sessions.get(String(sessionId));
    if (!session) throw new PolicyError('Remote session is unavailable or expired.', 'REMOTE_SESSION_INVALID');
    const supplied = digest(sessionCredential ?? '');
    if (!sameDigest(session.credentialHash, supplied)) throw new PolicyError('Remote session credential is invalid.', 'REMOTE_SESSION_UNAUTHORIZED');
    return session;
  }

  _public(session, extra = {}) {
    return {
      sessionId: session.sessionId,
      mode: session.mode,
      controlOwner: session.controlOwner,
      leaseEpoch: session.leaseEpoch,
      humanScopes: [...session.humanScopes],
      aiScopes: [...session.aiScopes],
      createdAt: iso(session.createdAt),
      expiresAt: iso(session.expiresAt),
      ...(session.barrierWarning ? { barrierWarning: session.barrierWarning } : {}),
      ...extra
    };
  }

  getWireSession(args){return sessionToWire(this.getSession(args),{privacyEpoch:this.privacyEpoch});}

  getSession(args) {
    return this._public(this._authenticate(args.sessionId, args.sessionCredential));
  }

  async setMode({ sessionId, sessionCredential, mode, aiScopes = [] }) {
    const session = this._authenticate(sessionId, sessionCredential);
    const nextMode = this._mode(mode);
    // Validate the entire requested scope change before mutating lease state.
    if (!Array.isArray(aiScopes)) throw new AgentError('AI scopes must be an array.', 'REMOTE_SCOPE_INVALID');
    const requestedScopes = aiScopes.map(String);
    if (nextMode !== 'PRIVATE_HUMAN') for (const scope of requestedScopes) {
      if (!ALLOWED_AI_SCOPES.has(scope)) throw new AgentError('Unknown AI scope.', 'REMOTE_SCOPE_INVALID');
    }
    const previousOwner = session.controlOwner;
    session.mode = nextMode;
    session.leaseEpoch += 1;
    this.controlEpoch += 1;

    if (nextMode === 'PRIVATE_HUMAN') {
      this.privateLatch = true;
      this.privacyState?.setRemote(true);
      session.aiScopes = new Set();
      session.controlOwner = 'human';
      this.privacyEpoch += 1;
      try { await this.onPrivateBarrier({ sessionId, leaseEpoch: session.leaseEpoch, privacyEpoch: this.privacyEpoch, reason: 'mode-change' }); }
      catch (error) { session.barrierWarning = error?.code ?? 'PRIVATE_BARRIER_ERROR'; }
    } else {
      const anotherPrivate=[...this.sessions.values()].some(s=>s.sessionId!==sessionId&&s.mode==='PRIVATE_HUMAN');
      if(!anotherPrivate){this.privacyState?.setRemote(false);this.privateLatch=false;this.privacyEpoch++;}
      session.aiScopes = new Set(requestedScopes);
      if (!CONTROLLERS.has(session.controlOwner)) session.controlOwner = 'human';
    }

    return { ...this._public(session), previousOwner, inputReleaseRequired: previousOwner !== session.controlOwner || previousOwner !== 'none' };
  }

  acquireControl({ sessionId, sessionCredential, actor }) {
    const session = this._authenticate(sessionId, sessionCredential);
    const next = String(actor);
    if (!CONTROLLERS.has(next) || next === 'none') throw new AgentError('Invalid control actor.', 'REMOTE_CONTROL_ACTOR_INVALID');
    if (next !== 'human') {
      if (session.mode === 'PRIVATE_HUMAN') throw new PolicyError('AI/automation control is disabled during Private Human mode.', 'PRIVATE_HUMAN_ACTIVE');
      if (!session.aiScopes.has('input')) throw new PolicyError('Remote session did not grant AI input scope.', 'REMOTE_SCOPE_DENIED');
    }
    const previousOwner = session.controlOwner;
    session.controlOwner = next;
    session.leaseEpoch += 1;
    this.controlEpoch += 1;
    if (next === 'human' && previousOwner !== 'human') {
      try { this.onHumanTakeover({sessionId:session.sessionId, reason:'human-control'}); }
      catch { /* The foreground gate also denies stale AI leases. */ }
    }
    return { ...this._public(session), previousOwner, inputReleaseRequired: previousOwner !== next };
  }

  validateInput({ sessionId, sessionCredential, actor, leaseEpoch }) {
    const session = this._authenticate(sessionId, sessionCredential);
    if (session.mode === 'PRIVATE_HUMAN' && actor !== 'human') throw new PolicyError('Private Human mode rejects AI/automation input.', 'PRIVATE_HUMAN_ACTIVE');
    if (session.controlOwner !== actor) throw new PolicyError('Controller does not own the active input lease.', 'REMOTE_CONTROL_LEASE_DENIED');
    if (Number(leaseEpoch) !== session.leaseEpoch) throw new PolicyError('Input belongs to a stale control lease.', 'REMOTE_CONTROL_LEASE_STALE');
    return { allowed: true, sessionId: session.sessionId, leaseEpoch: session.leaseEpoch };
  }

  revoke({ sessionId, sessionCredential }) {
    const session = this._authenticate(sessionId, sessionCredential);
    session.revokedAt = this.clock();
    session.leaseEpoch += 1;
    this.controlEpoch += 1;
    this.sessions.delete(session.sessionId);
    return { revoked: true, sessionId: session.sessionId, leaseEpoch: session.leaseEpoch, inputReleaseRequired: true };
  }

  privateHumanActive() {
    this._cleanup();
    return this.privateLatch || this.privacyState?.remoteActive() === true || [...this.sessions.values()].some((session) => session.mode === 'PRIVATE_HUMAN');
  }

  _blockedAiSurface(toolName) {
    return !PRIVATE_SAFE_TOOLS.has(String(toolName ?? ''));
  }

  assertAiToolAllowed(toolName, meta = {}) {
    const name = String(toolName ?? '');
    const privateActive = this.privateHumanActive();
    if (privateActive && !PRIVATE_SAFE_TOOLS.has(name)) {
      throw new PolicyError('Private Human mode blocks AI access to the computer. Only connection health remains available.', 'PRIVATE_HUMAN_ACTIVE');
    }
    if (PRIVATE_SAFE_TOOLS.has(name)) return;
    const scope = scopeForTool(name);
    const foreground = requiresForegroundControl(name, meta);
    for (const session of this.sessions.values()) {
      if (session.mode === 'PRIVATE_HUMAN') continue;
      if (scope && !session.aiScopes.has(scope)) {
        throw new PolicyError('Active human remote session did not grant the requested AI capability.', 'REMOTE_SCOPE_DENIED');
      }
      if (foreground && (session.controlOwner !== 'ai' || !session.aiScopes.has('input'))) {
        throw new PolicyError('Human/automation controller holds the foreground input lease.', 'REMOTE_CONTROL_LEASE_DENIED');
      }
    }
  }

  beginAiOperation(toolName, meta = {}) {
    this.assertAiToolAllowed(toolName, meta);
    return {
      privacyEpoch: this.privacyEpoch,
      controlEpoch: this.controlEpoch,
      foregroundWrite: requiresForegroundControl(String(toolName), meta),
      blockedSurface: this._blockedAiSurface(toolName),
      sideEffect: Boolean(meta.sideEffect)
    };
  }

  assertAiCompletionAllowed(operation) {
    if (!operation?.blockedSurface) return;
    if (operation.privacyEpoch !== this.privacyEpoch || this.privateHumanActive()) {
      throw new PolicyError('AI operation crossed a Private Human privacy barrier; its result is suppressed.', 'PRIVATE_HUMAN_TRANSITION');
    }
    if (operation.foregroundWrite && operation.controlEpoch !== this.controlEpoch) {
      throw new PolicyError('AI foreground operation crossed a human-control lease change; its result is uncertain.', 'REMOTE_CONTROL_LEASE_STALE');
    }
  }

  endAiOperation() {
    // Reserved for future per-operation cancellation accounting. Result barriers are epoch based.
  }
}
