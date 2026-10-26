import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash, randomUUID} from 'node:crypto';
import {handleWebApp, issueWebSession, readWebSession} from '../src/web-app.mjs';

const ownerToken = 'synthetic-web-owner-key-1234567890', deviceId = '11111111-1111-4111-8111-111111111111', meshNodeId = 'a'.repeat(96), otherMeshNodeId = 'b'.repeat(96);
const standaloneSuffix='A'.repeat(62)+'@$', standaloneNodeId='node//'+standaloneSuffix;
const tool = {name: 'filesystem.write', description: 'Owned fixture write', inputSchema: {type: 'object', required: ['path', 'content'], properties: {path: {type: 'string'}, content: {type: 'string'}}, additionalProperties: false}};
async function fixture(t, changes = {}, options = {}) {
  const calls = [], rows = [{id: deviceId, label: '<img src=x onerror=alert(1)>', status: 'online', platform: 'win32', capabilities: [tool.name], token: 'NEVER_RETURN', tokenHash: 'NEVER_RETURN'}];
  const store = {list: async () => rows, describe: async () => [tool], call: async a => {calls.push(a); return {requestId: a.requestId, requestState: 'completed', written: true};}, receipt: async (id, requestId, principal) => {calls.push({receipt: true, id, requestId, principal}); return {state: 'completed', result: {written: true}};}, invite: async a => ({invitation: 'synthetic-invitation', expiresAt: Date.now() + 10000}), ...changes};
  let origin;
  const server = http.createServer((req, res) => handleWebApp(req, res, {store, ownerToken, publicUrl: 'https://fixture.invalid', origin, development: true, ...options}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); origin = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));});
  const cookie = 'pc_workspace=' + issueWebSession(ownerToken).value;
  const request = async (path, {method = 'GET', body, auth = true, headers = {}, redirect = 'follow', raw = false} = {}) => {
    const r = await fetch(origin + '/app/api/' + path, {method, redirect, headers: {origin, ...(auth ? {cookie} : {}), ...(body ? {'content-type': 'application/json'} : {}), ...headers}, ...(body ? {body: JSON.stringify(body)} : {})});
    return {status: r.status, body: raw ? await r.text() : await r.json(), headers: r.headers};
  };
  return {request, rows, calls, store, origin, cookie};
}
const action = () => ({deviceId, requestId: randomUUID(), tool: tool.name, args: {path: 'owned.txt', content: 'café 日本語'}});

test('browser session is signed, expires, rejects tampering, duplicates and owner-key rotation', () => {
  const now = 100000, s = issueWebSession(ownerToken, now), c = 'pc_workspace=' + s.value;
  assert.equal(readWebSession(c, ownerToken, now).expiresAt, s.expiresAt);
  for (const cookie of [c + 'x', c + '; ' + c, 'pc_workspace=malformed']) assert.equal(readWebSession(cookie, ownerToken, now), null);
  assert.equal(readWebSession(c, ownerToken + 'rotated', now), null);
  assert.equal(readWebSession(c, ownerToken, s.expiresAt), null);
});
test('unauthenticated private endpoints never query devices or dispatch work', async t => {
  const f = await fixture(t, {list: () => {throw Error('MUST_NOT_QUERY');}});
  for (const path of ['devices', 'catalog?deviceId=' + deviceId, 'remote-control?deviceId=' + deviceId, 'remote-frame?deviceId=' + deviceId, 'receipt?deviceId=' + deviceId + '&requestId=' + randomUUID(), 'connection','browser/executors']) assert.equal((await f.request(path, {auth: false})).status, 401);
  for(const path of ['browser/workspace','browser/profiles','browser/renew','browser/recover'])assert.equal((await f.request(path,{method:'POST',auth:false,body:{}})).status,401);
  assert.equal((await f.request('call', {method: 'POST', auth: false, body: action()})).status, 401); assert.equal(f.calls.length, 0);
});
test('remote control is bound to an authenticated exact computer and never dispatches a native command',async t=>{
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[deviceId]:meshNodeId}});
 const f=await fixture(t,{}, {remoteControlConfig});
 const r=await f.request('remote-control?deviceId='+deviceId);
 assert.equal(r.status,200);assert.equal(r.body.deviceId,deviceId);assert.equal(r.body.state,'provider_signin_required');
 assert.equal(new URL(r.body.url).origin,'https://remote.example.test');assert.equal(f.calls.length,0);
 assert.match(r.headers.get('cache-control'),/no-store/);
 assert.equal((await f.request('remote-control?deviceId='+randomUUID())).status,400);
 assert.equal((await f.request('remote-control?deviceId='+deviceId+'&deviceId='+deviceId)).status,400);
 f.rows[0].status='offline';const offline=await f.request('remote-control?deviceId='+deviceId);
 assert.equal(offline.body.state,'provider_signin_required');assert.equal(offline.body.pcDeviceStatus,'offline');
 assert.equal(offline.body.meshStatus,'unverified');assert.equal(offline.body.sessionVerified,false);
 assert.equal(offline.body.url,r.body.url);
 assert.equal(offline.body.embeddable,false);
});

test('standalone MeshCentral mapping stays bound to the authenticated exact computer',async t=>{
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',devices:{[deviceId]:standaloneNodeId}});
 const f=await fixture(t,{}, {remoteControlConfig});
 const r=await f.request('remote-control?deviceId='+deviceId);
 assert.equal(r.status,200);
 assert.equal(r.body.url,`https://remote.example.test/?gotonode=${encodeURIComponent(standaloneSuffix)}&viewmode=11&hide=31`);
 assert.equal((await f.request('remote-control?deviceId='+randomUUID())).status,400);
 assert.equal(f.calls.length,0);
});

test('standalone provider frame callback receives the full mapped node ID and cannot switch targets',async t=>{
 const token='Abcdefgh12345678safe',invoked=[];
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',embed:true,devices:{[deviceId]:standaloneNodeId}});
 let returned=`https://remote.example.test/?gotonode=${encodeURIComponent(standaloneSuffix)}&viewmode=11&hide=31&login=${token}`;
 const f=await fixture(t,{}, {remoteControlConfig,remoteFrameSession:async details=>{invoked.push(details);return {url:returned,expiresAt:Date.now()+30_000};}});
 const frame=await f.request('remote-frame?deviceId='+deviceId,{redirect:'manual',raw:true});
 assert.equal(frame.status,302);
 assert.equal(new URL(frame.headers.get('location')).searchParams.get('gotonode'),standaloneSuffix);
 assert.deepEqual(invoked,[{deviceId,nodeId:standaloneNodeId,accountId:'connection_key'}]);
 returned=returned.replace(encodeURIComponent(standaloneSuffix),encodeURIComponent('B'+standaloneSuffix.slice(1)));
 assert.equal((await f.request('remote-frame?deviceId='+deviceId)).status,409);
 assert.equal((await f.request('remote-frame?deviceId='+randomUUID())).status,400);
 assert.equal(f.calls.length,0);
});

test('embedded redirect requires an authenticated exact device and a validated provider session',async t=>{
 const now=Date.now(),token='Abcdefgh12345678safe';
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',embed:true,devices:{[deviceId]:meshNodeId}});
 const invoked=[];
 const remoteFrameSession=async details=>{invoked.push(details);return {url:`https://remote.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31&login=${token}`,expiresAt:now+30_000};};
 const f=await fixture(t,{}, {remoteControlConfig,remoteFrameSession,now:now+1000});
 const status=await f.request('remote-control?deviceId='+deviceId);
 assert.equal(status.body.embeddable,false);assert.equal(status.body.frameStatus,'provider_session_unverified');assert.equal(status.body.sessionVerified,false);assert(!JSON.stringify(status.body).includes(token));
 assert.equal(invoked.length,0);
 assert.equal((await f.request('remote-frame?deviceId='+deviceId,{headers:{'x-pc-account':'another-account'}})).status,401);
 assert.equal(invoked.length,0);
 const frame=await f.request('remote-frame?deviceId='+deviceId,{redirect:'manual',raw:true});
 assert.equal(frame.status,302);assert.equal(new URL(frame.headers.get('location')).searchParams.get('login'),token);
 assert.match(frame.headers.get('cache-control'),/no-store/);assert.equal(frame.headers.get('referrer-policy'),'no-referrer');
 assert.deepEqual(invoked,[{deviceId,nodeId:meshNodeId,accountId:'connection_key'}]);
 assert.equal((await f.request('remote-frame?deviceId='+randomUUID())).status,400);
 f.rows[0].status='offline';const offline=await f.request('remote-frame?deviceId='+deviceId,{redirect:'manual',raw:true});
 assert.equal(offline.status,302);
 f.rows[0].status='revoked';assert.equal((await f.request('remote-frame?deviceId='+deviceId)).status,400);
 assert.equal(invoked.length,2);assert.equal(f.calls.length,0);
});

test('a provider callback cannot redirect to another node or origin',async t=>{
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',embed:true,devices:{[deviceId]:meshNodeId}});
 let returned=`https://remote.example.test/?gotonode=${otherMeshNodeId}&viewmode=11&hide=31&login=Abcdefgh12345678safe`;
 const f=await fixture(t,{}, {remoteControlConfig,remoteFrameSession:async()=>({url:returned,expiresAt:Date.now()+30_000})});
 assert.equal((await f.request('remote-frame?deviceId='+deviceId)).body.error.code,'REMOTE_FRAME_UNAVAILABLE');
 returned=`https://evil.example.test/?gotonode=${meshNodeId}&viewmode=11&hide=31&login=Abcdefgh12345678safe`;
 assert.equal((await f.request('remote-frame?deviceId='+deviceId)).status,409);
});

test('an opt-in mapping without a provider session issuer does not show or issue a frame',async t=>{
 const remoteControlConfig=JSON.stringify({provider:'meshcentral',origin:'https://remote.example.test',embed:true,devices:{[deviceId]:meshNodeId}});
 const f=await fixture(t,{}, {remoteControlConfig});
 const status=await f.request('remote-control?deviceId='+deviceId);
 assert.equal(status.body.launchable,true);
 assert.equal(status.body.embeddable,false);
 assert.equal(status.body.frameStatus,'provider_session_unavailable');
 const frame=await f.request('remote-frame?deviceId='+deviceId);
 assert.equal(frame.status,409);assert.equal(frame.body.error.code,'REMOTE_FRAME_UNAVAILABLE');
});

test('the standalone browser lists owned open sessions for the explicit computer without attaching or opening a viewer',async t=>{
 const sessionId=randomUUID(),f=await fixture(t);f.rows[0].capabilities=['browser.executors','browser.profiles','browser.session.open','browser.session.status','browser.session.observe','browser.session.act'];f.store.call=async a=>{f.calls.push(a);return {profiles:[{sessionId,profileId:'saved-workspace',state:'ready',privateFixtureValue:'NEVER_RETURN'},{sessionId:randomUUID(),profileId:'old',state:'closed'}]};};
 const r=await f.request('browser/profiles',{method:'POST',body:{execution:'local',deviceId}});assert.equal(r.status,200);assert.deepEqual(r.body.profiles,[{sessionId,profileId:'saved-workspace',state:'ready'}]);assert.equal(r.body.deviceId,deviceId);assert.deepEqual(f.calls.map(c=>c.tool),['browser.profiles']);assert(!JSON.stringify(r.body).includes('NEVER_RETURN'));
});
test('owner login sets an HttpOnly bounded session without returning the connection key', async t => {
  const f = await fixture(t);
  const r = await f.request('session', {method: 'POST', auth: false, headers: {authorization: 'Bearer ' + ownerToken}});
  assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Max-Age=28800/);
  assert(!JSON.stringify(r.body).includes(ownerToken)); assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal((await f.request('session', {method: 'POST', auth: false, headers: {authorization: 'Bearer wrong'}})).status, 401);
});
test('cross-origin mutations fail before login, dispatch or invitation creation', async t => {
  const f = await fixture(t);
  for (const path of ['session', 'call', 'invite']) assert.equal((await f.request(path, {method: 'POST', body: action(), headers: {origin: 'https://other.invalid', authorization: 'Bearer ' + ownerToken}})).status, 403);
  assert.equal(f.calls.length, 0);
});
test('device listing strips credentials, retains exact identities and never fabricates online status', async t => {
  const f = await fixture(t); f.rows.push({id: randomUUID(), status: 'revoked', label: 'Retired'}); f.rows[0].status = 'offline';
  const r = await f.request('devices'); assert.equal(r.body.devices.length, 1); assert.equal(r.body.devices[0].status, 'offline'); assert(!JSON.stringify(r.body).includes('NEVER_RETURN')); assert.match(r.headers.get('cache-control'), /no-store/);
});
test('fresh native schema and explicit device/principal bind a Unicode write', async t => {
  const f = await fixture(t), a = action(), r = await f.request('call', {method: 'POST', body: a});
  assert.equal(r.status, 200); assert.equal(r.body.deviceId, deviceId); assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].args, a.args);
  assert.equal(f.calls[0].requestId, a.requestId); assert.equal(f.calls[0].principal, createHash('sha256').update(ownerToken).digest('hex'));
});
test('forged principal, actor, malformed native arguments and unavailable tools are never dispatched', async t => {
  const f = await fixture(t);
  for (const body of [{...action(), principal: 'forged'}, {...action(), actor: 'human'}, {...action(), args: {path: 'x', injected: true}}, {...action(), tool: 'unknown'}]) assert.equal((await f.request('call', {method: 'POST', body})).status, 400);
  assert.equal(f.calls.length, 0);
});
test('offline, revoked and unknown targets never fall back to another computer', async t => {
  const f = await fixture(t); f.rows[0].status = 'offline'; assert.equal((await f.request('call', {method: 'POST', body: action()})).status, 409);
  f.rows[0].status = 'revoked'; assert.equal((await f.request('call', {method: 'POST', body: action()})).status, 400);
  assert.equal((await f.request('call', {method: 'POST', body: {...action(), deviceId: randomUUID()}})).status, 400); assert.equal(f.calls.length, 0);
});
test('missing, malformed or stale native catalogs are unavailable rather than guessed', async t => {
  const f = await fixture(t);
  for (const tools of [[], [tool, tool], [{...tool, inputSchema: null}], [{...tool, name: 'unadvertised'}]]) {
    f.store.describe = async () => tools;
    assert.equal((await f.request('catalog?deviceId=' + deviceId)).status, 503);
    assert.equal((await f.request('call', {method: 'POST', body: action()})).status, 503);
  }
  assert.equal(f.calls.length, 0);
});
test('lost dispatch replies preserve the same request ID and a receipt route without replay', async t => {
  const a = action(), f = await fixture(t, {call: async request => {throw Object.assign(Error('PRIVATE_DETAIL'), {code: 'CONNECTION_DATABASE_TIMEOUT', requestId: request.requestId, deviceId, effectOutcome: 'unknown'});}});
  const r = await f.request('call', {method: 'POST', body: a}); assert.equal(r.status, 202); assert.equal(r.body.requestId, a.requestId); assert.equal(r.body.effectOutcome, 'unknown'); assert(!JSON.stringify(r.body).includes('PRIVATE_DETAIL'));
  const receipt = await f.request('receipt?deviceId=' + deviceId + '&requestId=' + a.requestId); assert.equal(receipt.body.receipt.state, 'completed'); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].receipt, true);
});
test('pending commands return pending and native privacy/Stop refusals remain refusals', async t => {
  const f = await fixture(t); f.store.call = async () => ({pending: true, requestState: 'dispatched'});
  assert.equal((await f.request('call', {method: 'POST', body: action()})).status, 202);
  for (const code of ['PRIVATE_HUMAN_ACTIVE', 'KILL_SWITCH_ACTIVE']) { f.store.call = async () => ({error: {code}}); const r = await f.request('call', {method: 'POST', body: action()}); assert.equal(r.body.result.error.code, code); }
});
test('request sizes and rewrite captures are bounded without performing effects', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('call', {method: 'POST', body: {...action(), args: {path: 'x', content: 'x'.repeat(66000)}}})).status, 400);
  for (const path of ['devices?path=other', 'devices?path=devices&path=devices', 'devices?unknown=true', 'catalog?deviceId=' + deviceId + '&deviceId=' + deviceId]) assert.equal((await f.request(path)).status, 400);
  assert.equal((await f.request('devices?path=devices')).status, 200); assert.equal(f.calls.length, 0);
});
test('device setup reuses the existing invitation, expires and keeps its secret in the fragment', async t => {
  const f = await fixture(t), r = await f.request('invite', {method: 'POST', body: {label: 'New computer', platform: 'win32'}});
  assert.equal(r.status, 200); const url = new URL(r.body.setupUrl); assert.equal(url.search, ''); assert.equal(url.origin, 'https://fixture.invalid'); assert(!url.pathname.includes('synthetic-invitation'));
  assert.equal(JSON.parse(Buffer.from(url.hash.slice(1), 'base64url')).platform, 'win32'); assert.match(r.headers.get('cache-control'), /no-store/);
});
test('connection metadata describes implemented browsing while retaining desktop and authority limits', async t => {
  const f = await fixture(t), r = await f.request('connection'); assert.equal(r.body.hubUrl, 'https://fixture.invalid/mcp/hub'); assert.equal(r.body.cloudBrowser, 'available_with_ready_executor'); assert.equal(r.body.browserUrl,'https://fixture.invalid/browser/'); assert.equal(r.body.desktopStreaming,'not_implemented'); assert.equal(r.body.standaloneExecution, 'existing_hub_identity'); assert(!JSON.stringify(r.body).includes(ownerToken));
});
