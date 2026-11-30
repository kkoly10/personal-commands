import {createHash,randomUUID} from 'node:crypto';
import {ClientRegistry} from '../client-registry.mjs';
import {UpdatingCloudCompanion} from './updating-connection.mjs';
import {verifyReleaseOffer,verifyRetainedReleaseOffer} from '../updates/release-offer.mjs';
import {verifyExecutableReleaseTree} from '../updates/executable-release.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {supervisorChildContext} from './supervisor-handoff.mjs';

const fail=code=>{throw Object.assign(Error(code),{code});};
const identityOf=p=>({clientId:p.clientId,kind:p.kind,generation:p.generation});

// The stable parent owns transport, client authentication and catalog lifetime.
// The replaceable child owns all effectful execution and native managers.
export class StableInstalledHost {
 constructor({config,connection,stateDir,releaseTrust,initialRelease,bootstrapTrampolineRelease=null,legacyCloudOwner=null,nativePins=null,runtimeRole=config?.runtimeRole??'desktop',verifyTree,request}={}){
  if(!['desktop','browser-only-worker'].includes(runtimeRole)||runtimeRole==='browser-only-worker'&&config.platform!=='linux')fail('FLEET_RUNTIME_ROLE_INVALID');config={...config,runtimeRole};
  const supervisor=supervisorChildContext();if(supervisor?.orphaned)fail('SUPERVISOR_PARENT_UNAVAILABLE');if(supervisor)config={...config,supervisorSourceCommit:supervisor.sourceCommit,supervisorReleaseDigest:supervisor.digest,supervisorTreeDigest:supervisor.treeDigest,supervisorProcessId:process.pid};
  config={...config,...(nativePins?{nativePins,protectedRoots:[...new Set([...(config.protectedRoots??[]),nativePins.root])]}:{})};this.config=config;this.connection=connection;this.initialRelease=initialRelease;this.catalogGeneration=0;this.catalogListeners=new Set();this.closed=false;
  this.clientRegistry=new ClientRegistry({...config,localMcpToken:config.localMcpToken||connection?.token});
  const legacyOwnerPrincipal=legacyCloudOwner?.legacyClientId==='legacy-mcp'?createHash('sha256').update(legacyCloudOwner.token).digest('hex'):null;
  let controller;
  const executableVerifier=verifyTree??(async(input,{purpose,expectedReleaseDigest}={})=>{
   const accepted=purpose==='rollback'?verifyRetainedReleaseOffer(input.envelope,controller.context(),expectedReleaseDigest):verifyReleaseOffer(input.envelope,controller.context());
   return verifyExecutableReleaseTree(input.root,accepted,{nativePins});
  });
  controller=new UpdatingCloudCompanion({config,connection,stateDir,releaseTrust,bootstrapTrampolineRelease,verifyTree:executableVerifier,...(request?{request}:{}),hosted:{legacyOwnerPrincipal},onRuntimeActivated:async metadata=>{
   if(!Array.isArray(metadata.registry)||metadata.registry.length>1000)fail('UPDATE_RUNTIME_CATALOG_INVALID');
   this.catalog=metadata;this.catalogGeneration++;for(const listener of this.catalogListeners)listener();
  }});
  this.controller=controller;
  const host=this;
  const facade={config,clientRegistry:this.clientRegistry,installedHost:this,
   get closed(){return host.closed;},get catalogGeneration(){return host.catalogGeneration;},
   onCatalogChanged:listener=>{host.catalogListeners.add(listener);return ()=>host.catalogListeners.delete(listener);},
   get registry(){return new Map((host.catalog?.registry??[]).map(d=>[d.name,d]));},
   listTools:()=>structuredClone(host.catalog?.nativeTools??[]),
   describeTools:()=>host.defaultOperation({action:'describeTools'}),
   assertAiMetadataAccess:()=>host.defaultOperation({action:'assertAiMetadataAccess'}),
   connectClient:token=>host.connectClient(token),
   personalStatus:client=>client.personalStatus(),
   close:()=>host.close(),
  };
  for(const action of ['call','runTask','resumeTask','taskStatus','cancelTask','workflow','routine'])facade[action]=(...args)=>host.defaultOperation(host.operation(action,args),host.invocationOptions(action,args));
  this.runtimeFacade=facade;
  // Register before init's first asynchronous boundary so IPC loss can close
  // admission even before the factory has a fully initialized host to attach.
  if(supervisor)supervisor.pendingHost=this;
 }
 async init(){await this.controller.init(this.initialRelease);if(!this.catalog)fail('UPDATE_RUNTIME_CATALOG_INVALID');return this;}
 operation(action,args){
  if(action==='call')return {action,tool:args[0],args:args[1]??{}};
  if(action==='routine')return {action,routineAction:args[0],args:args[1]??{}};
  return {action,args:args[0]};
 }
 invocationOptions(action,args){return {signal:args[action==='call'||action==='routine'?2:1]?.signal};}
 async dispatch(operation,identity,{requestId=randomUUID(),deadline=Date.now()+30*60_000,signal}={}){
  return this.controller.withHostDispatch(async()=>{
   const current=this.clientRegistry.restoreSavedOwner(identity);
   return this.controller.bridge.hostOperation(operation,{identity:identityOf(current),requestId,deadline,signal});
  });
 }
 defaultOperation(operation,options){
  const current=this.clientRegistry.read().clients.find(p=>p.clientId==='legacy-mcp'&&p.kind==='ai'&&!p.revoked);
  if(!current)fail('CLIENT_AUTHENTICATION_REQUIRED');
  return this.dispatch(operation,identityOf(current),options);
 }
 async connectClient(token){
  const identity=identityOf(this.clientRegistry.authenticate(token));let revoked=false;
  const invoke=(operation,options)=>{if(revoked)fail('CLIENT_REVOKED');return this.dispatch(operation,identity,options);};
  const connected={identity:Object.freeze({...identity}),
   browser:(browserAction,args={})=>invoke({action:'browser',browserAction,args}),
   setPrivateHuman:active=>invoke({action:'setPrivateHuman',args:active}),
   personalStatus:()=>invoke({action:'personalStatus'}),
   revoke:()=>{revoked=true;},
  };
  for(const action of ['call','runTask','resumeTask','taskStatus','cancelTask','workflow','routine'])connected[action]=(...args)=>invoke(this.operation(action,args),this.invocationOptions(action,args));
  return Object.freeze(connected);
 }
 // Called only after the existing Mesh listener verifies its HMAC and reserves
 // the original durable tombstone. It is a separate ingress, never a fabricated
 // cloud job or a fabricated cloud-result acknowledgment.
 async dispatchVerifiedMesh({tool,args,principal,requestId,deadline=Date.now()+65000}){
  if(!/^[a-f0-9]{64}$/.test(principal??'')||typeof requestId!=='string')fail('MESH_RECOVERY_REQUEST_INVALID');
  const id='hub-'+principal;let record=this.clientRegistry.read().clients.find(p=>p.clientId===id);
  if(!record){this.clientRegistry.enroll({clientId:id,kind:'ai',digest:principal});record=this.clientRegistry.read().clients.find(p=>p.clientId===id);}
  if(record.kind!=='ai')fail('CLIENT_REVOKED');
  // dispatchRuntime wrappers stay inside the child; cloud dispatch preserves
  // the exact HMAC principal and original request ID in its private host call.
  return this.dispatch({action:'dispatch',tool,args},identityOf(record),{requestId:'mesh:'+requestId,deadline});
 }
 get meshRuntime(){return {agent:this.runtimeFacade,call:()=>fail('MESH_VERIFIED_ROUTE_REQUIRED'),dispatchVerifiedMesh:request=>this.dispatchVerifiedMesh(request)};}
 run(){return this.controller.run();}
 status(){return {...this.controller.status(),fleetUpdate:this.fleetUpdater?.status?.()??null,catalogGeneration:this.catalogGeneration,supervisorSourceCommit:this.config.supervisorSourceCommit??null,supervisorReleaseDigest:this.config.supervisorReleaseDigest??null,supervisorTreeDigest:this.config.supervisorTreeDigest??null};}
 async closeForHandoff(){const result=await this.controller.close();if(result.closed)this.closed=true;return result;}
 async close(){const result=await this.closeForHandoff();if(result.closed)await this.fleetUpdater?.close();return result;}
 retireOrphanedSupervisor(){
  if(this.orphanRetirement)return this.orphanRetirement;
  this.controller.orphaned=true;this.controller.worker.pausePolling();this.fleetUpdater?.requestStop();
  const options={resumeOnDefer:false,...((this.config.platform??process.platform)==='win32'&&{shutdownOnly:true})};
  this.orphanRetirement=(async()=>{
   for(;;){
    if(this.controller.closing){await delay(50);continue;}
    const result=await this.controller.close(options);
    if(result.closed){this.closed=true;await this.fleetUpdater?.close();return result;}
    await delay(1000);
   }
  })();return this.orphanRetirement;
 }
}
export async function createInstalledHost(options){const host=new StableInstalledHost(options);try{return await host.init();}catch(error){await host.controller.close().catch(()=>{});throw error;}}
