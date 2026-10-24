import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID, createHash} from 'node:crypto';
import {WorkspaceAuth, SealedValues, cookieValue} from '../src/workspace-auth.mjs';
import {handleWebApp, issueWebSession} from '../src/web-app.mjs';
import fs from 'node:fs/promises';
const ownerToken = 'synthetic-account-owner-1234567890', hubUrl = 'https://hub.invalid', userId = randomUUID(), providerId = randomUUID(), deviceId = randomUUID();
const hash = value => createHash('sha256').update(value).digest('hex');
const token = (sub = userId, session_id = providerId) => 'header.' + Buffer.from(JSON.stringify({sub, session_id})).toString('base64url') + '.synthetic';

function authFixture() {
  const rows = new Map(), events = [], credentials = {access_token: token(), refresh_token: 'SYNTHETIC_PRIVATE_REFRESH', expires_at: Math.floor(Date.now() / 1000) + 3600};
  let rejectProvider = null, refreshes = 0, hold;
  const clientFactory = () => ({auth: {
    getUser: async access => rejectProvider ? {error: rejectProvider} : {data: {user: {id: userId, email: 'owner@example.test', email_confirmed_at: '2026-01-01T00:00:00Z'}}, error: null},
    signInWithPassword: async () => ({data: {session: credentials}, error: null}),
    refreshSession: async () => {refreshes++; if (hold) await hold; return {data: {session: credentials}, error: null};}
  }});
  const auth = new WorkspaceAuth({url: 'https://project.supabase.co', key: 'sb_publishable_synthetic', ownerToken, hubUrl, clientFactory, wait: () => new Promise(resolve => setTimeout(resolve, 2))});
  auth.rpc = async (action, b = {}) => {
    events.push(action); let row = rows.get(b.idHash);
    if (action === 'session_create') { rows.set(b.idHash, {...b, generation: 0}); return true; }
    if (action === 'session_delete') { rows.delete(b.idHash); return true; }
    if (action === 'session_get') return row ?? null;
    if (action === 'session_lock') { if (!row || row.nonce || row.generation !== b.generation) return false; row.nonce = b.nonce; return true; }
    if (action === 'session_update') { if (!row || row.nonce !== b.nonce || row.generation !== b.generation) throw Object.assign(Error(), {code: 'WEB_SESSION_REQUIRED'}); row.sealed = b.sealed; row.generation++; delete row.nonce; return true; }
    if (action === 'workspace_get') return row?.workspace ?? null;
    if (action === 'workspace_claim') return row.workspace = {id: randomUUID(), ownerUserId: row.userId, hubRef: auth.hub};
  };
  return {auth, rows, events, credentials, get refreshes() { return refreshes; }, rejectProvider: value => {rejectProvider = value;}, hold: value => {hold = value;}};
}

test('sealed provider values reject tampering, changed owner, other hub and wrong purpose', () => {
  const a = new SealedValues(ownerToken, hubUrl), value = a.seal({refresh: 'SYNTHETIC_PRIVATE_REFRESH'}, 'tokens');
  assert(!value.includes('SYNTHETIC_PRIVATE_REFRESH')); assert.equal(a.open(value, 'tokens').refresh, 'SYNTHETIC_PRIVATE_REFRESH');
  assert.equal(a.open(value.slice(0, -8) + 'tampered', 'tokens'), null); assert.equal(a.open(value, 'signin'), null);
  assert.equal(new SealedValues(ownerToken + 'rotated', hubUrl).open(value, 'tokens'), null); assert.equal(new SealedValues(ownerToken, 'https://other.invalid').open(value, 'tokens'), null);
  assert.equal(cookieValue('pc_account=a; pc_account=b', 'pc_account'), null);
});
test('account session stores only sealed credentials and verifies current provider identity', async () => {
  const f = authFixture(), s = await f.auth.password('owner@example.test', 'SYNTHETIC_PASSWORD');
  assert.equal(s.value.length, 43); assert(!JSON.stringify([...f.rows.values()]).includes('SYNTHETIC_PRIVATE_REFRESH'));
  const account = await f.auth.resolve('pc_account=' + s.value); assert.equal(account.user.id, userId); assert.equal(account.idHash, hash(s.value));
  f.rejectProvider({status: 401}); await assert.rejects(f.auth.resolve('pc_account=' + s.value), {code: 'WEB_SESSION_REQUIRED'});
  f.rejectProvider({status: 503}); await assert.rejects(f.auth.resolve('pc_account=' + s.value), {code: 'WEB_AUTH_PROVIDER_UNAVAILABLE'});
});
test('one cross-instance refresh lease and deletion prevent logout resurrection', async () => {
  const f = authFixture(), s = await f.auth.password('owner@example.test', 'SYNTHETIC_PASSWORD'), row = f.rows.get(hash(s.value));
  row.sealed = f.auth.sealed.seal({access: token(), refresh: 'SYNTHETIC_PRIVATE_REFRESH', expiresAt: 1}, 'tokens');
  let release; f.hold(new Promise(resolve => {release = resolve;}));
  const resolving = f.auth.resolve('pc_account=' + s.value);
  while (!f.refreshes) await new Promise(resolve => setTimeout(resolve, 1));
  await f.auth.logout('pc_account=' + s.value); release();
  await assert.rejects(resolving, {code: 'WEB_SESSION_REQUIRED'}); assert.equal(f.rows.size, 0); assert.equal(f.refreshes, 1);
});
test('provider verified subject and session ID must match the saved account', async () => {
  const f = authFixture(), s = await f.auth.password('owner@example.test', 'SYNTHETIC_PASSWORD'), row = f.rows.get(hash(s.value)); row.userId = randomUUID();
  await assert.rejects(f.auth.resolve('pc_account=' + s.value), {code: 'WEB_SESSION_REQUIRED'});
  row.userId = userId; row.authSessionId = randomUUID(); await assert.rejects(f.auth.resolve('pc_account=' + s.value), {code: 'WEB_SESSION_REQUIRED'});
});
test('the actual Supabase SDK creates browser-bound PKCE without browser token storage', async () => {
  let request;
  const auth = new WorkspaceAuth({url: 'https://project.supabase.co', key: 'sb_publishable_synthetic', ownerToken, hubUrl, fetchImpl: async (url, options) => {request = {url: String(url), body: JSON.parse(options.body)}; return Response.json({});}});
  const flow = await auth.start('owner@example.test', 'https://workspace.invalid');
  assert.equal(request.body.code_challenge_method, 's256'); assert.equal(request.body.code_challenge.length, 43); assert.equal(request.body.create_user, true);
  assert.equal(new URL(request.url).searchParams.get('redirect_to'), 'https://workspace.invalid/app/api/auth/callback');
  assert(!flow.includes('owner@example.test')); assert.equal(auth.sealed.open(flow, 'signin').origin, 'https://workspace.invalid');
  await assert.rejects(auth.callback('synthetic-code', 'pc_signin=' + flow, 'https://other.invalid'), {code: 'WEB_SIGNIN_LINK_EXPIRED'});
});

async function webFixture(t) {
  const f = authFixture(), calls = [], rows = [{id: deviceId, status: 'online', label: 'Owned Windows', platform: 'win32', capabilities: ['system.info']}];
  const tool = {name: 'system.info', description: 'System info', inputSchema: {type: 'object', properties: {}, additionalProperties: false}};
  const store = {list: async () => {calls.push('list'); return rows;}, describe: async () => [tool], call: async a => {calls.push(a); return {ok: true};}, receipt: async () => {calls.push('receipt'); return {state: 'completed'};}, invite: async () => {calls.push('invite'); return {invitation: 'synthetic'};}};
  let origin; const server = http.createServer((req, res) => handleWebApp(req, res, {store, auth: f.auth, ownerToken, publicUrl: hubUrl, origin, development: true}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = 'http://127.0.0.1:' + server.address().port;
  t.after(() => {server.closeAllConnections(); return new Promise(resolve => server.close(resolve));});
  const s = await f.auth.password('owner@example.test', 'SYNTHETIC_PASSWORD'), cookie = 'pc_account=' + s.value;
  const request = async (p, {method = 'GET', body, headers = {}, redirect = 'follow'} = {}) => {const r = await fetch(origin + '/app/api/' + p, {method, redirect, headers: {origin, cookie, ...(body ? {'content-type': 'application/json'} : {}), ...headers}, ...(body ? {body: JSON.stringify(body)} : {})}); return {status: r.status, headers: r.headers, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null};};
  return {...f, request, calls, cookie, origin};
}
test('an unrelated account cannot list, describe, call, read receipts or pair an existing hub', async t => {
  const f = await webFixture(t); assert.equal((await f.request('session')).body.workspace, null); assert.deepEqual((await f.request('devices')).body.devices, []);
  for (const p of ['catalog?deviceId=' + deviceId, 'receipt?deviceId=' + deviceId + '&requestId=' + randomUUID(), 'connection']) assert.equal((await f.request(p)).status, 403);
  assert.equal((await f.request('call', {method: 'POST', body: {deviceId, requestId: randomUUID(), tool: 'system.info', args: {}}})).status, 403);
  assert.equal((await f.request('invite', {method: 'POST', body: {label: 'forged', platform: 'win32'}})).status, 403); assert.equal(f.calls.length, 0);
});
test('existing-owner proof links the exact account; wrong-account headers fail before hub access', async t => {
  const f = await webFixture(t);
  assert.equal((await f.request('session', {method: 'POST', headers: {authorization: 'Bearer wrong'}})).status, 401);
  const linked = await f.request('session', {method: 'POST', headers: {authorization: 'Bearer ' + ownerToken}}); assert.equal(linked.body.workspace.ownerUserId, userId);
  assert.equal((await f.request('devices', {headers: {'x-pc-account': randomUUID()}})).status, 401); assert.equal(f.calls.length, 0);
  assert.equal((await f.request('devices', {headers: {'x-pc-account': userId}})).body.devices[0].id, deviceId);
  const result = await f.request('call', {method: 'POST', headers: {'x-pc-account': userId}, body: {deviceId, requestId: randomUUID(), tool: 'system.info', args: {}}}); assert.equal(result.status, 200); assert.equal(f.calls.at(-1).principal, hash(ownerToken));
});
test('unlinked and changed accounts cannot discover or open local or cloud browsers', async t => {
  const f = await webFixture(t);
  const routes = [['browser/executors','GET'],['browser/workspace','POST'],['browser/renew','POST'],['browser/recover','POST']];
  for (const [path,method] of routes) {
    const r=await f.request(path,{method,...(method==='POST'?{body:{}}:{})});
    assert.equal(r.status,403,path); assert.equal(r.body.error.code,'WEB_WORKSPACE_REQUIRED');
  }
  assert.equal(f.calls.length,0);
  await f.request('session',{method:'POST',headers:{authorization:'Bearer '+ownerToken}});
  for (const [path,method] of routes) assert.equal((await f.request(path,{method,headers:{'x-pc-account':randomUUID()},...(method==='POST'?{body:{}}:{})})).status,401,path);
  assert.equal(f.calls.length,0);
  const allowed=await f.request('browser/executors',{headers:{'x-pc-account':userId}});
  assert.equal(allowed.status,200); assert.deepEqual(allowed.body.executors,[]); assert.deepEqual(f.calls,['list']);
});
test('connection metadata exposes the implemented browser route without promising full desktop streaming', async t => {
  const f=await webFixture(t); await f.request('session',{method:'POST',headers:{authorization:'Bearer '+ownerToken}});
  const r=await f.request('connection'); assert.equal(r.status,200);
  assert.equal(r.body.browserUrl,hubUrl+'/browser/');
  assert.equal(r.body.cloudBrowser,'available_with_ready_executor');
  assert.equal(r.body.desktopStreaming,'not_implemented');
  assert.equal(r.body.hubUrl,hubUrl+'/mcp/hub');
});
test('a verified email callback returns through the current online app entry without exposing provider tokens',async t=>{
 const f=await webFixture(t);f.auth.callback=async()=>({value:'a'.repeat(43),expiresAt:Date.now()+3600000,user:{id:userId,email:'owner@example.test'}});
 const callback=await f.request('auth/callback?code=synthetic-confirmed-code',{redirect:'manual'});assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),'/app/?app=1#devices');assert.match(callback.headers.get('cache-control'),/no-store/);assert.equal(callback.headers.getSetCookie().length,3);assert(!callback.headers.get('location').includes('synthetic-confirmed-code'));
});
test('invalid account cookie never falls back to a previous owner recovery session; logout is durable', async t => {
  const f = await webFixture(t), legacy = 'pc_workspace=' + issueWebSession(ownerToken).value;
  assert.equal((await f.request('devices', {headers: {cookie: 'pc_account=invalid; ' + legacy}})).status, 401); assert.equal(f.calls.length, 0);
  const r = await f.request('session', {method: 'DELETE'}); assert.equal(r.status, 200); assert.equal(r.headers.getSetCookie().length, 3); assert.equal(f.rows.size, 0); assert.equal((await f.request('session')).status, 401);
});

test('explicit owner-key recovery works during an Auth outage without silently granting access', async t => {
  const f = await webFixture(t);
  for (const code of ['WEB_SESSION_REQUIRED','WEB_AUTH_PROVIDER_UNAVAILABLE','WEB_AUTH_DATABASE_UNAVAILABLE']) {
    f.auth.resolve = async () => {throw Object.assign(Error(code), {code});};
    const denied = await f.request('devices'); assert([401,503].includes(denied.status));
    assert.equal((await f.request('session', {method:'POST',headers:{authorization:'Bearer wrong'}})).status,401);
    const recovered = await f.request('session', {method:'POST',headers:{authorization:'Bearer '+ownerToken}});
    assert.equal(recovered.status,200); assert.equal(recovered.body.access,'connection_key');
    const cookies = recovered.headers.getSetCookie(); assert(cookies.some(c=>c.startsWith('pc_account=;')&&c.includes('Max-Age=0')));
    const legacy = cookies.find(c=>c.startsWith('pc_workspace=')).split(';')[0];
    assert.equal((await f.request('devices',{headers:{cookie:legacy,'x-pc-account':'connection_key'}})).body.devices[0].id,deviceId);
  }
});
test('sign-in input, origin, callback state and expiry errors never expose provider diagnostics', async t => {
  const f = await webFixture(t);
  assert.equal((await f.request('auth/password', {method: 'POST', body: {email: 'bad', password: 'x'}})).status, 400);
  assert.equal((await f.request('auth/password', {method: 'POST', body: {email: 'owner@example.test', password: 'x'}, headers: {origin: 'https://other.invalid'}})).status, 403);
  const callback = await f.request('auth/callback?code=synthetic-code', {redirect: 'manual'}); assert.equal(callback.status, 303); assert.equal(callback.headers.get('location'), '/app/?app=1#signin-expired'); assert.match(callback.headers.get('cache-control'), /no-store/);
});

test('a custom website origin changes sign-in only; the existing native hub remains stable', async t => {
  const calls=[],webOrigin='https://personalcommands.example';let targetOrigin=webOrigin;
  const auth={start:async(email,origin)=>{calls.push({email,origin});return 'synthetic-pkce';}};
  const server=http.createServer((req,res)=>handleWebApp(req,res,{ownerToken,publicUrl:hubUrl,webOrigin,origin:targetOrigin,auth}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const base='http://127.0.0.1:'+server.address().port;
  const config=await fetch(base+'/app/api/auth/config');assert.equal((await config.json()).signInUrl,webOrigin+'/app/?app=1');
  const body=JSON.stringify({email:'owner@example.test'}),headers={origin:webOrigin,'content-type':'application/json'};
  assert.equal((await fetch(base+'/app/api/auth/start',{method:'POST',headers,body})).status,200);assert.deepEqual(calls,[{email:'owner@example.test',origin:webOrigin}]);
  targetOrigin=hubUrl;const denied=await fetch(base+'/app/api/auth/start',{method:'POST',headers:{...headers,origin:hubUrl},body});assert.equal(denied.status,400);assert.equal(calls.length,1);
  const metadata=await fetch(base+'/app/api/connection',{headers:{cookie:'pc_workspace='+issueWebSession(ownerToken).value}});assert.equal((await metadata.json()).hubUrl,hubUrl+'/mcp/hub');
});

test('the branded email uses the provider confirmation URL for both button and fallback', async()=>{
  const html=await fs.readFile(new URL('../auth/email/sign-in.html',import.meta.url),'utf8');
  const links=[...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);assert.equal(links.length,2);assert(links.every(v=>v==='{{ .ConfirmationURL }}'));
  assert.match(html,/<html lang="en">/);assert.match(html,/<title>Sign in to Personal Commands<\/title>/);assert(!/crecy|\/admin|token_hash|<script/i.test(html));
});
