import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { assertAllowedPath } from '../src/path-policy.mjs';
import { authorize, classifyCommand } from '../src/policy.mjs';
import { buildRegistry } from '../src/registry.mjs';
import { sanitizeAuditArgs } from '../src/audit.mjs';
import { tempConfig } from './helpers.mjs';
import { ProcessManager } from '../src/process-manager.mjs';

test('agent state directory stays protected even when parent home/root is allowed', async () => {
  const config = await tempConfig();
  await assert.rejects(() => assertAllowedPath(config.stateDir, config, { mustExist: true }), /reserved for the local agent/);
  const normal = await assertAllowedPath(path.join(config.__root, 'ordinary.txt'), config, { mustExist: false });
  assert.equal(normal, path.join(config.__root, 'ordinary.txt'));
});

test('human-verification UI clicks are blocked, but merely searching code for captcha is not', async () => {
  const config = await tempConfig({ mode: 'full', enableUiAutomation: true });
  await assert.rejects(
    () => authorize(config, { sideEffect: true, capability: 'ui' }, { expectedApp: 'Safari', name: 'Verify you are human' }),
    /must be completed manually/
  );
  assert.equal(classifyCommand('rg -n captcha src').level, 'normal');
  assert.equal(classifyCommand("osascript -e 'click hcaptcha checkbox'").level, 'human_verification');
});

test('FaceTime side effects require both full mode and explicit local enablement', async () => {
  const developer = await tempConfig({ mode: 'developer', enableFaceTime: true, allowFaceTimeCalls: true });
  await assert.rejects(() => authorize(developer, { sideEffect: true, capability: 'facetime' }, {}), /AGENT_MODE=full/);
  const fullDisabled = await tempConfig({ mode: 'full', enableFaceTime: true, allowFaceTimeCalls: false });
  await assert.rejects(() => authorize(fullDisabled, { sideEffect: true, capability: 'facetime' }, {}), /ALLOW_FACETIME_CALLS=true/);
  const full = await tempConfig({ mode: 'full', enableFaceTime: true, allowFaceTimeCalls: true });
  await authorize(full, { sideEffect: true, capability: 'facetime' }, {});
});

test('new full-laptop tool families are registered', async () => {
  const config = await tempConfig({ mode: 'full', enableHostShell: true, enableTerminalApp: true, enableFaceTime: true, enableAppleScript: true });
  const registry = buildRegistry(config, new ProcessManager(config));
  for (const name of [
    'terminal.exec', 'terminal.start', 'terminal.input', 'terminal.app_run',
    'app.open_path', 'ui.menu_click', 'ui.scroll',
    'browser.verification_status',
    'facetime.status', 'facetime.prepare_call', 'facetime.confirm_call', 'facetime.answer', 'facetime.end',
    'automation.applescript'
  ]) assert.ok(registry.has(name), `missing ${name}`);
});

test('new sensitive arguments are redacted from audit records', () => {
  const terminal = sanitizeAuditArgs('terminal.exec', { command: 'echo supersecret' });
  assert.equal(terminal.command.redacted, true);
  const script = sanitizeAuditArgs('automation.applescript', { script: 'tell app "X" to do something private' });
  assert.equal(script.script.redacted, true);
  const call = sanitizeAuditArgs('facetime.prepare_call', { target: 'person@example.com' });
  assert.equal(call.target.redacted, true);
});

test('visible Terminal.app cannot bypass the host-shell kill switch', async () => {
  const config = await tempConfig({ mode: 'full', enableTerminalApp: true, enableHostShell: false });
  await assert.rejects(
    () => authorize(config, { sideEffect: true, capability: 'terminal_app' }, { command: 'echo hi' }),
    /ENABLE_HOST_SHELL=true/
  );
});

test('generic AppleScript cannot use do shell script to bypass shell restrictions', async () => {
  const disabledShell = await tempConfig({ mode: 'full', enableAppleScript: true, enableHostShell: false });
  await assert.rejects(
    () => authorize(disabledShell, { sideEffect: true, capability: 'applescript' }, { script: 'do shell script "echo hi"' }),
    /ENABLE_HOST_SHELL=true/
  );
  const shellOn = await tempConfig({ mode: 'full', enableAppleScript: true, enableHostShell: true, allowCatastrophic: false });
  await assert.rejects(
    () => authorize(shellOn, { sideEffect: true, capability: 'applescript' }, { script: 'do shell script "rm -rf /"' }),
    /catastrophic/
  );
});
