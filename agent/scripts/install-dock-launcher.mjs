import path from 'node:path';
import os from 'node:os';
import {verifyRelease,fail} from '../src/installation/release-kit.mjs';
import {readPrivateConfig,releaseBase} from '../src/installation/service-ops.mjs';
import {installStableLauncher} from '../src/installation/dock-launcher.mjs';

// Stable ~/Applications bundle is Dock-pinnable across agent release updates.
// It cannot modify owner Full/Restricted settings.
try{
  if(process.platform!=='darwin')fail('MACOS_REQUIRED');
  const root=process.argv[2];
  if(!root||path.dirname(root)!==path.join(releaseBase(),'releases'))fail('MANAGED_RELEASE_REQUIRED');
  const metadata=await verifyRelease(root);
  const {url,token}=await readPrivateConfig(root);
  const response=await fetch(url,{
    headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(2500)
  });
  if(!response.ok)fail('CURRENT_RELEASE_NOT_VERIFIED');
  const health=await response.json();
  if(health.ok!==true||health.release?.sourceCommit!==metadata.sourceCommit)
    fail('CURRENT_RELEASE_NOT_VERIFIED');
  const result=await installStableLauncher({sourceRoot:root});
  console.log(JSON.stringify({...result,sourceCommit:metadata.sourceCommit,modeUnchanged:true}));
}catch(error){
  console.log(JSON.stringify({ok:false,code:error?.code??'DOCK_LAUNCHER_INSTALL_FAILED'}));
  process.exitCode=1;
}
