import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {macExecFile} from './mac-exec.mjs';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import { validateZip } from '../zip-validation.mjs';

async function execFile(executable,args,{timeoutMs=120000,allowFailure=false,noBrewAutoUpdate=false}={}){
  const env=noBrewAutoUpdate?{...process.env,HOMEBREW_NO_AUTO_UPDATE:'1'}:process.env;
  return macExecFile(executable,args,{timeoutMs,allowFailure,env,maxOutputBytes:2*1024*1024});
}


async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }
async function findCommand(candidates) { for (const c of candidates) if (await exists(c)) return c; return null; }

async function assertAppReadablePath(input, config) {
  const absolute = path.resolve(String(input));
  const permitted = ['/Applications', '/System/Applications', path.join(os.homedir(), 'Applications')];
  if (permitted.some((root) => absolute === root || absolute.startsWith(root + path.sep))) {
    if (!(await exists(absolute))) throw new AgentError(`Application path not found: ${absolute}`, 'PATH_NOT_FOUND');
    const resolved=await fs.realpath(absolute);
    if(!permitted.some(root=>resolved===root||resolved.startsWith(root+path.sep)))
      throw new AgentError('Application path resolves outside the recognized app directories.','SYMLINK_ESCAPE');
    return resolved;
  }
  return await assertAllowedPath(absolute, config, { mustExist: true });
}

export async function resolveAppInstallSource(input,config){
  const requested=path.resolve(String(input??''));
  // Only recognized .app bundles can use the special app-directory scope.
  // All other installer formats remain scoped to allowed local file roots.
  return requested.toLowerCase().endsWith('.app') ?
    assertAppReadablePath(requested,config) :
    assertAllowedPath(requested,config,{mustExist:true});
}

async function readPlistValue(plist, key) {
  const r = await execFile('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, plist], { timeoutMs: 5000, allowFailure: true });
  return r.code === 0 ? r.stdout.trim() : '';
}

async function appInfo(appPath) {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  if (!(await exists(plist))) return { name: path.basename(appPath, '.app'), path: appPath };
  const [name, version, build, bundleId] = await Promise.all([
    readPlistValue(plist, 'CFBundleDisplayName'), readPlistValue(plist, 'CFBundleShortVersionString'),
    readPlistValue(plist, 'CFBundleVersion'), readPlistValue(plist, 'CFBundleIdentifier')
  ]);
  return { name: name || path.basename(appPath, '.app'), path: appPath, version: version || null, build: build || null, bundleId: bundleId || null };
}

async function scanApps(root, limit) {
  const out = [];
  let entries = [];
  try { entries = await fs.readdir(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (out.length >= limit) break;
    if (e.isDirectory() && e.name.endsWith('.app')) out.push(await appInfo(path.join(root, e.name)));
  }
  return out;
}

async function findAppsRecursive(root, maxDepth = 3) {
  const found = [];
  async function walk(dir, depth) {
    if (depth > maxDepth || found.length > 25) return;
    let entries = [];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && e.name.endsWith('.app')) found.push(full);
      else if (e.isDirectory()) await walk(full, depth + 1);
    }
  }
  await walk(root, 0);
  return found;
}

async function assessApp(appPath) {
  const codesign = await execFile('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { timeoutMs: 60000, allowFailure: true });
  const spctl = await execFile('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=2', appPath], { timeoutMs: 60000, allowFailure: true });
  return {
    codesignValid: codesign.code === 0,
    codesignMessage: (codesign.stderr || codesign.stdout).trim(),
    gatekeeperAccepted: spctl.code === 0,
    gatekeeperMessage: (spctl.stderr || spctl.stdout).trim()
  };
}

export async function copyAppWithRollback(source, destination, config) {
  const backup = `${destination}.komlan-backup-${Date.now()}`;
  const hadExisting = await exists(destination);
  if (hadExisting) await fs.rename(destination, backup);
  try {
    await execFile('/usr/bin/ditto', [source, destination], { timeoutMs: 10 * 60_000 });
    const assessment = await assessApp(destination);
    if ((!assessment.codesignValid || !assessment.gatekeeperAccepted) && !config.allowUnsignedApps) {
      throw new AgentError('Installed app failed code-signature/Gatekeeper assessment. Existing app will be restored.', 'APP_SIGNATURE_REJECTED', assessment);
    }
    if (hadExisting) await fs.rm(backup, { recursive: true, force: true });
    return { destination, updatedExisting: hadExisting, assessment };
  } catch (e) {
    await fs.rm(destination, { recursive: true, force: true }).catch(() => {});
    if (hadExisting) {
      try { await fs.rename(backup,destination); }
      catch { throw new AgentError('App rollback failed. Existing app backup is preserved for recovery.', 'APP_ROLLBACK_FAILED', {backup,destination}); }
    }
    throw e;
  }
}

export function createAppManagementTools(config) {
  function requireMac() { if (process.platform !== 'darwin') throw new AgentError('Application management currently requires macOS.', 'MACOS_REQUIRED'); }

  async function inventory(args = {}) {
    requireMac();
    const limit = Math.max(1, Math.min(Number(args.limit) || 300, 1000));
    const roots = ['/Applications', path.join(os.homedir(), 'Applications'), '/System/Applications'];
    const apps = [];
    for (const root of roots) {
      if (apps.length >= limit) break;
      apps.push(...await scanApps(root, limit - apps.length));
    }
    apps.sort((a,b) => a.name.localeCompare(b.name));
    return { count: apps.length, apps };
  }

  async function updateCheck(args = {}) {
    requireMac();
    const result = { checkedAt: new Date().toISOString(), homebrew: null, appStore: null };
    const brew = await findCommand(['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
    if (brew) {
      const r = await execFile(brew, ['outdated', '--json=v2'], { timeoutMs: 120000, allowFailure: true, noBrewAutoUpdate: true });
      if (r.code === 0) {
        try { result.homebrew = JSON.parse(r.stdout); } catch { result.homebrew = { raw: r.stdout.trim() }; }
      } else result.homebrew = { error: (r.stderr || r.stdout).trim() };
    }
    const mas = await findCommand(['/opt/homebrew/bin/mas', '/usr/local/bin/mas']);
    if (mas) {
      const r = await execFile(mas, ['outdated'], { timeoutMs: 120000, allowFailure: true });
      const apps = r.stdout.split(/\r?\n/).filter(Boolean).map((line) => ({ raw: line }));
      result.appStore = { available: true, count: apps.length, apps, error: r.code === 0 ? null : r.stderr.trim() };
    } else result.appStore = { available: false, reason: 'mas CLI is not installed; App Store can still be opened and controlled through UI automation.' };
    return result;
  }

  async function update(args) {
    requireMac();
    const manager = String(args.manager);
    if (manager === 'brew_cask' || manager === 'brew_formula') {
      const brew = await findCommand(['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
      if (!brew) throw new AgentError('Homebrew is not installed.', 'PACKAGE_MANAGER_MISSING');
      const name = String(args.package ?? '').trim();
      if (!/^[A-Za-z0-9@._+\/-]+$/.test(name)) throw new AgentError('Invalid Homebrew package name.', 'INVALID_ARGUMENT');
      const cmd = manager === 'brew_cask' ? ['upgrade', '--cask', name] : ['upgrade', name];
      const r = await execFile(brew, cmd, { timeoutMs: 30 * 60_000 });
      return { manager, package: name, updated: true, output: r.stdout.trim().slice(-12000) };
    }
    if (manager === 'mas') {
      const mas = await findCommand(['/opt/homebrew/bin/mas', '/usr/local/bin/mas']);
      if (!mas) throw new AgentError('mas CLI is not installed.', 'PACKAGE_MANAGER_MISSING');
      const id = String(args.package ?? '').trim();
      if (!/^\d+$/.test(id)) throw new AgentError('Mac App Store update requires a numeric app id.', 'INVALID_ARGUMENT');
      const r = await execFile(mas, ['upgrade', id], { timeoutMs: 30 * 60_000 });
      return { manager, package: id, updated: true, output: r.stdout.trim().slice(-12000) };
    }
    throw new AgentError('manager must be brew_cask, brew_formula, or mas.', 'INVALID_ARGUMENT');
  }

  async function updateAll(args = {}) {
    requireMac();
    const manager = String(args.manager ?? 'all');
    const results = [];
    const brew = await findCommand(['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
    const mas = await findCommand(['/opt/homebrew/bin/mas', '/usr/local/bin/mas']);
    if (['all','brew_casks'].includes(manager) && brew) {
      const r = await execFile(brew, ['upgrade', '--cask'], { timeoutMs: 45 * 60_000, allowFailure: true });
      results.push({ manager: 'brew_casks', code: r.code, output: (r.stdout + r.stderr).trim().slice(-16000) });
    }
    if (['all','brew_formulae'].includes(manager) && brew) {
      const r = await execFile(brew, ['upgrade', '--formula'], { timeoutMs: 45 * 60_000, allowFailure: true });
      results.push({ manager: 'brew_formulae', code: r.code, output: (r.stdout + r.stderr).trim().slice(-16000) });
    }
    if (['all','mas'].includes(manager) && mas) {
      const r = await execFile(mas, ['upgrade'], { timeoutMs: 45 * 60_000, allowFailure: true });
      results.push({ manager: 'mas', code: r.code, output: (r.stdout + r.stderr).trim().slice(-16000) });
    }
    if (!results.length) throw new AgentError('No selected update manager is installed/available.', 'PACKAGE_MANAGER_MISSING');
    return { manager, results, allSucceeded: results.every((r) => r.code === 0) };
  }

  async function inspectSignature(args) {
    requireMac();
    const target = await assertAppReadablePath(args.path, config);
    return { path: target, ...(await assessApp(target)) };
  }

  async function installFile(args) {
    requireMac();
    if(args.silent===true)throw new AgentError('Silent install is available only for verified Windows Personal Commands self-updates.','INSTALLER_SILENT_UNSUPPORTED');
    // Signed .app bundles from macOS application directories are legitimate
    // app management inputs; ZIP/DMG/PKG remain inside allowed file roots.
    const source=await resolveAppInstallSource(args.path,config);
    const ext = path.extname(source).toLowerCase();
    const scope = args.scope === 'system' ? 'system' : 'user';
    const targetRoot = scope === 'system' ? '/Applications' : path.join(os.homedir(), 'Applications');
    await fs.mkdir(targetRoot, { recursive: true });

    if (ext === '.pkg') {
      await execFile('/usr/bin/open', ['-a', 'Installer', source], { timeoutMs: 15000 });
      return { openedInstaller: true, path: source, requiresUserInteraction: true, reason: 'PKG installation remains visible so macOS can request authentication/consent.' };
    }

    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'komlan-app-install-'));
    let mountPoint = null;
    try {
      let appSource = null;
      if (source.toLowerCase().endsWith('.app')) appSource = source;
      else if (ext === '.zip') {
        const extract = path.join(temp, 'extract');
        await fs.mkdir(extract, { recursive: true });
        await validateZip(source,extract,{...config,allowedRoots:[await fs.realpath(temp)],protectedRoots:[]});
        await execFile('/usr/bin/ditto', ['-x', '-k', source, extract], { timeoutMs: 10 * 60_000 });
        const apps = await findAppsRecursive(extract);
        if (apps.length !== 1 && !args.appName) throw new AgentError(`Expected exactly one app in ZIP, found ${apps.length}; provide appName to disambiguate.`, 'APP_AMBIGUOUS');
        appSource = args.appName ? apps.find((p) => path.basename(p, '.app') === args.appName || path.basename(p) === args.appName) : apps[0];
      } else if (ext === '.dmg') {
        mountPoint = path.join(temp, 'mount');
        await fs.mkdir(mountPoint, { recursive: true });
        await execFile('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', mountPoint, source], { timeoutMs: 120000 });
        const apps = await findAppsRecursive(mountPoint, 2);
        if (apps.length !== 1 && !args.appName) throw new AgentError(`Expected exactly one app in DMG, found ${apps.length}; provide appName to disambiguate.`, 'APP_AMBIGUOUS');
        appSource = args.appName ? apps.find((p) => path.basename(p, '.app') === args.appName || path.basename(p) === args.appName) : apps[0];
      } else throw new AgentError('Supported installers: .app, .zip, .dmg, or .pkg.', 'INSTALLER_UNSUPPORTED');

      if (!appSource) throw new AgentError('Could not locate requested .app bundle in installer.', 'APP_NOT_FOUND');
      const before = await assessApp(appSource);
      if ((!before.codesignValid || !before.gatekeeperAccepted) && !config.allowUnsignedApps) {
        throw new AgentError('App failed code-signature/Gatekeeper assessment before installation.', 'APP_SIGNATURE_REJECTED', before);
      }
      const destination = path.join(targetRoot, path.basename(appSource));
      if (path.resolve(appSource) === path.resolve(destination)) throw new AgentError('Source app is already at the requested installation destination.', 'APP_ALREADY_INSTALLED');
      const copied = await copyAppWithRollback(appSource, destination, config);
      return { installed: true, source, scope, ...copied };
    } finally {
      if (mountPoint) await execFile('/usr/bin/hdiutil', ['detach', mountPoint, '-force'], { timeoutMs: 30000, allowFailure: true }).catch(() => {});
      await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function checkForUpdatesUi(args) {
    requireMac();
    const app = String(args.app ?? '').trim();
    if (!app) throw new AgentError('app is required.', 'INVALID_ARGUMENT');
    await execFile('/usr/bin/open', ['-a', app], { timeoutMs: 15000 });
    const escaped = app.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const script = `tell application "System Events"
` +
      `tell application process "${escaped}"
` +
      `set frontmost to true
` +
      `set candidates to {"Check for Updates…", "Check for Updates...", "Check for Update…", "Check for Update..."}
` +
      `repeat with c in candidates
` +
      `try
click menu item (c as text) of menu 1 of menu bar item 1 of menu bar 1
return c as text
end try
end repeat
` +
      `return ""
end tell
end tell`;
    const r = await execFile('/usr/bin/osascript', ['-e', script], { timeoutMs: 15000, allowFailure: true });
    const clicked = r.code === 0 && Boolean(r.stdout.trim());
    return { app, updateMenuFound: clicked, clickedMenuItem: clicked ? r.stdout.trim() : null, note: clicked ? 'Updater UI should now be visible; inspect it with ui.snapshot before taking further actions.' : 'No common Check for Updates menu item was found. Use App Store/Homebrew or generic UI tools.' };
  }

  async function reveal(args) {
    requireMac();
    const target = await assertAppReadablePath(args.path, config);
    await execFile('/usr/bin/open', ['-R', target], { timeoutMs: 15000 });
    return { revealed: true, path: target };
  }

  return { inventory, updateCheck, update, updateAll, installFile, inspectSignature, checkForUpdatesUi, reveal };
}
