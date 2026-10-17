import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {macExecFile as execFile} from './mac-exec.mjs';
import { assertAllowedPath, assertNoProtectedDescendants } from '../path-policy.mjs';
import { AgentError } from '../errors.mjs';
import {validateZip} from '../zip-validation.mjs';
import {parseSwapUsage,parseTopMemoryProcesses,resourceWarnings} from '../resource-diagnostics.mjs';

// df / reports the sealed macOS system volume, not user-writable Data usage.
// Parse one exact mount rather than inferring usage from a similarly named volume.
export function parseDfStorage(output, requestedMount) {
  const entries=String(output).split(/\r?\n/).slice(1);
  for(const line of entries) {
    const p=line.trim().match(/^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+%)\s+\d+\s+\d+\s+\d+%\s+(.+)$/);
    if (!p || p[6] !== requestedMount) continue;
    return {filesystem:p[1],totalBytes:Number(p[2])*1024,usedBytes:Number(p[3])*1024,
      availableBytes:Number(p[4])*1024,capacity:p[5],mount:p[6],
      accounting:requestedMount==='/System/Volumes/Data'?'user_data_volume':'root_volume_fallback'};
  }
  throw new AgentError('Disk statistics did not identify the expected mounted volume.','STORAGE_PARSE_FAILED');
}

const PANES={
  general:'x-apple.systempreferences:com.apple.systempreferences.GeneralSettings',
  appearance:'x-apple.systempreferences:com.apple.Appearance-Settings.extension',
  accessibility:'x-apple.systempreferences:com.apple.Accessibility-Settings.extension',
  privacy:'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension',
  network:'x-apple.systempreferences:com.apple.Network-Settings.extension',
  wifi:'x-apple.systempreferences:com.apple.wifi-settings-extension',
  bluetooth:'x-apple.systempreferences:com.apple.BluetoothSettings',
  display:'x-apple.systempreferences:com.apple.Displays-Settings.extension',
  sound:'x-apple.systempreferences:com.apple.Sound-Settings.extension',
  battery:'x-apple.systempreferences:com.apple.Battery-Settings.extension',
  keyboard:'x-apple.systempreferences:com.apple.Keyboard-Settings.extension',
  trackpad:'x-apple.systempreferences:com.apple.Trackpad-Settings.extension',
  users:'x-apple.systempreferences:com.apple.Users-Groups-Settings.extension',
  updates:'x-apple.systempreferences:com.apple.Software-Update-Settings.extension'
};

export function parseAudioSettings(raw){
  const input=String(raw);
  const level=input.match(/(?:^|,)\s*output volume:\s*(\d+)(?=,|$)/);
  const muted=input.match(/(?:^|,)\s*output muted:\s*(true|false)(?=,|$)/);
  if(!level||!muted)throw new AgentError('macOS audio settings could not be verified.','VOLUME_STATE_UNVERIFIED');
  return {percent:Number(level[1]),muted:muted[1]==='true'};
}

export function createExtendedSystemTools(config, {notificationRunner=execFile,volumeRunner=execFile}={}){
  function requireMac(){if(process.platform!=='darwin')throw new AgentError('This tool currently requires macOS.','MACOS_REQUIRED');}
  async function settingsOpen(args={}){requireMac();const pane=String(args.pane??'').toLowerCase();if(pane&&PANES[pane]){const r=await execFile('/usr/bin/open',[PANES[pane]],{allowFailure:true});if(r.code!==0)await execFile('/usr/bin/open',['-a','System Settings']);}else await execFile('/usr/bin/open',['-a','System Settings']);return{opened:true,pane:pane||null,knownPane:Boolean(PANES[pane])};}
  async function storage(){
    requireMac();
    const data='/System/Volumes/Data';
    const mount=await fs.stat(data).then(s=>s.isDirectory()?data:'/').catch(()=>'/');
    const r=await execFile('/bin/df',['-k',mount]);
    return parseDfStorage(r.stdout,mount);
  }
  async function resourceHealth(){
    requireMac();
    // Bounded diagnostic. top's MEM is explicitly reported as accounting,
    // not summed physical RAM or proof of a memory leak.
    const data='/System/Volumes/Data';
    const [df,swap,top]=await Promise.all([
      execFile('/bin/df',['-k',data],{timeoutMs:6000}),
      execFile('/usr/sbin/sysctl',['vm.swapusage'],{timeoutMs:6000}),
      execFile('/usr/bin/top',['-l','1','-n','12','-o','mem','-stats','pid,command,mem,cpu'],{timeoutMs:10000})
    ]);
    const disk=parseDfStorage(df.stdout,data);
    const swapUsage=parseSwapUsage(swap.stdout);
    const consumers=parseTopMemoryProcesses(top.stdout);
    const ramTotalMiB=Math.round(os.totalmem()/1024**2);
    return {ramTotalMiB,ramUnusedMiB:Math.round(os.freemem()/1024**2),
      swap:swapUsage,dataVolume:disk,topReportedProcesses:consumers,
      warnings:resourceWarnings({ramTotalMiB,swapUsedMiB:swapUsage.usedMiB,
        availableDiskBytes:disk.availableBytes,topProcesses:consumers}),
      note:'top MEM may count compressed/shared/virtual footprint; it must not be summed as physical RSS.'};
  }
  async function battery(){requireMac();const r=await execFile('/usr/bin/pmset',['-g','batt'],{allowFailure:true});return{raw:r.stdout.trim()||r.stderr.trim()};}
  async function volume(){requireMac();const r=await execFile('/usr/bin/osascript',['-e','get volume settings']);return{raw:r.stdout.trim()};}
  async function setVolume(args){
    requireMac();
    const n=Number(args.percent);
    if(!Number.isFinite(n)||n<0||n>100)throw new AgentError('Volume must be between 0 and 100.','INVALID_ARGUMENT');
    const desired=Math.round(n);
    const read=async()=>parseAudioSettings((await volumeRunner('/usr/bin/osascript',['-e','get volume settings'])).stdout.trim());
    const before=await read();
    // No-op requests should not briefly unmute the user's audio device.
    if(before.percent===desired)return {percent:desired,muted:before.muted,verified:true,unchanged:true};
    try {
      await volumeRunner('/usr/bin/osascript',['-e','set volume output volume '+desired]);
      // AppleScript automatically unmutes output when volume changes.
      // Preserve the user's mute state unless explicitly requested otherwise.
      if(before.muted)await volumeRunner('/usr/bin/osascript',['-e','set volume output muted true']);
      const after=await read();
      if(after.percent!==desired||after.muted!==before.muted)
        throw new AgentError('Volume or mute state could not be confirmed.','VOLUME_STATE_UNVERIFIED',
          {requestedPercent:desired,mutedBefore:before.muted,observed:after});
      return {percent:desired,muted:after.muted,verified:true};
    } catch(error) {
      try {
        await volumeRunner('/usr/bin/osascript',['-e','set volume output volume '+before.percent]);
        if(before.muted)await volumeRunner('/usr/bin/osascript',['-e','set volume output muted true']);
      }catch{}
      throw error;
    }
  }

  async function notify(args){requireMac();const quote=v=>String(v).replace(/\\/g,'\\\\').replace(/"/g,'\\"');const title=quote(args.title??'Komlan Agent');const message=quote(args.message??'');await notificationRunner('/usr/bin/osascript',['-e',`display notification "${message}" with title "${title}"`]);return{requested:true,deliveryVerified:false};}
  async function updateCheck(){requireMac();const r=await execFile('/usr/sbin/softwareupdate',['-l'],{timeoutMs:180000,allowFailure:true});return{code:r.code,output:(r.stdout+r.stderr).trim().slice(-20000)};}
  async function volumes(){requireMac();let entries=[];try{entries=await fs.readdir('/Volumes',{withFileTypes:true});}catch{}return{volumes:entries.filter(e=>e.isDirectory()).map(e=>({name:e.name,path:path.join('/Volumes',e.name)}))};}
  async function ejectVolume(args){requireMac();const requested=path.resolve(String(args.path));let target;try{target=await fs.realpath(requested);}catch{throw new AgentError('Mounted volume path not found.','PATH_NOT_FOUND');}const volumesRoot=await fs.realpath('/Volumes').catch(()=>'/Volumes');const rel=path.relative(volumesRoot,target);if(!rel||rel.startsWith('..')||path.isAbsolute(rel))throw new AgentError('Only direct mounted volumes under /Volumes can be ejected.','INVALID_ARGUMENT');if(rel.includes(path.sep))throw new AgentError('Eject target must be a volume root, not a path inside a volume.','INVALID_ARGUMENT');const r=await execFile('/usr/sbin/diskutil',['eject',target],{timeoutMs:60000});return{ejected:true,path:target,output:r.stdout.trim()};}
  async function reveal(args){requireMac();const target=await assertAllowedPath(args.path,config,{mustExist:true});await execFile('/usr/bin/open',['-R',target]);return{revealed:true,path:target};}
  async function compress(args){requireMac();const source=await assertAllowedPath(args.source,config,{mustExist:true});const destination=await assertAllowedPath(args.destination,config,{mustExist:false});if(!destination.toLowerCase().endsWith('.zip'))throw new AgentError('Archive destination must end in .zip.','INVALID_ARGUMENT');await fs.mkdir(path.dirname(destination),{recursive:true});assertNoProtectedDescendants(source,config);await execFile('/usr/bin/ditto',['-c','-k','--sequesterRsrc',...((await fs.stat(source)).isDirectory()?['--keepParent']:[]),source,destination],{timeoutMs:10*60_000});return{compressed:true,source,destination};}
  async function extract(args){requireMac();const source=await assertAllowedPath(args.source,config,{mustExist:true});const destination=await assertAllowedPath(args.destination,config,{mustExist:false});await validateZip(source,destination,config);await fs.mkdir(destination,{recursive:true});await execFile('/usr/bin/ditto',['-x','-k',source,destination],{timeoutMs:10*60_000});return{extracted:true,source,destination};}
  async function openDownloads(){requireMac();const p=path.join(os.homedir(),'Downloads');await execFile('/usr/bin/open',[p]);return{opened:true,path:p};}
  return{settingsOpen,storage,resourceHealth,battery,volume,setVolume,notify,updateCheck,volumes,ejectVolume,reveal,compress,extract,openDownloads};
}
