import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAuditArgs } from '../src/audit.mjs';

test('typed text is hashed and never recorded verbatim', () => {
  const secret = 'SuperSecretPassword123!';
  const out = sanitizeAuditArgs('ui.type', { expectedApp: 'Safari', text: secret });
  assert.equal(out.text.redacted, true);
  assert.equal(out.text.chars, secret.length);
  assert.ok(!JSON.stringify(out).includes(secret));
});

test('common token patterns and secret keys are redacted', () => {
  const out = sanitizeAuditArgs('process.exec', { env: { API_KEY: 'abc123' }, args: ['Authorization: Bearer abc.def.ghi', 'sk-abcdefghijklmnopqrstuvwxyz'] });
  const serialized = JSON.stringify(out);
  assert.ok(!serialized.includes('abc123'));
  assert.ok(!serialized.includes('sk-abcdefghijklmnopqrstuvwxyz'));
});

test('raw shell command body is hashed instead of logged', () => {
  const out = sanitizeAuditArgs('shell.exec', { command: 'echo arbitrary-secret-value', cwd: '/tmp' });
  assert.equal(out.command.redacted, true);
  assert.ok(!JSON.stringify(out).includes('arbitrary-secret-value'));
});

test('process token flag values are redacted', () => {
  const out = sanitizeAuditArgs('process.exec', { executable: 'tool', args: ['--token', 'abc123', '--api-key=xyz789', 'safe'] });
  const serialized = JSON.stringify(out);
  assert.ok(!serialized.includes('abc123'));
  assert.ok(!serialized.includes('xyz789'));
  assert.ok(serialized.includes('safe'));
});
