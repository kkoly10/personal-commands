import fs from 'node:fs/promises';
import path from 'node:path';
import { assertAllowedPath } from '../path-policy.mjs';
import { AgentError, PolicyError } from '../errors.mjs';
import { nativeUI } from '../native-ui.mjs';
import {macExecFile as execFile} from './mac-exec.mjs';
import {CONTROL_APP_NAME,isPersonalControlAppName,installedControlBundle,exactControlLaunchPath} from '../authorization/control-app-launch.mjs';
import {diagnoseApplication,assertRecoverableApplication} from '../app-process-diagnostics.mjs';
import {captureImageResult} from './screen-preview.mjs';
import {setVerifiedText} from './verified-text.mjs';
import {MAC_BROWSER_IDENTITIES} from './mac-app-instances.mjs';
import {focusMacAppInstance} from './mac-browser-routing.mjs';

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

export function targetedMenuScript(args,target) {
  if(!Number.isSafeInteger(target?.pid)||target.pid<=1)throw new AgentError('Exact menu process is required.','APP_PID_REQUIRED');
  const menu=appleQuote(args.menu),item=appleQuote(args.item);
  const select=args.subitem
    ? `tell menu item "${item}"\ntell menu 1\nclick menu item "${appleQuote(args.subitem)}"\nend tell\nend tell`
    : `click menu item "${item}"`;
  const windowCheck=args.expectedWindow
    ? `if not (name of front window contains "${appleQuote(args.expectedWindow)}") then error "Menu window changed"\n`
    : '';
  // Preserve the PID query as a reference. Assigning its evaluated process
  // object makes System Events coerce same-name instances back to a name.
  return `tell application "System Events"\nset chosen to a reference to (first application process whose unix id is ${target.pid})\nif (unix id of chosen) is not ${target.pid} then error "Menu PID changed"\nif not frontmost of chosen then error "Menu process changed"\ntell chosen\n${windowCheck}tell menu bar 1\ntell menu bar item "${menu}"\ntell menu "${menu}"\n${select}\nend tell\nend tell\nend tell\nend tell\nend tell`;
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
    return captureImageResult(target,{returnBase64:args.returnBase64===true,maxReadBytes:config.maxReadBytes,run:execFile});
  }

  async function snapshot(args) {
    requireMac();
    const result=await nativeUI({...args,action:'snapshot',app:args.expectedApp}),limit=args.maxElements??300;
    return {...result,truncated:result.count>=limit,enumeration:{scope:'PROVIDER_ACCESSIBILITY_TREE_FOR_ONE_WINDOW',limit,atLimit:result.count>=limit,completeApplicationData:false}};
  }

  async function focusApp(args) {
    requireMac();
    if(isPersonalControlAppName(args.app)) {
      if(args.expectedPid!==undefined||args.expectedProcessStart!==undefined||args.windowId!==undefined)throw new PolicyError('Installed Control launch does not accept browser-instance selectors.','CONTROL_INSTANCE_TARGET_UNSUPPORTED');
      const bundle=await installedControlBundle(config);
      if(!bundle) throw new PolicyError('Installed Personal Commands control app could not be verified.','CONTROL_APP_UNAVAILABLE');
      await execFile('/usr/bin/open',['-a',bundle]);
      return frontmost();
    }
    // Opening or activating an application by name can select another Chrome
    // root. This path never sends a name-based event or calls native first().
    if(Object.hasOwn(MAC_BROWSER_IDENTITIES,args.app)||args.expectedPid!==undefined||args.expectedProcessStart!==undefined||args.windowId!==undefined)return focusMacAppInstance(args,{commandRunner:execFile});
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
    return setVerifiedText({...args,killSwitchFile:config.killSwitchFile},nativeUI);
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
    // Native AppKit enumeration survives transient Apple Events (-600) errors
    // when a GUI process disappears during app inventory.
    const result=await nativeUI({action:'app_list'});
    return {apps:result.apps,provider:result.provider};
  }

  async function appOpen(args) {
    requireMac();
    if(isPersonalControlAppName(args.app)) {
      const bundle=await installedControlBundle(config);
      if(!bundle) throw new PolicyError('Installed Personal Commands control app could not be verified.','CONTROL_APP_UNAVAILABLE');
      // Launching the window is a normal AI action. Subsequent owner-requested
      // settings input uses the existing runtime policy like other apps.
      await execFile('/usr/bin/open',['-a',bundle],{timeoutMs:15000});
      return { opened:true, app:CONTROL_APP_NAME, permissionChanged:false };
    }
    const requested=String(args.app);
    const chrome=requested==='Google Chrome';
    const recoveries=[];
    // A stale CoreServicesUIAgent warning may block browser UI even after
    // the Chrome process is restarted. Clear only precisely verified Chrome
    // crash/nonresponding alerts with their harmless OK action.
    if(chrome) {
      try {recoveries.push(await nativeUI({action:'dismiss_stale_chrome_dialogs',killSwitchFile:config.killSwitchFile}));}
      catch(error){recoveries.push({unavailable:error.code??'RECOVERY_UNAVAILABLE'});}
    }
    await execFile('/usr/bin/open', ['-a', requested], { timeoutMs: 15000 });
    if(chrome) {
      try {recoveries.push(await nativeUI({action:'dismiss_stale_chrome_dialogs',killSwitchFile:config.killSwitchFile}));}
      catch(error){recoveries.push({unavailable:error.code??'RECOVERY_UNAVAILABLE'});}
      const front=await frontmost().catch(()=>({}));
      return {opened:true,app:requested,
        windowVerified:front.app===requested&&Boolean(front.window),
        staleChromeDialogs:recoveries};
    }
    return { opened: true, app: requested };
  }

  async function appDiagnose(args) {
    requireMac();
    const data=await execFile('/bin/ps',['-axo','pid=,ppid=,stat=,comm='],{timeoutMs:5000});
    return diagnoseApplication(data.stdout,args.app);
  }

  async function appQuit(args) {
    requireMac();
    const before=await appDiagnose(args);
    if (!before.running) return {app:before.app,quitRequested:false,confirmedExit:true,alreadyStopped:true};
    const target=assertRecoverableApplication(before,args.expectedPid??before.processes[0]?.pid);
    // A stopped main process cannot consume Apple Events. Resume only
    // the exact process, never its group or all applications.
    if (target.suspended) process.kill(target.pid,'SIGCONT');
    const app=appleQuote(before.app);
    try {
      await execFile('/usr/bin/osascript',['-e','tell application "'+app+'" to quit'],{timeoutMs:6000});
    } catch (error) {
      throw new AgentError('Normal application quit failed or timed out; use app.diagnose before further recovery.',
        'APP_QUIT_UNRESPONSIVE',{app:before.app,pid:target.pid,cause:error.code??'UNKNOWN'});
    }
    for (let i=0;i<6;i++) {
      const after=await appDiagnose(args);
      if (!after.processes.some(p=>p.pid===target.pid))
        return {app:before.app,pid:target.pid,quitRequested:true,confirmedExit:true,resumedBeforeQuit:target.suspended};
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    return {app:before.app,pid:target.pid,quitRequested:true,confirmedExit:false,reason:'APP_EXIT_NOT_CONFIRMED'};
  }

  async function appRecover(args) {
    requireMac();
    const action=String(args.action??'resume');
    if (!['resume','quit','force_quit'].includes(action))
      throw new AgentError('Invalid recovery action.','APP_ACTION_INVALID');
    const before=await appDiagnose(args);
    // Signals target an explicit reverified PID. Apple Events quit remains
    // name-based and must still reject multiple matching application processes.
    const target=assertRecoverableApplication(before,args.expectedPid,{allowExactPidAmongMultiple:action!=='quit'});
    if (action==='quit') return appQuit({app:before.app,expectedPid:target.pid});
    // A force quit must be a separately classified exceptional action.
    if (action==='force_quit' && args.force!==true)
      throw new AgentError('Explicit force flag required.','APP_FORCE_CONFIRMATION_REQUIRED');
    const now=await appDiagnose(args);
    assertRecoverableApplication(now,target.pid,{allowExactPidAmongMultiple:true});
    process.kill(target.pid,action==='force_quit'?'SIGKILL':'SIGCONT');
    const after=await appDiagnose(args);
    return {app:before.app,pid:target.pid,action,
      signalRequested:action==='force_quit'?'SIGKILL':'SIGCONT',
      running:after.processes.some(p=>p.pid===target.pid),
      verifiedStop:action==='force_quit'&&!after.processes.some(p=>p.pid===target.pid),
      note:action==='resume'?'Signal sent; check responsiveness with an independent UI/browser probe.':undefined};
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
    const target=await assertTarget(args);
    const script=targetedMenuScript(args,target);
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

  return { frontmost, screenCapture, snapshot, focusApp, focusElement, clickElement, setText, typeText, key, clickCoordinates, menuClick, scroll, clipboardRead, clipboardWrite, appList, appOpen, appOpenPath, appQuit, appDiagnose, appRecover };
}
