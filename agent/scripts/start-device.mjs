import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
// Load the dependency graph inside the diagnostic boundary too. A static
// import failure otherwise exits before the startup record can be written.
let terminalWorkerExitCode=()=>0;
const state=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
const recoveryRequired='UPDATE_CHANNEL_RECOVERY_REQUIRED';
async function writeStartupFailure(code,{releaseChannelSha256,drainRequestBasename}={}){
  await fs.mkdir(state,{recursive:true});
  // Tie this failure to this worker and omit messages, commands and credentials.
  const record={at:new Date().toISOString(),processId:process.pid,phase:'startup_or_worker',code:typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(code)?code:'DEVICE_STARTUP_FAILED'};
  if(code===recoveryRequired&&/^[a-f0-9]{64}$/.test(releaseChannelSha256??'')&&/^\.worker-drain-[a-f0-9]{32}$/.test(drainRequestBasename??''))Object.assign(record,{releaseChannelSha256,drainRequestBasename});
  await fs.writeFile(path.join(state,'startup-error.json'),JSON.stringify(record));
}
try{
 ({terminalWorkerExitCode}=await import('../src/devices/worker.mjs'));
 if(await fs.access(path.join(state,'cloud-connection.dpapi')).then(()=>true,()=>false)){
  const {windowsOwnerEnvironment}=await import('../src/platform/windows-profile.mjs');Object.assign(process.env,windowsOwnerEnvironment(path.join(state,'runtime')));
  const {loadConfig}=await import('../src/config.mjs'),{loadInstalledHostConfig}=await import('../src/companion/bootstrap-config.mjs');
  const config=await loadConfig();config.deviceConnectionStateDir=state;
  const bootstrap=await loadInstalledHostConfig(config);
  const monitor=bootstrap?await (await import('../src/companion/supervisor-bootstrap.mjs')).runSupervisorBootstrap({config,bootstrap,kind:'cloud'}):{handled:false};
  if(monitor.handled){
   process.exitCode=monitor.exitCode;
   if(monitor.reason===recoveryRequired)await writeStartupFailure(recoveryRequired,monitor).catch(()=>{});
  }else{process.argv[2]='run';await import('./cloud-device.mjs');}
 }else await import('./device-worker.mjs');
}
catch(error){
  if(process.platform==='win32'&&error?.code===recoveryRequired){
   process.exitCode=79;
   await writeStartupFailure(recoveryRequired).catch(()=>{});
  }else{
   await writeStartupFailure(error?.code);
   process.exitCode=terminalWorkerExitCode(error?.code)||1;
  }
}
