import {isCommandTool,replayCommandOutcome} from './command-outcome.mjs';
import {STEP_KEY_STRATEGY,taskStepOperationId,taskFailureEvidence,taskStepFailed} from './tasks/task-execution-evidence.mjs';
import {prepareWorkflow} from './workflows/deterministic-engine.mjs';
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
import {publicOutput,publicToolOutput,redactText} from './output-boundary.mjs';
import {RoutineStore} from './workflows/routine-store.mjs';
import {assertAllowedPath} from './path-policy.mjs';
import {capabilityAvailability,assertPlatformCapability} from './platform/contracts.mjs';
import {desktopControlLimits} from './desktop-control-limits.mjs';
import {LocalConsentAuthority,readLocalControl} from './authorization/local-consent.mjs';
import {effectiveAuthorizationConfig} from './authorization/effective-config.mjs';
import {ProfilePolicyGate} from './authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from './authorization/target-registry.mjs';
import {readRuntimeProvenance} from './installation/runtime-provenance.mjs';
import {assertNoUnmanagedMeshInstall} from './platform/windows-installer-guard.mjs';
import {policyReadiness} from './capability-contracts.mjs';
import {taskSchema,expectationsMatch} from './tasks/task-schema.mjs';
import {taskRequestReceipt,taskConsentContract} from './tasks/task-request-context.mjs';
import {runtimeUpdateReadiness,windowsNativePauseDirectory} from './updates/runtime-readiness.mjs';
import {watch as watchState} from 'node:fs';

const shutdownControlHolds=new Set(['STOP_OR_SAFETY_HOLD','PRIVATE_HUMAN','CONNECTION_PAUSED']);
function retirementReady(readiness,purpose){
  return readiness.resourceState==='observed_idle'&&readiness.reasons.every(reason=>
    reason==='STABLE_TRANSPORT_NOT_INTEGRATED'||purpose==='shutdown'&&shutdownControlHolds.has(reason));
}

export class AgentRuntime {
  #principals=new WeakMap();
  #updateAdmission={held:false,active:0,permit:null};
  constructor(config,{ownerAuthority=null,targetResolver=null,authenticateClient=null,registryFactory=buildRegistry,capabilityProviders=[],deviceAuthority=null}={}){
    this.config=config;this.authenticateClient=authenticateClient;this.liveClients=new Map();this.activeTasks=new Map();
    this.updateReadinessActivity={generation:0,active:new Map()};
    // Only the installed host's private IPC adapter supplies a delegated lease.
    // This cannot be selected through config, a tool argument or client metadata.
    this.authority=deviceAuthority??new DeviceAuthority(config);
    this.ownerAuthority=ownerAuthority??new LocalConsentAuthority({stateDir:config.stateDir});
    this.profilePolicy=new ProfilePolicyGate(config,{ownerAuthority:this.ownerAuthority,targetResolver:targetResolver??new VerifiedTargetRegistry(config.trustedTargets??[])});
    this.coordinator=new ResourceArbiter();this.processManager=new ProcessManager(config);
    this.registry=registryFactory(config,this.processManager);
    this.nativeProviders=new Set();
    for(const provider of capabilityProviders){
      if(provider.platform!==(config.platform??process.platform))continue;
      const descriptor=this.registry.get(provider.tool);
      if(!descriptor||typeof provider.execute!=='function')throw new AgentError('Invalid native capability provider.','PLATFORM_PROVIDER_INVALID');
      descriptor.handler=(args,context)=>provider.execute(args,{...context,processManager:this.processManager});this.nativeProviders.add(provider.tool);
      if(provider.description)descriptor.description=provider.description;
      if(provider.inputProperties)descriptor.inputSchema={...descriptor.inputSchema,properties:{...descriptor.inputSchema.properties,...provider.inputProperties}};
      if(provider.inputRequired)descriptor.inputSchema={...descriptor.inputSchema,required:[...new Set([...(descriptor.inputSchema.required??[]),...provider.inputRequired])]};
    }
    this.schemas=new Map([...this.registry.values()].map(d=>[d.name,z.fromJSONSchema(d.inputSchema)]));
    this.privacy=new PrivacyState(config,{onChange:s=>{if(s.privateHuman)this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE',{nonHumanOnly:true});}});
    this.remoteSessions=new RemoteSessionManager({privacyState:this.privacy,
      onHumanTakeover:()=>this.coordinator.invalidateQueued('REMOTE_CONTROL_LEASE_DENIED',{foregroundOnly:true,nonHumanOnly:true}),
      onPrivateBarrier:async()=>{this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE',{nonHumanOnly:true});for(const s of this.processManager.sessions.values())if(s.status==='running'&&s.actorKind!=='human')this.processManager.terminate(s.sessionId,'SIGKILL');await this._stopDownloads();}
    });
    this.idempotency=new IdempotencyStore(config);this.closed=false;this.tasks=new TaskJournal(config);this.downloadOwners=new Map();
    this.routines=new RoutineStore(config,{validatePath:p=>assertAllowedPath(p,config,{mustExist:false}),preflight:(owner,definition)=>this._routinePreflight(owner,definition),execute:(owner,request)=>this._routineExecute(owner,request),pollDownload:(owner,id)=>this._withRoutineOwner(owner,proof=>this.call('download.status',{id},{principalToken:proof}))});
    // Count the complete public operation, including authentication, journal
    // writes and work before a coordinator lease exists. This is a local host
    // lifecycle fence; invocation metadata cannot acquire or release it.
    const track=(object,name)=>{
      const original=object[name];
      object[name]=(...args)=>{
        const admission=this.#updateAdmission;
        if(admission.held){const error=new AgentError('Runtime replacement admission is held.','RUNTIME_UPDATE_ADMISSION_HELD');if(original.constructor.name==='AsyncFunction')return Promise.reject(error);throw error;}
        admission.active++;
        try{const result=original.apply(object,args);if(result&&typeof result.then==='function')return Promise.resolve(result).finally(()=>admission.active--);admission.active--;return result;}
        catch(error){admission.active--;throw error;}
      };
    };
    for(const name of ['call','runTask','resumeTask','workflow','routine','taskStatus','cancelTask','connectClient','humanBrowser','assertAiMetadataAccess','describeTools','_routinePreflight','_withRoutineOwner'])track(this,name);
    for(const name of ['createPairing','redeemPairing','setMode','acquireControl','validateInput'])track(this.remoteSessions,name);
  }
  async init({pauseRoutines=false}={}){
    if(pauseRoutines)this.routines.pauseAdmission();
    await this.authority.acquire();
    try{await this.idempotency.init();await this.tasks.init();this.privacy.init();await this.routines.init();this.initialized=true;}
    catch(error){await this.authority.release();this.privacy.close();throw error;}
    this.updateControlEpoch=0;this.updateControlFaulted=false;
    this.updateControlWatchers=[];
    const controlName=name=>(this.config.platform??process.platform)==='win32'?String(name).toUpperCase():String(name);
    const watchControls=(directory,names)=>{
      try{
        const watched=names.map(controlName);
        const watcher=watchState(directory,{persistent:false},(_event,name)=>{if(name==null||watched.includes(controlName(name)))this.updateControlEpoch++;});
        watcher.on('error',()=>{this.updateControlFaulted=true;this.updateControlEpoch++;});
        this.updateControlWatchers.push(watcher);
      }catch{this.updateControlFaulted=true;}
    };
    watchControls(this.config.stateDir,['PRIVATE_HUMAN','PRIVATE_REMOTE.json','CONNECTION_PAUSED','full-control.json',this.config.killSwitchFile.split(/[\\/]/).at(-1)]);
    const nativePauseDirectory=windowsNativePauseDirectory(this.config);
    if(nativePauseDirectory)watchControls(nativePauseDirectory,['CONNECTION_PAUSED']);
    this.killWatcher=setInterval(async()=>{
      if(this.checkingKill||this.closed)return;this.checkingKill=true;
      try{
        for(const [id,check] of this.liveClients){try{check();}catch{this.revokeClient(id);}}
        const stopped=await killSwitchActive(this.config);if(this.closed)return;const privateNow=this.privacy.refresh().privateHuman;
        if(stopped||privateNow){
          if(!this.wasStopped)this.coordinator.invalidateQueued(stopped?'KILL_SWITCH_ACTIVE':'PRIVATE_HUMAN_ACTIVE',{nonHumanOnly:!stopped});
          this.wasStopped=true;for(const session of this.processManager.sessions.values())if(session.status==='running'&&(stopped||session.actorKind!=='human'))this.processManager.terminate(session.sessionId,'SIGKILL');await this._stopDownloads({includeHuman:stopped});
        }else{if(this.wasStopped)this.registry.browserSessions?.resumeAfterBarrier();this.wasStopped=false;}
      }catch{this.coordinator.invalidateQueued('SAFETY_STATE_UNAVAILABLE');this.processManager.stopAll('SIGKILL');this.registry.searches?.stop();}
      finally{this.checkingKill=false;}
    },100);this.killWatcher.unref();return this;
  }
  async _stopDownloads({includeHuman=false}={}){this.registry.maintenance?.cancelAll({includeHuman});this.registry.admin?.cancelAll({includeHuman});this.registry.browserSessions?.suspend({includeHuman});this.registry.searches?.stop({includeHuman});const jobs=await this.registry.get('download.list')?.handler({}).catch(()=>null);for(const job of jobs?.downloads??[])if(job.status==='running'&&(includeHuman||this.downloadOwners.get(job.id)?.kind!=='human'))await this.registry.get('download.cancel')?.handler({id:job.id}).catch(()=>{});}
  close(){if(this.closed)return this.closing??Promise.resolve();this.closed=true;clearInterval(this.killWatcher);for(const watcher of this.updateControlWatchers??[])watcher.close();this.registry.maintenance?.close();this.registry.admin?.close();const routinesClosed=this.routines.close();const searchesClosed=this.registry.searches?.close();const preserveBrowsers=process.platform==='darwin'&&(this.config.platform??process.platform)==='darwin'&&this.config.managedBrowserHeadless!==true;const browsersClosed=preserveBrowsers?Promise.resolve().then(()=>this.registry.browserSessions?.shutdown({preserveBrowsers:true})):Promise.resolve(this.registry.browserSessions?.media?.close()).then(()=>this.registry.browserSessions?.shutdown());this.privacy.close();this.coordinator.invalidateQueued('AGENT_CLOSED');this.processManager.stopAll('SIGKILL');const processesClosed=Promise.all([...this.processManager.sessions.values()].map(s=>s.done));const pending=[this.coordinator.whenIdle(),routinesClosed,processesClosed,searchesClosed,browsersClosed];return this.closing=preserveBrowsers?Promise.allSettled(pending).then(async results=>{const failures=results.filter(r=>r.status==='rejected').map(r=>r.reason);if(failures.length)throw new AggregateError(failures,'Agent teardown incomplete');await this.authority.release();}):Promise.all(pending).then(()=>this.authority.release());}
  async assertAiMetadataAccess(){this.privacy.begin('agent.capabilities');this.remoteSessions.assertAiToolAllowed('agent.capabilities');if(await killSwitchActive(this.config))throw new PolicyError('Kill switch active.','KILL_SWITCH_ACTIVE');}
  updateReadinessSnapshot(){return runtimeUpdateReadiness(this);}
  tryQuiesceForUpdate(){return this.#tryQuiesceForRetirement('update');}
  tryQuiesceForShutdown(){return this.#tryQuiesceForRetirement('shutdown');}
  async #tryQuiesceForRetirement(purpose){
    const admission=this.#updateAdmission;
    // Never hold admission across already-admitted work: its nested operations
    // and ordinary routine occurrences must finish normally.
    if(admission.held||admission.active||this.routines.ticking)return {decision:'defer',reason:'RUNTIME_BUSY'};
    const epoch=this.#updateEpoch(),permit=Object.freeze({});
    admission.held=true;admission.permit=permit;admission.epoch=epoch;admission.purpose=purpose;
    this.routines.pauseAdmission();
    try{
      const readiness=await this.updateReadinessSnapshot();
      if(admission.permit!==permit)return {decision:'defer',readiness};
      if(!this.#sameUpdateEpoch(epoch)||!admission.held||admission.active||!retirementReady(readiness,purpose)){
        this.resumeAfterUpdateDeferral();return {decision:'defer',readiness};
      }
      return {decision:'quiesced',permit,readiness};
    }catch(error){if(admission.permit===permit)this.resumeAfterUpdateDeferral();throw error;}
  }
  resumeAfterUpdateDeferral(){const admission=this.#updateAdmission;admission.permit=null;admission.purpose=null;admission.held=false;if(!this.closed)this.routines.resumeAdmission();}
  #updateEpoch(){this.authority.assertHeld();this.privacy.refresh();return {control:this.updateControlEpoch,privacy:this.privacy.generation,server:this.authority.server,lock:this.authority.lockFile};}
  #sameUpdateEpoch(epoch){try{const now=this.#updateEpoch();return !this.updateControlFaulted&&Object.keys(epoch).every(key=>epoch[key]===now[key]);}catch{return false;}}
  retireForUpdate(permit){return this.#retireWithPermit(permit,'update');}
  retireForShutdown(permit){return this.#retireWithPermit(permit,'shutdown');}
  async #retireWithPermit(permit,purpose){
    const admission=this.#updateAdmission;
    const valid=()=>admission.held&&permit&&permit===admission.permit&&purpose===admission.purpose&&!admission.active;
    const invalid=()=>new AgentError('Retirement permit unavailable.',purpose==='shutdown'?'RUNTIME_SHUTDOWN_PERMIT_INVALID':'RUNTIME_UPDATE_PERMIT_INVALID');
    if(!valid())throw invalid();
    const readiness=await this.updateReadinessSnapshot();
    if(!valid())throw invalid();
    if(!this.#sameUpdateEpoch(admission.epoch)||!retirementReady(readiness,purpose)){
      this.resumeAfterUpdateDeferral();return {decision:'defer',readiness};
    }
    admission.permit=null;admission.purpose=null;
    // close() terminates managed resources. It is reached only after the real
    // runtime proved all resources idle while new admission remained held.
    this.authority.markCleanRetirement?.();await this.close();return {decision:'retired'};
  }
  listTools(){return [...this.registry.values()].map(({name,description,meta,inputSchema})=>({name,description,annotations:meta.annotations,inputSchema,availability:this.nativeProviders.has(name)?{supported:true,provider:this.config.platform??process.platform,verification:'REGISTERED_PROVIDER_REQUIRES_LIVE_ACCEPTANCE'}:capabilityAvailability(name,this.config.platform??process.platform)}));}
  async describeTools(){const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);return this.listTools().map(t=>({...t,readiness:policyReadiness(effective,this.registry.get(t.name).meta,t.availability)}));}

  // Only a trusted transport verifier can construct a human execution context.
  // clientId/kind/verified flags inside MCP arguments or invocation metadata grant nothing.
  async connectClient(transportProof){
    if(typeof this.authenticateClient!=='function')throw new PolicyError('Client authentication adapter is not configured.','CLIENT_AUTHENTICATION_REQUIRED');
    const p=await this.authenticateClient(transportProof);
    if(!p||p.verified!==true||!['human','ai','automation'].includes(p.kind)||typeof p.clientId!=='string'||!p.clientId||p.clientId.length>80)throw new PolicyError('Client authentication failed.','CLIENT_AUTHENTICATION_REQUIRED');
    const token=Object.freeze({});this.#principals.set(token,Object.freeze({kind:p.kind,clientId:p.clientId,generation:p.generation??1,assertTransport:p.assertActive}));
    p.assertActive?.();this.liveClients.set(p.clientId,p.assertActive??(()=>{}));
    let revoked=false;
    return Object.freeze({
      identity:Object.freeze({clientId:p.clientId,kind:p.kind,generation:p.generation??1}),
      call:(name,args,options={})=>{if(revoked)return Promise.reject(new PolicyError('Client has been revoked.','CLIENT_REVOKED'));return this.call(name,args,{principalToken:token,signal:options.signal});},
      // Signed-job metadata belongs to the authenticated transport, not tool
      // arguments. Retain this client's opaque runtime authority in the closure.
      callSignedAdmin:(args,adminJob,options={})=>{
        if(revoked)return Promise.reject(new PolicyError('Client has been revoked.','CLIENT_REVOKED'));
        if(typeof adminJob?.principal!=='string'||!/^[a-f0-9]{64}$/.test(adminJob.principal)||p.clientId!=='hub-'+adminJob.principal)return Promise.reject(new PolicyError('Signed administrator job required.','ADMIN_JOB_TRANSPORT_INVALID'));
        return this.call('system.admin.exec',args,{principalToken:token,adminJob,signal:options.signal});
      },
      runTask:(request,options={})=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));return this.runTask(request,{principalToken:token,signal:options.signal});},
      resumeTask:(request,options={})=>revoked?Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED')):this.runTask(request,{principalToken:token,resume:true,signal:options.signal}),
      taskStatus:(operationId,options={})=>revoked?Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED')):this.taskStatus(operationId,{principalToken:token,signal:options.signal}),
      cancelTask:(operationId,options={})=>revoked?Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED')):this.cancelTask(operationId,{principalToken:token,signal:options.signal}),
      workflow:(request,options={})=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));const {tool,args}=prepareWorkflow(request);return this.call(tool,args,{principalToken:token,signal:options.signal});},
      routine:(action,args={},options={})=>this.routine(action,args,{principalToken:token,signal:options.signal}),
      browser:(action,args={})=>this.humanBrowser(action,args,{principalToken:token}),
      setPrivateHuman:active=>{if(revoked)throw new PolicyError('Client revoked.','CLIENT_REVOKED');const c=this._context({principalToken:token});if(c.kind!=='human')throw new PolicyError('Only the authenticated human path may select privacy.','HUMAN_REQUIRED');this.privacy.setRemote(active);this.remoteSessions.privateLatch=Boolean(active);return this.privacy.snapshot();},
      revoke:()=>{revoked=true;this.#principals.delete(token);this.revokeClient(p.clientId);}

    });
  }
  _context(invocation){
    const assertDeadline=()=>{if(invocation?.signal?.aborted)throw new AgentError('Operation cancelled before execution.','ACTION_CANCELLED');};assertDeadline();
    const proof=invocation?.principalToken;
    if(proof!==undefined){const p=this.#principals.get(proof);if(!p)throw new PolicyError('Unrecognized client authority.','CLIENT_AUTHENTICATION_REQUIRED');p.assertTransport?.();return {...p,signal:invocation.signal,assertActive:()=>{assertDeadline();p.assertTransport?.();if(!this.#principals.has(proof))throw new PolicyError('Client revoked during operation.','CLIENT_REVOKED');}};}
    const clientId=typeof invocation?.clientId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(invocation.clientId)?invocation.clientId:'legacy-mcp';
    return {kind:'ai',clientId,signal:invocation?.signal,assertActive:assertDeadline};
  }
  async humanBrowser(action,args,invocation){
    const c=this._context(invocation);if(c.kind!=='human')throw new PolicyError('Human browser route required.','HUMAN_REQUIRED');
    if(!['status','capture','control','input'].includes(action))throw new AgentError('Unknown browser viewer operation.','INVALID_ARGUMENT');
    const fence=async()=>{c.assertActive?.();if(this.closed)throw new AgentError('Agent closed.','AGENT_CLOSED');if(await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');};
    await fence();const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);
    await authorize(effective,{sideEffect:['control','input'].includes(action),capability:'browser',...(['control','input'].includes(action)?{risk:'full'}:{})},args,{actorKind:'human'});
    const result=await this.registry.browserSessions[action](args,{ownerClientId:c.clientId,actorKind:'human',assertActive:fence});await fence();return result;
  }
  resumeTask(request,invocation={}){return this.runTask(request,{...invocation,resume:true});}
  workflow(request,invocation={}){const {tool,args}=prepareWorkflow(request);return this.call(tool,args,invocation);}
  revokeClient(clientId){this.registry.maintenance?.cancelOwner(clientId);this.registry.admin?.cancelOwner(clientId);this.liveClients.delete(clientId);this.registry.searches?.stop({owner:clientId});this.processManager.stopOwner(clientId);for(const task of this.activeTasks.values())if(task.clientId===clientId)task.controller.abort();for(const [id,owner]of this.downloadOwners)if(owner.clientId===clientId)this.registry.get('download.cancel')?.handler({id}).catch(()=>{});}
  _metadataContext(invocation){const c=this._context(invocation);c.assertActive?.();if(c.kind!=='human'){this.privacy.begin('task.status');this.remoteSessions.assertAiToolAllowed('task.status');}return c;}
  async taskStatus(operationId,invocation={}){const c=this._metadataContext(invocation),epoch=c.kind!=='human'?this.privacy.begin('task.status'):null;const record=await this.tasks.status({clientId:c.clientId,operationId});c.assertActive?.();if(epoch)this.privacy.assertCurrent(epoch);if(await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');return {...record,observationScope:'HISTORICAL_EXECUTION_RECORD',currentTargetsReobserved:false};}
  async cancelTask(operationId,invocation={}){const c=this._metadataContext(invocation),record=await this.taskStatus(operationId,invocation);const active=this.activeTasks.get(record.id);if(active){active.controller.abort();return {taskId:record.id,cancellationRequested:true};}if(record.status==='completed')return record;return this.tasks.update(record.id,{status:record.status==='committing'||record.inFlight?.sideEffect?'uncertain':'paused',reasonCode:'TASK_CANCELLED'});}
  _effectArgs(args,context){return args.operationId&&context.clientId!=='legacy-mcp'?{...args,operationId:sha256(context.clientId+'\0'+args.operationId)}:args;}
  async _routinePreflight(owner,definition){
    if(this.closed||!this.initialized)throw new AgentError('Runtime inactive.','AGENT_CLOSED');
    const p=this.clientRegistry?.restoreSavedOwner(owner);if(!p)throw new PolicyError('Saved routine owner unavailable.','CLIENT_REVOKED');
    const {tool,args}=prepareWorkflow({workflow:definition.workflow,input:definition.input,operationId:'routine-preflight'}),descriptor=this.registry.get(tool);
    if(p.kind!=='human'){this.privacy.begin('routine.run');this.remoteSessions.assertAiToolAllowed('routine.run');}
    const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);
    await authorize(effective,{...descriptor.meta,toolName:tool},args,{actorKind:p.kind});
    if(this.config.authorizationPolicyEnforced===true)await this.profilePolicy.enforce({tool,meta:descriptor.meta,args,privateHuman:p.kind!=='human'&&(this.privacy.refresh().privateHuman||this.remoteSessions.privateHumanActive()),killSwitch:await killSwitchActive(this.config)});
    p.assertActive();
  }
  async _withRoutineOwner(owner,fn){
    const p=this.clientRegistry?.restoreSavedOwner(owner);if(!p)throw new PolicyError('Saved routine owner unavailable.','CLIENT_REVOKED');
    const proof=Object.freeze({});this.#principals.set(proof,{kind:p.kind,clientId:p.clientId,generation:p.generation,assertTransport:p.assertActive});
    try{return await fn(proof);}finally{this.#principals.delete(proof);}
  }
  _routineExecute(owner,request){return this._withRoutineOwner(owner,proof=>this.workflow(request,{principalToken:proof}));}
  async routine(action,args={},invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime inactive.','AGENT_CLOSED');this.authority.assertHeld();
    const c=this._metadataContext(invocation);if(!c.generation)throw new PolicyError('Authenticated client required.','CLIENT_AUTHENTICATION_REQUIRED');
    const epoch=c.kind!=='human'?this.privacy.begin('routine.'+action):null;
    if(await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');
    if(!args||typeof args!=='object'||Array.isArray(args))throw new AgentError('Invalid routine request.','ROUTINE_INPUT_INVALID');
    const owner={clientId:c.clientId,kind:c.kind,generation:c.generation};let result;
    if(action==='save'){await this._routinePreflight(owner,args);result=await this.routines.save(args,owner);}
    else if(action==='list'&&Object.keys(args).length===0)result=this.routines.list(owner);
    else if(action==='history'&&Object.keys(args).every(x=>x==='id'))result=this.routines.history(owner,args.id);
    else if(action==='set_enabled'&&Object.keys(args).every(x=>['id','enabled'].includes(x)))result=await this.routines.setEnabled(owner,args);
    else if(action==='remove'&&Object.keys(args).every(x=>x==='id'))result=await this.routines.remove(owner,args);
    else if(action==='run'&&Object.keys(args).every(x=>['id','operationId'].includes(x)))result=await this.routines.run(owner,args);
    else if(action==='emit'&&Object.keys(args).every(x=>['name','operationId'].includes(x)))result=await this.routines.emit(owner,args);
    else throw new AgentError('Unsupported routine action.','ROUTINE_INPUT_INVALID');
    c.assertActive?.();if(epoch)this.privacy.assertCurrent(epoch);await writeAudit(this.config,{tool:'routine.'+action,clientId:c.clientId,actorKind:c.kind,args:{id:result?.id??args.id??null,operationId:args.operationId??null,requestDigest:sha256(jsonStable(args))},ok:true}).catch(()=>{});return publicOutput(result);
  }
  async call(toolName,args={},invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime is not active.','AGENT_CLOSED');this.authority.assertHeld();
    const tool=this.registry.get(toolName);if(!tool)throw new AgentError('Unknown capability.','TOOL_NOT_FOUND');
    const parsed=this.schemas.get(toolName).safeParse(args);
    if(!parsed.success)throw new AgentError('Arguments do not match the capability schema.','INVALID_ARGUMENT');
    const context=this._context(invocation);
    if(toolName==='system.admin.exec')context.adminJob=invocation.adminJob;
    if(!this.nativeProviders.has(toolName))assertPlatformCapability(toolName,this.config.platform??process.platform);
    let began=false;
    try{return await this.coordinator.run({tool:toolName,meta:tool.meta,args:parsed.data,clientId:context.clientId,actorKind:context.kind,signal:invocation.signal},async lease=>{
      began=true;this._context(invocation);
      const existingSessions=new Set(this.processManager.sessions.keys());
      const result=await this._execute(tool,parsed.data,context);
      // Reads, input, cancellation and cached start receipts refer to an
      // existing job. They must not acquire another lifetime lease or reset
      // the original job's cooperative/exclusive mode.
      if(result?.sessionId&&!existingSessions.has(result.sessionId)){const process=this.processManager.sessions.get(result.sessionId);if(process){process.ownerClientId=context.clientId;process.actorKind=context.kind;lease.retainUntil(this.processManager.waitForExit(result.sessionId),workspaceLease(process.cwd),{allowOwnerContinuation:parsed.data.workspaceAccess==='owner_continuation'});}}
      return result;
    });}catch(error){
      if(!began)await writeAudit(this.config,{tool:toolName,clientId:context.clientId,phase:'coordination',ok:false,error:{code:error.code??'EXECUTION_ERROR'}}).catch(()=>{});
      error.message=redactText(error.message??'Operation failed.');if(error.details)error.details=publicOutput(error.details);throw error;
    }
  }
  async _taskTarget(tool,args,snapshots){
    if(this.config.enforceTaskSnapshots!==true||!tool.meta.sideEffect)return snapshots;
    if(['ui.focus_app','browser.navigate','browser.open_url','browser.switch_tab'].includes(tool.name))return {};
    const app=args.expectedApp??(tool.name.startsWith('browser.')?args.browser??'Safari':null);
    if(!app)return snapshots;
    const front=await this.registry.get('ui.frontmost').handler({});
    if(front.app!==app||args.expectedWindow&&!front.window?.includes(args.expectedWindow))throw new AgentError('Task foreground target changed.','TASK_TARGET_CHANGED');
    if(!Number.isSafeInteger(front.windowNumber)||front.windowNumber<=0)throw new AgentError('A stable window identity could not be verified.','TASK_TARGET_UNVERIFIED');
    let origin=null;
    if(['Safari','Google Chrome','Chromium','Brave Browser','Microsoft Edge'].includes(app)){const result=await this.registry.get('browser.front_url').handler({browser:app});origin=new URL(result.url).origin;}
    if(args.expectedOrigin&&new URL(args.expectedOrigin).origin!==origin)throw new AgentError('Task browser origin changed.','TASK_TARGET_CHANGED');
    const fingerprint=sha256(jsonStable({app,pid:front.pid,window:front.window,windowNumber:front.windowNumber??null,origin}));
    if(snapshots[app]&&snapshots[app]!==fingerprint)throw new AgentError('Task app, window or origin changed; remaining steps were not executed.','TASK_TARGET_CHANGED');
    return {...snapshots,[app]:fingerprint};
  }
  async runTask(request,invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime inactive.','AGENT_CLOSED');this.authority.assertHeld();
    const schema=taskSchema;
    const parsed=schema.safeParse(request);if(!parsed.success)throw new AgentError('Invalid task request.','INVALID_ARGUMENT');
    const context=this._context(invocation);
    const steps=parsed.data.steps.map(step=>{const tool=this.registry.get(step.tool);if(!tool)throw new AgentError('Unknown task capability.','TOOL_NOT_FOUND');
      if(['process.start','terminal.start','download.start','system.maintenance.run'].includes(step.tool))throw new AgentError('Asynchronous jobs are separate task-lifetime operations.','TASK_ASYNC_STEP_UNSUPPORTED');
      const args=this.schemas.get(step.tool).safeParse(step.args);if(!args.success)throw new AgentError('Invalid task-step input.','INVALID_ARGUMENT');
      if(!this.nativeProviders.has(step.tool))assertPlatformCapability(step.tool,this.config.platform??process.platform);return {tool,args:args.data};});
    const checks=(parsed.data.completionChecks??[]).map(check=>{const tool=this.registry.get(check.tool);if(!tool)throw new AgentError('Unknown outcome observer.','TOOL_NOT_FOUND');if(tool.meta.sideEffect||tool.meta.annotations.readOnlyHint!==true)throw new AgentError('Final-state observers must be declared read-only.','TASK_OBSERVER_MUST_BE_READ_ONLY');const args=this.schemas.get(check.tool).safeParse(check.args);if(!args.success)throw new AgentError('Invalid observer input.','INVALID_ARGUMENT');if(!this.nativeProviders.has(check.tool))assertPlatformCapability(check.tool,this.config.platform??process.platform);return {tool,args:args.data,expect:check.expect};});
    const fingerprint=sha256(jsonStable(checks.length?{steps:parsed.data.steps,completionChecks:parsed.data.completionChecks}:parsed.data.steps));
    const taskPrivacy=context.kind!=='human'?this.privacy.begin('task.run'):null;
    if(context.kind!=='human')this.remoteSessions.assertAiToolAllowed('task.run');
    const record=await this.tasks.begin({clientId:context.clientId,operationId:parsed.data.operationId,fingerprint,steps:steps.length,resume:invocation.resume===true,requestContext:taskRequestReceipt(parsed.data.requestContext),stepKeyStrategy:STEP_KEY_STRATEGY});
    const requestSummary={taskConsent:taskConsentContract,...(record.requestContext?{requestContext:record.requestContext}:{})};
    if(record.replay&&!checks.length){context.assertActive?.();if(taskPrivacy)this.privacy.assertCurrent(taskPrivacy);return {...requestSummary,taskId:record.id,status:'completed',completionScope:'TOOL_STEPS',declaredOutcomeVerified:false,idempotentReplay:true,priorResultUnavailable:true};}
    if(this.activeTasks.has(record.id))throw new AgentError('Task is already active.','TASK_ALREADY_RUNNING');
    const controller=new AbortController(),abort=()=>controller.abort();invocation.signal?.addEventListener('abort',abort,{once:true});if(invocation.signal?.aborted)abort();
    this.activeTasks.set(record.id,{controller,clientId:context.clientId});context.signal=controller.signal;context.taskId=record.id;
    try{
    if(record.inFlight?.uncertainOutcome)throw new AgentError('The interrupted step did not confirm success; reconcile before resuming.','TASK_RECONCILIATION_REQUIRED');
    if(record.inFlight?.sideEffect){const i=record.inFlight.index,step=steps[i];const operationId=taskStepOperationId(record,context.clientId,parsed.data.operationId,i,step.args.operationId);const receipt=await this.idempotency.receipt(step.tool.name,this._effectArgs({...step.args,operationId},context));
      if(isCommandTool(step.tool.name)&&receipt?.executionOutcome?.successful===false){const failure=taskFailureEvidence(step.tool.name,i,replayCommandOutcome(receipt.executionOutcome));await this.tasks.update(record.id,{failure,inFlight:{index:i,tool:step.tool.name,sideEffect:true,uncertainOutcome:true}});}
      if(receipt?.status!=='completed'||isCommandTool(step.tool.name)&&receipt.executionOutcome?.successful!==true)throw new AgentError('Interrupted external effect needs reconciliation; it was not retried.','TASK_RECONCILIATION_REQUIRED');
      record.completedSteps=i+1;record.receipts=[...(record.receipts??[]),{index:i,tool:step.tool.name,resultHash:receipt.resultHash,reconciled:true}];record.inFlight=null;await this.tasks.update(record.id,{completedSteps:record.completedSteps,receipts:record.receipts,inFlight:null});
    }
    const currentResources=()=>[...steps,...checks].flatMap(step=>resourcesForAction(step.tool.name,step.tool.meta,step.args));
    const resources=currentResources();
    const assertResources=()=>{if(jsonStable(currentResources())!==jsonStable(resources))throw new AgentError('Task resources changed; remaining steps were not executed.','ACTION_RESOURCE_CHANGED');};
    return await this.coordinator.run({tool:'task.run',meta:{sideEffect:true},clientId:context.clientId,actorKind:context.kind,signal:controller.signal,resourcesOverride:resources},async()=>{
      assertResources();
      await this.tasks.update(record.id,{status:'running'});const results=[];let outputBytes=0;let receipts=record.receipts??[];let targetSnapshots=record.targetSnapshots??{};
      for(let i=record.completedSteps??0;i<steps.length;i++){
        if(controller.signal.aborted)throw new AgentError('Task cancelled.','TASK_CANCELLED');
        this._context(invocation);
        assertResources();
        const {tool,args}=steps[i];const key=taskStepOperationId(record,context.clientId,parsed.data.operationId,i,args.operationId);
        targetSnapshots=await this._taskTarget(tool,args,targetSnapshots);
        await this.tasks.update(record.id,{targetSnapshots,status:tool.meta.sideEffect?'committing':'running',inFlight:{index:i,tool:tool.name,sideEffect:Boolean(tool.meta.sideEffect)}});
        const result=await this._execute(tool,{...args,...(tool.meta.sideEffect?{operationId:key}:{})},context);
        if(taskStepFailed(tool.name,result)){const failure=taskFailureEvidence(tool.name,i,result);await this.tasks.update(record.id,{failure,inFlight:{index:i,tool:tool.name,sideEffect:Boolean(tool.meta.sideEffect),uncertainOutcome:true}});throw new AgentError('Task step did not confirm successful completion; remaining steps were not executed. Inspect task.status with the original operationId for observed failure metadata and retained output recovery.','TASK_STEP_FAILED',{taskId:record.id,failure});}
        const bytes=Buffer.byteLength(JSON.stringify(result));outputBytes+=bytes;results.push(outputBytes<=this.config.maxToolOutputBytes?result:{resultOmitted:true,index:i,reason:'TASK_OUTPUT_LIMIT'});
        receipts=[...receipts,{index:i,tool:tool.name,resultHash:sha256(jsonStable(result)),completedAt:new Date().toISOString()}];
        await this.tasks.update(record.id,{status:'running',completedSteps:i+1,inFlight:null,receipts});
      }
      const observed=[];
      for(const check of checks){
        if(controller.signal.aborted)throw new AgentError('Task cancelled.','TASK_CANCELLED');
        this._context(invocation);assertResources();
        const actual=await this._execute(check.tool,check.args,context);
        if(!expectationsMatch(actual,check.expect))throw new AgentError('Fresh target readback did not match the declared final outcome. Previously committed effects were not repeated.','TASK_OUTCOME_UNVERIFIED');
        observed.push({tool:check.tool.name,verified:true,resultHash:sha256(jsonStable(actual)),expectationsHash:sha256(jsonStable(check.expect))});
      }
      await this.tasks.update(record.id,{status:'completed',completionScope:checks.length?'DECLARED_FINAL_STATE_CHECKS':'TOOL_STEPS',verification:observed,verificationObservedAt:new Date().toISOString()});context.assertActive?.();if(taskPrivacy)this.privacy.assertCurrent(taskPrivacy);return {...requestSummary,taskId:record.id,status:'completed',completionScope:checks.length?'DECLARED_FINAL_STATE_CHECKS':'TOOL_STEPS',declaredOutcomeVerified:checks.length>0,verification:{checks:observed},...(record.replay?{idempotentReplay:true,priorResultUnavailable:true}:{}),results};
    });}catch(error){const current=await this.tasks.status({clientId:context.clientId,operationId:parsed.data.operationId}).catch(()=>null);await this.tasks.update(record.id,{status:current?.inFlight?.sideEffect?'uncertain':controller.signal.aborted?'paused':'failed',reasonCode:error.code??'TASK_FAILED'}).catch(()=>{});throw error;}
    finally{invocation.signal?.removeEventListener('abort',abort);this.activeTasks.delete(record.id);}
  }

  async _execute(tool,args,context){
    const started=performance.now();let ok=false,reserved=false,error,local,remote;
    const toolName=tool.name,isAi=context.kind!=='human';
    const readinessToken=Symbol();this.updateReadinessActivity.active.set(readinessToken,toolName);this.updateReadinessActivity.generation++;
    // Session/job managers own durable dispatch and fresh receipt reconciliation.
    // Wrapping their operation IDs caches stale submissions and makes cancel
    // collide with the run it is meant to target.
    const genericReceipt=tool.meta.sideEffect&&!tool.meta.browserSessionReceipt&&!tool.meta.maintenanceReceipt;
    const fence=async()=>{
      context.assertActive?.();
      if(context.signal?.aborted)throw new AgentError('Task was cancelled during execution.','TASK_CANCELLED');
      if(this.closed)throw new AgentError('Agent closed during operation.','AGENT_CLOSED');
      if(toolName!=='system.health'&&await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');
      if(isAi){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
    };
    try{
      if(isAi){local=this.privacy.begin(toolName);remote=this.remoteSessions.beginAiOperation(toolName,tool.meta);}
      if(['process.input','process.terminate','process.read','terminal.input','terminal.terminate','terminal.read'].includes(toolName)){const session=this.processManager.sessions.get(args.sessionId);if(session&&(session.ownerClientId??'legacy-mcp')!==context.clientId&&context.kind!=='human')throw new PolicyError('Process belongs to another authenticated client.','PROCESS_OWNER_MISMATCH');}
      if(['download.status','download.cancel'].includes(toolName)&&context.kind!=='human'){const job=await this.registry.get('download.status').handler({id:args.id});if((job.ownerClientId??'legacy-mcp')!==context.clientId)throw new PolicyError('Download belongs to another authenticated client.','DOWNLOAD_OWNER_MISMATCH');}
      const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);
      await authorize(effective,{...tool.meta,toolName},args,{actorKind:context.kind});
      assertNoUnmanagedMeshInstall(toolName,args,this.config.platform??process.platform);
      if(this.config.authorizationPolicyEnforced===true)await this.profilePolicy.enforce({tool:toolName,meta:tool.meta,args,
        privateHuman:isAi&&(this.privacy.refresh().privateHuman||this.remoteSessions.privateHumanActive()),killSwitch:await killSwitchActive(this.config)});
      await fence();
      const effectArgs=this._effectArgs(args,context);
      if(genericReceipt){const reservation=await this.idempotency.reserve(toolName,effectArgs);reserved=reservation.reserved;
        if(reservation.replay!=null){await fence();ok=true;return publicOutput({...reservation.replay,idempotentReplay:true});}}
      await fence();
      const handlerContext={effectiveConfig:effective,actorKind:context.kind,ownerClientId:context.clientId,taskId:context.taskId,signal:context.signal,assertActive:fence,
        ...(toolName==='system.admin.exec'?{adminJob:context.adminJob}:{}),
        recheckAuthorization:async()=>{const current=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);await authorize(current,{...tool.meta,toolName},args,{actorKind:context.kind});await fence();},
        canRunDiagnostics:()=>!this.closed&&!this.privacy.refresh().privateHuman&&!this.remoteSessions.privateHumanActive()};
      let raw=await this.processManager.runWithOwner(handlerContext,()=>tool.handler(args,handlerContext));
      if(context.kind!=='human'&&['process.list','terminal.list'].includes(toolName))raw={...raw,sessions:raw.sessions.filter(s=>(s.ownerClientId??'legacy-mcp')===context.clientId)};
      if(context.kind!=='human'&&toolName==='download.list')raw={...raw,downloads:raw.downloads.filter(s=>(s.ownerClientId??'legacy-mcp')===context.clientId)};
      const result=publicToolOutput(toolName,raw);
      if(toolName==='download.start'&&result?.id)this.downloadOwners.set(result.id,context);
      try{await fence();}catch(barrier){if(genericReceipt){if(context.signal?.aborted)await this.idempotency.fail(toolName,effectArgs,barrier);else await this.idempotency.complete(toolName,effectArgs,{}, {storeResult:false});}throw barrier;}
      if(genericReceipt)await this.idempotency.complete(toolName,effectArgs,result,{storeResult:tool.meta.idempotencyStoreResult===true});
      await fence();ok=true;
      if(['system.health','policy.status'].includes(toolName)){
        const flags=toolName==='policy.status'?Object.fromEntries(['allowGitPush','allowMailSend','allowAppUpdates','allowAppInstalls','allowNetworkCommands','enableHostShell','enableTerminalApp','allowCoordinateClicks','allowUnsignedApps','allowCatastrophic','allowUnlistedExecutables'].map(key=>[key,effective[key]])):{};
        const localConsent=await readLocalControl(this.config.stateDir);
        const runtimeProvenance=this.config.runtimeProvenanceRoot?await readRuntimeProvenance(this.config.runtimeProvenanceRoot):this.config.runtimeProvenance??{state:'unrecorded',sourceVerified:false,nativeVerified:false,immutableRelease:false,publisherAuthenticated:false};
        const updateReadiness=toolName==='system.health'?await this.updateReadinessSnapshot():null;
        // Parent provenance is distinct from this execution child's release.
        // Only the verified installed supervisor injects this immutable config;
        // ordinary startup and incomplete metadata report no parent provenance.
        const supervisor=/^[a-f0-9]{40}$/.test(this.config.supervisorSourceCommit??'')&&/^[a-f0-9]{64}$/.test(this.config.supervisorReleaseDigest??'')&&/^[a-f0-9]{64}$/.test(this.config.supervisorTreeDigest??'')?{sourceCommit:this.config.supervisorSourceCommit,releaseDigest:this.config.supervisorReleaseDigest,treeDigest:this.config.supervisorTreeDigest,processId:Number.isSafeInteger(this.config.supervisorProcessId)&&this.config.supervisorProcessId>0?this.config.supervisorProcessId:null}:null;
        await fence();
        return {...result,...flags,...(updateReadiness?{updateReadiness}:{}),...(toolName==='policy.status'?{allowedExecutables:[...(effective.allowedExecutables??[])].sort(),toolReadiness:Object.fromEntries(this.listTools().map(t=>[t.name,policyReadiness(effective,this.registry.get(t.name).meta,t.availability)])),transportLimits:{local:{maxReadBytes:this.config.maxReadBytes,maxWriteBytes:this.config.maxWriteBytes,maxToolOutputBytes:this.config.maxToolOutputBytes},cloud:{maximumArgumentsBytes:65536,maximumResponseBytes:4194304,largeTextStrategy:'Write bounded chunks to a new owned staging file, verify its hash, then publish by filesystem.move; do not append blindly after a lost response.'}}}:{}),controlLimits:desktopControlLimits(effective),mode:effective.mode,configuredMode:this.config.mode,policyProfile:this.config.policyProfile,ownerTrustActive:effective.mode==='full'&&this.config.policyProfile==='personal_trusted_owner',authorizationBasis:this.config.controlBasis??'legacy_configuration',localConsentStatus:localConsent.reasonCode,release:this.config.release??null,runtimeProvenance,supervisor,processId:process.pid};
      }
      return result;
    }catch(e){
      error={code:e.code??'EXECUTION_ERROR',name:e.name??'Error'};
      if(reserved)await this.idempotency.fail(toolName,this._effectArgs(args,context),e).catch(()=>{});
      // Keep emergency-stop precedence stable even when its filesystem event
      // also advances the privacy generation. Both paths suppress the result.
      if(toolName!=='system.health'&&await killSwitchActive(this.config))throw new PolicyError('Kill switch active.','KILL_SWITCH_ACTIVE');
      // A thrown handler error can itself contain private output.
      if(isAi&&toolName!=='system.health'){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
      e.message=redactText(e.message??'Operation failed.');if(e.details)e.details=publicOutput(e.details);throw e;
    }finally{
      try{
        if(remote)this.remoteSessions.endAiOperation(remote);
        await writeAudit(this.config,{tool:toolName,clientId:context.clientId,actorKind:context.kind,args:sanitizeAuditArgs(toolName,args),ok,...(error?{error}:{}),durationMs:Math.round(performance.now()-started)}).catch(()=>{});
      }finally{this.updateReadinessActivity.active.delete(readinessToken);this.updateReadinessActivity.generation++;}
    }
  }
}
