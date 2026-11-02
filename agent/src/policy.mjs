import {classifyWindowsCommand} from './platform/windows-command-policy.mjs';
import fs from 'node:fs/promises';
import {constants as fsConstants} from 'node:fs';
import path from 'node:path';
import { PolicyError } from './errors.mjs';
import {executableIdentity} from './platform/contracts.mjs';
import {ownerModeMatches} from './state-file-platform.mjs';
import {windowsPowerShellProcessSource} from './platform/windows-powershell-process.mjs';
import {isDataInspectionCommand} from './authorization/data-inspection-command.mjs';
import {isSourceFileLabelClick} from './authorization/source-file-label.mjs';
import {isNpmTestSelectorCommand} from './authorization/npm-test-selector-command.mjs';
import {classifyDirectProcess} from './authorization/direct-process-classification.mjs';
import {readVerificationRecords,verificationRecords,verificationRecordActive} from './human-verification.mjs';

const DANGEROUS_UI = /\b(send|submit|purchase|buy|pay|checkout|delete|remove|erase|deploy|publish|merge|approve|confirm|transfer|wire|withdraw|close account)\b/i;
const HUMAN_VERIFICATION_UI = /\b(captcha|hcaptcha|recaptcha|turnstile|i\s*['’]?m\s+not\s+a\s+robot|verify\s+(?:you\s+are|that\s+you\s+are)\s+human|human\s+verification)\b/i;
const HUMAN_VERIFICATION_AUTOMATION = /(?:osascript|cliclick|playwright|selenium|puppeteer|pyautogui|xdotool)[\s\S]{0,300}?(?:captcha|hcaptcha|recaptcha|turnstile|verify[^\n]{0,40}human)|(?:captcha|hcaptcha|recaptcha|turnstile|verify[^\n]{0,40}human)[\s\S]{0,300}?(?:osascript|cliclick|playwright|selenium|puppeteer|pyautogui|xdotool)/i;
const NETWORK_EXECUTABLES = new Set(['curl', 'wget', 'ssh', 'scp', 'sftp', 'ftp', 'nc', 'netcat', 'rsync']);
const SHELL_EXECUTABLES = new Set(['bash', 'zsh', 'sh', 'fish', 'cmd', 'cmd.exe', 'powershell', 'pwsh']);
const BROWSER_APPS = new Set(['Safari', 'Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge', 'Firefox']);
const CATASTROPHIC = [
  /\brm\s+-(?=[^\s]*r)(?=[^\s]*f)[^\s]+\s+(?:--\s+)?(?:\/(?:\*|\s|['\"]|$)|~(?:\/|\s|['\"]|$))/i,
  /\bdiskutil\s+(?:erase|partition|apfs\s+delete)/i,
  /\bdd\s+if=/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\blaunchctl\s+(?:unload|bootout).*system/i,
  /:\(\)\s*\{\s*:\|:\s*&\s*\};\s*:/
];
const PRIVILEGED = /(^|\s)sudo(\s|$)/i;

export function classifyCommand(command) {
  const text = String(command ?? '');
  // A recognized standalone source reader treats its patterns and paths as
  // data. Keywords in those operands do not invoke sudo, reboot or a network
  // client. The narrow parser rejects compound commands and expansion syntax.
  if (isDataInspectionCommand(text)) return { level: 'normal', reason: 'recognized standalone data inspection' };
  // The exact npm test-selector grammar likewise treats test names and file
  // paths as data. This remains side-effecting test execution under Full mode.
  if (isNpmTestSelectorCommand(text)) return { level: 'normal', reason: 'recognized npm test-selector invocation' };
  if (HUMAN_VERIFICATION_AUTOMATION.test(text)) return { level: 'human_verification', reason: 'human-verification automation is not permitted' };
  if (CATASTROPHIC.some((r) => r.test(text))) return { level: 'catastrophic', reason: 'catastrophic system command pattern' };
  if (PRIVILEGED.test(text)) return { level: 'privileged', reason: 'privilege escalation' };
  if (/\bgit\s+push\b/i.test(text)) return { level: 'external', reason: 'git push changes a remote repository' };
  if (/\b(curl|wget|ssh|scp|sftp|ftp|nc|netcat|rsync)\b/i.test(text)) return { level: 'network', reason: 'network-capable command' };
  return { level: 'normal', reason: 'no elevated risk pattern detected' };
}

// A genuine emergency stop is a declared local UI action. Legacy, malformed
// or unreadable marker state is a separate SAFETY HOLD, not evidence that the
// owner clicked Stop. Both block commands until locally resolved; an AI cannot
// clear either state by calling an MCP tool.
export async function killSwitchStatus(config) {
  try {
    const marker = await fs.lstat(config.killSwitchFile);
    const markerType = marker.isSymbolicLink() ? 'symlink' :
      marker.isFile() ? 'regular_file' : 'other';
    const modifiedAt=marker.mtime.toISOString();
    const base={active:true,ownerEmergencyStopActive:false,safetyHoldActive:true,
      reason:'UNRECOGNIZED_STOP_MARKER',markerType,modifiedAt};
    if(markerType!=='regular_file' || marker.size>2048 ||
       !ownerModeMatches(marker,0o022) ||
       (process.platform!=='win32' && typeof process.getuid==='function' &&
        marker.uid!==process.getuid()))return base;
    let content, handle;
    try {
      // No symlink-following or pathname replacement between inspection and
      // content read. A racing/foreign marker remains a safety hold.
      handle=await fs.open(config.killSwitchFile,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW??0));
      const checked=await handle.stat();
      if(!checked.isFile()||checked.dev!==marker.dev||checked.ino!==marker.ino||
         checked.size>2048||checked.uid!==marker.uid||!ownerModeMatches(checked,0o022))
        return {...base,reason:'MARKER_CHANGED_DURING_INSPECTION'};
      content=await handle.readFile({encoding:'utf8'});
    } catch {
      return {...base,reason:'MARKER_STATE_UNREADABLE'};
    } finally {
      if(handle)await handle.close().catch(()=>{});
    }
    if(content==='live-validation')
      return {...base,reason:'ORPHANED_LIVE_VALIDATION_MARKER'};
    try {
      const record=JSON.parse(content);
      if(record && !Array.isArray(record) &&
        Object.keys(record).length===5 &&
        record.version===1 &&
        record.action==='stop_ai_and_automation' &&
        record.initiatedBy==='local_control_ui' &&
        record.confirmedOnDevice===true &&
        typeof record.createdAt==='string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(record.createdAt) &&
        !Number.isNaN(Date.parse(record.createdAt))) {
          // This is a local-user preference format, not cryptographic proof
          // against untrusted programs already running as the same Mac user.
          return {...base,ownerEmergencyStopActive:true,safetyHoldActive:false,
            reason:'OWNER_UI_STOP_RECORDED'};
      }
    } catch {}
    return base;
  } catch(error) {
    if(error?.code==='ENOENT') {
      // Windows also returns ENOENT for file/child rather than ENOTDIR.
      // Distinguish a truly absent marker from an obstructed configured path.
      // Missing parents are normal before first startup; do not create them.
      let parent=path.dirname(config.killSwitchFile);
      while(true) {
        try {
          if(!(await fs.stat(parent)).isDirectory())error={code:'ENOTDIR'};
          break;
        } catch(e) {
          if(e.code!=='ENOENT'){error=e;break;}
          const next=path.dirname(parent);if(next===parent){error=e;break;}parent=next;
        }
      }
      if(error.code==='ENOENT')return {active:false,ownerEmergencyStopActive:false,safetyHoldActive:false,reason:'MARKER_ABSENT'};
    }
    const errorCode=['EACCES','EPERM','EIO','ELOOP','ENOTDIR'].includes(error?.code)
      ? error.code : 'UNKNOWN';
    return {active:true,ownerEmergencyStopActive:false,safetyHoldActive:true,
      reason:'MARKER_STATE_UNREADABLE',errorCode};
  }
}
export async function killSwitchActive(config) {
  return (await killSwitchStatus(config)).active;
}

// A local-only privacy stop blocks reads as well as writes, on every transport.
export async function assertAiAccess(config) {
  const marker = path.join(config.stateDir, 'PRIVATE_HUMAN');
  try { await fs.lstat(marker); }
  catch (error) { if (error.code === 'ENOENT') return; }
  throw new PolicyError('Private Human mode blocks AI tool access. Resume locally on the Mac.', 'PRIVATE_HUMAN_ACTIVE');
}

export async function verificationGuard(config) {
  try {
    const guards=(await readVerificationRecords(config.humanVerificationGuardFile)).filter(guard=>verificationRecordActive(guard));
    return guards.length===0?null:guards.length===1?guards[0]:{version:1,guards};
  } catch(e) { if(e.code==='ENOENT')return null;return {reason:'Human-verification state could not be read; resolve it locally before browser automation.'}; }
}

export async function classifyHostCommand(command,platform=process.platform){
  return platform==='win32'?classifyWindowsCommand(command,classifyCommand):classifyCommand(command);
}

export async function authorize(config, meta, args = {}, context = {}) {
  // Owner-authorized control-panel actions use the same existing policy as
  // other apps. A window title is not a second consent boundary.
  if(context.actorKind!=='human'&&meta.toolName!=='system.health')await assertAiAccess(config);
  if(meta.toolName!=='system.health' && !meta.emergencyControl && await killSwitchActive(config))throw new PolicyError('Kill switch active; computer access is stopped.','KILL_SWITCH_ACTIVE');
  if (config.mode === 'observe' && meta.sideEffect) throw new PolicyError('AGENT_MODE=observe permits read-only tools only.', 'MODE_READ_ONLY');

  if (meta.capability === 'process' && !config.enableProcessExecution) throw new PolicyError('Process execution is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'shell' && !config.enableHostShell) throw new PolicyError('Raw host shell is disabled. Set ENABLE_HOST_SHELL=true and AGENT_MODE=full to enable it.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'terminal_app' && !config.enableTerminalApp) throw new PolicyError('Visible Terminal.app automation is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'terminal_app' && !config.enableHostShell) throw new PolicyError('Visible Terminal.app command execution also requires ENABLE_HOST_SHELL=true.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'screen' && !config.enableScreenCapture) throw new PolicyError('Screen capture is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'ui' && !config.enableUiAutomation) throw new PolicyError('UI automation is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'clipboard' && !config.enableClipboard) throw new PolicyError('Clipboard access is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'browser' && !config.enableBrowserControl) throw new PolicyError('Browser control is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'facetime' && !config.enableFaceTime) throw new PolicyError('FaceTime automation is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'download' && !config.enableDownloads) throw new PolicyError('Direct downloads are disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'app_manage' && !config.enableAppManagement) throw new PolicyError('Application management is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'credential' && !config.enableCredentialBroker) throw new PolicyError('Local Keychain credential broker is disabled.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'mail' && !config.enableMailAutomation) throw new PolicyError('Mail.app automation is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'messages' && !config.enableUiAutomation) throw new PolicyError('Messages UI automation is disabled locally.', 'CAPABILITY_DISABLED');
  if (meta.capability === 'applescript' && !config.enableAppleScript) throw new PolicyError('Generic AppleScript automation is disabled locally.', 'CAPABILITY_DISABLED');

  // Typed elevated jobs reuse the same live policy gate during lease renewal.
  // A privilege token does not override a permission revoked after dispatch.
  if(meta.toolName==='system.maintenance.run'&&args.plan==='admin_operation'){
    if(args.adminOperation?.kind==='network_adapter'&&config.allowNetworkCommands!==true)
      throw new PolicyError('Network administration is disabled by the current owner policy.','NETWORK_COMMANDS_DISABLED');
    if(args.adminOperation?.kind==='driver_package_remove'&&config.enableAppManagement!==true)
      throw new PolicyError('Driver package management is disabled by the current owner policy.','APP_MANAGEMENT_DISABLED');
  }

  if (meta.risk === 'full' && config.mode !== 'full') throw new PolicyError('This operation requires AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
  if (meta.risk === 'catastrophic' && !(config.mode === 'full' && config.allowCatastrophic)) throw new PolicyError('Catastrophic operations are disabled.', 'CATASTROPHIC_DISABLED');
  if (meta.risk === 'external' && !config.allowGitPush) throw new PolicyError('Remote write is disabled unless ALLOW_GIT_PUSH=true.', 'REMOTE_WRITE_DISABLED');

  // A detected CAPTCHA/human-verification step becomes a hard browser-automation pause.
  // The user completes it manually, then browser.verification_status can clear the guard.
  if (meta.sideEffect && !meta.bypassVerificationGuard) {
    const guard = await verificationGuard(config);
    const targetApp = String(args.expectedApp ?? args.app ?? '');
    const differentNativeProcess=guard&&['browser.navigate','browser.switch_tab','browser.open_url'].includes(meta.toolName)&&Number.isSafeInteger(args.expectedPid)&&typeof args.expectedProcessStart==='string'&&verificationRecords(guard).every(record=>Number.isSafeInteger(record.processId)&&typeof record.processStart==='string'&&(args.expectedPid!==record.processId||args.expectedProcessStart!==record.processStart||typeof args.windowId==='string'&&typeof args.tabId==='string'&&typeof record.windowId==='string'&&typeof record.tabId==='string'&&(args.windowId!==record.windowId||args.tabId!==record.tabId)));
    if (guard && !differentNativeProcess && ((meta.capability === 'browser') || (['ui','credential'].includes(meta.capability) && BROWSER_APPS.has(targetApp)))) {
      throw new PolicyError('Browser automation is paused because a human-verification challenge was detected. Complete it manually, then call browser.verification_status again.', 'HUMAN_VERIFICATION_REQUIRES_HUMAN', guard);
    }
  }

  if (meta.capability === 'terminal_app') {
    if (config.mode !== 'full') throw new PolicyError('Visible Terminal.app execution requires AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    const classification = await classifyHostCommand(args.command ?? '',(config.platform??process.platform));
    if (classification.level === 'human_verification') throw new PolicyError(`Blocked: ${classification.reason}.`, 'HUMAN_VERIFICATION_REQUIRES_HUMAN');
    if (classification.level === 'catastrophic' && !config.allowCatastrophic) throw new PolicyError(`Blocked: ${classification.reason}.`, 'CATASTROPHIC_DISABLED');
    if (classification.level === 'network' && !config.allowNetworkCommands) throw new PolicyError(`Blocked: ${classification.reason}.`, 'NETWORK_COMMAND_DISABLED');
    if (classification.level === 'external' && !config.allowGitPush) throw new PolicyError(`Blocked: ${classification.reason}.`, 'REMOTE_WRITE_DISABLED');
    if (classification.level === 'privileged' && !config.allowCatastrophic) throw new PolicyError('sudo/privileged Terminal.app commands require ALLOW_CATASTROPHIC=true.', 'PRIVILEGED_DISABLED');
  }

  if (meta.capability === 'shell') {
    if (config.mode !== 'full') throw new PolicyError('Raw host shell is available only in AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    const classification = await classifyHostCommand(args.command ?? args.text ?? '',(config.platform??process.platform));
    if (classification.level === 'human_verification') throw new PolicyError(`Blocked: ${classification.reason}.`, 'HUMAN_VERIFICATION_REQUIRES_HUMAN');
    if (classification.level === 'catastrophic' && !config.allowCatastrophic) throw new PolicyError(`Blocked: ${classification.reason}.`, 'CATASTROPHIC_DISABLED');
    if (classification.level === 'network' && !config.allowNetworkCommands) throw new PolicyError(`Blocked: ${classification.reason}.`, 'NETWORK_COMMAND_DISABLED');
    if (classification.level === 'external' && !config.allowGitPush) throw new PolicyError(`Blocked: ${classification.reason}.`, 'REMOTE_WRITE_DISABLED');
    if (classification.level === 'privileged' && !config.allowCatastrophic) throw new PolicyError('sudo/privileged shell commands require ALLOW_CATASTROPHIC=true.', 'PRIVILEGED_DISABLED');
  }

  if (meta.capability === 'applescript') {
    if (config.mode !== 'full') throw new PolicyError('Generic AppleScript requires AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    const script = String(args.script ?? '');
    if (HUMAN_VERIFICATION_UI.test(script)) throw new PolicyError('AppleScript cannot be used to solve or bypass CAPTCHA/human-verification challenges.', 'HUMAN_VERIFICATION_REQUIRES_HUMAN');
    if (/\bdo\s+shell\s+script\b/i.test(script)) {
      if (!config.enableHostShell) throw new PolicyError('AppleScript do shell script requires ENABLE_HOST_SHELL=true.', 'CAPABILITY_DISABLED');
      const classification = classifyCommand(script);
      if (classification.level === 'catastrophic' && !config.allowCatastrophic) throw new PolicyError(`Blocked AppleScript shell action: ${classification.reason}.`, 'CATASTROPHIC_DISABLED');
      if (classification.level === 'network' && !config.allowNetworkCommands) throw new PolicyError(`Blocked AppleScript shell action: ${classification.reason}.`, 'NETWORK_COMMAND_DISABLED');
      if (classification.level === 'privileged' && !config.allowCatastrophic) throw new PolicyError('Privileged AppleScript shell commands require ALLOW_CATASTROPHIC=true.', 'PRIVILEGED_DISABLED');
    }
  }

  if (meta.capability === 'process' && meta.rawProcess) {
    const executable = executableIdentity(args.executable);
    const allowlisted=[...config.allowedExecutables].some(x=>executableIdentity(x)===executable);
    if (!allowlisted && !(config.mode==='full' && config.allowUnlistedExecutables===true)) throw new PolicyError(`Executable not in ALLOWED_EXECUTABLES: ${executable}`, 'EXECUTABLE_DENIED');
    const direct=classifyDirectProcess(args.executable,args.args,{cwd:args.cwd,platform:config.platform??process.platform});
    if(direct.level==='catastrophic'&&!config.allowCatastrophic)throw new PolicyError('Catastrophic direct process operation is disabled.','CATASTROPHIC_DISABLED');
    if(direct.level==='privileged'&&!config.allowCatastrophic)throw new PolicyError('Privileged direct process operation is disabled.','PRIVILEGED_DISABLED');
    if (SHELL_EXECUTABLES.has(executable)) {
      if(executable!=='powershell')throw new PolicyError(`General-purpose shell denied from process tools: ${executable}`, 'EXECUTABLE_DENIED');
      const command=await windowsPowerShellProcessSource(config,args);
      // Reuse the same Full/host-shell, privacy, Stop and command checks as
      // shell.exec. The allowlist never grants administrator elevation.
      await authorize(config,{...meta,capability:'shell',rawProcess:false},{command},context);
    }
    if (NETWORK_EXECUTABLES.has(executable) && !config.allowNetworkCommands) throw new PolicyError(`Network executable disabled: ${executable}`, 'NETWORK_COMMAND_DISABLED');
    if (executable === 'git' && Array.isArray(args.args) && args.args[0] === 'push' && !config.allowGitPush) throw new PolicyError('git push is disabled unless ALLOW_GIT_PUSH=true.', 'REMOTE_WRITE_DISABLED');
  }

  if (meta.capability === 'ui' && meta.sideEffect) {
    const label = `${args.name ?? ''} ${args.title ?? ''} ${args.label ?? ''} ${args.item ?? ''} ${args.subitem ?? ''}`;
    if (HUMAN_VERIFICATION_UI.test(label)&&!isSourceFileLabelClick(meta,args,config.platform??process.platform)) throw new PolicyError('CAPTCHA/human-verification interaction must be completed manually.', 'HUMAN_VERIFICATION_REQUIRES_HUMAN');
    if (meta.coordinate && !config.allowCoordinateClicks) throw new PolicyError('Coordinate clicking is disabled locally.', 'COORDINATE_CLICK_DISABLED');
    if (config.mode === 'developer') {
      if (!meta.allowWithoutTarget && !args.expectedApp) throw new PolicyError('Developer mode requires expectedApp for UI side effects.', 'TARGET_REQUIRED');
      if (meta.coordinate && !config.allowCoordinateClicks) throw new PolicyError('Coordinate clicking is disabled; use semantic UI tools or enable ALLOW_COORDINATE_CLICKS.', 'COORDINATE_CLICK_DISABLED');
      if (DANGEROUS_UI.test(label)) throw new PolicyError(`Potentially consequential UI action requires AGENT_MODE=full: ${label.trim()}`, 'FULL_MODE_REQUIRED');
    }
  }

  if (meta.capability === 'app_manage' && meta.sideEffect) {
    if (meta.appAction === 'update') {
      if (config.mode !== 'full') throw new PolicyError('Application updates require AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
      if (!config.allowAppUpdates) throw new PolicyError('Application updates are disabled unless ALLOW_APP_UPDATES=true.', 'APP_UPDATES_DISABLED');
    }
    if (meta.appAction === 'install') {
      if (config.mode !== 'full') throw new PolicyError('Application installs require AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
      if (!config.allowAppInstalls) throw new PolicyError('Application installs are disabled unless ALLOW_APP_INSTALLS=true.', 'APP_INSTALLS_DISABLED');
      if (args.scope === 'system' && !config.allowAppInstalls) throw new PolicyError('System application installs are disabled.', 'APP_INSTALLS_DISABLED');
    }
  }

  if (meta.capability === 'credential' && meta.sideEffect) {
    if (config.mode !== 'full') throw new PolicyError('Credential filling requires AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    if (!args.expectedApp) throw new PolicyError('Credential filling requires expectedApp.', 'TARGET_REQUIRED');
    if (BROWSER_APPS.has(String(args.expectedApp)) && !args.expectedOrigin) throw new PolicyError('Browser credential filling requires expectedOrigin so the secret cannot be pasted into a lookalike site.', 'ORIGIN_REQUIRED');
  }

  if (meta.capability === 'mail' && meta.mailAction === 'send') {
    if (config.mode !== 'full') throw new PolicyError('Sending email requires AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    if (!config.allowMailSend) throw new PolicyError('Mail sending is disabled unless ALLOW_MAIL_SEND=true.', 'EXTERNAL_COMMUNICATION_DISABLED');
  }

  if(meta.capability==='messages'&&meta.sideEffect&&config.mode!=='full')
    throw new PolicyError('Changing or sending Messages requires existing Full Control.','FULL_MODE_REQUIRED');

  if (meta.capability === 'facetime' && meta.sideEffect) {
    if (config.mode !== 'full') throw new PolicyError('FaceTime actions require AGENT_MODE=full.', 'FULL_MODE_REQUIRED');
    // Preparing an unsent recipient is not placing a call. Permit it under
    // existing Full Control, but retain the separate call-action setting
    // for confirm, answer, decline and end. Only registry-owned metadata
    // can mark this operation as a preparation.
    if (meta.facetimeAction !== 'prepare' && !config.allowFaceTimeCalls)
      throw new PolicyError('FaceTime call actions are disabled unless ALLOW_FACETIME_CALLS=true.', 'EXTERNAL_COMMUNICATION_DISABLED');
  }
}

export function policySummary(config) {
  return {
    mode: config.mode,
    accessScope: config.accessScope,
    allowedRoots: config.allowedRoots,
    enableProcessExecution: config.enableProcessExecution,
    enableHostShell: config.enableHostShell,
    allowedExecutables: [...(config.allowedExecutables??[])].sort(),
    enableTerminalApp: config.enableTerminalApp,
    enableScreenCapture: config.enableScreenCapture,
    enableUiAutomation: config.enableUiAutomation,
    enableClipboard: config.enableClipboard,
    enableBrowserControl: config.enableBrowserControl,
    enableFaceTime: config.enableFaceTime,
    enableDownloads: config.enableDownloads,
    enableAppManagement: config.enableAppManagement,
    enableCredentialBroker: config.enableCredentialBroker,
    enableMailAutomation: config.enableMailAutomation,
    enableAppleScript: config.enableAppleScript,
    allowGitPush: config.allowGitPush,
    allowNetworkCommands: config.allowNetworkCommands,
    allowCoordinateClicks: config.allowCoordinateClicks,
    allowFaceTimeCalls: config.allowFaceTimeCalls,
    allowAppUpdates: config.allowAppUpdates,
    allowAppInstalls: config.allowAppInstalls,
    allowUnsignedApps: config.allowUnsignedApps,
    allowMailSend: config.allowMailSend,
    allowInsecureHttpDownloads: config.allowInsecureHttpDownloads,
    quarantineDownloads: config.quarantineDownloads,
    allowCatastrophic: config.allowCatastrophic,
    humanVerificationPolicy: 'detect-and-handoff-only; no automated CAPTCHA solving',
    killSwitchFile: config.killSwitchFile
  };
}
