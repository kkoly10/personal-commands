import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifyRelease,sha256,atomicPrivateWrite,launchAgentPlist,healthMatches,switchWithRollback,expectedModeAcrossUpdate,fail} from '../src/installation/release-kit.mjs';
import {releaseBase,servicePlist,readPrivateConfig,stopService,startService,preservePrivacyForLegacyRollback} from '../src/installation/service-ops.mjs';
import {replaceOwnedDesktopShortcut,restoreOwnedDesktopShortcut,retireObsoleteOwnerShortcut} from '../src/installation/desktop-control-shortcut.mjs';
import {cloudMcp} from './cloud-owner-client.mjs';

async function verifyCloudConnection(stateDir,releaseRoot,sourceCommit){
  const dir=path.join(stateDir,'devices/cloud');
  const owner=await fs.readFile(path.join(dir,'owner.json'),'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(!owner)return {configured:false};
  for(let i=0;i<40;i++){
    try{
      const status=JSON.parse(await fs.readFile(path.join(dir,'connection-status.json'),'utf8'));
      if(!['connected','working'].includes(status.status)||!Number.isSafeInteger(status.processId))throw Error();
      const command=execFileSync('/bin/ps',['-p',String(status.processId),'-o','command='],{encoding:'utf8',timeout:2000});
      if(!command.includes(path.join(releaseRoot,'apps/mcp-http/src/index.mjs')))throw Error();
      const device=JSON.parse(await fs.readFile(path.join(dir,'device.json'),'utf8'));
      const remote=await cloudMcp('devices.call',{deviceId:device.deviceId,tool:'system.health',args:{}},owner);
      if(remote.ok!==true||(sourceCommit&&remote.release?.sourceCommit!==sourceCommit))throw Error();
      return {configured:true,verified:true,deviceId:device.deviceId};
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  fail('RELEASE_CLOUD_READINESS_FAILED');
}

const script=fileURLToPath(import.meta.url),command=process.argv[2],release=process.argv[3];
let lock;
try {
  if(process.platform!=='darwin')fail('MACOS_REQUIRED');
  if(!release||path.dirname(release)!==path.join(releaseBase(),'releases'))fail('RELEASE_PATH_INVALID');
  const id=path.basename(release);if(!/^[a-f0-9]{40}$/.test(id))fail('RELEASE_ID_INVALID');
  const records=path.join(releaseBase(),'rollouts');
  const journal=path.join(records,id+'.rollout.json');
  if(command==='--status') {
    const state=JSON.parse(await fs.readFile(journal,'utf8'));console.log(JSON.stringify(state));
  }else if(command==='--launch') {
    await verifyRelease(release);
    const check=JSON.parse(await fs.readFile(path.join(records,id+'.preflight.json'),'utf8'));
    if(check.ok!==true||check.sourceCommit!==id)fail('RELEASE_PREFLIGHT_REQUIRED');
    const child=spawn(process.execPath,[script,'--apply',release],{detached:true,stdio:'ignore',cwd:release});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
    console.log(JSON.stringify({ok:true,phase:'launched',workerPid:child.pid,sourceCommit:id}));
  }else if(command==='--apply') {
    await verifyRelease(release);
    const plan=JSON.parse(await fs.readFile(path.join(records,id+'.plan.json'),'utf8'));
    const check=JSON.parse(await fs.readFile(path.join(records,id+'.preflight.json'),'utf8'));
    if(check.ok!==true||check.sourceCommit!==id||plan.releaseRoot!==release)fail('RELEASE_PREFLIGHT_REQUIRED');
    lock=path.join(records,'active-rollout.lock');
    await fs.writeFile(lock,JSON.stringify({pid:process.pid,sourceCommit:id}),{flag:'wx',mode:0o600});
    const original=await fs.readFile(servicePlist());
    if(sha256(original)!==plan.originalPlistSha256)fail('INSTALLED_SERVICE_CHANGED_SINCE_STAGING');
    if(sha256(await fs.readFile(path.join(plan.originalInstallRoot,'.env')))!==plan.originalConfigSha256)fail('INSTALLED_CONFIG_CHANGED_SINCE_STAGING');
    await atomicPrivateWrite(path.join(records,id+'.previous.plist'),original);
    const {config,url,token}=await readPrivateConfig(release);
    const activeResponse=await fetch(url,{
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(2500)
    });
    if(!activeResponse.ok)fail('CURRENT_AGENT_UNVERIFIED');
    const current=await activeResponse.json();
    const priorIsManaged=path.dirname(plan.originalInstallRoot)===path.join(releaseBase(),'releases');
    if(current.ok!==true || (priorIsManaged &&
      current.release?.sourceCommit!==path.basename(plan.originalInstallRoot)))
      fail('CURRENT_AGENT_UNVERIFIED');
    if(current.killSwitchActive===true)fail('OWNER_PRIVACY_OR_STOP_ACTIVE');
    const expectedMode=expectedModeAcrossUpdate(current,config);
    const history=[];
    const record=state=>{history.push({at:new Date().toISOString(),...state});return atomicPrivateWrite(journal,JSON.stringify({sourceCommit:id,...history.at(-1),history})+'\n');};
    let desktopStatus={status:'not_changed'};
    await switchWithRollback({record,
      apply:async()=>{
        await stopService();
        await atomicPrivateWrite(servicePlist(),launchAgentPlist({node:process.execPath,releaseRoot:release,home:os.homedir()}));
        await startService();
        desktopStatus=await replaceOwnedDesktopShortcut({
          previousRoot:plan.originalInstallRoot,releaseRoot:release
        });
      },
      verify:async()=>{
        const result=await healthMatches({url,token,sourceCommit:id,mode:expectedMode});
        if(expectedMode==='full'&&result.ownerTrustActive!==true)fail('FULL_CONTROL_PERSISTENCE_MISMATCH');
        const cloudConnection=await verifyCloudConnection(config.stateDir,release,id);
        const retired=await retireObsoleteOwnerShortcut().catch(()=>({status:'preserved_unmanaged'}));
        return {...result,cloudConnection,desktopShortcut:desktopStatus.status,legacyShortcut:retired.status};
      },
      rollback:async()=>{
        await stopService();
        await preservePrivacyForLegacyRollback();
        await atomicPrivateWrite(servicePlist(),original);
        await startService();
        await restoreOwnedDesktopShortcut({
          previousRoot:plan.originalInstallRoot,releaseRoot:release
        });
      },
      verifyRollback:async()=>{
        const priorRoot=plan.originalInstallRoot;
        const managed=path.dirname(priorRoot)===path.join(releaseBase(),'releases');
        const priorCommit=managed?path.basename(priorRoot):null;
        for(let i=0;i<30;i++){
          try {
            const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(1000)});
            const h=await r.json();
            if(r.ok&&h.ok && h.mode===current.mode &&
              (current.mode!=='full'||h.ownerTrustActive===true) &&
              (priorCommit ? h.release?.sourceCommit===priorCommit : !h.release)){
              // Older releases lazily start their worker on local MCP traffic.
              // Bootstrap that compatibility path before declaring rollback healthy.
              const bootstrap=await fetch(url.replace(/\/health$/,'/mcp'),{method:'POST',headers:{Authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}}),signal:AbortSignal.timeout(5000)});
              if(!bootstrap.ok)throw Error();await bootstrap.text();
              await verifyCloudConnection(config.stateDir,priorRoot,priorCommit);return;
            }
          }catch{}
          await new Promise(resolve=>setTimeout(resolve,400));
        }
        fail('PREVIOUS_RELEASE_ROLLBACK_HEALTH_FAILED');
      }
    });
  }else fail('RELEASE_COMMAND_INVALID');
}catch(e){console.log(JSON.stringify({ok:false,code:e.code??'RELEASE_ROLLOUT_FAILED'}));process.exitCode=1;}
finally{if(lock){try{const data=JSON.parse(await fs.readFile(lock,'utf8'));if(data.pid===process.pid)await fs.rm(lock);}catch{}}}
