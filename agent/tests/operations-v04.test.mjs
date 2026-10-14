import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRegistry } from '../src/registry.mjs';
import { ProcessManager } from '../src/process-manager.mjs';
import { authorize } from '../src/policy.mjs';
import { sanitizeAuditArgs } from '../src/audit.mjs';
import { tempConfig } from './helpers.mjs';
import { DownloadManager } from '../src/download-manager.mjs';

test('v0.4 operations tool families are registered', async () => {
  const config = await tempConfig({ mode: 'full', enableCredentialBroker: true, allowMailSend: true });
  const registry = buildRegistry(config, new ProcessManager(config));
  for (const name of [
    'download.start','download.status','download.list','download.cancel','download.verify',
    'app.inventory','app.update_check','app.update','app.update_all','app.install_file','app.inspect_signature','app.check_for_updates_ui',
    'credential.fill_keychain','mail.open','mail.compose_draft','mail.send',
    'settings.open','system.storage','system.battery','system.set_volume','system.update_check','system.volumes','system.eject_volume',
    'finder.reveal','finder.open_downloads','archive.compress_zip','archive.extract_zip'
  ]) assert.ok(registry.has(name), `missing ${name}`);
});

test('app updates and installs are policy-gated', async () => {
  const dev = await tempConfig({ mode: 'developer', enableAppManagement: true, allowAppUpdates: true, allowAppInstalls: true });
  await assert.rejects(() => authorize(dev, { sideEffect: true, capability: 'app_manage', appAction: 'update' }, {}), /AGENT_MODE=full/);
  const fullOff = await tempConfig({ mode: 'full', enableAppManagement: true, allowAppUpdates: false, allowAppInstalls: false });
  await assert.rejects(() => authorize(fullOff, { sideEffect: true, capability: 'app_manage', appAction: 'update' }, {}), /ALLOW_APP_UPDATES=true/);
  await assert.rejects(() => authorize(fullOff, { sideEffect: true, capability: 'app_manage', appAction: 'install' }, {}), /ALLOW_APP_INSTALLS=true/);
});

test('mail send and Keychain filling are policy-gated', async () => {
  const cfg = await tempConfig({ mode: 'full', enableCredentialBroker: true, enableMailAutomation: true, allowMailSend: false });
  await assert.rejects(() => authorize(cfg, { sideEffect: true, capability: 'mail', mailAction: 'send' }, {}), /ALLOW_MAIL_SEND=true/);
  await authorize(cfg, { sideEffect: true, capability: 'credential' }, { expectedApp: 'Safari', expectedOrigin: 'https://example.com' });
  await assert.rejects(() => authorize(cfg, { sideEffect: true, capability: 'credential' }, {}), /expectedApp/);
});

test('sensitive v0.4 audit fields are redacted', () => {
  const d = sanitizeAuditArgs('download.start', { url: 'https://example.com/file.zip?token=secret#x' });
  assert.equal(d.url, 'https://example.com/file.zip');
  const c = sanitizeAuditArgs('credential.fill_keychain', { service: 'stripe', account: 'person@example.com', expectedApp: 'Safari' });
  assert.equal(c.account.redacted, true);
  const m = sanitizeAuditArgs('mail.send', { to: ['person@example.com'], body: 'private body' });
  assert.equal(m.body.redacted, true);
  assert.equal(m.to[0].redacted, true);
});

test('download verify computes SHA-256 inside allowed scope', async () => {
  const config = await tempConfig();
  const p = path.join(config.__root, 'x.bin');
  await fs.writeFile(p, 'abc');
  const mgr = new DownloadManager(config);
  const r = await mgr.verify({ path: p, expectedSha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' });
  assert.equal(r.matches, true);
});

test('direct download refuses insecure HTTP by default before network access', async () => {
  const config = await tempConfig({ allowInsecureHttpDownloads: false });
  const mgr = new DownloadManager(config);
  await assert.rejects(() => mgr.start({ url: 'http://example.com/a', destination: path.join(config.__root,'a') }), /HTTPS/);
});
