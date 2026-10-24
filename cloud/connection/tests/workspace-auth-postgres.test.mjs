import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID, createHash} from 'node:crypto';
import {execFileSync, execFile} from 'node:child_process';
import {promisify} from 'node:util';
const execute = promisify(execFile), bin = process.env.PC_TEST_PG_BIN ?? '/opt/homebrew/opt/postgresql@17/bin';
const available = await fs.access(path.join(bin, 'initdb')).then(() => true, () => false);
const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
const digest = value => createHash('sha256').update(value).digest('hex');

test('actual PostgreSQL account binding, session revocation and cross-instance refresh', {skip: !available, timeout: 60000}, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-auth-pg-')), cluster = path.join(root, 'db'), socket = path.join(root, 's'); await fs.mkdir(socket, {mode: 0o700});
  const env = {...process.env}; for (const key of Object.keys(env)) if (key.startsWith('PG')) delete env[key];
  const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', socket, '-p', '54439', '-d', 'postgres'];
  const sql = value => execFileSync(path.join(bin, 'psql'), [...args, '-c', value], {env, encoding: 'utf8', stdio: 'pipe', timeout: 10000}).trim();
  t.after(async () => { if (await fs.access(path.join(cluster, 'postmaster.pid')).then(() => true, () => false)) execFileSync(path.join(bin, 'pg_ctl'), ['-D', cluster, '-m', 'fast', '-w', 'stop'], {env, stdio: 'pipe'}); await fs.rm(root, {recursive: true, force: true}); });
  execFileSync(path.join(bin, 'initdb'), ['-D', cluster, '-A', 'trust', '--no-locale'], {env, stdio: 'pipe'});
  execFileSync(path.join(bin, 'pg_ctl'), ['-D', cluster, '-l', path.join(root, 'postgres.log'), '-o', `-h '' -k ${socket} -p 54439`, '-w', 'start'], {env, stdio: 'pipe'});
  sql('create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean default false); create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);');
  sql(await fs.readFile(new URL('../auth/supabase/migrations/20261023205840_personal_commands_workspace_accounts.sql', import.meta.url), 'utf8'));
  const transport = 'synthetic-existing-owner-connection', hub = digest('synthetic-hub'), anotherHub = digest('another-hub'), a = randomUUID(), b = randomUUID(), providerA = randomUUID(), providerB = randomUUID(), keyA = digest('synthetic-a'), keyB = digest('synthetic-b');
  sql(`insert into pc_web.hubs values(${literal(hub)},${literal(digest(transport))}),(${literal(anotherHub)},${literal(digest(transport))}); insert into auth.users values(${literal(a)},now(),false),(${literal(b)},now(),false); insert into auth.sessions(id,user_id) values(${literal(providerA)},${literal(a)}),(${literal(providerB)},${literal(b)});`);
  const invoke = (action, body, options = {}) => `select coalesce(public.pc_web_dispatch(${literal(options.transport ?? transport)},${literal(options.hub ?? hub)},${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`;
  const create = (idHash, userId, authSessionId) => sql(invoke('session_create', {idHash, userId, authSessionId, sealed: 'synthetic-encrypted-provider-data'.repeat(2), expiresAt: Date.now() + 600000}));
  create(keyA, a, providerA); create(keyB, b, providerB);
  await t.test('private tables have RLS and no browser grants; missing transport cannot call the RPC', () => {
    assert.equal(sql("select bool_and(relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='pc_web' and relkind='r';"), 't');
    assert.throws(() => sql('set role anon; select * from pc_web.sessions;'), /permission denied/);
    assert.throws(() => sql(invoke('session_get', {idHash: keyA}, {transport: 'wrong'})), /WEB_AUTH_TRANSPORT_REQUIRED/);
  });
  await t.test('unrelated verified accounts see no workspace; concurrent claims never replace the winner', async () => {
    assert.equal(sql(invoke('workspace_get', {idHash: keyA})), 'null');
    const results = await Promise.allSettled([keyA, keyB].map(idHash => execute(path.join(bin, 'psql'), [...args, '-c', invoke('workspace_claim', {idHash})], {env, timeout: 10000})));
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1); assert.equal(results.filter(x => x.status === 'rejected' && /WEB_WORKSPACE_ALREADY_LINKED/.test(x.reason.stderr)).length, 1);
    const winner = sql('select owner_user_id from pc_web.workspaces;'), winningKey = winner === a ? keyA : keyB, losingKey = winner === a ? keyB : keyA;
    const first = sql(invoke('workspace_claim', {idHash: winningKey})); assert.equal(sql(invoke('workspace_claim', {idHash: winningKey})), first); assert.equal(sql(invoke('workspace_get', {idHash: losingKey})), 'null');
    assert.equal(sql(invoke('session_get', {idHash: winningKey}, {hub: anotherHub})), 'null');
  });
  await t.test('concurrent refresh has one lease; stale completion and logout cannot resurrect a session', async () => {
    const n1 = randomUUID(), n2 = randomUUID();
    const results = await Promise.all([n1, n2].map(nonce => execute(path.join(bin, 'psql'), [...args, '-c', invoke('session_lock', {idHash: keyA, generation: 0, nonce})], {env, timeout: 10000})));
    assert.deepEqual(results.map(x => x.stdout.trim()).sort(), ['false', 'true']);
    const nonce = results[0].stdout.trim() === 'true' ? n1 : n2;
    // Advance the stored lease clock by 30 seconds without sleeping. The
    // original holder can still be within its bounded lock-response (10s),
    // refresh (12s), identity verification (12s), and persistence (10s) calls.
    // A second instance must not rotate the same provider token in that span.
    sql(`update pc_web.sessions set refresh_until=refresh_until-interval '30 seconds' where id_hash=${literal(keyA)};`);
    assert.equal(sql(invoke('session_lock', {idHash: keyA, generation: 0, nonce: randomUUID()})), 'false');
    assert.throws(() => sql(invoke('session_update', {idHash: keyA, generation: 0, nonce: nonce === n1 ? n2 : n1, sealed: 'changed'.repeat(10)})), /WEB_SESSION_REQUIRED/);
    sql(invoke('session_delete', {idHash: keyA})); assert.throws(() => sql(invoke('session_update', {idHash: keyA, generation: 0, nonce, sealed: 'changed'.repeat(10)})), /WEB_SESSION_REQUIRED/); assert.equal(sql(invoke('session_get', {idHash: keyA})), 'null');
  });
  await t.test('provider revocation, anonymous users and expired app sessions lose access immediately', () => {
    sql(`delete from auth.sessions where id=${literal(providerB)};`); assert.equal(sql(invoke('session_get', {idHash: keyB})), 'null');
    assert.throws(() => create(digest('orphan'), b, providerB), /WEB_SESSION_REQUIRED/);
    sql(`insert into auth.sessions(id,user_id) values(${literal(providerB)},${literal(b)}); update auth.users set is_anonymous=true where id=${literal(b)};`); assert.throws(() => create(digest('anonymous'), b, providerB), /WEB_SESSION_REQUIRED/);
    sql(`update auth.users set is_anonymous=false where id=${literal(b)};`); create(keyB, b, providerB); sql(`update pc_web.sessions set expires_at=now()-interval '1 second' where id_hash=${literal(keyB)};`); assert.equal(sql(invoke('session_get', {idHash: keyB})), 'null');
  });
});
