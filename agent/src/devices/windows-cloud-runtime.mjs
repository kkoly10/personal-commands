import {AgentRuntime} from '../runtime.mjs';
import {ClientRegistry} from '../client-registry.mjs';
import {dispatchRuntime} from './runtime-worker.mjs';
import {AgentError} from '../errors.mjs';
import {attachBrowserMedia,relayHumanConnector} from '../browser/media-client.mjs';

// Called only by the authenticated device transport. Jobs contain the owner's
// server-verified digest; they never contain a model-selected actor kind.
export function windowsCloudRuntime(config,{deviceToken,capabilityProviders=[],registryFactory}={}){
 if(typeof deviceToken!=='string'||deviceToken.length<24)throw new AgentError('Device connection required.','DEVICE_AUTHENTICATION_REQUIRED');
 const registry=new ClientRegistry({...config,localMcpToken:deviceToken}).init(),proofs=new WeakMap(),clients=new Map();
 const agent=new AgentRuntime(config,{capabilityProviders,...(registryFactory?{registryFactory}:{}),authenticateClient:proof=>{const owner=proofs.get(proof);if(!owner)throw new AgentError('Cloud identity unavailable.','CLIENT_REVOKED');return registry.restoreSavedOwner(owner);}});agent.clientRegistry=registry;
 attachBrowserMedia(agent,{connectHuman:relayHumanConnector(agent,registry,proofs)});
 const call=async(tool,args,invocation)=>{
  const id=invocation?.clientId;if(typeof id!=='string'||!/^hub-[a-f0-9]{64}$/.test(id))throw new AgentError('Verified cloud principal required.','DEVICE_PRINCIPAL_INVALID');
  let record=registry.read().clients.find(p=>p.clientId===id);
  if(!record){registry.enroll({clientId:id,kind:'ai',digest:id.slice(4)});record=registry.read().clients.find(p=>p.clientId===id);}
  // Revocation is durable: never auto-reenroll a known/revoked owner.
  const current=registry.restoreSavedOwner(record);let entry=clients.get(id);
  if(!entry||entry.generation!==current.generation){const proof=Object.freeze({});proofs.set(proof,{clientId:id,kind:'ai',generation:current.generation});const client=await agent.connectClient(proof);entry={generation:current.generation,runtime:{...client,listTools:()=>agent.listTools(),describeTools:()=>agent.describeTools(),assertAiMetadataAccess:()=>agent.assertAiMetadataAccess()}};clients.set(id,entry);}
  if(tool==='system.admin.exec'){
   if(!invocation?.adminJob||invocation.adminJob.principal!==id.slice(4))throw new AgentError('Signed administrator job required.','ADMIN_JOB_TRANSPORT_INVALID');
   return entry.runtime.callSignedAdmin(args,invocation.adminJob,{signal:invocation.signal});
  }
  return dispatchRuntime(entry.runtime,tool,args,{signal:invocation.signal});
 };
 return {agent,registry,call,close:()=>agent.close()};
}
