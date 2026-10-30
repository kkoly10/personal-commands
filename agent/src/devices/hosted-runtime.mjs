import {AgentRuntime} from '../runtime.mjs';
import {ClientRegistry} from '../client-registry.mjs';
import {windowsProviders} from '../platform/windows.mjs';
import {dispatchRuntime} from './runtime-worker.mjs';
import {attachBrowserMedia,relayHumanConnector} from '../browser/media-client.mjs';
import fs from 'node:fs';
import {atomicPrivateWrite} from '../installation/release-kit.mjs';
import {syncDirectory} from '../state-file-platform.mjs';
import path from 'node:path';
import {configureRetainedNativePaths} from '../updates/native-paths.mjs';
import {createBrowserHostedRegistry,assertBrowserHostedTool} from './browser-hosted-runtime.mjs';
import {probeBrowserWorker} from '../browser/cloud-worker.mjs';
import {killSwitchActive,assertAiAccess} from '../policy.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};

// This adapter is constructed only by the private parent/child IPC protocol.
// A delegated child never binds another device mutex; its parent remains the
// sole OS authority owner and the sole transport/session owner.
export function createHostedRuntime(config,{channel,deviceToken,legacyOwnerPrincipal=null,authorityHandle=null,authorityFd=false,custodyFile,custodyId,releaseDigest}={}){
 if(!channel||typeof deviceToken!=='string'||deviceToken.length<24||legacyOwnerPrincipal!==null&&!/^[a-f0-9]{64}$/.test(legacyOwnerPrincipal))fail('HOSTED_RUNTIME_CONFIGURATION_INVALID');
 let held=false;
 if(!authorityHandle&&!authorityFd)fail('HOSTED_AUTHORITY_CUSTODY_REQUIRED');
 if(typeof custodyFile!=='string'||!path.isAbsolute(custodyFile)||!/^[a-f0-9-]{36}$/.test(custodyId??'')||!/^[a-f0-9]{64}$/.test(releaseDigest??''))fail('HOSTED_AUTHORITY_CUSTODY_INVALID');
 if(config.platform==='darwin')configureRetainedNativePaths(config.nativePins);
 const browserOnly=config.runtimeRole==='browser-only-worker';let readiness=null;
 authorityHandle?.unref();authorityHandle?.on('connection',socket=>socket.destroy());
 const authority={server:authorityHandle,lockFile:authorityFd?{fd:4}:null,markCleanRetirement(){this.cleanRetirement=true;},async acquire(){if(held)fail('DEVICE_AUTHORITY_BUSY');if(!channel.connected)fail('DEVICE_AUTHORITY_UNAVAILABLE');held=true;},assertHeld(){if(!held||!channel.connected&&!this.orphanRetirement)fail('DEVICE_AUTHORITY_UNAVAILABLE');},async release(){
  if(this.cleanRetirement){await atomicPrivateWrite(custodyFile,JSON.stringify({version:1,custodyId,releaseDigest,clean:true})+'\n');await syncDirectory(path.dirname(custodyFile));}
  held=false;if(authorityHandle)await new Promise(resolve=>authorityHandle.close(resolve));if(authorityFd){fs.closeSync(4);authorityFd=false;}
 }};
 const registry=new ClientRegistry({...config,localMcpToken:config.localMcpToken||deviceToken}).init(),proofs=new WeakMap(),clients=new Map();
 const agent=new AgentRuntime(config,{deviceAuthority:authority,capabilityProviders:config.platform==='win32'?windowsProviders(config):[],...(browserOnly?{registryFactory:cfg=>createBrowserHostedRegistry(cfg,{readiness:()=>readiness})}:{}),authenticateClient:proof=>{const identity=proofs.get(proof);if(!identity)fail('CLIENT_REVOKED');return registry.restoreSavedOwner(identity);}});
 agent.clientRegistry=registry;attachBrowserMedia(agent,{connectHuman:relayHumanConnector(agent,registry,proofs)});
 async function client(identity){
  if(!identity||Object.keys(identity).sort().join(',')!=='clientId,generation,kind'||typeof identity.clientId!=='string'||!['human','ai','automation'].includes(identity.kind)||!Number.isSafeInteger(identity.generation))fail('CLIENT_AUTHENTICATION_REQUIRED');
  const current=registry.restoreSavedOwner(identity),key=identity.clientId+':'+identity.generation;
  let entry=clients.get(key);
  if(!entry){const proof=Object.freeze({});proofs.set(proof,{clientId:current.clientId,kind:current.kind,generation:current.generation});entry=await agent.connectClient(proof);for(const id of clients.keys())if(id.startsWith(identity.clientId+':'))clients.delete(id);clients.set(key,entry);}
  return entry;
 }
 async function call(tool,args,invocation){
  if(browserOnly)assertBrowserHostedTool(tool);
  const principal=invocation?.deviceJob?.principal;
  if(!/^[a-f0-9]{64}$/.test(principal??'')||invocation.clientId!=='hub-'+principal)fail('DEVICE_PRINCIPAL_INVALID');
  const id=legacyOwnerPrincipal===principal?'legacy-mcp':'hub-'+principal;
  let record=registry.read().clients.find(p=>p.clientId===id);
  if(!record&&id!=='legacy-mcp'){registry.enroll({clientId:id,kind:'ai',digest:principal});record=registry.read().clients.find(p=>p.clientId===id);}
  if(!record||record.kind!=='ai')fail('CLIENT_REVOKED');
  const connected=await client({clientId:id,kind:'ai',generation:record.generation});
  if(tool==='system.admin.exec'){
   if(id!=='hub-'+principal||invocation.adminJob?.principal!==principal)fail('ADMIN_JOB_TRANSPORT_INVALID');
   return connected.callSignedAdmin(args,invocation.adminJob,{signal:invocation.signal});
  }
  return dispatchRuntime({...connected,listTools:()=>agent.listTools(),describeTools:()=>agent.describeTools(),assertAiMetadataAccess:()=>agent.assertAiMetadataAccess()},tool,args,{signal:invocation.signal});
 }
 async function hostOperation(operation,identity,signal){
  if(browserOnly){if(['call','dispatch'].includes(operation?.action))assertBrowserHostedTool(operation.tool);else if(!['browser','setPrivateHuman','personalStatus','describeTools','assertAiMetadataAccess'].includes(operation?.action))fail('BROWSER_WORKER_TOOL_UNAVAILABLE');}
  const connected=await client(identity);
  const {action,args}=operation??{};
  if(action==='call')return connected.call(operation.tool,args,{signal});
  if(action==='dispatch')return dispatchRuntime({...connected,listTools:()=>agent.listTools(),describeTools:()=>agent.describeTools(),assertAiMetadataAccess:()=>agent.assertAiMetadataAccess()},operation.tool,args,{signal});
  if(action==='runTask')return connected.runTask(args,{signal});
  if(action==='resumeTask')return connected.resumeTask(args,{signal});
  if(action==='taskStatus')return connected.taskStatus(args,{signal});
  if(action==='cancelTask')return connected.cancelTask(args,{signal});
  if(action==='workflow')return connected.workflow(args,{signal});
  if(action==='routine')return connected.routine(operation.routineAction,args,{signal});
  if(action==='browser')return connected.browser(operation.browserAction,args);
  if(action==='setPrivateHuman')return connected.setPrivateHuman(args);
  if(action==='describeTools'){await connected.call('system.health',{}, {signal});await agent.assertAiMetadataAccess();return agent.describeTools();}
  if(action==='assertAiMetadataAccess'){await connected.call('system.health',{}, {signal});await agent.assertAiMetadataAccess();return {allowed:true};}
  if(action==='personalStatus'){
   if(identity.kind!=='human')fail('HUMAN_REQUIRED');
   const privacy=agent.privacy.refresh();return {identity:connected.identity,privacy:{...privacy,privateHuman:privacy.privateHuman||agent.remoteSessions.privateHumanActive()},health:await connected.call('system.health',{}, {signal})};
  }
  fail('RUNTIME_HOST_OPERATION_INVALID');
 }
 const reportOrphanHold=async(code,readiness)=>atomicPrivateWrite(custodyFile+'.hold.json',JSON.stringify({version:1,custodyId,releaseDigest,code,...(readiness?{readiness}:{}),processes:[...agent.processManager.sessions.values()].filter(s=>s.status==='running').map(s=>({pid:s.pid,status:s.status}))})+'\n');
 const prepare=async()=>{if(!browserOnly)return;try{if(await killSwitchActive(config)){readiness={status:'deferred_owner_stop'};return;}await assertAiAccess(config);}catch{readiness={status:'deferred_owner_control'};return;}readiness=await probeBrowserWorker({executable:config.managedBrowserExecutable});};
 return {agent,registry,call,hostOperation,authority,reportOrphanHold,browserOnly,prepare,close:()=>agent.close()};
}
