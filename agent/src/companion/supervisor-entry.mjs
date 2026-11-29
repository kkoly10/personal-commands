import {initializeSupervisorChild,watchSupervisorParent} from './supervisor-handoff.mjs';

const [kind,nonce,sourceCommit,digest,deviceId,treeDigest]=process.argv.slice(2);
initializeSupervisorChild({kind,nonce,sourceCommit,digest,deviceId,treeDigest});
const unwatchParent=watchSupervisorParent();
if(kind==='cloud'){
 // Companion archives ship their CLI, not the Windows service scripts. Reuse
 // remote's verified installed-host path on Mac without forwarding the private
 // supervisor binding arguments to the CLI's strict command-line parser.
 if(process.platform==='darwin'){
  process.argv.splice(2,process.argv.length-2,'remote');
  await import('../../cli/personal-commands.mjs');
 }else if(process.platform==='win32'){
  process.argv.splice(2,process.argv.length-2,'run');
  try{await import('../../scripts/cloud-device.mjs');}
  catch(error){
   if(error?.code!=='UPDATE_CHANNEL_RECOVERY_REQUIRED')throw error;
   // Host initialization already released its authority. Return the exact
   // terminal classification without exposing the underlying stack or paths.
   process.exitCode=79;
   unwatchParent();
   if(process.connected)process.disconnect();
  }
 }else throw Object.assign(Error('Cloud desktop startup requires Mac or Windows.'),{code:'SUPERVISOR_CLOUD_PLATFORM_UNSUPPORTED'});
}else if(kind==='http'){
 try{await import('../../apps/mcp-http/src/index.mjs');}
 catch(error){
  if(process.platform!=='darwin'||error?.code!=='UPDATE_CHANNEL_RECOVERY_REQUIRED')throw error;
  // Startup refused before admitting a runtime. Send only its exact
  // terminal classification to the verified native monitor.
  process.exitCode=79;
  unwatchParent();
  if(process.connected)process.disconnect();
 }
}
else if(kind==='stdio')await import('../../apps/mcp-stdio/src/index.mjs');
else if(kind==='browser')process.exitCode=(await (await import('./browser-installed-entry.mjs')).startInstalledBrowserService()).exitCode;
