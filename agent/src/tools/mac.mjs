import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError, PolicyError } from '../errors.mjs';
import { nativeUI } from '../native-ui.mjs';
import {CONTROL_APP_NAME,isPersonalControlAppName,installedControlBundle,exactControlLaunchPath} from '../authorization/control-app-launch.mjs';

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

async function frontmost() { return nativeUI({action:'frontmost'}); }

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
    // Do not capture an unclassified secret-bearing foreground interface.
    // This is a privacy guard, not a claim of full-window/occlusion redaction.
    await nativeUI({ action: 'snapshot', maxElements: 600, includeValues: false });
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
    return nativeUI({ ...args, action:'snapshot', app:args.expectedApp });
  }

  async function focusApp(args) {
    requireMac();
    if(isPersonalControlAppName(args.app)) {
      const bundle=await installedControlBundle(config);
      if(!bundle) throw new PolicyError('Installed Personal Commands control app could not be verified.','CONTROL_APP_UNAVAILABLE');
      await execFile('/usr/bin/open',['-a',bundle]);
      return frontmost();
    }
    await execFile('/usr/bin/open',['-a',String(args.app)]);
    const app = appleQuote(args.app);
    await osascript(`tell application "${app}" to activate`);
    await nativeUI({action:'focus_app',app:args.app,killSwitchFile:config.killSwitchFile});
    return frontmost();
  }

  async function clickElement(args) {
    requireMac();
    return nativeUI({...args, action:'press', app:args.expectedApp, killSwitchFile:config.killSwitchFile});
  }

  async function setText(args) {
    requireMac();
    return nativeUI({...args, action:'set_text', app:args.expectedApp, role:args.role ?? 'AXTextField', killSwitchFile:config.killSwitchFile});
  }

  async function focusElement(args) {
    requireMac();
    return nativeUI({...args,action:'focus',app:args.expectedApp,role:args.role??'AXTextField',killSwitchFile:config.killSwitchFile});
  }
  async function typeText(args) {
    requireMac();
    return nativeUI({...args,action:'type',app:args.expectedApp,killSwitchFile:config.killSwitchFile});
  }
  async function key(args) {
    requireMac();
    return nativeUI({...args,action:'key',app:args.expectedApp,killSwitchFile:config.killSwitchFile});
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
    if(isPersonalControlAppName(args.app)) {
      const bundle=await installedControlBundle(config);
      if(!bundle) throw new PolicyError('Installed Personal Commands control app could not be verified.','CONTROL_APP_UNAVAILABLE');
      // Launching the window is a normal AI action; pressing "Enable Full
      // Control" remains a direct human-only interaction.
      await execFile('/usr/bin/open',['-a',bundle],{timeoutMs:15000});
      return { opened:true, app:CONTROL_APP_NAME, permissionChanged:false };
    }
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
    // The Desktop app shortcut resolves into protected release files. Permit
    // ONLY executing the verified control bundle, not general file access,
    // copying or browsing of protected agent paths.
    const bundle=await installedControlBundle(config);
    if(bundle && await exactControlLaunchPath(args.path,bundle)) {
      if(args.app && !isPersonalControlAppName(args.app))
        throw new PolicyError('Owner-control shortcut must open as its own app.','CONTROL_APP_TARGET_MISMATCH');
      await execFile('/usr/bin/open',['-a',bundle],{timeoutMs:15000});
      return {opened:true,path:args.path,app:CONTROL_APP_NAME,permissionChanged:false};
    }
    if(isPersonalControlAppName(args.app))
      throw new PolicyError('Only the installed Personal Commands control app may be launched with this name.','CONTROL_APP_TARGET_MISMATCH');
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
    for (let i = 0; i < amount; i++) await key({...args,key:direction});
    return { scrolled: true, direction, amount, target: await frontmost() };
  }

  return { frontmost, screenCapture, snapshot, focusApp, focusElement, clickElement, setText, typeText, key, clickCoordinates, menuClick, scroll, clipboardRead, clipboardWrite, appList, appOpen, appOpenPath, appQuit };
}
