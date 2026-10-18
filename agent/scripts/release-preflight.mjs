import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {verifyRelease,atomicPrivateWrite,fail} from '../src/installation/release-kit.mjs';
import {readPrivateConfig} from '../src/installation/service-ops.mjs';
import {killSwitchStatus} from '../src/policy.mjs';

const home=os.homedir(),base=path.join(home,'Library/Application Support/PersonalCommandsReleases');
let temporary,work,runtime;
try {
  const release=process.argv[2];
  if(!release||path.dirname(release)!==path.join(base,'releases'))fail('RELEASE_PATH_INVALID');
  const verified=await verifyRelease(release);
  const {config:installedConfig}=await readPrivateConfig(release);
  const globalState=installedConfig.stateDir;
  if((await killSwitchStatus(installedConfig)).active)fail('OWNER_PRIVACY_OR_STOP_ACTIVE');
  try {await fs.lstat(path.join(globalState,'PRIVATE_HUMAN'));fail('OWNER_PRIVACY_OR_STOP_ACTIVE');}
  catch(e){if(e.code!=='ENOENT')throw e;}
  const remote=await fs.readFile(path.join(globalState,'PRIVATE_REMOTE.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
  if(remote&&JSON.parse(remote).active===true)fail('OWNER_PRIVACY_OR_STOP_ACTIVE');
  temporary=await fs.mkdtemp(path.join(base,'preflight-state-'));
  work=await fs.mkdtemp(path.join(home,'Documents/PC-Release-Canary-'));
  const oldJournal=path.join(globalState,'idempotency.jsonl');
  if(await fs.stat(oldJournal).catch(()=>null))await fs.copyFile(oldJournal,path.join(temporary,'idempotency.jsonl'));
  process.env.AGENT_STATE_DIR=temporary;
  process.env.AGENT_MODE='developer';process.env.POLICY_PROFILE='developer';process.env.ENFORCE_AUTHORIZATION_PROFILE='false';
  process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE='';process.env.LOCAL_MCP_TOKEN='';
  process.env.KILL_SWITCH_FILE=path.join(temporary,'KILL_SWITCH');
  process.env.IDEMPOTENCY_FILE=path.join(temporary,'idempotency.jsonl');
  process.env.AUDIT_LOG_FILE=path.join(temporary,'audit.jsonl');
  process.env.HUMAN_VERIFICATION_GUARD_FILE=path.join(temporary,'HUMAN_VERIFICATION_REQUIRED.json');
  process.chdir(release);
  const {loadDotEnv}=await import(pathToFileURL(path.join(release,'src/env.mjs')));loadDotEnv();
  const {loadConfig}=await import(pathToFileURL(path.join(release,'src/config.mjs')));
  const config=await loadConfig();config.deviceAuthorityKey='candidate-only:'+randomUUID();
  const {AgentRuntime}=await import(pathToFileURL(path.join(release,'src/runtime.mjs')));
  runtime=await new AgentRuntime(config).init();
  const health=await runtime.call('system.health',{});
  if(health.release?.sourceCommit!==verified.sourceCommit||health.mode!=='developer')fail('CANDIDATE_HEALTH_MISMATCH');
  const file=path.join(work,'canary.txt');
  await runtime.call('filesystem.write',{path:file,content:'owner-rollout-canary',overwrite:false,operationId:'canary-write-'+randomUUID()});
  const content=await fs.readFile(file,'utf8');
  if(content!=='owner-rollout-canary')fail('CANDIDATE_FILE_CHECK_FAILED');
  const proc=await runtime.call('process.exec',{executable:'node',args:['--version'],cwd:work});
  if(proc.exitCode!==0)fail('CANDIDATE_PROCESS_CHECK_FAILED');
  let denied=false;
  try{await runtime.call('shell.exec',{command:'pwd',cwd:work});}catch(e){denied=['FULL_MODE_REQUIRED','CAPABILITY_DISABLED'].includes(e.code);}
  if(!denied)fail('PRE_ENROLLMENT_BOUNDARY_FAILED');
  const {localControlBuildVerified}=await import(pathToFileURL(path.join(release,'src/authorization/local-control-build.mjs')));
  if(!await localControlBuildVerified(release))fail('LOCAL_CONTROL_BUILD_UNVERIFIED');
  const {readLocalControl}=await import(pathToFileURL(path.join(release,'src/authorization/local-consent.mjs')));
  const controlStatus=await readLocalControl(temporary);
  if(controlStatus.enabled)fail('PREFLIGHT_MUST_START_RESTRICTED');
  const result={schemaVersion:1,at:new Date().toISOString(),ok:true,sourceCommit:verified.sourceCommit,
    checks:{releaseIntegrity:true,existingJournalCompatible:true,isolatedRuntimeHealthy:true,
      disposableFilesystem:true,nodeExecution:true,unenrolledShellDenied:true,
      localControlBuilt:true,restrictedByDefault:true},
    localControlStatus:controlStatus,liveServiceChanged:false,realCloudOperations:0};
  await atomicPrivateWrite(path.join(base,'rollouts',verified.sourceCommit+'.preflight.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}catch(e){console.log(JSON.stringify({ok:false,code:e.code??'CANDIDATE_PREFLIGHT_FAILED',liveServiceChanged:false}));process.exitCode=1;}
finally {await runtime?.close();if(temporary)await fs.rm(temporary,{recursive:true,force:true});if(work)await fs.rm(work,{recursive:true,force:true});}
