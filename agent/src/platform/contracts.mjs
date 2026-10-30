import path from 'node:path';
import {AgentError} from '../errors.mjs';

// Shared policy identity handles Windows and POSIX spellings. This does not
// attest to executable code signing; actual providers retain that responsibility.
export function executableIdentity(value){
  if(typeof value!=='string'||!value||/[\0\r\n]/.test(value))return '';
  return value.split(/[\\/]/).at(-1).toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/i,'');
}
export function pathIsWithin(candidate,root,platform=process.platform){
 const p=platform==='win32'?path.win32:path.posix;
 if(!p.isAbsolute(candidate)||!p.isAbsolute(root))return false;
 if(platform==='win32'){
  if(/^(?:\\\\[?.]\\)/.test(candidate)||/^(?:\\\\[?.]\\)/.test(root))return false;
  for(const value of [candidate,root]){
   const noRoot=value.slice(p.parse(value).root.length);
   if(noRoot.split(/[\\/]/).some(s=>s&&s!=='.'&&s!=='..'&&(/[:\x00-\x1f]/.test(s)||/[. ]$/.test(s)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))))return false;
  }
 }
 const rel=p.relative(root,candidate);
 return rel===''||(rel!=='..'&&!rel.startsWith('..'+p.sep)&&!p.isAbsolute(rel));
}
const portable=new Set(['system.info','system.health','policy.status','audit.tail','download.start','download.status','download.list','download.cancel','download.verify','shell.exec','dev.http_probe','documents.status','documents.read','documents.generate','documents.verify']);
export function capabilityAvailability(tool,platform=process.platform){
 if(tool.startsWith('system.maintenance.')||tool.startsWith('system.admin.'))return platform==='win32'?{supported:true,provider:'shared',verification:'REQUIRES_NATIVE_PLATFORM_ACCEPTANCE'}:{supported:false,provider:platform,reasonCode:'WINDOWS_REQUIRED'};
 if(tool==='system.privileges')return {supported:true,provider:'shared',verification:'REQUIRES_NATIVE_PLATFORM_ACCEPTANCE'};
 if(platform==='darwin')return {supported:true,provider:'macos',verification:'EXISTING_MAC_IMPLEMENTATION'};
 const portableTool=portable.has(tool)||tool.startsWith('browser.session.')||['browser.executors','browser.profiles','browser.artifact.read','browser.viewer.connect'].includes(tool)||tool.startsWith('git.')||tool.startsWith('process.')||tool.startsWith('terminal.')&&tool!=='terminal.app_run'||tool.startsWith('filesystem.')&&tool!=='filesystem.trash';
 return portableTool?{supported:true,provider:'shared',verification:'REQUIRES_NATIVE_PLATFORM_ACCEPTANCE'}:
 {supported:false,provider:platform,reasonCode:tool.startsWith('facetime.')?'PLATFORM_FEATURE_UNAVAILABLE':'PLATFORM_PROVIDER_NOT_IMPLEMENTED'};
}
export function assertPlatformCapability(tool,platform){const r=capabilityAvailability(tool,platform);if(!r.supported)throw new AgentError('This capability needs a native provider for the current operating system.',r.reasonCode);}
export function shellInvocation(command,platform=process.platform,env=process.env){
 if(platform==='win32'){
  const root=env.SystemRoot||env.SYSTEMROOT;if(!root||!path.win32.isAbsolute(root))throw new AgentError('Windows system directory unavailable.','PLATFORM_CONFIGURATION_REQUIRED');
  return {executable:path.win32.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),args:['-NoLogo','-NoProfile','-NonInteractive','-Command',String(command)]};
 }
 return {executable:platform==='darwin'?'/bin/zsh':'/bin/sh',args:['-lc',String(command)]};
}
