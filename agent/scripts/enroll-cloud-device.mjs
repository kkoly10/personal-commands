import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {windowsProviders} from '../src/platform/windows.mjs';
import {windowsOwnerEnvironment} from '../src/platform/windows-profile.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {connectCompanion,companionTools,readConnection} from '../src/companion/connection.mjs';
import {provisionFreshFleetBootstrap} from '../src/companion/fresh-fleet-bootstrap.mjs';

// Legacy pairing keeps its unknown-outcome fence. Managed protocol2 can retry
// only its exact private persisted identity and request after a lost response.
let confirmedEnrollment;
try{
 if(process.platform!=='win32')throw Object.assign(Error(),{code:'WINDOWS_REQUIRED'});
 if(process.argv.length!==3)throw Object.assign(Error(),{code:'CONNECTION_FILE_REQUIRED'});
 const stateDir=process.env.PC_DEVICE_STATE??path.join(os.homedir(),'.personal-commands-device');
 if(process.argv[2]==='--check'){
  const saved=await readConnection(stateDir);console.log(JSON.stringify({configured:true,deviceId:saved.deviceId,reachability:'not_probed'}));
 }else{
  Object.assign(process.env,windowsOwnerEnvironment(path.join(stateDir,'runtime')));
  const config=await loadConfig();config.deviceConnectionStateDir=stateDir;
  const runtime=new AgentRuntime(config,{capabilityProviders:windowsProviders(config)}),tools=companionTools(runtime);
  if(process.argv[2]==='--resume-fleet-bootstrap'){
   const connection=await readConnection(stateDir);confirmedEnrollment={enrolled:true,deviceId:connection.deviceId};
   const fleetUpdater=await provisionFreshFleetBootstrap({config,connectionStateDir:stateDir,installedRoot:fileURLToPath(new URL('../',import.meta.url)),tools,readConnection,resume:true});
   console.log(JSON.stringify({enrollmentConfirmed:true,deviceId:connection.deviceId,fleetUpdater}));
  }else{
  const enrollment=await connectCompanion({file:process.argv[2],stateDir,tools});
  confirmedEnrollment=enrollment.enrolled===true?enrollment:null;
  const installedRoot=fileURLToPath(new URL('../',import.meta.url));
  let fleetUpdater={configured:false,skipped:true,reasonCode:enrollment.alreadyConnected?'EXISTING_ENROLLMENT_UNCHANGED':'PACKAGE_UPDATER_PROFILE_MISSING'};
  if(enrollment.enrolled===true&&await fs.access(path.join(installedRoot,'EXECUTABLE.json')).then(()=>true,()=>false))fleetUpdater=await provisionFreshFleetBootstrap({config,connectionStateDir:stateDir,enrollment,installedRoot,tools,readConnection});
  console.log(JSON.stringify({...enrollment,fleetUpdater}));
  }
 }
}catch(e){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(e.code??'')?e.code:'PAIRING_FAILED'},...(confirmedEnrollment?{enrollmentConfirmed:true,deviceId:confirmedEnrollment.deviceId,invitationRetryAllowed:false,instruction:'Pairing is saved. Inspect the fleet bootstrap error; an owned fresh intent may be resumed with --resume-fleet-bootstrap. Do not consume another invitation.'}:e.pairingProtocolVersion===2&&e.retrySameConnectionFile===true?{pairingProtocolVersion:2,invitationRetryAllowed:true,retrySameConnectionFile:true,instruction:'Keep this exact connection.pcdevice file. Retry the same setup to recover its saved enrollment identity. Do not choose another invitation or remove private setup state.'}:{})}));process.exitCode=1;}
