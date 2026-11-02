import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { boolValue, clampInt, expandHome } from './utils.mjs';
import { AgentError } from './errors.mjs';
import { keychainToken } from './mcp-auth.mjs';
import {loadOwnerSettings} from './authorization/owner-settings.mjs';
import {readLocalControl,controlFile} from './authorization/local-consent.mjs';
import {fileURLToPath} from 'node:url';
import {readReleaseInfo} from './installation/release-info.mjs';
import {readRuntimeProvenance} from './installation/runtime-provenance.mjs';
import {documentBackends} from './documents/backends.mjs';
import {loadBrowserRelayUrl} from './browser/media-config.mjs';

async function resolveRoot(raw, { create = false } = {}) {
  const resolved = path.resolve(expandHome(raw));
  if (create) await fs.mkdir(resolved, { recursive: true });
  return await fs.realpath(resolved);
}

export async function loadConfig({runtimeRole='desktop'}={}) {
  if(!['desktop','browser-only-worker'].includes(runtimeRole)||runtimeRole==='browser-only-worker'&&process.platform!=='linux')throw new AgentError('The browser service role requires Linux.','CONFIG_INVALID');
  // v0.3 is intentionally not repo-bound. ACCESS_SCOPE controls how much of the Mac
  // the filesystem tools may see. macOS privacy/TCC permissions still apply.
  const accessScope = (process.env.ACCESS_SCOPE ?? 'home').toLowerCase();
  if (!['custom', 'home', 'full_disk'].includes(accessScope)) {
    throw new AgentError(`Invalid ACCESS_SCOPE: ${accessScope}`, 'CONFIG_INVALID');
  }

  const rawRoots = (process.env.ALLOWED_ROOTS ?? '').split(',').map((v) => v.trim()).filter(Boolean);
  const allowedRoots = [];

  if (accessScope === 'home') {
    allowedRoots.push(await resolveRoot(os.homedir()));
  } else if (accessScope === 'full_disk') {
    if (process.platform === 'win32') {
      allowedRoots.push(path.parse(process.cwd()).root);
    } else {
      allowedRoots.push(await resolveRoot('/'));
    }
  } else {
    if (rawRoots.length === 0) {
      throw new AgentError('ALLOWED_ROOTS is required when ACCESS_SCOPE=custom.', 'CONFIG_REQUIRED');
    }
  }

  // Extra roots may be added in any scope (for example external drives under /Volumes).
  for (const raw of rawRoots) {
    const real = await resolveRoot(raw, { create: accessScope === 'custom' });
    if (!allowedRoots.includes(real)) allowedRoots.push(real);
  }

  const mode = (process.env.AGENT_MODE ?? 'developer').toLowerCase();
  if (!['observe', 'developer', 'full'].includes(mode)) throw new AgentError(`Invalid AGENT_MODE: ${mode}`, 'CONFIG_INVALID');

  const policyProfile=(process.env.POLICY_PROFILE??'developer').toLowerCase();
  if(!['observe','developer','personal_trusted_owner','commercial_guarded'].includes(policyProfile))throw new AgentError('Invalid policy profile.','CONFIG_INVALID');
  let stateDir = path.resolve(expandHome(process.env.AGENT_STATE_DIR ?? '~/.komlan-agent'));
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  if((await fs.lstat(stateDir)).isSymbolicLink())throw new AgentError('Agent state directory must not be a symlink.','CONFIG_INVALID');
  stateDir=await fs.realpath(stateDir);
  await fs.chmod(stateDir, 0o700);

  const ownerSettings=await loadOwnerSettings(stateDir);
  const localConsent=await readLocalControl(stateDir);
  const agentRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  const release=await readReleaseInfo(agentRoot);
  const runtimeProvenance=await readRuntimeProvenance(agentRoot);
  // An installed release starts Restricted until the person uses the local
  // control window. Legacy env flags or malformed preferences are not enough.
  const explicitlyRestricted=localConsent.reasonCode==='LOCAL_USER_RESTRICTED' ||
    (Boolean(release) && !localConsent.enabled && runtimeRole==='desktop');
  const selectedFull=localConsent.enabled && mode!=='observe';
  const activePolicyProfile=selectedFull?'personal_trusted_owner':explicitlyRestricted?'developer':policyProfile;
  const selectedMode=explicitlyRestricted&&mode!=='observe'?'developer':mode;
  return {
    trustedTargets:ownerSettings.trustedTargets,standingPermissions:ownerSettings.standingPermissions,release,runtimeProvenance,runtimeProvenanceRoot:agentRoot,
    fullControlFile:controlFile(stateDir),
    controlBasis:selectedFull?'local_user_consent':runtimeRole==='browser-only-worker'?'owner_provisioned_browser_service':'restricted',
    runtimeRole,
    localConsentStatus:localConsent.reasonCode,
    name: 'Komlan Computer Agent — Personal',
    version: '0.4.0',
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    accessScope,
    documentBackends:await documentBackends(stateDir,agentRoot),
    mode:selectedMode,
    policyProfile:activePolicyProfile,
    authorizationPolicyEnforced:selectedFull || (!explicitlyRestricted && boolValue(process.env.ENFORCE_AUTHORIZATION_PROFILE,false)),
    deviceAuthorityKey: 'personal-commands:'+process.platform+':'+os.homedir(),
    allowedRoots,
    enableProcessExecution: boolValue(process.env.ENABLE_PROCESS_EXECUTION, true),
    enableHostShell: boolValue(process.env.ENABLE_HOST_SHELL, false),
    enableTerminalApp: boolValue(process.env.ENABLE_TERMINAL_APP, true),
    enableScreenCapture: boolValue(process.env.ENABLE_SCREEN_CAPTURE, true),
    enableUiAutomation: boolValue(process.env.ENABLE_UI_AUTOMATION, false),
    enableClipboard: boolValue(process.env.ENABLE_CLIPBOARD, false),
    enableBrowserControl: boolValue(process.env.ENABLE_BROWSER_CONTROL, true),
    browserRelayUrl:await loadBrowserRelayUrl(stateDir),
    enableFaceTime: boolValue(process.env.ENABLE_FACETIME, false),
    enableDownloads: boolValue(process.env.ENABLE_DOWNLOADS, true),
    enableAppManagement: boolValue(process.env.ENABLE_APP_MANAGEMENT, true),
    enableCredentialBroker: boolValue(process.env.ENABLE_CREDENTIAL_BROKER, false),
    enableMailAutomation: boolValue(process.env.ENABLE_MAIL_AUTOMATION, true),
    enableAppleScript: boolValue(process.env.ENABLE_APPLESCRIPT, false),
    allowGitPush: boolValue(process.env.ALLOW_GIT_PUSH, false),
    allowNetworkCommands: boolValue(process.env.ALLOW_NETWORK_COMMANDS, false),
    allowCoordinateClicks: boolValue(process.env.ALLOW_COORDINATE_CLICKS, false),
    allowFaceTimeCalls: boolValue(process.env.ALLOW_FACETIME_CALLS, false),
    allowAppUpdates: boolValue(process.env.ALLOW_APP_UPDATES, false),
    allowAppInstalls: boolValue(process.env.ALLOW_APP_INSTALLS, false),
    allowUnsignedApps: boolValue(process.env.ALLOW_UNSIGNED_APPS, false),
    allowMailSend: boolValue(process.env.ALLOW_MAIL_SEND, false),
    allowInsecureHttpDownloads: boolValue(process.env.ALLOW_INSECURE_HTTP_DOWNLOADS, false),
    quarantineDownloads: boolValue(process.env.QUARANTINE_DOWNLOADS, true),
    allowCatastrophic: boolValue(process.env.ALLOW_CATASTROPHIC, false),
    allowedExecutables: new Set((process.env.ALLOWED_EXECUTABLES ?? 'git,npm,npx,rg,node,python3,python').split(',').map((v) => v.trim()).filter(Boolean)),
    maxReadBytes: clampInt(process.env.MAX_READ_BYTES, 1024, 64 * 1024 * 1024, 2 * 1024 * 1024),
    maxWriteBytes: clampInt(process.env.MAX_WRITE_BYTES, 1024, 64 * 1024 * 1024, 4 * 1024 * 1024),
    maxDownloadBytes: clampInt(process.env.MAX_DOWNLOAD_BYTES, 1024, 32 * 1024 * 1024 * 1024, 8 * 1024 * 1024 * 1024),
    maxToolOutputBytes: clampInt(process.env.MAX_TOOL_OUTPUT_BYTES, 1024, 16 * 1024 * 1024, 2 * 1024 * 1024),
    processTimeoutMs: clampInt(process.env.PROCESS_TIMEOUT_MS, 100, 30 * 60_000, 120_000),
    processMaxConcurrent: clampInt(process.env.PROCESS_MAX_CONCURRENT, 1, 24, 6),
    processMemoryLimitMb: clampInt(process.env.PROCESS_MEMORY_LIMIT_MB, 512, 16384, os.totalmem()<=12*1024**3?2457:4096),
    processNodeHeapLimitMb: clampInt(process.env.PROCESS_NODE_HEAP_LIMIT_MB, 256, 4096, os.totalmem()<=12*1024**3?1024:2048),
    processSessionMaxLines: clampInt(process.env.PROCESS_SESSION_MAX_LINES, 100, 100_000, 5000),
    searchMaxFiles: clampInt(process.env.SEARCH_MAX_FILES, 100, 100_000, 5000),
    searchMaxFileBytes: clampInt(process.env.SEARCH_MAX_FILE_BYTES, 1024, 16 * 1024 * 1024, 1024 * 1024),
    stateDir,
    protectedRoots: [stateDir,...(release?[agentRoot,path.join(os.homedir(),'Library/Application Support/PersonalCommandsReleases'),path.join(os.homedir(),'Library/Application Support/KomlanComputerAgent')]:[])],
    killSwitchFile: path.resolve(expandHome(process.env.KILL_SWITCH_FILE ?? path.join(stateDir, 'KILL_SWITCH'))),
    auditLogFile: path.resolve(expandHome(process.env.AUDIT_LOG_FILE ?? path.join(stateDir, 'audit.jsonl'))),
    idempotencyFile: path.resolve(expandHome(process.env.IDEMPOTENCY_FILE ?? path.join(stateDir, 'idempotency.jsonl'))),
    humanVerificationGuardFile: path.resolve(expandHome(process.env.HUMAN_VERIFICATION_GUARD_FILE ?? path.join(stateDir, 'HUMAN_VERIFICATION_REQUIRED.json'))),
    idempotencyTtlHours: clampInt(process.env.IDEMPOTENCY_TTL_HOURS, 1, 168, 24),
    enforceTaskSnapshots:true,
    mcpHost: process.env.MCP_HOST ?? '127.0.0.1',
    mcpPort: clampInt(process.env.MCP_PORT, 1, 65535, 8790),
    localMcpToken: process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE ? keychainToken(process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE,process.env.LOCAL_MCP_TOKEN_KEYCHAIN_ACCOUNT ?? os.userInfo().username) : (process.env.LOCAL_MCP_TOKEN ?? '')
  };
}
