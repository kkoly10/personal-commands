// Local, same-owner bootstrap operations for the Windows scheduled-task
// transaction. This command never stops or starts the task itself.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {readConnection} from '../src/companion/connection.mjs';
import {rollbackUnstartedExistingFleetBootstrap} from '../src/companion/existing-fleet-bootstrap.mjs';
import {adoptExistingFleetMain,parseExistingFleetAdoptionArgs} from './adopt-existing-fleet.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
export function parseWindowsColdBootstrapArgs(args,{platform=process.platform}={}){
 if(platform!=='win32')fail('WINDOWS_COLD_ADOPTION_WINDOWS_REQUIRED');
 const values=[...args],modeAt=values.indexOf('--mode');
 if(modeAt<0||modeAt+1>=values.length||values.lastIndexOf('--mode')!==modeAt)fail('WINDOWS_COLD_ADOPTION_USAGE');
 const mode=values.splice(modeAt,2)[1];
 if(!['preflight','commit','rollback'].includes(mode))fail('WINDOWS_COLD_ADOPTION_USAGE');
 const hashAt=values.indexOf('--expected-bootstrap-sha256');let expectedBootstrapSha256=null;
 if(hashAt>=0){if(hashAt+1>=values.length||values.lastIndexOf('--expected-bootstrap-sha256')!==hashAt)fail('WINDOWS_COLD_ADOPTION_USAGE');expectedBootstrapSha256=values.splice(hashAt,2)[1];}
 if((mode==='rollback')!==Boolean(expectedBootstrapSha256)||expectedBootstrapSha256&&!/^[a-f0-9]{64}$/.test(expectedBootstrapSha256))fail('WINDOWS_COLD_ADOPTION_USAGE');
 const options=parseExistingFleetAdoptionArgs(values,{platform});
 if(options['--runtime-role']!=='desktop')fail('WINDOWS_COLD_ADOPTION_USAGE');
 return {mode,options,adoptionArgs:values,expectedBootstrapSha256};
}

export async function windowsColdBootstrapMain(args,{platform=process.platform,loadConfiguration=loadConfig,readExistingConnection=readConnection,publicTrust}={}){
 const parsed=parseWindowsColdBootstrapArgs(args,{platform}),o=parsed.options;
 if(parsed.mode!=='rollback')return adoptExistingFleetMain(parsed.adoptionArgs,{platform,loadConfiguration,readConnection:readExistingConnection,publish:parsed.mode==='commit',...(publicTrust?{publicTrust}:{})});
 const previous={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE};
 try{
  process.env.AGENT_STATE_DIR=o['--state-dir'];process.env.KILL_SWITCH_FILE=o['--kill-switch-file'];
  const config=await loadConfiguration({runtimeRole:'desktop'});config.deviceConnectionStateDir=o['--connection-state-dir'];
  const envelope=JSON.parse((await readPublisherInput(o['--offer'],65536)).toString('utf8'));
  return rollbackUnstartedExistingFleetBootstrap({config,connectionStateDir:o['--connection-state-dir'],installedRoot:o['--installed-root'],envelope,accountId:o['--account-id'],nativePins:null,runtimeRole:'desktop',readConnection:readExistingConnection,expectedBootstrapSha256:parsed.expectedBootstrapSha256,...(publicTrust?{publicTrust}:{})});
 }finally{for(const [key,value]of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await windowsColdBootstrapMain(process.argv.slice(2))));}
 catch(error){console.log(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'WINDOWS_COLD_ADOPTION_FAILED'}}));process.exitCode=1;}
}
