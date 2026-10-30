import {initializeSupervisorChild,watchSupervisorParent} from './supervisor-handoff.mjs';

const [kind,nonce,sourceCommit,digest,deviceId,treeDigest]=process.argv.slice(2);
initializeSupervisorChild({kind,nonce,sourceCommit,digest,deviceId,treeDigest});
watchSupervisorParent();
if(kind==='cloud'){
 // Companion archives ship their CLI, not the Windows service scripts. Reuse
 // remote's verified installed-host path on Mac without forwarding the private
 // supervisor binding arguments to the CLI's strict command-line parser.
 if(process.platform==='darwin'){
  process.argv.splice(2,process.argv.length-2,'remote');
  await import('../../cli/personal-commands.mjs');
 }else if(process.platform==='win32'){
  process.argv.splice(2,process.argv.length-2,'run');
  await import('../../scripts/cloud-device.mjs');
 }else throw Object.assign(Error('Cloud desktop startup requires Mac or Windows.'),{code:'SUPERVISOR_CLOUD_PLATFORM_UNSUPPORTED'});
}else if(kind==='http')await import('../../apps/mcp-http/src/index.mjs');
else if(kind==='stdio')await import('../../apps/mcp-stdio/src/index.mjs');
else if(kind==='browser')process.exitCode=(await (await import('./browser-installed-entry.mjs')).startInstalledBrowserService()).exitCode;
