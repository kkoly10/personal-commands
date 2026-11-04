import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {assertAllowedPath,assertNoProtectedDescendants} from '../path-policy.mjs';
import {AgentError} from '../errors.mjs';
import {windowsBrowserProviders} from './windows-browser.mjs';
import {windowsExtendedProviders} from './windows-extended.mjs';
import {nativeBundleMetadata} from './windows-native-bundle.mjs';
import {savedCaptureResult} from '../tools/saved-capture-result.mjs';
import {windowsPowerShellChildEnv} from './windows-powershell-environment.mjs';
import {normalizeWindowsInventory} from './windows-inventory.mjs';

export async function windowsHelper(name,input,args=[]){
  if(process.platform!=='win32')throw new AgentError('Windows required.','WINDOWS_REQUIRED');
  const script=fileURLToPath(new URL(`../../native/windows/${name}.ps1`,import.meta.url));
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:windowsPowerShellChildEnv(exe)});
    let out='',err='';const timer=setTimeout(()=>{child.kill();reject(new AgentError('Windows helper timed out.','WINDOWS_HELPER_TIMEOUT'));},30000);
    child.stdout.on('data',d=>{out+=d;if(out.length>12*1024*1024)child.kill();});child.stderr.on('data',d=>{if(err.length<4096)err+=d;});
    child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('close',code=>{clearTimeout(timer);if(code===0)resolve(out.trim());else reject(new AgentError('Windows helper failed.',err.includes('DESKTOP')?'WINDOWS_DESKTOP_UNAVAILABLE':'WINDOWS_HELPER_FAILED'));});
    child.stdin.on('error',()=>{});child.stdin.end(input);
  });
}
export function windowsProviders(config,{desktop=windowsDesktop,platform=process.platform}={}){
  if(platform!=='win32')return [];
  const actions={'app.list':'app_list','app.open':'open','app.open_path':'open_path','app.quit':'quit','app.diagnose':'diagnose','ui.frontmost':'frontmost','ui.snapshot':'snapshot','ui.focus_app':'focus_app','ui.click_element':'press','ui.focus_element':'focus','ui.set_text':'set_text','ui.type':'type','ui.key':'key','ui.click_coordinates':'click_coordinates','ui.scroll':'scroll','clipboard.read':'clipboard_read','clipboard.write':'clipboard_write'};
  const system={'system.processes':'processes','system.storage':'storage','system.resources':'resources','system.battery':'battery','system.volumes':'storage','app.inventory':'inventory','app.inspect_signature':'signature','filesystem.trash':'trash'};
  const bundle=nativeBundleMetadata(),extended=bundle!==null;
  const targeting=bundle?.desktopFeatures?.includes('exact-window-v2')?
    'Explicit expectedWindowNumber selects that window for a background snapshot and activates it inside input actions. Snapshot/window bounds use physical_screen_pixels; activation preserves maximized size.':
    'This older native build inspects and acts on the foreground window: call ui.focus_app with an exact PID/window first, then refresh ui.snapshot.';
  const passwordInput=bundle?.desktopFeatures?.includes('authorized-password-input-v1')?'Effective Full Control permits password entry with acknowledgement only; password values remain excluded from snapshots and readback.':'';
  const legacyCompatible=new Set(['settings.open','system.update_check','system.eject_volume','app.update_check','app.update','app.update_all']);
  return [...windowsExtendedProviders(config,{desktop}).filter(p=>extended||legacyCompatible.has(p.tool)),...windowsBrowserProviders(config,{processIdentity:async pid=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'process_identity',pid}))),profileOccupants:async (browser,profile)=>JSON.parse(await windowsHelper('system',JSON.stringify({action:'browser_profile_occupants',browser,profile})))}),...Object.entries(system).map(([tool,action])=>({tool,platform:'win32',description:`Windows native ${tool}. Reads actual Windows system state; filesystem.trash uses the Recycle Bin.`,execute:async args=>{
    if(args.path){const target=await assertAllowedPath(args.path,config,{mustExist:true});if(action==='trash')assertNoProtectedDescendants(target,config);args={...args,path:target};}
    const result=JSON.parse(await windowsHelper('system',JSON.stringify({...args,limit:args.limit??100,action})));
    return action==='inventory'?normalizeWindowsInventory(result):result;
  }})),...Object.entries(actions).map(([tool,action])=>({tool,platform:'win32',...(tool.startsWith('ui.')?{inputProperties:{...(['ui.click_element','ui.focus_element','ui.set_text'].includes(tool)?{elementId:{type:'string',minLength:1,maxLength:500}}:{}),expectedWindow:{type:'string'},expectedPid:{type:'integer',minimum:1},expectedWindowNumber:{type:'integer',minimum:1},...(tool==='ui.click_coordinates'?{button:{type:'string',enum:['left','right','middle']},clickCount:{type:'integer',minimum:1,maximum:2},dragTo:{type:'object',required:['x','y'],properties:{x:{type:'integer'},y:{type:'integer'}},additionalProperties:false}}:{})}}:{}),description:tool.startsWith('ui.')?`Windows ${tool}. Inspect ui.snapshot before input; bind expectedPid and expectedWindowNumber. ${['ui.click_element','ui.focus_element','ui.set_text'].includes(tool)?'Use its elementId to select the exact control.':''} ${tool==='ui.click_element'?'This semantically invokes/selects/toggles/expands a control; use ui.focus_element for an Edit field such as a browser address bar. ':''}${targeting} ${['ui.set_text','ui.type'].includes(tool)?passwordInput:''} Snapshot partial/providerIssues identify unreadable controls or properties; missing geometry is not an input coordinate. Snapshot secureInput is a boolean control-type flag; protected contents are excluded. Reinspect after changes. Keyboard modifiers: control=Ctrl, command=Windows, option=Alt. Input acknowledgement alone does not verify the application outcome.`:tool.startsWith('clipboard.')?`Windows ${tool} for plain text. This tool accepts only its declared schema fields; it does not take UI target identifiers.`:`Windows ${tool}. App identities are executable names from app.list; use only the identifiers supported by this tool schema. Opening an app is not proof that its document is ready.`,execute:async (args,context={})=>{
    if(tool==='app.open_path')args={...args,path:await assertAllowedPath(args.path,config,{mustExist:true})};
    return desktop({...args,action,...(['set_text','type'].includes(action)?{allowPasswordInput:context.effectiveConfig?.mode==='full'}:{})});
  }})),{tool:'screen.capture',platform:'win32',description:'Capture the visible Windows desktop to an original PNG in an allowed root. Returns its digest and physical-pixel geometry. If returnBase64 requests an oversized image, capture still succeeds with inlineAvailable:false and a digest-bound filesystem.read continuation; no resized inline preview is promised. This is the composited desktop, so overlapping windows may cover the selected app. It does not capture protected desktops.',execute:async args=>{
    const target=await assertAllowedPath(args.path,config,{mustExist:false});
    await fs.mkdir(path.dirname(target),{recursive:true});
    const size=JSON.parse(await windowsHelper('capture',JSON.stringify({path:target})));
    return savedCaptureResult(target,{returnBase64:args.returnBase64===true,maxReadBytes:config.maxReadBytes,...size});
  }}];
}

export async function windowsDesktop(input,{timeoutMs=20000,spawnImpl=spawn}={}){
 const exe=fileURLToPath(new URL('../../bin/windows/DesktopAgent.exe',import.meta.url));
 return new Promise((resolve,reject)=>{
  const child=spawnImpl(exe,[],{windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',ended=false;
  const finish=(error,result)=>{if(ended)return;ended=true;clearTimeout(timer);error?reject(error):resolve(result);};
  const timer=setTimeout(()=>{child.kill();finish(new AgentError('Windows action timed out. Inspect the app before retrying.','WINDOWS_ACTION_OUTCOME_UNCERTAIN'));},timeoutMs);
  child.stdout.on('data',d=>{out+=d;if(Buffer.byteLength(out)>4*1024*1024){child.kill();finish(new AgentError('Windows output exceeded limit.','WINDOWS_OUTPUT_TOO_LARGE'));}});
  child.stderr.on('data',()=>{});child.on('error',e=>finish(new AgentError('Build the Windows native provider before starting the agent.',e.code==='ENOENT'?'WINDOWS_PROVIDER_NOT_BUILT':'WINDOWS_PROVIDER_START_FAILED')));
  child.on('close',code=>{try{const value=JSON.parse(out.trim().replace(/^\uFEFF/,''));if(code!==0||value.error){
    const nativeType=value.error?.type;
    const details=value.error?.code==='WINDOWS_NATIVE_FAILED'&&typeof nativeType==='string'&&/^[A-Za-z][A-Za-z0-9]{0,79}$/.test(nativeType)?{nativeType}:undefined;
    finish(new AgentError('Windows action failed.',value.error?.code??'WINDOWS_NATIVE_FAILED',details));
   }else finish(null,value);}catch{finish(new AgentError('Windows provider returned no valid result.','WINDOWS_NATIVE_FAILED'));}});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));
 });
}
