import {createClient} from '@supabase/supabase-js';
import {createHash, createCipheriv, createDecipheriv, randomBytes, randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const fail = code => Object.assign(Error(code), {code});
const hash = value => createHash('sha256').update(value).digest('hex');
const validId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
export const accountCookie = 'pc_account', pkceCookie = 'pc_signin';
export const accountLifetime = 30 * 86400000;

export function cookieValue(header, name) {
  if (typeof header !== 'string' || header.length > 16000) return null;
  const values = header.split(';').map(x => x.trim()).filter(x => x.startsWith(name + '='));
  return values.length === 1 ? values[0].slice(name.length + 1) : null;
}

// Provider credentials are never sent to browser JavaScript. Binding the AEAD
// context to the hub and purpose prevents cross-project/cookie substitution.
export class SealedValues {
  constructor(key, hub) { this.key = createHash('sha256').update('pc-auth-v1:' + key).digest(); this.hub = hub; }
  seal(value, purpose) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(this.hub + ':' + purpose));
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), bytes]).toString('base64url');
  }
  open(value, purpose) {
    try {
      if (typeof value !== 'string' || value.length > 20000) return null;
      const bytes = Buffer.from(value, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(this.hub + ':' + purpose)); decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    } catch { return null; }
  }
}

export class WorkspaceAuth {
  constructor({url, key, ownerToken, hubUrl, fetchImpl = fetch, clientFactory = createClient, wait = delay}) {
    const target = new URL(url), hub = new URL(hubUrl);
    if (target.protocol !== 'https:' || target.origin !== url || target.username || target.password || hub.protocol !== 'https:' || hub.origin !== hubUrl || hub.username || hub.password || typeof key !== 'string' || !key || !ownerToken || ownerToken.length < 24) throw fail('WEB_AUTH_NOT_CONFIGURED');
    this.url = url; this.key = key; this.ownerToken = ownerToken; this.hub = hash(hubUrl); this.fetch = fetchImpl; this.clientFactory = clientFactory; this.wait = wait;
    this.sealed = new SealedValues(ownerToken, this.hub);
  }
  client(storage) {
    return this.clientFactory(this.url, this.key, {auth: {persistSession: !!storage, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', ...(storage ? {storage} : {})}, global: {fetch: (url, options) => this.fetch(url, {...options, signal: AbortSignal.timeout(12000), redirect: 'error'})}});
  }
  async rpc(action, body = {}) {
    try {
      const response = await this.fetch(this.url + '/rest/v1/rpc/pc_web_dispatch', {method: 'POST', redirect: 'error', headers: {apikey: this.key, 'content-type': 'application/json'}, body: JSON.stringify({p_transport: this.ownerToken, p_hub: this.hub, p_action: action, p_body: body}), signal: AbortSignal.timeout(10000)});
      const value = await response.json();
      if (!response.ok) throw fail(typeof value?.message === 'string' && /^WEB_[A-Z_]+$/.test(value.message) ? value.message : 'WEB_AUTH_DATABASE_UNAVAILABLE');
      return value;
    } catch (error) { if (typeof error?.code === 'string' && error.code.startsWith('WEB_')) throw error; throw fail('WEB_AUTH_DATABASE_UNAVAILABLE'); }
  }
  async start(email, origin) {
    const values = {}, storage = {getItem: key => values[key] ?? null, setItem: (key, value) => {values[key] = value;}, removeItem: key => {delete values[key];}};
    const {error} = await this.client(storage).auth.signInWithOtp({email, options: {shouldCreateUser: true, emailRedirectTo: origin + '/app/api/auth/callback'}});
    if (error) throw fail(error.status === 429 ? 'WEB_SIGNIN_RATE_LIMITED' : 'WEB_SIGNIN_EMAIL_UNAVAILABLE');
    return this.sealed.seal({values, origin, expiresAt: Date.now() + 3600000}, 'signin');
  }
  async callback(code, cookie, origin) {
    const flow = this.sealed.open(cookieValue(cookie, pkceCookie), 'signin');
    if (!flow || flow.origin !== origin || flow.expiresAt <= Date.now() || !flow.values) throw fail('WEB_SIGNIN_LINK_EXPIRED');
    const storage = {getItem: key => flow.values[key] ?? null, setItem: (key, value) => {flow.values[key] = value;}, removeItem: key => {delete flow.values[key];}};
    const {data, error} = await this.client(storage).auth.exchangeCodeForSession(code);
    if (error || !data.session) throw fail('WEB_SIGNIN_LINK_EXPIRED');
    return this.createSession(data.session);
  }
  async password(email, password) {
    const {data, error} = await this.client().auth.signInWithPassword({email, password});
    if (error || !data.session) throw fail('WEB_SIGNIN_FAILED');
    return this.createSession(data.session);
  }
  async verified(access) {
    const {data, error} = await this.client().auth.getUser(access);
    if (error) throw fail(error.status >= 500 || !error.status ? 'WEB_AUTH_PROVIDER_UNAVAILABLE' : 'WEB_SESSION_REQUIRED');
    if (!validId(data.user?.id) || !data.user.email_confirmed_at || data.user.is_anonymous) throw fail('WEB_SESSION_REQUIRED');
    // Only inspect claims after the provider has verified this exact token.
    let claims; try { claims = JSON.parse(Buffer.from(access.split('.')[1], 'base64url').toString()); } catch { throw fail('WEB_SESSION_REQUIRED'); }
    if (!validId(claims.session_id) || claims.sub !== data.user.id) throw fail('WEB_SESSION_REQUIRED');
    return {user: {id: data.user.id, email: data.user.email}, authSessionId: claims.session_id};
  }
  credentials(session) {
    if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string' || !Number.isSafeInteger(session.expires_at)) throw fail('WEB_SIGNIN_FAILED');
    return {access: session.access_token, refresh: session.refresh_token, expiresAt: session.expires_at * 1000};
  }
  async createSession(providerSession) {
    const credentials = this.credentials(providerSession), identity = await this.verified(credentials.access), token = randomBytes(32).toString('base64url'), expiresAt = Date.now() + accountLifetime;
    await this.rpc('session_create', {idHash: hash(token), userId: identity.user.id, authSessionId: identity.authSessionId, sealed: this.sealed.seal(credentials, 'tokens'), expiresAt});
    return {value: token, expiresAt, user: identity.user};
  }
  async resolve(header) {
    const token = cookieValue(header, accountCookie);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const idHash = hash(token);
    for (let attempt = 0; attempt < 16; attempt++) {
      const row = await this.rpc('session_get', {idHash});
      if (!row) throw fail('WEB_SESSION_REQUIRED');
      const credentials = this.sealed.open(row.sealed, 'tokens');
      if (!credentials || !Number.isSafeInteger(credentials.expiresAt)) throw fail('WEB_SESSION_REQUIRED');
      if (credentials.expiresAt > Date.now() + 60000) {
        const identity = await this.verified(credentials.access);
        if (identity.user.id !== row.userId || identity.authSessionId !== row.authSessionId) throw fail('WEB_SESSION_REQUIRED');
        return {idHash, user: identity.user, expiresAt: row.expiresAt};
      }
      const nonce = randomUUID(), locked = await this.rpc('session_lock', {idHash, generation: row.generation, nonce});
      if (!locked) { await this.wait(250); continue; }
      const {data, error} = await this.client().auth.refreshSession({refresh_token: credentials.refresh});
      if (error || !data.session) {
        if (error?.status >= 500 || !error?.status) throw fail('WEB_AUTH_PROVIDER_UNAVAILABLE');
        await this.rpc('session_delete', {idHash}); throw fail('WEB_SESSION_REQUIRED');
      }
      const updated = this.credentials(data.session), identity = await this.verified(updated.access);
      if (identity.user.id !== row.userId || identity.authSessionId !== row.authSessionId) throw fail('WEB_SESSION_REQUIRED');
      await this.rpc('session_update', {idHash, generation: row.generation, nonce, sealed: this.sealed.seal(updated, 'tokens')});
    }
    throw fail('WEB_AUTH_PROVIDER_UNAVAILABLE');
  }
  async logout(header) {
    const token = cookieValue(header, accountCookie);
    if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) await this.rpc('session_delete', {idHash: hash(token)});
  }
  workspace(session) { return this.rpc('workspace_get', {idHash: session.idHash}); }
  claim(session) { return this.rpc('workspace_claim', {idHash: session.idHash}); }
}
