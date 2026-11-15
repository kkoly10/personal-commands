// A same-user recovery path for a legacy Mac LaunchAgent whose old runtime
// cannot retire through its historical readiness gate. This never stops a
// service or changes Full, Stop, privacy, connection, or operation history.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile as execFileCallback} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {loadConfig} from '../src/config.mjs';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {assertExistingFleetDirectories,rollbackUnstartedExistingFleetBootstrap} from '../src/companion/existing-fleet-bootstrap.mjs';
import {parseExistingFleetAdoptionArgs,adoptExistingFleetMain} from './adopt-existing-fleet.mjs';

const execFile=promisify(execFileCallback);
const label='com.komlan.computer-agent';
const fail=code=>{throw Object.assign(Error(code),{code});};
const source=/^[a-f0-9]{40}$/;
const hash=/^[a-f0-9]{64}$/;

export function parseMacColdAdoptionArgs(args){
 const values=[...args],extra={};
 for(let i=0;i<values.length;){
  const key=values[i];
  if(!['--mode','--expected-old-source','--expected-old-pid','--expected-bootstrap-sha256'].includes(key)){i++;continue;}
  if(i+1>=values.length||Object.hasOwn(extra,key))fail('MAC_COLD_ADOPTION_USAGE');
  extra[key]=values[i+1];values.splice(i,2);
 }
 const options=parseExistingFleetAdoptionArgs(values,{platform:'darwin'});
 if(!['preflight','commit','rollback'].includes(extra['--mode'])||!source.test(extra['--expected-old-source']??'')||!/^[1-9][0-9]{0,9}$/.test(extra['--expected-old-pid']??'')||!Number.isSafeInteger(Number(extra['--expected-old-pid']))||Number(extra['--expected-old-pid'])<2||
  (extra['--mode']==='rollback')!==Object.hasOwn(extra,'--expected-bootstrap-sha256')||extra['--expected-bootstrap-sha256']&&!hash.test(extra['--expected-bootstrap-sha256']))fail('MAC_COLD_ADOPTION_USAGE');
 return {mode:extra['--mode'],oldSource:extra['--expected-old-source'],oldPid:Number(extra['--expected-old-pid']),expectedBootstrapSha256:extra['--expected-bootstrap-sha256']??null,options,adoptionArgs:values};
}

export async function assertStoppedMacColdService({oldSource,oldPid},{run=execFile,home=os.homedir(),uid=process.getuid?.()}={}){
 if(process.platform!=='darwin'||!source.test(oldSource??'')||!Number.isSafeInteger(oldPid)||oldPid<2||!Number.isSafeInteger(uid))fail('MAC_COLD_ADOPTION_INVALID');
 const plist=path.join(home,'Library','LaunchAgents',label+'.plist'),st=await fs.lstat(plist);
 if(!st.isFile()||st.isSymbolicLink()||st.uid!==uid||(st.mode&0o077)!==0)fail('MAC_COLD_ADOPTION_SERVICE_CHANGED');
 const read=async key=>(await run('/usr/bin/plutil',['-extract',key,key==='ProgramArguments'?'json':'raw','-o','-',plist],{timeout:5000,maxBuffer:32768})).stdout.trim();
 let args,workingDirectory;
 try{args=JSON.parse(await read('ProgramArguments'));workingDirectory=await read('WorkingDirectory');}catch{fail('MAC_COLD_ADOPTION_SERVICE_CHANGED');}
 if(!Array.isArray(args)||args.length!==2||!path.isAbsolute(args[0])||!path.isAbsolute(workingDirectory)||path.basename(workingDirectory)!==oldSource||args[1]!==path.join(workingDirectory,'apps/mcp-http/src/index.mjs'))fail('MAC_COLD_ADOPTION_SERVICE_CHANGED');
 const node=await fs.lstat(args[0]),entry=await fs.lstat(args[1]);
 if(!node.isFile()||node.isSymbolicLink()||!entry.isFile()||entry.isSymbolicLink())fail('MAC_COLD_ADOPTION_SERVICE_CHANGED');
 const target=`gui/${uid}/${label}`;
 try{await run('/bin/launchctl',['print',target],{timeout:5000,maxBuffer:65536});fail('MAC_COLD_ADOPTION_SERVICE_ACTIVE');}
 catch(error){
  if(error.code==='MAC_COLD_ADOPTION_SERVICE_ACTIVE')throw error;
  if(error.code!==113||!String(error.stderr??'').includes(`Could not find service "${label}" in domain for user gui: ${uid}`))fail('MAC_COLD_ADOPTION_SERVICE_UNCERTAIN');
 }
 try{process.kill(oldPid,0);fail('MAC_COLD_ADOPTION_OLD_PROCESS_ACTIVE');}
 catch(error){if(error.code==='MAC_COLD_ADOPTION_OLD_PROCESS_ACTIVE')throw error;if(error.code!=='ESRCH')fail('MAC_COLD_ADOPTION_OLD_PROCESS_UNCERTAIN');}
 return {serviceStopped:true,oldProcessExited:true,oldSource,serviceLabel:label};
}

export async function macColdAdoptionMain(args,{loadConfiguration=loadConfig,readConnection:readExistingConnection,publicTrust,assertStopped=assertStoppedMacColdService}={}){
 if(process.platform!=='darwin')fail('MAC_COLD_ADOPTION_MAC_REQUIRED');
 const parsed=parseMacColdAdoptionArgs(args),o=parsed.options;
 await assertExistingFleetDirectories({stateDir:o['--state-dir'],connectionStateDir:o['--connection-state-dir'],installedRoot:o['--installed-root']});
 await assertStopped(parsed);
 if(parsed.mode!=='rollback'){
  const result=await adoptExistingFleetMain(parsed.adoptionArgs,{loadConfiguration,readConnection:readExistingConnection,publish:parsed.mode==='commit',...(publicTrust?{publicTrust}:{})});
  await assertStopped(parsed);
  return {...result,serviceStopped:true,oldProcessExited:true};
 }
 const previous={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE};
 try{
  process.env.AGENT_STATE_DIR=o['--state-dir'];process.env.KILL_SWITCH_FILE=o['--kill-switch-file'];
  const config=await loadConfiguration({runtimeRole:o['--runtime-role']});config.deviceConnectionStateDir=o['--connection-state-dir'];
  const envelope=JSON.parse((await readPublisherInput(o['--offer'],65536)).toString('utf8'));
  const nativePins=JSON.parse((await readPublisherInput(o['--native-pins'],65536)).toString('utf8'));
  const readConnection=readExistingConnection??(await import('../src/companion/connection.mjs')).readConnection;
  const result=await rollbackUnstartedExistingFleetBootstrap({config,connectionStateDir:o['--connection-state-dir'],installedRoot:o['--installed-root'],envelope,accountId:o['--account-id'],nativePins,runtimeRole:o['--runtime-role'],readConnection,expectedBootstrapSha256:parsed.expectedBootstrapSha256,...(publicTrust?{publicTrust}:{})});
  await assertStopped(parsed);
  return {...result,serviceStopped:true,oldProcessExited:true};
 }finally{for(const [key,value]of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await macColdAdoptionMain(process.argv.slice(2))));}
 catch(error){console.error(JSON.stringify({error:{code:/^[A-Z][A-Z0-9_]{0,95}$/.test(error.code??'')?error.code:'MAC_COLD_ADOPTION_FAILED'}}));process.exitCode=1;}
}
