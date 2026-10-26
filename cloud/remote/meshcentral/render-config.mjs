import { pathToFileURL } from 'node:url';

export const LOOPBACK_PORT = 8451;
export const SERVICE_STATE = '/var/lib/personal-commands-meshcentral';

export function validateHostname(value) {
  if (typeof value !== 'string' || value.length > 253 || value !== value.toLowerCase()) throw new Error('REMOTE_HOST_INVALID');
  const labels = value.split('.');
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) throw new Error('REMOTE_HOST_INVALID');
  if (!/[a-z]/.test(labels.at(-1))) throw new Error('REMOTE_HOST_INVALID');
  return value;
}

export function makeConfig(hostname, { phase = 'stage', stateRoot = SERVICE_STATE } = {}) {
  const host = validateHostname(hostname);
  if (!['stage', 'ready'].includes(phase)) throw new Error('REMOTE_PHASE_INVALID');
  if (typeof stateRoot !== 'string' || !stateRoot.startsWith('/') || stateRoot.includes('\0')) throw new Error('REMOTE_STATE_INVALID');
  const config = {
    settings: {
      cert: host,
      WANonly: true,
      port: LOOPBACK_PORT,
      portBind: '127.0.0.1',
      aliasPort: 443,
      redirPort: 0,
      mpsPort: 0,
      exactPorts: true,
      tlsOffload: '127.0.0.1',
      filesPath: `${stateRoot}/files`,
      autoBackup: { backupPath: `${stateRoot}/backups`, backupIntervalHours: 24, keepLastDaysBackup: 10 },
      selfUpdate: false,
      allowFraming: false,
      allowLoginToken: false
    },
    domains: {
      '': {
        newAccounts: phase === 'stage'
      }
    }
  };
  if (phase === 'ready') config.domains[''].certUrl = `https://${host}/`;
  return config;
}

export function makeCaddySite(hostname) {
  const host = validateHostname(hostname);
  return `${host} {\n  reverse_proxy 127.0.0.1:${LOOPBACK_PORT}\n}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [hostname, phase = 'stage', output = 'config'] = process.argv.slice(2);
  if (!hostname) throw new Error('Usage: node render-config.mjs <hostname> [stage|ready] [config|caddy]');
  process.stdout.write(output === 'config' ? `${JSON.stringify(makeConfig(hostname, { phase }), null, 2)}\n` : output === 'caddy' ? makeCaddySite(hostname) : (() => { throw new Error('REMOTE_OUTPUT_INVALID'); })());
}
