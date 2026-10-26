import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {localControlBuildVerified} from './local-control-build.mjs';

// Launching this already-installed settings app is a regular computer action.
// Authorized interaction uses the existing runtime policy, like other apps.
export const CONTROL_APP_NAME = 'Personal Commands Control';
const ALIASES = new Set([
  'personal commands',
  'personal commands.app',
  'personal commands control',
  'personal commands control.app',
  'com.personalcommands.control'
]);

export function isPersonalControlAppName(name) {
  return typeof name === 'string' && ALIASES.has(name.trim().toLowerCase());
}

const defaultAgentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function installedControlBundle(config, {
  agentRoot = defaultAgentRoot,
  buildVerifier = localControlBuildVerified
} = {}) {
  const commit = config?.release?.sourceCommit;
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)) return null;
  const root = path.resolve(agentRoot);
  if (path.basename(root) !== commit ||
      path.basename(path.dirname(root)) !== 'releases' ||
      path.basename(path.dirname(path.dirname(root))) !== 'PersonalCommandsReleases') return null;
  // Don't launch an arbitrary lookalike app from a caller-provided path.
  if (!await buildVerifier(root)) return null;
  const bundle = path.join(root, 'bin/Personal Commands Control.app');
  try {
    const app = await fs.lstat(bundle);
    const executable = await fs.lstat(path.join(bundle, 'Contents/MacOS/PersonalCommandsControl'));
    if (!app.isDirectory() || app.isSymbolicLink() ||
        !executable.isFile() || executable.isSymbolicLink() ||
        await fs.realpath(bundle) !== path.join(await fs.realpath(root), 'bin/Personal Commands Control.app')) return null;
    return bundle;
  } catch {
    return null;
  }
}

export async function exactControlLaunchPath(requestedPath, bundle, {
  desktop = path.join(os.homedir(), 'Desktop')
} = {}) {
  if (typeof requestedPath !== 'string' || !path.isAbsolute(requestedPath) ||
      typeof bundle !== 'string') return false;
  const requested = path.resolve(requestedPath);
  const shortcut = path.join(desktop, 'Personal Commands.app');
  if (requested !== bundle && requested !== shortcut) return false;
  try {
    const st = await fs.lstat(requested);
    if (requested === shortcut && !st.isSymbolicLink()) return false;
    if (requested === bundle && (!st.isDirectory() || st.isSymbolicLink())) return false;
    return await fs.realpath(requested) === await fs.realpath(bundle);
  } catch { return false; }
}
