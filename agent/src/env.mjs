import fs from 'node:fs';
import path from 'node:path';

export function loadDotEnv(file = process.env.PERSONAL_COMMANDS_ENV_FILE ?? path.resolve('.env')) {
  if (process.env.PERSONAL_COMMANDS_ENV_FILE) {
    if (!path.isAbsolute(file)) throw new Error('PERSONAL_COMMANDS_ENV_FILE_INVALID');
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 ||
        (typeof process.getuid === 'function' && stat.uid !== process.getuid())) {
      throw new Error('PERSONAL_COMMANDS_ENV_FILE_INVALID');
    }
  }
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx < 1) continue;
    const key = trimmed.slice(0, idx).trim();
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}
