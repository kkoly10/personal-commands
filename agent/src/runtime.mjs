import {performance} from 'node:perf_hooks';
import * as z from 'zod/v4';
import {ProcessManager} from './process-manager.mjs';
import {buildRegistry} from './registry.mjs';
import {authorize,killSwitchActive} from './policy.mjs';
import {writeAudit,sanitizeAuditArgs} from './audit.mjs';
import {IdempotencyStore} from './idempotency.mjs';
import {AgentError,PolicyError} from './errors.mjs';
import {RemoteSessionManager} from './remote/session-manager.mjs';
import {ResourceArbiter,resourcesForAction,workspaceLease} from './coordination/resource-arbiter.mjs';
import {TaskJournal} from './tasks/task-journal.mjs';
import {jsonStable,sha256} from './utils.mjs';
import {DeviceAuthority} from './device-authority.mjs';
import {PrivacyState} from './privacy-state.mjs';
import {publicOutput,redactText} from './output-boundary.mjs';
import {capabilityAvailability,assertPlatformCapability} from './platform/contracts.mjs';
import {LocalConsentAuthority} from './authorization/local-consent.mjs';
import {effectiveAuthorizationConfig} from './authorization/effective-config.mjs';
import {ProfilePolicyGate} from './authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from './authorization/target-registry.mjs';

export class AgentRuntime {
  #principals=new WeakMap();
  constructor(config,{ownerAuthority=null,targetResolver=null,authenticateClient=null,registryFactory=buildRegistry,capabilityProviders=[]}={}){
    this.config=config;this.authenticateClient=authenticateClient;
    this.authority=new DeviceAuthority(config);
    this.ownerAuthority=ownerAuthority??new LocalConsentAuthority({stateDir:config.stateDir});
    this.profilePolicy=new ProfilePolicyGate(config,{ownerAuthority:this.ownerAuthority,targetResolver:targetResolver??new VerifiedTargetRegistry(config.trustedTargets??[])});
    this.coordinator=new ResourceArbiter();this.processManager=new ProcessManager(config);
    this.registry=registryFactory(config,this.processManager);
    this.nativeProviders=new Set();
    for(const provider of capabilityProviders){
      if(provider.platform!==(config.platform??process.platform))continue;
      const descriptor=this.registry.get(provider.tool);
      if(!descriptor||typeof provider.execute!=='function')throw new AgentError('Invalid native capability provider.','PLATFORM_PROVIDER_INVALID');
      descriptor.handler=(args,context)=>provider.execute(args,context);this.nativeProviders.add(provider.tool);
    }
    this.schemas=new Map([...this.registry.values()].map(d=>[d.name,z.fromJSONSchema(d.inputSchema)]));
    this.privacy=new PrivacyState(config,{onChange:s=>{if(s.privateHuman)this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');}});
    this.remoteSessions=new RemoteSessionManager({privacyState:this.privacy,
      onHumanTakeover:()=>this.coordinator.invalidateQueued('REMOTE_CONTROL_LEASE_DENIED',{foregroundOnly:true}),
      onPrivateBarrier:async()=>{this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');for(const s of this.processManager.sessions.values())if(s.status==='running'&&s.actorKind!=='human')this.processManager.terminate(s.sessionId,'SIGKILL');await this._stopDownloads();}
    });
    this.idempotency=new IdempotencyStore(config);this.closed=false;this.tasks=new TaskJournal(config);this.downloadOwners=new Map();
  }
  async init(){
    await this.authority.acquire();
    try{await this.idempotency.init();await this.tasks.init();this.privacy.init();this.initialized=true;}
    catch(error){await this.authority.release();this.privacy.close();throw error;}
    this.killWatcher=setInterval(async()=>{
      if(this.checkingKill||this.closed)return;this.checkingKill=true;
      try{
        const stopped=await killSwitchActive(this.config);if(this.closed)return;const privateNow=this.privacy.refresh().privateHuman;
        if(stopped||privateNow){
          if(!this.wasStopped)this.coordinator.invalidateQueued(stopped?'KILL_SWITCH_ACTIVE':'PRIVATE_HUMAN_ACTIVE');
          this.wasStopped=true;for(const session of this.processManager.sessions.values())if(session.status==='running'&&(stopped||session.actorKind!=='human'))this.processManager.terminate(session.sessionId,'SIGKILL');await this._stopDownloads({includeHuman:stopped});
        }else this.wasStopped=false;
      }catch{this.coordinator.invalidateQueued('SAFETY_STATE_UNAVAILABLE');this.processManager.stopAll('SIGKILL');}
      finally{this.checkingKill=false;}
    },100);this.killWatcher.unref();return this;
  }
  async _stopDownloads({includeHuman=false}={}){const jobs=await this.registry.get('download.list')?.handler({}).catch(()=>null);for(const job of jobs?.downloads??[])if(job.status==='running'&&(includeHuman||this.downloadOwners.get(job.id)?.kind!=='human'))await this.registry.get('download.cancel')?.handler({id:job.id}).catch(()=>{});}
  close(){if(this.closed)return this.closing??Promise.resolve();this.closed=true;clearInterval(this.killWatcher);this.privacy.close();this.coordinator.invalidateQueued('AGENT_CLOSED');this.processManager.stopAll('SIGKILL');return this.closing=this.coordinator.whenIdle().then(()=>this.authority.release());}
  async assertAiMetadataAccess(){this.privacy.begin('agent.capabilities');this.remoteSessions.assertAiToolAllowed('agent.capabilities');if(await killSwitchActive(this.config))throw new PolicyError('Kill switch active.','KILL_SWITCH_ACTIVE');}
  listTools(){return [...this.registry.values()].map(({name,description,meta,inputSchema})=>({name,description,annotations:meta.annotations,inputSchema,availability:this.nativeProviders.has(name)?{supported:true,provider:this.config.platform??process.platform,verification:'REGISTERED_PROVIDER_REQUIRES_LIVE_ACCEPTANCE'}:capabilityAvailability(name,this.config.platform??process.platform)}));}

  // Only a trusted transport verifier can construct a human execution context.
  // clientId/kind/verified flags inside MCP arguments or invocation metadata grant nothing.
  async connectClient(transportProof){
    if(typeof this.authenticateClient!=='function')throw new PolicyError('Client authentication adapter is not configured.','CLIENT_AUTHENTICATION_REQUIRED');
    const p=await this.authenticateClient(transportProof);
    if(!p||p.verified!==true||!['human','ai','automation'].includes(p.kind)||typeof p.clientId!=='string'||!p.clientId||p.clientId.length>80)throw new PolicyError('Client authentication failed.','CLIENT_AUTHENTICATION_REQUIRED');
    const token=Object.freeze({});this.#principals.set(token,Object.freeze({kind:p.kind,clientId:p.clientId}));
    let revoked=false;
    return Object.freeze({
      call:(name,args)=>{if(revoked)return Promise.reject(new PolicyError('Client has been revoked.','CLIENT_REVOKED'));return this.call(name,args,{principalToken:token});},
      runTask:request=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));return this.runTask(request,{principalToken:token});},
      taskStatus:operationId=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));return this.tasks.status({clientId:p.clientId,operationId});},
      revoke:()=>{revoked=true;this.#principals.delete(token);}
    });
  }
  _context(invocation){
    const proof=invocation?.principalToken;
    if(proof!==undefined){const p=this.#principals.get(proof);if(!p)throw new PolicyError('Unrecognized client authority.','CLIENT_AUTHENTICATION_REQUIRED');return {...p,assertActive:()=>{if(!this.#principals.has(proof))throw new PolicyError('Client revoked during operation.','CLIENT_REVOKED');}};}
    const clientId=typeof invocation?.clientId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(invocation.clientId)?invocation.clientId:'legacy-mcp';
    return {kind:'ai',clientId};
  }
  async call(toolName,args={},invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime is not active.','AGENT_CLOSED');this.authority.assertHeld();
    const tool=this.registry.get(toolName);if(!tool)throw new AgentError('Unknown capability.','TOOL_NOT_FOUND');
    const parsed=this.schemas.get(toolName).safeParse(args);
    if(!parsed.success)throw new AgentError('Arguments do not match the capability schema.','INVALID_ARGUMENT');
    const context=this._context(invocation);if(!this.nativeProviders.has(toolName))assertPlatformCapability(toolName,this.config.platform??process.platform);
    let began=false;
    try{return await this.coordinator.run({tool:toolName,meta:tool.meta,args:parsed.data,clientId:context.clientId,signal:invocation.signal},async lease=>{
      began=true;this._context(invocation);
      const result=await this._execute(tool,parsed.data,context);
      if(toolName==='process.start'&&result?.sessionId){const process=this.processManager.sessions.get(result.sessionId);if(process){process.ownerClientId=context.clientId;process.actorKind=context.kind;lease.retainUntil(this.processManager.waitForExit(result.sessionId),workspaceLease(parsed.data.cwd));}}
      return result;
    });}catch(error){
      if(!began)await writeAudit(this.config,{tool:toolName,clientId:context.clientId,phase:'coordination',ok:false,error:{code:error.code??'EXECUTION_ERROR'}}).catch(()=>{});
      error.message=redactText(error.message??'Operation failed.');if(error.details)error.details=publicOutput(error.details);throw error;
    }
  }
  async runTask(request,invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime inactive.','AGENT_CLOSED');this.authority.assertHeld();
    const schema=z.strictObject({operationId:z.string().min(8).max(128),steps:z.array(z.strictObject({tool:z.string(),args:z.record(z.string(),z.unknown())})).min(1).max(100)});
    const parsed=schema.safeParse(request);if(!parsed.success)throw new AgentError('Invalid task request.','INVALID_ARGUMENT');
    const context=this._context(invocation);
    const steps=parsed.data.steps.map(step=>{const tool=this.registry.get(step.tool);if(!tool)throw new AgentError('Unknown task capability.','TOOL_NOT_FOUND');
      if(['process.start','download.start'].includes(step.tool))throw new AgentError('Asynchronous jobs are separate task-lifetime operations.','TASK_ASYNC_STEP_UNSUPPORTED');
      const args=this.schemas.get(step.tool).safeParse(step.args);if(!args.success)throw new AgentError('Invalid task-step input.','INVALID_ARGUMENT');
      if(!this.nativeProviders.has(step.tool))assertPlatformCapability(step.tool,this.config.platform??process.platform);return {tool,args:args.data};});
    const fingerprint=sha256(jsonStable(parsed.data.steps));
    const taskPrivacy=context.kind!=='human'?this.privacy.begin('task.run'):null;
    if(context.kind!=='human')this.remoteSessions.assertAiToolAllowed('task.run');
    const record=await this.tasks.begin({clientId:context.clientId,operationId:parsed.data.operationId,fingerprint,steps:steps.length});
    if(record.replay){context.assertActive?.();if(taskPrivacy)this.privacy.assertCurrent(taskPrivacy);return {taskId:record.id,status:'completed',idempotentReplay:true,priorResultUnavailable:true};}
    const currentResources=()=>steps.flatMap(step=>resourcesForAction(step.tool.name,step.tool.meta,step.args));
    const resources=currentResources();
    const assertResources=()=>{if(jsonStable(currentResources())!==jsonStable(resources))throw new AgentError('Task resources changed; remaining steps were not executed.','ACTION_RESOURCE_CHANGED');};
    try{return await this.coordinator.run({tool:'task.run',meta:{sideEffect:true},clientId:context.clientId,signal:invocation.signal,resourcesOverride:resources},async()=>{
      assertResources();
      await this.tasks.update(record.id,{status:'running'});const results=[];
      for(let i=0;i<steps.length;i++){
        this._context(invocation);
        assertResources();
        const {tool,args}=steps[i];const key=sha256(context.clientId+'\0'+parsed.data.operationId+'\0'+i);
        results.push(await this._execute(tool,{...args,...(tool.meta.sideEffect?{operationId:key}:{})},context));
        await this.tasks.update(record.id,{completedSteps:i+1});
      }
      await this.tasks.update(record.id,{status:'completed'});context.assertActive?.();if(taskPrivacy)this.privacy.assertCurrent(taskPrivacy);return {taskId:record.id,status:'completed',results};
    });}catch(error){await this.tasks.update(record.id,{status:'uncertain',reasonCode:error.code??'TASK_FAILED'}).catch(()=>{});throw error;}
  }

  async _execute(tool,args,context){
    const started=performance.now();let ok=false,reserved=false,error,local,remote;
    const toolName=tool.name,isAi=context.kind!=='human';
    const fence=async()=>{
      context.assertActive?.();
      if(this.closed)throw new AgentError('Agent closed during operation.','AGENT_CLOSED');
      if(toolName!=='system.health'&&await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');
      if(isAi){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
    };
    try{
      if(isAi){local=this.privacy.begin(toolName);remote=this.remoteSessions.beginAiOperation(toolName,tool.meta);}
      if(['process.input','process.terminate','process.read'].includes(toolName)){const session=this.processManager.sessions.get(args.sessionId);if(session?.ownerClientId&&session.ownerClientId!==context.clientId&&context.kind!=='human')throw new PolicyError('Process belongs to another authenticated client.','PROCESS_OWNER_MISMATCH');}
      const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);
      await authorize(effective,{...tool.meta,toolName},args,{actorKind:context.kind});
      if(this.config.authorizationPolicyEnforced===true)await this.profilePolicy.enforce({tool:toolName,meta:tool.meta,args,
        privateHuman:isAi&&(this.privacy.refresh().privateHuman||this.remoteSessions.privateHumanActive()),killSwitch:await killSwitchActive(this.config)});
      await fence();
      if(tool.meta.sideEffect){const reservation=await this.idempotency.reserve(toolName,args);reserved=reservation.reserved;
        if(reservation.replay!=null){await fence();ok=true;return publicOutput({...reservation.replay,idempotentReplay:true});}}
      await fence();
      const raw=await tool.handler(args,{effectiveConfig:effective,actorKind:context.kind});const result=publicOutput(raw);
      if(toolName==='download.start'&&result?.id)this.downloadOwners.set(result.id,context);
      try{await fence();}catch(barrier){if(tool.meta.sideEffect)await this.idempotency.complete(toolName,args,{}, {storeResult:false});throw barrier;}
      if(tool.meta.sideEffect)await this.idempotency.complete(toolName,args,result,{storeResult:tool.meta.idempotencyStoreResult===true});
      await fence();ok=true;
      if(['system.health','policy.status'].includes(toolName)){
        const flags=toolName==='policy.status'?Object.fromEntries(['allowGitPush','allowMailSend','allowAppUpdates','allowAppInstalls','allowNetworkCommands','enableHostShell','enableTerminalApp','allowUnsignedApps','allowCatastrophic'].map(key=>[key,effective[key]])):{};
        return {...result,...flags,mode:effective.mode,configuredMode:this.config.mode,policyProfile:this.config.policyProfile,ownerTrustActive:effective.mode==='full'&&this.config.policyProfile==='personal_trusted_owner',authorizationBasis:this.config.controlBasis??'legacy_configuration',release:this.config.release??null,processId:process.pid};
      }
      return result;
    }catch(e){
      error={code:e.code??'EXECUTION_ERROR',name:e.name??'Error'};
      if(reserved)await this.idempotency.fail(toolName,args,e).catch(()=>{});
      // Keep emergency-stop precedence stable even when its filesystem event
      // also advances the privacy generation. Both paths suppress the result.
      if(toolName!=='system.health'&&await killSwitchActive(this.config))throw new PolicyError('Kill switch active.','KILL_SWITCH_ACTIVE');
      // A thrown handler error can itself contain private output.
      if(isAi&&toolName!=='system.health'){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
      e.message=redactText(e.message??'Operation failed.');if(e.details)e.details=publicOutput(e.details);throw e;
    }finally{
      if(remote)this.remoteSessions.endAiOperation(remote);
      await writeAudit(this.config,{tool:toolName,clientId:context.clientId,actorKind:context.kind,args:sanitizeAuditArgs(toolName,args),ok,...(error?{error}:{}),durationMs:Math.round(performance.now()-started)}).catch(()=>{});
    }
  }
}
