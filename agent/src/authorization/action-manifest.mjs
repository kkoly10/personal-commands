import {executableIdentity} from '../platform/contracts.mjs';
import {isCanonicalCliRead} from './cli-read-classification.mjs';
import { createHash } from 'node:crypto';

// A stable, secret-free policy input. Tool arguments remain with the executor;
// this manifest never copies passwords, tokens, command bodies or email content.
export const ACTION_SCHEMA_VERSION = 1;
const ENVIRONMENTS = new Set(['local', 'development', 'preview', 'staging', 'production']);
const SENSITIVE_ACTION = /(?:credential|password|secret|api[_-]?key|recovery[_-]?code).*(?:read|reveal|export|copy|dump)/i;
const DESTRUCTIVE_ACTION = /(?:delete|drop|destroy|erase|truncate|reset|force[_-]?push|remove[_-]?project)/i;
const BROWSER_APPS = new Set(['Safari', 'Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge', 'Firefox']);

function bounded(value, limit = 256) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function parsedOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.origin : '';
  } catch { return ''; }
}

function verifiedEnvironment(context) {
  // Only the trusted local target registry may provide verifiedEnvironment.
  // Caller-supplied args.environment is an untrusted claim and has no authority.
  const value = String(context?.verifiedEnvironment ?? '').toLowerCase();
  return ENVIRONMENTS.has(value) ? value : 'unknown';
}

function kindOf(tool, args = {}) {
  const exe = executableIdentity(args.executable);
  if (tool.startsWith('process.') && ['vercel','supabase','gh','stripe'].includes(exe)) return 'cloud_resource';
  if (tool.startsWith('process.') && exe === 'git') return 'git_repository';
  if (tool.startsWith('git.')) return 'git_repository';
  if (tool.startsWith('filesystem.') || tool.startsWith('archive.')) return 'local_file';
  if (tool.startsWith('browser.') || tool.startsWith('ui.') || tool.startsWith('credential.')) return 'application';
  if (tool.startsWith('mail.')) return 'communication';
  if (tool.startsWith('messages.')) return 'communication';
  if (tool.startsWith('process.') || tool.startsWith('shell.') || tool.startsWith('terminal.')) return 'host_process';
  if (tool.startsWith('app.')) return 'installed_application';
  if (tool.startsWith('cloud.') || tool.startsWith('vercel.') || tool.startsWith('supabase.')) return 'cloud_resource';
  return 'computer';
}

function actionImpact(tool, meta, args, context) {
  const exe = executableIdentity(args.executable);
  const argv = Array.isArray(args.args) ? args.args.map(String) : [];
  if (tool.startsWith('process.') && ['vercel','supabase','gh','stripe'].includes(exe)) {
    const one=argv[0]||'',two=argv[1]||'';
    const deleteProject=(['projects','project','repo'].includes(one) &&
      ['delete','destroy','remove','rm'].includes(two));
    const resetDatabase=(one==='db' && ['reset','drop'].includes(two));
    if(deleteProject||resetDatabase)return 'destructive';
    if(isCanonicalCliRead(exe,argv))return 'read';
    const mutations=['--delete','--force','--prod','--production','--yes'];
    const noMutationFlags=!argv.some(x=>mutations.includes(x));
    const readOnly=exe==='vercel' ? (
      ['whoami','ls','list','inspect','version','--version'].includes(one) ||
      (['projects','env'].includes(one) && ['ls','list'].includes(two))) :
      exe==='supabase' ? (
      ['status','--version','version'].includes(one) ||
      (one==='projects' && two==='list') ||
      (['migration','functions'].includes(one) && two==='list')) :
      exe==='stripe' ? (argv.length===1 && ['--version','version'].includes(one)) : (
      ['--version','version','status'].includes(one) ||
      (one==='auth' && two==='status') ||
      (one==='repo' && ['list','view'].includes(two)) ||
      (one==='pr' && ['list','view','checks','status'].includes(two)));
    if(readOnly && noMutationFlags)return 'read';
    return 'external_write';
  }
  if (tool.startsWith('process.') && exe === 'git' && argv.includes('push')) return 'external_write';
  if (meta.risk === 'catastrophic' || context.catastrophic === true) return 'catastrophic';
  if (SENSITIVE_ACTION.test(tool) || context.secretDisclosure === true) return 'secret_disclosure';
  if (context.authenticationCeremony === true) return 'human_authentication';
  if (context.destructive === true || DESTRUCTIVE_ACTION.test(tool) || args.force === true) return 'destructive';
  if (context.securityPolicyChange === true || /^authorization\.(?:enable|disable|set|update)/.test(tool)) return 'trust_change';
  if (context.externalWrite === true || meta.risk === 'external' || /(?:\.push|\.send|\.deploy|\.publish|\.transfer)$/.test(tool)) return 'external_write';
  if (meta.sideEffect) return 'local_change';
  return 'read';
}

export function createActionManifest({ tool, meta = {}, args = {}, context = {} }) {
  const name = bounded(tool, 128);
  if (!name || !/^[a-z][a-z0-9._-]*$/i.test(name)) throw new TypeError('An exact tool identity is required');
  const clean = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const expectedApp = bounded(clean.expectedApp || clean.app, 128);
  const rawOrigin = bounded(clean.expectedOrigin || context.verifiedOrigin, 1024);
  const origin = parsedOrigin(rawOrigin);
  const environment = verifiedEnvironment(context);
  const impact = actionImpact(name, meta, clean, context);
  const manifest = {
    schemaVersion: ACTION_SCHEMA_VERSION,
    tool: name,
    capability: bounded(meta.capability, 80) || kindOf(name, clean),
    sideEffect: Boolean(meta.sideEffect),
    impact,
    resource: Object.freeze({
      kind: kindOf(name, clean),
      expectedApp,
      verifiedOrigin: origin && Boolean(context.originVerified) ? origin : '',
      claimedOrigin: origin && !context.originVerified ? origin : '',
      environment,
      claimedEnvironment: bounded(clean.environment, 32).toLowerCase(),
      targetVerified: Boolean(context.targetVerified),
      protectedTarget: Boolean(context.protectedTarget)
    }),
    operation: Object.freeze({
      recipients: ['to','cc','bcc'].reduce((n,k)=>n+(Array.isArray(clean[k])?clean[k].length:clean[k]?1:0),0),
      attachments: Array.isArray(clean.attachments) ? clean.attachments.length : 0,
      batchSize: Number.isSafeInteger(context.batchSize) && context.batchSize > 0 ? context.batchSize : 1,
      // Use a hash for content and command text. Never put their raw content in policy reports.
      contentDigest: typeof clean.command === 'string' || typeof clean.body === 'string'
        ? createHash('sha256').update(String(clean.command ?? clean.body)).digest('hex') : '',
      executable: bounded(clean.executable, 96),
      branch: bounded(clean.branch, 140),
      force: clean.force === true || /^[:+]/.test(String(clean.branch??'')) || (Array.isArray(clean.args) && clean.args.some(x=>/^(?:--force(?:-with-lease)?|-f)$/.test(String(x))||/^[:+]/.test(String(x))))
    }),
    provenance: Object.freeze({
      originatedFromUntrustedContent: Boolean(context.untrustedContent),
      ownerStandingGrantVerified: Boolean(context.ownerStandingGrantVerified),
      organizationHardDeny: Boolean(context.organizationHardDeny),
      humanVerification: Boolean(context.humanVerification),
      sensitiveSurface: Boolean(context.sensitiveSurface)
    }),
    opaqueHostExecution: ['shell.exec', 'terminal.exec', 'terminal.input', 'terminal.start', 'process.exec', 'process.start'].includes(name),
    verifiedExternalTarget: Boolean(context.verifiedExternalTarget)
  };
  if (BROWSER_APPS.has(expectedApp) && rawOrigin && !origin) throw new TypeError('Invalid browser origin');
  return Object.freeze(manifest);
}
