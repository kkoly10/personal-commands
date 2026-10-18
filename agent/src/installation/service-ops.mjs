import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {atomicPrivateWrite,fail} from './release-kit.mjs';
const run=promisify(execFile);
export const serviceLabel='com.komlan.computer-agent';
export const serviceTarget=()=>`gui/${process.getuid()}/${serviceLabel}`;
export const servicePlist=()=>path.join(os.homedir(),'Library/LaunchAgents',serviceLabel+'.plist');
export const releaseBase=()=>path.join(os.homedir(),'Library/Application Support/PersonalCommandsReleases');
export async function readPrivateConfig(root) {
  process.chdir(root);
  for(const key of ['AGENT_MODE','POLICY_PROFILE','ENFORCE_AUTHORIZATION_PROFILE','MCP_HOST','MCP_PORT','AGENT_STATE_DIR','KILL_SWITCH_FILE','AUDIT_LOG_FILE','IDEMPOTENCY_FILE','HUMAN_VERIFICATION_GUARD_FILE','LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE','LOCAL_MCP_TOKEN_KEYCHAIN_ACCOUNT','LOCAL_MCP_TOKEN'])delete process.env[key];
  const {loadDotEnv}=await import(pathToFileURL(path.join(root,'src/env.mjs')));loadDotEnv();
  const {loadConfig}=await import(pathToFileURL(path.join(root,'src/config.mjs')));
  const c=await loadConfig();
  if(!['127.0.0.1','localhost','::1'].includes(c.mcpHost)||!c.localMcpToken)fail('LOCAL_AUTHENTICATED_SERVICE_REQUIRED');
  return {config:c,url:`http://${c.mcpHost==='::1'?'[::1]':c.mcpHost}:${c.mcpPort}/health`,token:c.localMcpToken};
}
export async function stopService() {
  try {await run('/bin/launchctl',['bootout',serviceTarget()],{timeout:10000,maxBuffer:65536});}
  catch(e){if(![3,5,36,113].includes(Number(e.code)))fail('SERVICE_STOP_FAILED');}
}
export async function bootstrapWithRetry(invoke,pause=ms=>new Promise(r=>setTimeout(r,ms))) {
  for(let attempt=0;attempt<3;attempt++){
    try{return await invoke();}
    catch(error){
      const code=Number(error.code);
      if(code!==5||attempt===2)fail('SERVICE_START_EXIT_'+(Number.isInteger(code)?code:'UNKNOWN'));
      await pause(500);
    }
  }
}
export async function startService() {
  // launchd can report transient EIO immediately after unloading the old job.
  // Repeat the same authorized bootstrap only; never change privileges.
  await new Promise(resolve=>setTimeout(resolve,500));
  await bootstrapWithRetry(()=>run('/bin/launchctl',['bootstrap',`gui/${process.getuid()}`,servicePlist()],{timeout:10000,maxBuffer:65536}));
}
export async function restartService() {
  try{await run('/bin/launchctl',['kickstart','-k',serviceTarget()],{timeout:10000,maxBuffer:65536});}
  catch {fail('SERVICE_RESTART_FAILED');}
}
export async function preservePrivacyForLegacyRollback() {
  const state=path.join(os.homedir(),'.komlan-agent');
  try {const r=JSON.parse(await fs.readFile(path.join(state,'PRIVATE_REMOTE.json'),'utf8'));
    if(r.active===true)await atomicPrivateWrite(path.join(state,'PRIVATE_HUMAN'),'Private Human preserved across release rollback. Resume locally.\n');
  }catch(e){if(e.code!=='ENOENT')await atomicPrivateWrite(path.join(state,'PRIVATE_HUMAN'),'Privacy state needs local recovery after rollback.\n');}
}
