import os from 'node:os';
import path from 'node:path';
import {executableIdentity} from '../platform/contracts.mjs';

const DESTRUCTIVE_SYSTEM_COMMANDS = new Set(['shutdown', 'reboot', 'restart-computer', 'stop-computer', 'format-volume', 'clear-disk', 'initialize-disk']);
const WINDOWS_DISK_COMMANDS = new Set(['format', 'diskpart']);
// Microsoft documents /? as help for these exact Windows primitives. Do not
// infer help from -h: shutdown /h is hibernation, and other short flags vary.
// https://learn.microsoft.com/windows-server/administration/windows-commands/shutdown
// https://learn.microsoft.com/windows-server/administration/windows-commands/format
// https://learn.microsoft.com/previous-versions/windows/it-pro/windows-server-2012-r2-and-2012/cc771525(v=ws.11)
const WINDOWS_HELP_COMMANDS = new Set(['shutdown', 'format', 'runas']);
const REMOVAL_COMMANDS = new Set(['rm', 'remove-item', 'del', 'erase', 'rmdir', 'rd']);

function classification(level, reason) {
  return {level, reason, classificationBasis: 'DIRECT_PROCESS_INVOCATION'};
}

function protectedRemovalTarget(value, {cwd, platform, homeDir}) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const normalize = text => platform === 'win32' ? paths.normalize(text).toLowerCase() : paths.normalize(text);
  const resolved = normalize(paths.resolve(cwd, value));
  const root = normalize(paths.parse(resolved).root);
  const home = homeDir && paths.isAbsolute(homeDir) ? normalize(paths.resolve(homeDir)) : '';
  // execFile arguments are literal: do not expand a filename named "~" or a
  // glob as if a shell had interpreted it. Compare the actual target operand.
  return resolved === root || (home !== '' && resolved === home);
}

export function classifyDirectProcess(executable, args = [], {
  cwd = process.cwd(), platform = process.platform, homeDir = os.homedir()
} = {}) {
  const name = executableIdentity(executable);
  const argv = Array.isArray(args) ? args.map(String) : [];
  // Classify the invoked primitive, never words embedded in another program's
  // search terms, filenames, SQL, test selectors or other argument data.
  if (platform === 'win32' && WINDOWS_HELP_COMMANDS.has(name) && argv.length === 1 && argv[0] === '/?') {
    return classification('normal', 'documented Windows help-only process invocation');
  }
  if (name === 'sudo' || name === 'runas') return classification('privileged', 'privileged process invocation');
  if (DESTRUCTIVE_SYSTEM_COMMANDS.has(name) || /^mkfs(?:\.|$)/.test(name) ||
      platform === 'win32' && WINDOWS_DISK_COMMANDS.has(name)) {
    return classification('catastrophic', 'destructive system process invocation');
  }
  if (name === 'diskutil' && (/^(?:erase|partition)/i.test(argv[0] ?? '') ||
      /^apfs$/i.test(argv[0] ?? '') && /^delete/i.test(argv[1] ?? ''))) {
    return classification('catastrophic', 'disk modification process invocation');
  }
  if (name === 'dd' && argv.some(value => /^if=/i.test(value))) {
    return classification('catastrophic', 'raw device copy process invocation');
  }
  if (name === 'launchctl' && ['unload', 'bootout'].includes((argv[0] ?? '').toLowerCase()) &&
      argv.slice(1).some(value => /^system(?:\/|$)/i.test(value))) {
    return classification('catastrophic', 'system service removal process invocation');
  }
  if (REMOVAL_COMMANDS.has(name)) {
    let options = true;
    for (const value of argv) {
      if (options && value === '--') { options = false; continue; }
      if (options && value.startsWith('-')) continue;
      if (value && protectedRemovalTarget(value, {cwd, platform, homeDir})) {
        return classification('catastrophic', 'root or home removal process invocation');
      }
    }
  }
  return classification('normal', 'no hazardous direct process invocation');
}
