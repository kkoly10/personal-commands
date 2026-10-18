import test from 'node:test';
import assert from 'node:assert/strict';
import { createActionManifest } from '../src/authorization/action-manifest.mjs';
import { evaluateAction } from '../src/authorization/decision-engine.mjs';

const owner = { profile: 'personal_trusted_owner', ownerAuthenticated: true };
const cloud = { verifiedEnvironment: 'development', targetVerified: true, verifiedExternalTarget: true, externalWrite: true };
function action(tool, meta = { capability: 'system', sideEffect: true }, args = {}, context = {}) {
  return createActionManifest({ tool, meta, args, context });
}
function decision(manifest, policy = owner) { return evaluateAction(manifest, policy); }

test('normal personal full-stack development is allowed without repeated prompts', () => {
  const tools = [
    ['filesystem.replace_exact', { capability: 'filesystem', sideEffect: true }],
    ['process.exec', { capability: 'process', sideEffect: true }],
    ['terminal.exec', { capability: 'shell', sideEffect: true }],
    ['app.update', { capability: 'app_manage', sideEffect: true }]
  ];
  for (const [tool, meta] of tools) {
    const r = decision(action(tool, meta, { command: 'npm test' }));
    assert.equal(r.decision, 'ALLOW', tool);
    assert.equal(r.reasonCode, 'TRUSTED_OWNER_ROUTINE', tool);
  }
});

test('owner profile alone cannot self-authorize Full access', () => {
  const m = action('terminal.exec', { sideEffect: true, capability: 'shell' }, { command: 'npm test' });
  assert.deepEqual(decision(m, { profile: 'personal_trusted_owner', ownerAuthenticated: false }).decision, 'ASK');
  assert.equal(decision(m, { profile: 'personal_trusted_owner', ownerAuthenticated: false }).reasonCode, 'OWNER_AUTHENTICATION_REQUIRED');
});

test('developer mode still restricts ordinary raw shell and external operations', () => {
  assert.equal(decision(action('terminal.exec', { sideEffect: true, capability: 'shell' }), { profile: 'developer' }).reasonCode, 'DEVELOPER_RAW_SHELL_DISABLED');
  assert.equal(decision(action('git.push', { sideEffect: true, capability: 'process', risk: 'external' }), { profile: 'developer' }).decision, 'ASK');
});

test('dev-only verified cloud resource changes are allowed for Trusted Owner', () => {
  const m = action('vercel.env.set', { sideEffect: true, capability: 'cloud' }, { environment: 'production' }, cloud);
  assert.equal(m.resource.environment, 'development', 'untrusted args must not override verified environment');
  assert.equal(decision(m).decision, 'ALLOW');
});

test('unknown cloud targets never gain permissions from model-supplied labels', () => {
  const m = action('supabase.migration.apply', { sideEffect: true, capability: 'cloud' }, { environment: 'development' }, { externalWrite: true });
  assert.equal(m.resource.environment, 'unknown');
  assert.equal(decision(m).reasonCode, 'CLOUD_TARGET_UNVERIFIED');
});

test('production external effects and protected deletion demand approval', () => {
  const p = action('vercel.deploy', { sideEffect: true, capability: 'cloud' }, {}, {
    ...cloud, verifiedEnvironment: 'production'
  });
  assert.equal(decision(p).reasonCode, 'PRODUCTION_EXTERNAL_CHANGE');
  const d = action('supabase.project.delete', { sideEffect: true, capability: 'cloud' }, {}, {
    ...cloud, verifiedEnvironment: 'production', destructive: true
  });
  assert.equal(decision(d).reasonCode, 'CLOUD_DESTRUCTIVE_ACTION');
});

test('ordinary remote Git pushes may be allowed but protected/force pushes escalate', () => {
  const meta = { sideEffect: true, capability: 'process', risk: 'external' };
  assert.equal(decision(action('git.push', meta, { branch: 'feature/demo' }, { verifiedExternalTarget: true })).decision, 'ALLOW');
  assert.equal(decision(action('git.push', meta, { branch: 'main', force: true }, { verifiedExternalTarget: true })).reasonCode, 'PROTECTED_OR_FORCE_PUSH');
});

test('untrusted external content cannot authorize new outbound actions', () => {
  const m = action('mail.send', { sideEffect: true, capability: 'mail' }, { to: ['one@example.invalid'], body: 'not displayed' }, {
    untrustedContent: true
  });
  assert.equal(decision(m).reasonCode, 'UNTRUSTED_CONTENT_CANNOT_GRANT_AUTHORITY');
  const verified = action('mail.send', { sideEffect: true, capability: 'mail' }, { to: ['one@example.invalid'] }, {
    untrustedContent: true, ownerStandingGrantVerified: true
  });
  assert.equal(decision(verified).decision, 'ALLOW');
});

test('large outbound messages prompt even for Trusted Owner', () => {
  const m = action('mail.send', { sideEffect: true, capability: 'mail' }, {
    to: Array.from({ length: 11 }, (_, i) => 'user' + i + '@example.invalid')
  });
  assert.equal(decision(m).reasonCode, 'LARGE_OUTBOUND_BATCH');
});

test('Private Human and kill switch win over Full, including file reads', () => {
  const m = action('filesystem.read', { sideEffect: false, capability: 'filesystem' });
  assert.equal(decision(m, { ...owner, privateHuman: true }).reasonCode, 'PRIVATE_HUMAN_ACTIVE');
  assert.equal(decision(m, { ...owner, killSwitch: true }).reasonCode, 'KILL_SWITCH_ACTIVE');
  const health = action('system.health', { sideEffect: false, capability: 'system' });
  assert.equal(decision(health, { ...owner, privateHuman: true }).decision, 'ALLOW');
  assert.equal(decision(health, { ...owner, killSwitch: true }).decision, 'ALLOW');
});

test('CAPTCHA/passkeys are human handoffs and credential disclosure is blocked', () => {
  assert.equal(decision(action('ui.click_element', { sideEffect: true, capability: 'ui' }, {}, { humanVerification: true })).decision, 'HUMAN_HANDOFF');
  assert.equal(decision(action('credential.export', { sideEffect: true, capability: 'credential' })).reasonCode, 'SECRET_DISCLOSURE_BLOCKED');
  assert.equal(decision(action('system.erase', { sideEffect: true, risk: 'catastrophic' })).reasonCode, 'CATASTROPHIC_BLOCKED');
});

test('organization hard deny wins over Trusted Owner and standing allow', () => {
  const m = action('git.push', { sideEffect: true, capability: 'process', risk: 'external' }, {}, {
    verifiedExternalTarget: true, organizationHardDeny: true
  });
  assert.equal(decision(m, { ...owner, standingPermission: 'allow' }).reasonCode, 'ORGANIZATION_HARD_DENY');
});

test('commercial guarded mode cannot use unsandboxed terminal just because approval was granted', () => {
  const m = action('terminal.exec', { sideEffect: true, capability: 'shell' }, { command: 'npm test' });
  assert.equal(decision(m, { profile: 'commercial_guarded', standingPermission: 'allow' }).reasonCode, 'GUARDED_EXECUTOR_REQUIRED');
});

test('manifests do not copy secrets, recipient addresses, email bodies or shell text', () => {
  const raw = 'special test-only secret-string-DO-NOT-LOG';
  const m = action('mail.send', { sideEffect: true, capability: 'mail' }, {
    to: ['private@example.invalid'], body: raw, command: raw
  });
  const printed = JSON.stringify(m);
  assert.equal(printed.includes(raw), false);
  assert.equal(printed.includes('private@example.invalid'), false);
  assert.match(m.operation.contentDigest, /^[0-9a-f]{64}$/);
});

test('changing a claimed browser origin does not create a verified origin', () => {
  const m = action('credential.fill_keychain', { sideEffect: true, capability: 'credential' }, {
    expectedApp: 'Google Chrome', expectedOrigin: 'https://example.invalid/login'
  });
  assert.equal(m.resource.claimedOrigin, 'https://example.invalid');
  assert.equal(m.resource.verifiedOrigin, '');
  assert.throws(() => action('ui.snapshot', {sideEffect:false}, { expectedApp:'Google Chrome', expectedOrigin:'file:///etc/passwd'}), /Invalid browser origin/);
});

test('unknown profiles and corrupt manifests fail closed', () => {
  assert.equal(decision(action('process.exec'), { profile: 'future-enterprise-root' }).reasonCode, 'PROFILE_UNKNOWN');
  assert.equal(evaluateAction({ schemaVersion: 0, tool: 'git.push' }, owner).reasonCode, 'MANIFEST_INVALID');
});
