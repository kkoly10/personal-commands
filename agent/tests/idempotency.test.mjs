import test from 'node:test';
import assert from 'node:assert/strict';
import { IdempotencyStore } from '../src/idempotency.mjs';
import { tempConfig } from './helpers.mjs';

test('same operation id and arguments replays stored safe result', async () => {
  const config = await tempConfig();
  const store = new IdempotencyStore(config);
  await store.init();
  const args = { path: '/x', content: 'one', operationId: 'operation-123' };
  const reservation = await store.reserve('filesystem.write', args);
  assert.equal(reservation.reserved, true);
  await store.complete('filesystem.write', args, { ok: 1 }, { storeResult: true });
  const replay = await store.reserve('filesystem.write', args);
  assert.deepEqual(replay.replay, { ok: 1 });
});

test('completed marker prevents replay without persisting potentially sensitive result', async () => {
  const config = await tempConfig();
  const store = new IdempotencyStore(config);
  await store.init();
  const args = { operationId: 'operation-marker', text: 'secret action' };
  await store.reserve('ui.type', args);
  await store.complete('ui.type', args, { output: 'sensitive' }, { storeResult: false });
  const replay = await store.reserve('ui.type', args);
  assert.equal(replay.replay.priorResultUnavailable, true);
  assert.ok(!JSON.stringify([...store.entries.values()]).includes('sensitive'));
});

test('operation id cannot be reused for different arguments', async () => {
  const config = await tempConfig();
  const store = new IdempotencyStore(config);
  await store.init();
  const args = { path: '/x', content: 'one', operationId: 'operation-456' };
  await store.reserve('filesystem.write', args);
  await store.complete('filesystem.write', args, { ok: 1 }, { storeResult: true });
  await assert.rejects(() => store.reserve('filesystem.write', { path: '/x', content: 'two', operationId: 'operation-456' }), /already used for a different operation/);
});

test('reserved/uncertain operation refuses automatic re-execution after interruption', async () => {
  const config = await tempConfig();
  const store = new IdempotencyStore(config);
  await store.init();
  const args = { path: '/x', content: 'one', operationId: 'operation-uncertain' };
  await store.reserve('filesystem.append', args);
  await assert.rejects(() => store.reserve('filesystem.append', args), /Refusing automatic re-execution/);
});
