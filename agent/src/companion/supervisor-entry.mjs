import {initializeSupervisorChild,watchSupervisorParent} from './supervisor-handoff.mjs';

const [kind,nonce,sourceCommit,digest,deviceId,treeDigest]=process.argv.slice(2);
initializeSupervisorChild({kind,nonce,sourceCommit,digest,deviceId,treeDigest});
watchSupervisorParent();
if(kind==='cloud'){
 process.argv[2]='run';await import('../../scripts/cloud-device.mjs');
}else if(kind==='http')await import('../../apps/mcp-http/src/index.mjs');
else if(kind==='stdio')await import('../../apps/mcp-stdio/src/index.mjs');
else if(kind==='browser')process.exitCode=(await (await import('./browser-installed-entry.mjs')).startInstalledBrowserService()).exitCode;
