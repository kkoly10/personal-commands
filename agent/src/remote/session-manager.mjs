import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AgentError, PolicyError } from '../errors.mjs';

export const SESSION_MODES = new Set(['PRIVATE_HUMAN','HUMAN_WITH_AI','AI_AGENT','SHARED_CONTROL']);
const CONTROLLERS = new Set(['none','human','ai','automation']);
const PRIVATE_BLOCKED_CAPABILITIES = new Set([
  'filesystem','process','shell','terminal_app','screen','ui','clipboard','browser',
  'facetime','download','app_manage','credential','mail','applescript'
]);

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function sameDigest(a, b) {
  return Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.length === b.length && timingSafeEqual(a, b);
}

function iso(ms) { return new Date(ms).toISOString(); }

export class RemoteSessionManager {
  constructor({ clock = () => Date.now(), onPrivateBarrier = async () => {} } = {}) {
    this.clock = clock;
    this.onPrivateBarrier = onPrivateBarrier;
    this.pairings = new Map();
    this.sessions = new Map();
    this.privacyEpoch = 0;
  }

  _mode(value) {
    const mode = String(value ?? 'PRIVATE_HUMAN').toUpperCase();
    if (!SESSION_MODES.has(mode)) throw new AgentError('Invalid remote session mode.', 'REMOTE_MODE_INVALID');
    return mode;
  }

  _cleanup() {
    const now = this.clock();
    for (const [key, pairing] of this.pairings) if (pairing.expiresAt <= now) this.pairings.delete(key);
    for (const [id, session] of this.sessions) if (session.expiresAt <= now || session.revokedAt) this.sessions.delete(id);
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

    if (mode === 'PRIVATE_HUMAN') {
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

  getSession(args) {
    return this._public(this._authenticate(args.sessionId, args.sessionCredential));
  }

  async setMode({ sessionId, sessionCredential, mode, aiScopes = [] }) {
    const session = this._authenticate(sessionId, sessionCredential);
    const nextMode = this._mode(mode);
    const previousOwner = session.controlOwner;
    session.mode = nextMode;
    session.leaseEpoch += 1;

    if (nextMode === 'PRIVATE_HUMAN') {
      session.aiScopes = new Set();
      session.controlOwner = 'human';
      this.privacyEpoch += 1;
      try { await this.onPrivateBarrier({ sessionId, leaseEpoch: session.leaseEpoch, privacyEpoch: this.privacyEpoch, reason: 'mode-change' }); }
      catch (error) { session.barrierWarning = error?.code ?? 'PRIVATE_BARRIER_ERROR'; }
    } else {
      session.aiScopes = new Set(aiScopes.map(String));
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
    this.sessions.delete(session.sessionId);
    return { revoked: true, sessionId: session.sessionId, leaseEpoch: session.leaseEpoch, inputReleaseRequired: true };
  }

  privateHumanActive() {
    this._cleanup();
    return [...this.sessions.values()].some((session) => session.mode === 'PRIVATE_HUMAN');
  }

  _blockedAiSurface(meta = {}) {
    if (meta.sideEffect) return true;
    const capability = String(meta.capability ?? '');
    return PRIVATE_BLOCKED_CAPABILITIES.has(capability);
  }

  assertAiToolAllowed(meta = {}) {
    if (!this.privateHumanActive()) return;
    if (meta.sideEffect) throw new PolicyError('Private Human mode is active. AI side effects are disabled.', 'PRIVATE_HUMAN_ACTIVE');
    const capability = String(meta.capability ?? '');
    if (PRIVATE_BLOCKED_CAPABILITIES.has(capability)) {
      throw new PolicyError('Private Human mode blocks AI access to this computer surface.', 'PRIVATE_HUMAN_ACTIVE');
    }
  }

  beginAiOperation(meta = {}) {
    this.assertAiToolAllowed(meta);
    return { privacyEpoch: this.privacyEpoch, blockedSurface: this._blockedAiSurface(meta) };
  }

  assertAiCompletionAllowed(operation) {
    if (!operation?.blockedSurface) return;
    if (operation.privacyEpoch !== this.privacyEpoch || this.privateHumanActive()) {
      throw new PolicyError('AI operation crossed a Private Human privacy barrier; its result is suppressed.', 'PRIVATE_HUMAN_TRANSITION');
    }
  }

  endAiOperation() {
    // Reserved for future per-operation cancellation accounting. Result barriers are epoch based.
  }
}
