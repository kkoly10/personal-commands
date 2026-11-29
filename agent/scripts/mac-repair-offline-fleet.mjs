// Local same-user operator entry. The LaunchAgent must already be unloaded;
// this script never kills it and never changes owner controls or pairing.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadDotEnv} from '../src/env.mjs';
import {loadConfig} from '../src/config.mjs';
import {readConnection} from '../src/companion/connection.mjs';
import {loadInstalledHostConfig} from '../src/companion/bootstrap-config.mjs';
import {repairMacOfflineFleet,rollbackMacOfflineFleet,verifyMacRollbackCliPackage,readMacPinnedEnvironment} from '../src/companion/mac-offline-fleet-repair.mjs';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
export const usage='--mode commit|rollback --state-dir ABS --connection-state-dir ABS --old-launcher-root ABS --expected-channel-sha256 SHA256 --repair-id UUID [--env-file ABS] [commit: --offer ABS --installed-root ABS --expected-plist-sha256 SHA256 --old-pids PID,PID]';
export function parseMacRepairArgs(args){
 const allowed=new Set(['--mode','--state-dir','--connection-state-dir','--old-launcher-root','--expected-channel-sha256','--repair-id','--env-file','--offer','--installed-root','--expected-plist-sha256','--old-pids']);
 const o={};for(let i=0;i<args.length;i+=2){if(!allowed.has(args[i])||!args[i+1]||Object.hasOwn(o,args[i]))fail('MAC_REPAIR_USAGE');o[args[i]]=args[i+1];}
 const common=['--mode','--state-dir','--connection-state-dir','--old-launcher-root','--expected-channel-sha256','--repair-id'];
 if(common.some(k=>!o[k])||!['commit','rollback'].includes(o['--mode'])||!hex.test(o['--expected-channel-sha256'])||!uuid.test(o['--repair-id'])||['--state-dir','--connection-state-dir','--old-launcher-root'].some(k=>!path.isAbsolute(o[k])))fail('MAC_REPAIR_USAGE');
 if(o['--env-file']!==undefined&&!path.isAbsolute(o['--env-file']))fail('MAC_REPAIR_USAGE');
 if(o['--mode']==='commit'){
  if(['--offer','--installed-root','--expected-plist-sha256','--old-pids'].some(k=>!o[k])||!hex.test(o['--expected-plist-sha256'])||!path.isAbsolute(o['--offer'])||!path.isAbsolute(o['--installed-root'])||!/^[1-9][0-9]*(?:,[1-9][0-9]*){0,15}$/.test(o['--old-pids']))fail('MAC_REPAIR_USAGE');
 }else if(['--offer','--installed-root','--expected-plist-sha256','--old-pids'].some(k=>Object.hasOwn(o,k)))fail('MAC_REPAIR_USAGE');
 return o;
}
export async function macRepairOfflineFleetMain(args){
 if(process.platform!=='darwin'||!['arm64','x64'].includes(process.arch)||process.getuid?.()===0)fail('MAC_REPAIR_SAME_USER_REQUIRED');
 const o=parseMacRepairArgs(args),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 if(o['--mode']==='commit'&&(path.resolve(o['--installed-root'])!==root||await fs.realpath(process.execPath)!==path.join(root,'runtime/node'))||process.execArgv.length||Object.keys(process.env).some(k=>['NODE_OPTIONS','NODE_PATH'].includes(k)))fail('MAC_REPAIR_VERIFIED_PACKAGE_REQUIRED');
 // The original 5278 LaunchAgent owns this private configuration. A target
 // release has no .env inside its signed tree; the new plist pins this file.
 const envFile=await readMacPinnedEnvironment();
 if(o['--env-file']!==undefined&&o['--env-file']!==envFile)fail('MAC_REPAIR_ENV_FILE_CHANGED');
 process.env.PERSONAL_COMMANDS_ENV_FILE=envFile;loadDotEnv();
 const config=await loadConfig({runtimeRole:'desktop'});
 if(config.platform!=='darwin'||config.stateDir!==o['--state-dir']||config.idempotencyFile!==path.join(config.stateDir,'idempotency.jsonl'))fail('MAC_REPAIR_CONFIGURATION_INVALID');
 const stateDir=o['--connection-state-dir'],connection=await readConnection(stateDir);
 const bootstrap=await loadInstalledHostConfig({...config,deviceConnectionStateDir:stateDir},{readConnection:async()=>connection});
 if(!bootstrap||bootstrap.stateDir!==stateDir||bootstrap.runtimeRole!=='desktop')fail('MAC_REPAIR_BOOTSTRAP_INVALID');
 if(o['--mode']==='rollback')await verifyMacRollbackCliPackage({stateDir,repairId:o['--repair-id'],root,execPath:await fs.realpath(process.execPath),connection,releaseTrust:bootstrap.releaseTrust,nativePins:bootstrap.nativePins});
 if(o['--mode']==='rollback')return rollbackMacOfflineFleet({config,stateDir,repairId:o['--repair-id'],expectedChannelSha256:o['--expected-channel-sha256'],releaseTrust:bootstrap.releaseTrust,readConnection:async()=>connection,envFile});
 const envelope=JSON.parse((await readPublisherInput(o['--offer'],65536)).toString('utf8'));
 return repairMacOfflineFleet({config,stateDir,installedRoot:o['--installed-root'],oldLauncherRoot:o['--old-launcher-root'],envelope,releaseTrust:bootstrap.releaseTrust,readConnection:async()=>connection,expectedChannelSha256:o['--expected-channel-sha256'],expectedPlistSha256:o['--expected-plist-sha256'],repairId:o['--repair-id'],oldPids:o['--old-pids'].split(',').map(Number),envFile});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await macRepairOfflineFleetMain(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'MAC_REPAIR_FAILED'},usage}));process.exitCode=1;}
}
