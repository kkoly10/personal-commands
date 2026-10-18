import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {NativeOwnerTrustAuthority} from '../src/authorization/native-owner-authority.mjs';
import {verifyRelease,atomicPrivateWrite,ownerProfileEnvironment,healthMatches,switchWithRollback,fail} from '../src/installation/release-kit.mjs';
import {releaseBase,readPrivateConfig,restartService} from '../src/installation/service-ops.mjs';

// Invoked by the first-party native controls, never trusted on a clientId claim.
// Activation requires a real native signed record; this script cannot create it.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const command=process.argv[2]??'status';
let lock;
try {
  if(process.platform!=='darwin')fail('MACOS_REQUIRED');
  if(!['status','preflight','activate','deactivate'].includes(command))fail('OWNER_CONTROL_COMMAND_INVALID');
  if(path.dirname(root)!==path.join(releaseBase(),'releases'))fail('MANAGED_RELEASE_REQUIRED');
  const metadata=await verifyRelease(root);
  const {url,token}=await readPrivateConfig(root);
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(2500)});
  const current=await r.json();
  if(!r.ok||!current.ok||current.release?.sourceCommit!==metadata.sourceCommit)fail('THIS_RELEASE_IS_NOT_RUNNING');
  if(command==='status'||command==='preflight') {
    const nativeProof=await new NativeOwnerTrustAuthority({rootDir:root}).status();
    console.log(JSON.stringify({ok:true,mode:current.mode,ownerTrustActive:current.ownerTrustActive===true,
      nativeOwnerRecordActive:nativeProof.active===true,
      nativeOwnerStatus:nativeProof.reasonCode,
      sourceCommit:metadata.sourceCommit,message:current.ownerTrustActive===true
        ? 'Trusted Owner is enabled on this Mac. No mandatory timeout. Private Human and emergency stop still take priority.'
        : 'The repaired service is installed in Developer mode. Enable Trusted Owner to authorize routine personal work.'}));
  }else {
    const authority=new NativeOwnerTrustAuthority({rootDir:root});
    const proof=await authority.status();
    if(command==='activate'&&proof.active!==true) {
      const error=new Error('Owner proof was not verified by this installation.');
      error.code='OWNER_PROOF_NOT_VERIFIED';
      error.nativeReasonCode=proof.reasonCode;
      throw error;
    }
    if(command==='deactivate'&&proof.active===true)fail('REVOKE_OWNER_KEY_LOCALLY_FIRST');
    const records=path.join(releaseBase(),'rollouts');
    lock=path.join(records,'owner-control.lock');
    await fs.writeFile(lock,JSON.stringify({pid:process.pid}),{flag:'wx',mode:0o600});
    const envPath=path.join(root,'.env'),original=await fs.readFile(envPath,'utf8');
    const enabled=command==='activate';
    const history=[];
    const record=state=>{history.push({at:new Date().toISOString(),...state});return atomicPrivateWrite(path.join(records,metadata.sourceCommit+'.owner-activation.json'),JSON.stringify({sourceCommit:metadata.sourceCommit,command,...history.at(-1),history})+'\n');};
    await switchWithRollback({record,
      apply:async()=>{await atomicPrivateWrite(envPath,ownerProfileEnvironment(original,enabled));await restartService();},
      verify:()=>healthMatches({url,token,sourceCommit:metadata.sourceCommit,mode:enabled?'full':'developer'}),
      rollback:async()=>{
        // After key revocation, restoring owner-enabled flags cannot restore authority.
        // Prefer the functional Developer profile while preserving unrelated config.
        await atomicPrivateWrite(envPath,enabled?original:ownerProfileEnvironment(original,false));
        await restartService();
      },
      verifyRollback:()=>healthMatches({url,token,sourceCommit:metadata.sourceCommit,mode:enabled?current.mode:'developer'})
    });
    console.log(JSON.stringify({ok:true,mode:enabled?'full':'developer',message:enabled
      ? 'Trusted Owner is enabled and the installed service verified Full mode. You can return to your chat.'
      : 'Trusted Owner is off. The service is running in Developer mode.'}));
  }
}catch(e){
  const messages={
    MANAGED_RELEASE_REQUIRED:'This build is not installed. Complete the verified release rollout first.',
    THIS_RELEASE_IS_NOT_RUNNING:'These controls belong to another release. Open the controls for the running release.',
    LOCAL_OWNER_AUTHENTICATION_REQUIRED:'Complete the native macOS authentication before enabling Trusted Owner.',
    OWNER_PROOF_NOT_VERIFIED:'The native ownership record is not verified. See diagnostic reason code; entering your password repeatedly will not fix an invalid record.',
    REVOKE_OWNER_KEY_LOCALLY_FIRST:'Use Turn Off Trusted Owner in this window to revoke the native key first.',
    ROLLOUT_ROLLED_BACK:'The requested mode could not be verified. The previous working configuration was restored.',
    ROLLOUT_RECOVERY_REQUIRED:'Service recovery needs local attention. Your credentials have not been displayed.',
    EEXIST:'Another owner-control operation is active. Do not start a second activation.'
  };
  const allowedNativeCodes=new Set([
    'OWNER_HELPER_UNVERIFIED','OWNER_HELPER_UNAVAILABLE','OWNER_NOT_ENABLED',
    'OWNER_RECORD_MISSING','OWNER_RECORD_INVALID','OWNER_RECORD_HOST_MISMATCH',
    'OWNER_PUBLIC_KEY_MISSING','OWNER_PUBLIC_KEY_UNAVAILABLE',
    'OWNER_SIGNATURE_INVALID'
  ]);
  console.log(JSON.stringify({ok:false,code:e.code??'OWNER_CONTROL_FAILED',
    nativeReasonCode:allowedNativeCodes.has(e.nativeReasonCode)?e.nativeReasonCode:undefined,
    message:messages[e.code]??'Owner control could not finish safely. No unverified Full-mode success is being reported.'}));process.exitCode=1;
}finally {
  if(lock)try{const r=JSON.parse(await fs.readFile(lock,'utf8'));if(r.pid===process.pid)await fs.rm(lock);}catch{}
}
