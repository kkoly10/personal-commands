import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {readPrivateJson} from '../src/companion/bootstrap-config.mjs';
import {provisionExistingFleetBootstrap,assertExistingFleetDirectories} from '../src/companion/existing-fleet-bootstrap.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
export const existingFleetAdoptionUsage='--offer ABS --account-id SHA256 --installed-root ABS --state-dir ABS --connection-state-dir ABS --kill-switch-file ABS --runtime-role desktop|browser-only-worker [--native-pins ABS (Mac)] [--connection-file ABS (Linux)]';
export function parseExistingFleetAdoptionArgs(args,{platform=process.platform}={}){
 const options={},values=[...args],required=['--offer','--account-id','--installed-root','--state-dir','--connection-state-dir','--kill-switch-file','--runtime-role'];
 while(values.length){const key=values.shift();if(![...required,'--native-pins','--connection-file'].includes(key)||!values.length||Object.hasOwn(options,key))fail('FLEET_EXISTING_USAGE');options[key]=values.shift();}
 if(required.some(key=>!options[key])||!['win32','darwin','linux'].includes(platform)||!/^[a-f0-9]{64}$/.test(options['--account-id'])||!['desktop','browser-only-worker'].includes(options['--runtime-role'])||(platform==='linux')!==(options['--runtime-role']==='browser-only-worker')||(platform==='darwin')!==Object.hasOwn(options,'--native-pins')||(platform==='linux')!==Object.hasOwn(options,'--connection-file')||Object.entries(options).some(([key,value])=>!['--account-id','--runtime-role'].includes(key)&&!path.isAbsolute(value)))fail('FLEET_EXISTING_USAGE');
 if(platform==='linux'&&path.dirname(options['--connection-file'])!==path.resolve(options['--connection-state-dir']))fail('FLEET_EXISTING_USAGE');
 return options;
}
export async function adoptExistingFleetMain(args,{loadConfiguration=loadConfig,readConnection:readExistingConnection,publicTrust,publish=true,platform=process.platform}={}){
 const options=parseExistingFleetAdoptionArgs(args,{platform});
 // Existing state must be present. loadConfig uses the ordinary installed
 // authority namespace and reads owner settings; it never selects Full.
 await assertExistingFleetDirectories({stateDir:options['--state-dir'],connectionStateDir:options['--connection-state-dir'],installedRoot:options['--installed-root']});
 const previous={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE};
 try{
  process.env.AGENT_STATE_DIR=options['--state-dir'];process.env.KILL_SWITCH_FILE=options['--kill-switch-file'];
  const config=await loadConfiguration({runtimeRole:options['--runtime-role']});config.deviceConnectionStateDir=options['--connection-state-dir'];
  const envelope=JSON.parse((await readPublisherInput(options['--offer'],65536)).toString('utf8'));
  const nativePins=options['--native-pins']?JSON.parse((await readPublisherInput(options['--native-pins'],65536)).toString('utf8')):null;
  const readConnection=readExistingConnection??(platform==='linux'?()=>readPrivateJson(options['--connection-file'],{maxBytes:16384}):(await import('../src/companion/connection.mjs')).readConnection);
  return await provisionExistingFleetBootstrap({config,connectionStateDir:options['--connection-state-dir'],installedRoot:options['--installed-root'],envelope,accountId:options['--account-id'],nativePins,runtimeRole:options['--runtime-role'],readConnection,publish,...(publicTrust?{publicTrust}:{})});
 }finally{for(const [key,value]of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await adoptExistingFleetMain(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'FLEET_EXISTING_ADOPTION_FAILED'},usage:existingFleetAdoptionUsage}));process.exitCode=1;}
}
