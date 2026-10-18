import test from 'node:test';
import assert from 'node:assert/strict';
import { classifySensitiveSurface, assertNativeSnapshotSafe } from '../src/sensitive-surface.mjs';

function blocked(request, result) {
  assert.deepEqual(classifySensitiveSurface(request, result).blocked, true);
  assert.throws(() => assertNativeSnapshotSafe({ action: 'snapshot', ...request }, result), e => {
    assert.equal(e.code, 'SENSITIVE_UI_BLOCKED');
    assert.equal(JSON.stringify(e).includes('test-only-private-string'), false);
    return true;
  });
}

test('password-manager applications are blocked even when the window title changes', () => {
  for (const name of ['Passwords', '1Password 8', 'Bitwarden', 'Keychain Access', 'Dashlane', 'Proton Pass']) {
    blocked({ app: 'Google Chrome' }, { app: name, window: 'Generic', elements: [{ role: 'AXStaticText', name: 'test-only-private-string' }] });
  }
});

test('request-side app identity cannot override actual password-manager app', () => {
  blocked({ app: 'Google Chrome', expectedWindow: 'Safe' }, { app: '1Password', window: 'My Vault' });
});

test('password-manager windows and recovery/API key screens are denied', () => {
  for (const title of ['Saved Passwords for This Site', 'Passwords - Safari', 'Recovery Codes', 'API Keys', 'Access Tokens']) {
    blocked({ app: 'Google Chrome', expectedWindow: 'Home' }, { app: 'Google Chrome', window: title });
  }
});

test('browser origins, internal password pages and secret-setting URLs are blocked', () => {
  const urls = [
    'https://vault.bitwarden.com/',
    'https://my.1password.com/',
    'https://github.com/settings/tokens',
    'https://example.invalid/account/api-keys',
    'chrome://password-manager/settings'
  ];
  for (const url of urls) {
    blocked({ app: 'Google Chrome' }, { app: 'Google Chrome', window: 'Generic', webURLs: [url] });
  }
});

test('secret-bearing labels and leaked key-like text fail closed', () => {
  blocked({}, { app: 'Google Chrome', window: 'Settings', elements: [{ role: 'AXButton', name: 'Copy password' }] });
  blocked({}, { app: 'Google Chrome', window: 'Settings', elements: [{ role: 'AXStaticText', name: 'sk_live_test-only-secretprefix-abcdEFGH123456789' }] });
  blocked({}, { app: 'Google Chrome', window: 'Settings', elements: [{ role: 'AXStaticText', name: '-----BEGIN PRIVATE KEY-----' }] });
});

test('normal full-stack app remains inspectable', () => {
  const fixture = {
    app: 'Google Chrome', window: 'PC Full-Stack Benchmark - Google Chrome',
    document: 'http://127.0.0.1:43135/',
    elements: [{ role: 'AXTextField', name: 'Item name', value: '' }, { role: 'AXButton', name: 'Add item' }]
  };
  assert.equal(classifySensitiveSurface({}, fixture).blocked, false);
  assert.equal(assertNativeSnapshotSafe({ action: 'snapshot' }, fixture), fixture);
});

test('a normal login form secure-field marker is not confused with a password vault', () => {
  const fixture = { app: 'Google Chrome', window: 'Example login', document: 'https://example.invalid/login',
    elements: [{ role: 'AXSecureTextField', name: 'Password', value: '[REDACTED]' }] };
  assert.equal(classifySensitiveSurface({}, fixture).blocked, false);
});

test('native non-inspection actions are unchanged by the snapshot interceptor', () => {
  const state = {app:'1Password',window:'Vault'};
  assert.equal(assertNativeSnapshotSafe({action:'press'},state),state);
});
