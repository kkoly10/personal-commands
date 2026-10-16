import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPrivateConfig} from '../src/installation/service-ops.mjs';
import {readReleaseInfo} from '../src/installation/release-info.mjs';

// Read-only bridge used by the human-only Mac control window.
// No 'enable', 'set', 'approve', 'unlock', or 'disable' arguments.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
try {
  if(process.argv.length!==2)throw Error('CONTROL_STATUS_ONLY');
  const release=await readReleaseInfo(root);
  if(!release)throw Error('CONTROL_RELEASE_REQUIRED');
  const {url,token}=await readPrivateConfig(root);
  const response=await fetch(url,{
    headers:{Authorization:'Bearer '+token},
    signal:AbortSignal.timeout(2000)
  });
  const info=await response.json();
  if(!response.ok||info.ok!==true||info.release?.sourceCommit!==release.sourceCommit)
    throw Error('CONTROL_RELEASE_NOT_RUNNING');
  // A human preference cannot force a health response; only the agent's
  // effective policy chooses full/restricted mode.
  const mode=info.mode==='full'?'full':info.mode==='developer'?'restricted':null;
  if(!mode)throw Error('CONTROL_MODE_UNKNOWN');
  console.log(JSON.stringify({ok:true,releaseVerified:true,mode,authorizationBasis:info.authorizationBasis}));
} catch(error) {
  console.log(JSON.stringify({ok:false,releaseVerified:false,reasonCode:
    ['CONTROL_STATUS_ONLY','CONTROL_RELEASE_REQUIRED','CONTROL_RELEASE_NOT_RUNNING','CONTROL_MODE_UNKNOWN'].includes(error?.message)
      ? error.message:'CONTROL_STATUS_UNAVAILABLE'}));
  process.exitCode=1;
}
