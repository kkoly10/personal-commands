import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError, PolicyError } from '../errors.mjs';

async function execFile(executable, args, { input = null, timeoutMs = 15000 } = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    if (input != null) { child.stdin.end(String(input)); }
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr, code, signal });
      else reject(new AgentError(stderr.trim() || `${executable} exited with ${code}`, 'MAC_COMMAND_FAILED', { executable, code, signal }));
    });
  });
}

function appleQuote(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function osascript(script) {
  const result = await execFile('/usr/bin/osascript', ['-e', script]);
  return result.stdout.trim();
}

async function frontmost() {
  const script = `tell application "System Events"\nset p to first application process whose frontmost is true\nset appName to name of p\nset winName to ""\ntry\nset winName to name of front window of p\nend try\nreturn appName & "|||" & winName\nend tell`;
  const out = await osascript(script);
  const [app, window = ''] = out.split('|||');
  return { app, window };
}

async function assertTarget(args) {
  const current = await frontmost();
  if (args.expectedApp && current.app !== args.expectedApp) throw new PolicyError(`Frontmost app is ${current.app}; expected ${args.expectedApp}.`, 'TARGET_MISMATCH', current);
  if (args.expectedWindow && !current.window.includes(args.expectedWindow)) throw new PolicyError(`Frontmost window is "${current.window}"; expected it to include "${args.expectedWindow}".`, 'TARGET_MISMATCH', current);
  return current;
}

export function createMacTools(config) {
  function requireMac() {
    if (process.platform !== 'darwin') throw new AgentError('This tool currently requires macOS.', 'MACOS_REQUIRED');
  }

  async function screenCapture(args) {
    requireMac();
    const target = await assertAllowedPath(args.path, config, { mustExist: false });
    await fs.mkdir(path.dirname(target), { recursive: true });
    await execFile('/usr/sbin/screencapture', ['-x', '-t', 'png', target], { timeoutMs: 20000 });
    const st = await fs.stat(target);
    const result = { path: target, bytes: st.size, mimeType: 'image/png' };
    if (args.returnBase64) {
      if (st.size > config.maxReadBytes) throw new AgentError('Screenshot exceeds MAX_READ_BYTES for base64 return.', 'FILE_TOO_LARGE');
      result.data = (await fs.readFile(target)).toString('base64');
    }
    return result;
  }

  async function snapshot(args) {
    requireMac();
    const current = await assertTarget(args);
    const maxElements = Math.max(1, Math.min(Number(args.maxElements) || 250, 1000));
    const includeValues = Boolean(args.includeValues);
    const app = appleQuote(current.app);
    const script = `tell application "System Events"\n` +
      `tell application process "${app}"\n` +
      `set output to ""\nset n to 0\n` +
      `try\nset elems to entire contents of front window\n` +
      `repeat with e in elems\nset n to n + 1\nif n > ${maxElements} then exit repeat\n` +
      `set r to ""\nset nm to ""\nset d to ""\nset v to ""\n` +
      `try\nset r to role of e\nend try\ntry\nset nm to name of e\nend try\ntry\nset d to description of e\nend try\n` +
      (includeValues ? `try\nset v to value of e as text\nend try\n` : '') +
      `set output to output & n & tab & r & tab & nm & tab & d & tab & v & linefeed\nend repeat\nend try\nreturn output\nend tell\nend tell`;
    const output = await osascript(script);
    const elements = output.split(/\r?\n/).filter(Boolean).map((line) => {
      const [index, role, name, description, value] = line.split('\t');
      return { index: Number(index), role: role ?? '', name: name ?? '', description: description ?? '', ...(includeValues ? { value: value ?? '' } : {}) };
    });
    return { ...current, count: elements.length, maxElements, elements };
  }

  async function focusApp(args) {
    requireMac();
    const app = appleQuote(args.app);
    await osascript(`tell application "${app}" to activate`);
    return await frontmost();
  }

  async function clickElement(args) {
    requireMac();
    await assertTarget(args);
    const app = appleQuote(args.expectedApp);
    const role = appleQuote(args.role ?? 'AXButton');
    const name = appleQuote(args.name ?? '');
    if (!name) throw new AgentError('name is required.', 'INVALID_ARGUMENT');
    const script = `tell application "System Events"\ntell application process "${app}"\n` +
      `set elems to entire contents of front window\nrepeat with e in elems\ntry\n` +
      `set er to role of e\nset en to name of e\nset ed to description of e\n` +
      `if er is "${role}" and (en is "${name}" or ed is "${name}") then\nperform action "AXPress" of e\nreturn "clicked"\nend if\nend try\nend repeat\n` +
      `error "UI element not found"\nend tell\nend tell`;
    await osascript(script);
    return { clicked: true, role: args.role ?? 'AXButton', name: args.name, target: await frontmost() };
  }

  async function setText(args) {
    requireMac();
    await assertTarget(args);
    const app = appleQuote(args.expectedApp);
    const role = appleQuote(args.role ?? 'AXTextField');
    const name = appleQuote(args.name ?? '');
    const text = appleQuote(args.text ?? '');
    const script = `tell application "System Events"\ntell application process "${app}"\n` +
      `set elems to entire contents of front window\nrepeat with e in elems\ntry\n` +
      `if role of e is "${role}" and (name of e is "${name}" or description of e is "${name}") then\nset value of e to "${text}"\nreturn "set"\nend if\nend try\nend repeat\nerror "UI element not found"\nend tell\nend tell`;
    await osascript(script);
    return { set: true, chars: String(args.text ?? '').length, role: args.role ?? 'AXTextField', name: args.name };
  }

  async function typeText(args) {
    requireMac();
    await assertTarget(args);
    const text = appleQuote(args.text ?? '');
    await osascript(`tell application "System Events" to keystroke "${text}"`);
    return { typed: true, chars: String(args.text ?? '').length, target: await frontmost() };
  }

  async function key(args) {
    requireMac();
    await assertTarget(args);
    const keyName = String(args.key ?? '').toLowerCase();
    const codes = { return: 36, enter: 36, tab: 48, escape: 53, esc: 53, space: 49, delete: 51, backspace: 51, left: 123, right: 124, down: 125, up: 126 };
    const code = codes[keyName];
    const allowedModifiers = new Set(['command', 'option', 'control', 'shift']);
    const rawModifiers = Array.isArray(args.modifiers) ? args.modifiers : [];
    if (rawModifiers.some((m) => !allowedModifiers.has(m))) throw new AgentError('Unsupported keyboard modifier.', 'INVALID_ARGUMENT');
    const modifiers = rawModifiers.map((m) => `${m} down`).join(', ');
    if (code != null) await osascript(`tell application "System Events" to key code ${code}${modifiers ? ` using {${modifiers}}` : ''}`);
    else {
      const q = appleQuote(args.key);
      await osascript(`tell application "System Events" to keystroke "${q}"${modifiers ? ` using {${modifiers}}` : ''}`);
    }
    return { pressed: true, key: args.key, modifiers: args.modifiers ?? [] };
  }

  async function clickCoordinates(args) {
    requireMac();
    await assertTarget(args);
    const x = Math.round(Number(args.x));
    const y = Math.round(Number(args.y));
    await osascript(`tell application "System Events" to click at {${x}, ${y}}`);
    return { clicked: true, x, y, target: await frontmost() };
  }

  async function clipboardRead() {
    requireMac();
    const result = await execFile('/usr/bin/pbpaste', []);
    return { text: result.stdout };
  }

  async function clipboardWrite(args) {
    requireMac();
    await execFile('/usr/bin/pbcopy', [], { input: String(args.text ?? '') });
    return { written: true, chars: String(args.text ?? '').length };
  }


  async function appList() {
    requireMac();
    const output = await osascript('tell application "System Events" to return name of every application process whose background only is false');
    return { apps: output.split(', ').filter(Boolean) };
  }

  async function appOpen(args) {
    requireMac();
    await execFile('/usr/bin/open', ['-a', String(args.app)], { timeoutMs: 15000 });
    return { opened: true, app: String(args.app) };
  }

  async function appQuit(args) {
    requireMac();
    const app = appleQuote(args.app);
    await osascript(`tell application "${app}" to quit`);
    return { quitRequested: true, app: String(args.app) };
  }

  async function appOpenPath(args) {
    requireMac();
    const target = await assertAllowedPath(args.path, config, { mustExist: true });
    const cmd = args.app ? ['-a', String(args.app), target] : [target];
    await execFile('/usr/bin/open', cmd, { timeoutMs: 15000 });
    return { opened: true, path: target, app: args.app ?? null };
  }

  async function menuClick(args) {
    requireMac();
    await assertTarget(args);
    const app = appleQuote(args.expectedApp);
    const menu = appleQuote(args.menu);
    const item = appleQuote(args.item);
    const subitem = args.subitem ? appleQuote(args.subitem) : '';
    const script = args.subitem
      ? `tell application "System Events"\ntell application process "${app}"\ntell menu bar 1\ntell menu bar item "${menu}"\ntell menu "${menu}"\ntell menu item "${item}"\ntell menu 1\nclick menu item "${subitem}"\nend tell\nend tell\nend tell\nend tell\nend tell\nend tell`
      : `tell application "System Events"\ntell application process "${app}"\ntell menu bar 1\ntell menu bar item "${menu}"\ntell menu "${menu}"\nclick menu item "${item}"\nend tell\nend tell\nend tell\nend tell\nend tell`;
    await osascript(script);
    return { clicked: true, menu: args.menu, item: args.item, subitem: args.subitem ?? null, target: await frontmost() };
  }

  async function scroll(args) {
    requireMac();
    await assertTarget(args);
    const direction = String(args.direction ?? 'down').toLowerCase();
    const amount = Math.max(1, Math.min(Number(args.amount) || 1, 50));
    const codes = { down: 125, up: 126, page_down: 121, page_up: 116 };
    const code = codes[direction];
    if (code == null) throw new AgentError('direction must be down, up, page_down, or page_up.', 'INVALID_ARGUMENT');
    for (let i = 0; i < amount; i++) await osascript(`tell application "System Events" to key code ${code}`);
    return { scrolled: true, direction, amount, target: await frontmost() };
  }

  return { frontmost, screenCapture, snapshot, focusApp, clickElement, setText, typeText, key, clickCoordinates, menuClick, scroll, clipboardRead, clipboardWrite, appList, appOpen, appOpenPath, appQuit };
}
