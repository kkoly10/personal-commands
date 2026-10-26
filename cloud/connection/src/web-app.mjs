import {createHash, createHmac, randomUUID, timingSafeEqual} from 'node:crypto';
import * as z from 'zod/v4';
import {connectionFailure} from './errors.mjs';
import {createBrowserService} from './browser-service.mjs';
import {workspaceSchema,recoverySchema,browserExecutorSchema} from './browser-mcp.mjs';
import {cookieValue, accountCookie, pkceCookie, accountLifetime} from './workspace-auth.mjs';
import {parseRemoteControlConfig, remoteControlStatus, verifiedRemoteFrameUrl} from './remote-control.mjs';

const cookieName = 'pc_workspace';
const sessionMs = 8 * 60 * 60 * 1000;
const uuid = z.string().uuid();
const command = z.strictObject({deviceId: uuid, requestId: uuid, tool: z.string().min(1).max(100), args: z.record(z.string(), z.unknown())});
const invitation = z.strictObject({label: z.string().trim().min(1).max(80), platform: z.enum(['win32', 'darwin'])});
const fail = code => Object.assign(Error(code), {code});
const digest = text => createHash('sha256').update(text).digest();
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(digest(a), digest(b));
const sign = (body, ownerToken) => createHmac('sha256', ownerToken).update('pc-web-session-v1:' + body).digest('base64url');

export function issueWebSession(ownerToken, now = Date.now()) {
  const expiresAt = now + sessionMs;
  const body = Buffer.from(JSON.stringify({v: 1, exp: expiresAt, id: randomUUID()})).toString('base64url');
  return {value: body + '.' + sign(body, ownerToken), expiresAt};
}

export function readWebSession(cookie, ownerToken, now = Date.now()) {
  if (typeof cookie !== 'string' || cookie.length > 8192) return null;
  const matches = cookie.split(';').map(s => s.trim()).filter(s => s.startsWith(cookieName + '='));
  if (matches.length !== 1) return null;
  const value = matches[0].slice(cookieName.length + 1), parts = value.split('.');
  if (parts.length !== 2 || !equal(parts[1], sign(parts[0], ownerToken))) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    if (claims.v !== 1 || !uuid.safeParse(claims.id).success || !Number.isSafeInteger(claims.exp) || claims.exp <= now || claims.exp > now + sessionMs) return null;
    return {expiresAt: claims.exp};
  } catch { return null; }
}

async function readJson(req, maximum = 80000) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw fail('JSON_REQUIRED');
  let bytes;
  if (req.body && typeof req.body === 'object') bytes = Buffer.from(JSON.stringify(req.body));
  else {
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > maximum) throw fail('DEVICE_INPUT_TOO_LARGE'); chunks.push(chunk); }
    bytes = Buffer.concat(chunks);
  }
  if (bytes.length > maximum) throw fail('DEVICE_INPUT_TOO_LARGE');
  try { return JSON.parse(bytes.toString()); } catch { throw fail('WEB_INPUT_INVALID'); }
}

function parse(schema, value) { const result = schema.safeParse(value); if (!result.success) throw fail('WEB_INPUT_INVALID'); return result.data; }
function publicDevice(d) {
  return {id: d.id, label: d.label, platform: d.platform, status: d.status, hostname: d.hostname, lastSeen: d.lastSeen, capabilities: d.capabilities ?? []};
}
async function deviceFor(store, id, online = false) {
  const devices = await store.list();
  if (!Array.isArray(devices)) throw fail('CONNECTION_DATABASE_UNAVAILABLE');
  const device = devices.find(d => d.id === id && d.status !== 'revoked');
  if (!device) throw fail('DEVICE_UNKNOWN');
  if (online && device.status !== 'online') throw fail('DEVICE_OFFLINE');
  return device;
}
async function catalogFor(store, device) {
  const tools = await store.describe(device.id);
  if (!Array.isArray(tools) || tools.length > 200 || Buffer.byteLength(JSON.stringify(tools)) > 600000 ||
      (!tools.length && device.capabilities?.length) || new Set(tools.map(t => t?.name)).size !== tools.length ||
      tools.some(t => !t || typeof t.name !== 'string' || !device.capabilities?.includes(t.name) || typeof t.description !== 'string' || !t.inputSchema || typeof t.inputSchema !== 'object')) throw fail('DEVICE_CATALOG_UNAVAILABLE');
  return tools;
}
function connectionUrl(publicUrl) {
  const url = new URL(publicUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw fail('CONNECTION_PUBLIC_URL_INVALID');
  return url.origin;
}

// Browser sessions reuse the existing owner authority. Commands retain the
// current hub principal and native privacy/Stop checks; no actor=human switch.
export async function handleWebApp(req, res, {store, ownerToken, publicUrl, webOrigin, origin, auth, remoteControlConfig, remoteFrameSession, development = false, now = Date.now()}) {
  const url = new URL(req.url, 'https://connection.invalid');
  if (!url.pathname.startsWith('/app/api/')) return false;
  const send = (status, value, headers = {}) => {
    let body = JSON.stringify(value);
    if (Buffer.byteLength(body) > 4 * 1024 * 1024) { status = 413; body = JSON.stringify({error: {code: 'CONNECTION_OUTPUT_TOO_LARGE'}}); }
    res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', ...headers});
    res.end(body); return true;
  };
  const cookie = (value, age) => `${cookieName}=${value}; Path=/app/api/; HttpOnly; SameSite=Strict; Max-Age=${age}${development ? '' : '; Secure'}`;
  const authCookie = (name, value, age) => `${name}=${value}; Path=/app/api/; HttpOnly; SameSite=Lax; Max-Age=${age}${development ? '' : '; Secure'}`;
  try {
    if (typeof ownerToken !== 'string' || ownerToken.length < 24) throw fail('CONNECTION_NOT_CONFIGURED');
    const targetOrigin = new URL(origin);
    if (development && !['127.0.0.1', 'localhost', '[::1]'].includes(targetOrigin.hostname)) throw fail('WEB_ORIGIN_INVALID');
    if (!development && targetOrigin.protocol !== 'https:') throw fail('WEB_ORIGIN_INVALID');
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) return send(405, {error: {code: 'METHOD_NOT_ALLOWED'}});
    if (req.method !== 'GET' && req.headers.origin !== targetOrigin.origin) return send(403, {error: {code: 'WEB_ORIGIN_MISMATCH'}});
    const suffix = url.pathname.slice('/app/api/'.length);
    const captures = url.searchParams.getAll('path');
    if (captures.length > 1 || captures.length === 1 && captures[0] !== suffix) throw fail('WEB_INPUT_INVALID');
    url.searchParams.delete('path');
    const query = allowed => {
      if ([...url.searchParams.keys()].some(k => !allowed.includes(k) || url.searchParams.getAll(k).length !== 1)) throw fail('WEB_INPUT_INVALID');
      return Object.fromEntries(url.searchParams);
    };
    if (suffix === 'auth/config' && req.method === 'GET') { query([]); return send(200, {provider: auth ? 'supabase' : null, emailLink: !!auth, existingConnection: true, ...(auth ? {signInUrl: (development ? targetOrigin.origin : connectionUrl(webOrigin ?? publicUrl)) + '/app/?app=1'} : {})}); }
    if (suffix === 'auth/start' && req.method === 'POST') {
      query([]); if (!auth) throw fail('WEB_AUTH_NOT_CONFIGURED');
      if (!development && targetOrigin.origin !== connectionUrl(webOrigin ?? publicUrl)) throw fail('WEB_SIGNIN_PRIMARY_ORIGIN_REQUIRED');
      const {email} = parse(z.strictObject({email: z.email().max(254)}), await readJson(req, 2000));
      const flow = await auth.start(email, targetOrigin.origin);
      return send(200, {sent: true}, {'set-cookie': authCookie(pkceCookie, flow, 3600)});
    }
    if (suffix === 'auth/callback' && req.method === 'GET') {
      const q = query(['code', 'error', 'error_code', 'error_description', 'flow_id']);
      try {
        if (!auth || q.error || typeof q.code !== 'string' || q.code.length < 8 || q.code.length > 2048) throw fail('WEB_SIGNIN_LINK_EXPIRED');
        const account = await auth.callback(q.code, req.headers.cookie, targetOrigin.origin);
        res.writeHead(303, {location: '/app/?app=1#devices', 'cache-control': 'no-store, private', 'referrer-policy': 'no-referrer', 'set-cookie': [authCookie(accountCookie, account.value, accountLifetime / 1000), authCookie(pkceCookie, '', 0), cookie('', 0)]}); res.end(); return true;
      } catch {
        res.writeHead(303, {location: '/app/?app=1#signin-expired', 'cache-control': 'no-store, private', 'referrer-policy': 'no-referrer', 'set-cookie': authCookie(pkceCookie, '', 0)}); res.end(); return true;
      }
    }
    if (suffix === 'auth/password' && req.method === 'POST') {
      query([]); if (!auth) throw fail('WEB_AUTH_NOT_CONFIGURED');
      const {email, password} = parse(z.strictObject({email: z.email().max(254), password: z.string().min(1).max(4096)}), await readJson(req, 6000));
      const account = await auth.password(email, password);
      if (readWebSession(req.headers.cookie, ownerToken, now)) await auth.claim(await auth.resolve(`${accountCookie}=${account.value}`));
      return send(200, {authenticated: true, expiresAt: account.expiresAt, user: account.user}, {'set-cookie': [authCookie(accountCookie, account.value, accountLifetime / 1000), cookie('', 0)]});
    }
    if (suffix === 'session' && req.method === 'POST') {
      query([]);
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (!equal(token, ownerToken)) return send(401, {error: {code: 'CONNECTION_OWNER_REQUIRED'}});
      if (auth && cookieValue(req.headers.cookie, accountCookie)) {
        let account;
        try { account = await auth.resolve(req.headers.cookie); }
        catch (error) { if (!['WEB_SESSION_REQUIRED','WEB_AUTH_DATABASE_UNAVAILABLE','WEB_AUTH_PROVIDER_UNAVAILABLE'].includes(error.code)) throw error; }
        if (account) {
          const workspace = await auth.claim(account);
          return send(200, {authenticated: true, expiresAt: account.expiresAt, user: account.user, workspace}, {'set-cookie': cookie('', 0)});
        }
      }
      const session = issueWebSession(ownerToken, now);
      return send(200, {authenticated: true, expiresAt: session.expiresAt, access: 'connection_key'}, {'set-cookie': [cookie(session.value, sessionMs / 1000), authCookie(accountCookie, '', 0), authCookie(pkceCookie, '', 0)]});
    }
    if (suffix === 'session' && req.method === 'DELETE') {
      query([]); if (auth) await auth.logout(req.headers.cookie);
      return send(200, {authenticated: false}, {'set-cookie': [cookie('', 0), authCookie(accountCookie, '', 0), authCookie(pkceCookie, '', 0)]});
    }
    const account = cookieValue(req.headers.cookie, accountCookie) !== null ? (auth ? await auth.resolve(req.headers.cookie) : null) : null;
    // An account cookie always takes precedence, including when invalid. Never
    // silently fall back to a former owner's recovery cookie after switching.
    const session = account ?? (cookieValue(req.headers.cookie, accountCookie) === null ? readWebSession(req.headers.cookie, ownerToken, now) : null);
    if (!session) return send(401, {error: {code: 'WEB_SESSION_REQUIRED'}});
    const workspace = account ? await auth.workspace(account) : undefined;
    if (suffix === 'session' && req.method === 'GET') { query([]); return send(200, {authenticated: true, expiresAt: session.expiresAt, ...(account ? {user: account.user, workspace} : {access: 'connection_key'})}); }
    if (req.headers['x-pc-account'] && req.headers['x-pc-account'] !== (account?.user.id ?? 'connection_key')) return send(401, {error: {code: 'WEB_ACCOUNT_CHANGED'}});
    if (account && !workspace) {
      if (suffix === 'devices' && req.method === 'GET') { query([]); return send(200, {devices: [], observedAt: new Date(now).toISOString(), workspace: null}); }
      return send(403, {error: {code: 'WEB_WORKSPACE_REQUIRED'}});
    }
    const browserService=()=>typeof store.browserService==='function'?store.browserService():createBrowserService(store,{ownerToken});
    if(suffix==='browser/executors'&&req.method==='GET'){query([]);return send(200,await browserService().executors());}
    if(suffix==='browser/profiles'&&req.method==='POST'){query([]);return send(200,await browserService().profiles(parse(browserExecutorSchema,await readJson(req,4096))));}
    if(suffix==='browser/workspace'&&req.method==='POST'){query([]);return send(200,await browserService().workspace(parse(workspaceSchema,await readJson(req,4096))));}
    if(suffix==='browser/renew'&&req.method==='POST'){query([]);const a=parse(z.strictObject({execution:z.enum(['local','cloud']),deviceId:uuid.optional(),sessionId:uuid}),await readJson(req,4096));return send(200,await browserService().viewer(a));}
    if(suffix==='browser/recover'&&req.method==='POST'){query([]);return send(200,await browserService().recover(parse(recoverySchema,await readJson(req,4096))));}
    if (suffix === 'devices' && req.method === 'GET') {
      query([]); const devices = await store.list(); if (!Array.isArray(devices)) throw fail('CONNECTION_DATABASE_UNAVAILABLE');
      return send(200, {devices: devices.filter(d => d.status !== 'revoked').map(publicDevice), observedAt: new Date(now).toISOString()});
    }
    if (suffix === 'catalog' && req.method === 'GET') {
      const {deviceId} = query(['deviceId']), device = await deviceFor(store, parse(uuid, deviceId));
      return send(200, {device: publicDevice(device), tools: await catalogFor(store, device), observedAt: new Date(now).toISOString()});
    }
    if (suffix === 'remote-control' && req.method === 'GET') {
      const {deviceId} = query(['deviceId']);
      const device = await deviceFor(store, parse(uuid, deviceId));
      return send(200, remoteControlStatus(device, parseRemoteControlConfig(remoteControlConfig), typeof remoteFrameSession === 'function'));
    }
    if (suffix === 'remote-frame' && req.method === 'GET') {
      const {deviceId} = query(['deviceId']);
      const device = await deviceFor(store, parse(uuid, deviceId));
      const config = parseRemoteControlConfig(remoteControlConfig);
      if (!config?.embed || !config.devices[device.id] || typeof remoteFrameSession !== 'function') throw fail('REMOTE_FRAME_UNAVAILABLE');
      const candidate = await remoteFrameSession({deviceId: device.id, nodeId: config.devices[device.id], accountId: account?.user.id ?? 'connection_key'});
      const target = verifiedRemoteFrameUrl(device, config, candidate, now);
      res.writeHead(302, {location: target, 'cache-control': 'no-store, private', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'});
      res.end(); return true;
    }
    const principal = createHash('sha256').update(ownerToken).digest('hex');
    if (suffix === 'call' && req.method === 'POST') {
      query([]); const a = parse(command, await readJson(req));
      if (Buffer.byteLength(JSON.stringify(a.args)) > 65536) throw fail('DEVICE_INPUT_TOO_LARGE');
      const device = await deviceFor(store, a.deviceId, true), tools = await catalogFor(store, device), tool = tools.find(t => t.name === a.tool);
      if (!tool || tool.availability?.supported === false) throw fail('DEVICE_TOOL_UNAVAILABLE');
      let validator; try { validator = z.fromJSONSchema(tool.inputSchema); } catch { throw fail('DEVICE_CATALOG_UNAVAILABLE'); }
      if (!validator.safeParse(a.args).success) throw fail('DEVICE_ARGUMENTS_INVALID');
      const result = await store.call({...a, principal});
      return send(result?.pending ? 202 : 200, {deviceId: a.deviceId, requestId: a.requestId, tool: a.tool, result});
    }
    if (suffix === 'receipt' && req.method === 'GET') {
      const q = query(['deviceId', 'requestId']), deviceId = parse(uuid, q.deviceId), requestId = parse(uuid, q.requestId);
      await deviceFor(store, deviceId);
      return send(200, {deviceId, requestId, receipt: await store.receipt(deviceId, requestId, principal)});
    }
    if (suffix === 'invite' && req.method === 'POST') {
      query([]); const a = parse(invitation, await readJson(req, 2000)), base = connectionUrl(publicUrl);
      const invited = await store.invite(a), bundle = {...invited, url: base, platform: a.platform, protocolVersion: 1};
      return send(200, {expiresAt: invited.expiresAt, setupUrl: base + '/setup.html#' + Buffer.from(JSON.stringify(bundle)).toString('base64url')});
    }
    if (suffix === 'connection' && req.method === 'GET') {
      query([]); const base = connectionUrl(publicUrl);
      return send(200, {hubUrl: base + '/mcp/hub', legacyMacUrl: base + '/mcp', nativeUrlPattern: base + '/mcp/device/{deviceId}', standaloneExecution: 'existing_hub_identity', browserUrl: connectionUrl(webOrigin ?? publicUrl) + '/browser/', cloudBrowser: 'available_with_ready_executor', desktopStreaming: 'not_implemented'});
    }
    return send(404, {error: {code: 'NOT_FOUND'}});
  } catch (error) {
    const value = connectionFailure(error);
    const status = value.effectOutcome === 'unknown' ? 202 : /DATABASE|PROVIDER_UNAVAILABLE|CATALOG_UNAVAILABLE/.test(value.error.code) ? 503 : value.error.code === 'WEB_SESSION_REQUIRED' ? 401 : /WORKSPACE_ALREADY_LINKED|WORKSPACE_REQUIRED/.test(value.error.code) ? 403 : value.error.code === 'WEB_SIGNIN_RATE_LIMITED' ? 429 : ['DEVICE_OFFLINE','REMOTE_FRAME_UNAVAILABLE'].includes(value.error.code) ? 409 : 400;
    return send(status, value);
  }
}
