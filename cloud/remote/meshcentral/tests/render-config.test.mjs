import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCaddySite, makeConfig, validateHostname, LOOPBACK_PORT } from '../render-config.mjs';

const host = 'remote-pc-142-93-12-231.sslip.io';

test('staging binds only loopback, avoids all existing listener ports and forbids framing/tokens', () => {
  const config = makeConfig(host);
  assert.equal(config.settings.port, LOOPBACK_PORT);
  assert.equal(config.settings.portBind, '127.0.0.1');
  assert.equal(config.settings.redirPort, 0);
  assert.equal(config.settings.mpsPort, 0);
  assert.equal(config.settings.tlsOffload, '127.0.0.1');
  assert.equal(config.settings.exactPorts, true);
  assert.equal(config.settings.selfUpdate, false);
  assert.equal(config.settings.allowFraming, false);
  assert.equal(config.settings.allowLoginToken, false);
  assert.equal(config.domains[''].newAccounts, true);
  assert.equal(config.domains[''].certUrl, undefined);
});

test('ready configuration closes signup and binds to the independent TLS hostname', () => {
  const config = makeConfig(host, { phase: 'ready' });
  assert.equal(config.domains[''].newAccounts, false);
  assert.equal(config.domains[''].certUrl, `https://${host}/`);
  assert.equal(config.settings.portBind, '127.0.0.1');
  assert.equal(config.settings.allowLoginToken, false);
  assert.equal(config.settings.allowFraming, false);
  assert.equal(makeCaddySite(host), `${host} {\n  reverse_proxy 127.0.0.1:${LOOPBACK_PORT}\n}\n`);
});

test('host injection, public IPs, bad labels and malformed phases are rejected', () => {
  for (const bad of ['', '127.0.0.1', 'REMOTE.example.com', 'x.example.com\n:443', 'a..example.com', '-a.example.com', 'a.example.com;rm', 'localhost']) {
    assert.throws(() => validateHostname(bad), /REMOTE_HOST_INVALID/);
  }
  assert.throws(() => makeConfig(host, { phase: 'public' }), /REMOTE_PHASE_INVALID/);
  assert.throws(() => makeConfig(host, { stateRoot: 'relative' }), /REMOTE_STATE_INVALID/);
});

test('staging recipe cannot start, enable, or publicly route the service', () => {
  const recipe = readFileSync(new URL('../stage-host.sh', import.meta.url), 'utf8');
  assert.match(recipe, /systemctl disable pc-meshcentral\.service/);
  assert.doesNotMatch(recipe, /systemctl\s+(?:start|enable|restart)\s+pc-meshcentral/);
  assert.doesNotMatch(recipe, /\/etc\/caddy|caddy\s+reload/);
  assert.match(recipe, /MemoryMax=512M/);
  assert.match(recipe, /User=pc-meshcentral/);
});
