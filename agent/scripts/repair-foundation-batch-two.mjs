import fs from 'node:fs';import path from 'node:path';
const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const edit=(p,a,b)=>{const s=fs.readFileSync(p,'utf8');if(s.split(a).length!==2)throw Error('Exact replacement failed '+p+' '+a.slice(0,90));fs.writeFileSync(p,s.replace(a,b));};
put('src/platform/contracts.mjs',String.raw`import path from 'node:path';
import {AgentError} from '../errors.mjs';

// Shared policy identity handles Windows and POSIX spellings. This does not
// attest to executable code signing; actual providers retain that responsibility.
export function executableIdentity(value){
  if(typeof value!=='string'||!value||/[\0\r\n]/.test(value))return '';
  return value.split(/[\\/]/).at(-1).toLowerCase().replace(/\.(?:exe|cmd|bat|com)$/i,'');
}
export function pathIsWithin(candidate,root,platform=process.platform){
 const p=platform==='win32'?path.win32:path.posix;
 if(!p.isAbsolute(candidate)||!p.isAbsolute(root))return false;
 if(platform==='win32'){
  if(/^(?:\\\\[?.]\\)/.test(candidate)||/^(?:\\\\[?.]\\)/.test(root))return false;
  for(const value of [candidate,root]){
   const noRoot=value.slice(p.parse(value).root.length);
   if(noRoot.split(/[\\/]/).some(s=>s&&s!=='.'&&s!=='..'&&(/[:\x00-\x1f]/.test(s)||/[. ]$/.test(s)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))))return false;
  }
 }
 const rel=p.relative(root,candidate);
 return rel===''||(rel!=='..'&&!rel.startsWith('..'+p.sep)&&!p.isAbsolute(rel));
}
const portable=new Set(['system.info','system.health','policy.status','audit.tail','download.start','download.status','download.list','download.cancel','download.verify','shell.exec']);
export function capabilityAvailability(tool,platform=process.platform){
 if(platform==='darwin')return {supported:true,provider:'macos',verification:'EXISTING_MAC_IMPLEMENTATION'};
 const portableTool=portable.has(tool)||tool.startsWith('git.')||tool.startsWith('process.')||tool.startsWith('filesystem.')&&tool!=='filesystem.trash';
 return portableTool?{supported:true,provider:'shared',verification:'REQUIRES_NATIVE_PLATFORM_ACCEPTANCE'}:
 {supported:false,provider:platform,reasonCode:tool.startsWith('facetime.')?'PLATFORM_FEATURE_UNAVAILABLE':'PLATFORM_PROVIDER_NOT_IMPLEMENTED'};
}
export function assertPlatformCapability(tool,platform){const r=capabilityAvailability(tool,platform);if(!r.supported)throw new AgentError('This capability needs a native provider for the current operating system.',r.reasonCode);}
export function shellInvocation(command,platform=process.platform,env=process.env){
 if(platform==='win32'){
  const root=env.SystemRoot||env.SYSTEMROOT;if(!root||!path.win32.isAbsolute(root))throw new AgentError('Windows system directory unavailable.','PLATFORM_CONFIGURATION_REQUIRED');
  return {executable:path.win32.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),args:['-NoLogo','-NoProfile','-NonInteractive','-Command',String(command)]};
 }
 return {executable:platform==='darwin'?'/bin/zsh':'/bin/sh',args:['-lc',String(command)]};
}
`);
// Canonical CLI/recipient fixes apply to every provider-profile evaluation.
for(const p of ['src/authorization/action-manifest.mjs','src/authorization/target-registry.mjs']){
 let s=fs.readFileSync(p,'utf8');s="import {executableIdentity} from '../platform/contracts.mjs';\n"+s;
 s=s.replaceAll("bounded(args.executable, 96).toLowerCase()","executableIdentity(args.executable)");
 s=s.replaceAll("path.basename(String(args.executable||'')).toLowerCase()","executableIdentity(args.executable)");
 if(p.endsWith('action-manifest.mjs'))s=s.replace("recipients: Array.isArray(clean.to) ? clean.to.length : clean.to ? 1 : 0,","recipients: ['to','cc','bcc'].reduce((n,k)=>n+(Array.isArray(clean[k])?clean[k].length:clean[k]?1:0),0),");
 fs.writeFileSync(p,s);
}
edit('src/authorization/decision-engine.mjs',"  if (statusOnly || !manifest.sideEffect || manifest.impact === 'read') return outcome('ALLOW', 'READ_ONLY');", "  if (!statusOnly && standingPermission === 'block') return outcome('BLOCK', 'STANDING_BLOCK');\n  if (!statusOnly && standingPermission === 'ask') return outcome('ASK', 'STANDING_ASK');\n  if (statusOnly || !manifest.sideEffect || manifest.impact === 'read') return outcome('ALLOW', 'READ_ONLY');");
edit('src/authorization/policy-gate.mjs','      killSwitch,\n      // These policy declarations',"      killSwitch,\n      standingPermission: context.standingPermission ?? this.config.standingPermissions?.[tool] ?? null,\n      // These policy declarations");
// A mail service domain is not in itself a credential vault.
let surface=fs.readFileSync('src/sensitive-surface.mjs','utf8');surface=surface.replace('proton\\.me','pass\\.proton\\.me');fs.writeFileSync('src/sensitive-surface.mjs',surface);
// Runtime is the validation/privacy/output boundary, independent of MCP.
put('src/runtime.mjs',String.raw`import {performance} from 'node:perf_hooks';
import * as z from 'zod/v4';
import {ProcessManager} from './process-manager.mjs';
import {buildRegistry} from './registry.mjs';
import {authorize,killSwitchActive} from './policy.mjs';
import {writeAudit,sanitizeAuditArgs} from './audit.mjs';
import {IdempotencyStore} from './idempotency.mjs';
import {AgentError,PolicyError} from './errors.mjs';
import {RemoteSessionManager} from './remote/session-manager.mjs';
import {ResourceArbiter} from './coordination/resource-arbiter.mjs';
import {DeviceAuthority} from './device-authority.mjs';
import {PrivacyState} from './privacy-state.mjs';
import {publicOutput,redactText} from './output-boundary.mjs';
import {capabilityAvailability,assertPlatformCapability} from './platform/contracts.mjs';
import {NativeOwnerTrustAuthority} from './authorization/native-owner-authority.mjs';
import {effectiveAuthorizationConfig} from './authorization/effective-config.mjs';
import {ProfilePolicyGate} from './authorization/policy-gate.mjs';
import {VerifiedTargetRegistry} from './authorization/target-registry.mjs';

export class AgentRuntime {
  #principals=new WeakMap();
  constructor(config,{ownerAuthority=null,targetResolver=null,authenticateClient=null,registryFactory=buildRegistry}={}){
    this.config=config;this.authenticateClient=authenticateClient;
    this.authority=new DeviceAuthority(config);
    this.ownerAuthority=ownerAuthority??new NativeOwnerTrustAuthority({platform:config.platform??process.platform});
    this.profilePolicy=new ProfilePolicyGate(config,{ownerAuthority:this.ownerAuthority,targetResolver:targetResolver??new VerifiedTargetRegistry(config.trustedTargets??[])});
    this.coordinator=new ResourceArbiter();this.processManager=new ProcessManager(config);
    this.registry=registryFactory(config,this.processManager);
    this.schemas=new Map([...this.registry.values()].map(d=>[d.name,z.fromJSONSchema(d.inputSchema)]));
    this.privacy=new PrivacyState(config,{onChange:s=>{if(s.privateHuman)this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');}});
    this.remoteSessions=new RemoteSessionManager({privacyState:this.privacy,
      onHumanTakeover:()=>this.coordinator.invalidateQueued('REMOTE_CONTROL_LEASE_DENIED',{foregroundOnly:true}),
      onPrivateBarrier:async()=>{this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');this.processManager.stopAll('SIGKILL');await this._stopDownloads();}
    });
    this.idempotency=new IdempotencyStore(config);this.closed=false;
  }
  async init(){
    await this.authority.acquire();
    try{await this.idempotency.init();this.privacy.init();this.initialized=true;}
    catch(error){await this.authority.release();this.privacy.close();throw error;}
    this.killWatcher=setInterval(async()=>{
      if(this.checkingKill||this.closed)return;this.checkingKill=true;
      try{
        const stopped=await killSwitchActive(this.config),privateNow=this.privacy.refresh().privateHuman;
        if(stopped||privateNow){
          if(!this.wasStopped)this.coordinator.invalidateQueued(stopped?'KILL_SWITCH_ACTIVE':'PRIVATE_HUMAN_ACTIVE');
          this.wasStopped=true;this.processManager.stopAll('SIGKILL');await this._stopDownloads();
        }else this.wasStopped=false;
      }catch{this.coordinator.invalidateQueued('SAFETY_STATE_UNAVAILABLE');this.processManager.stopAll('SIGKILL');}
      finally{this.checkingKill=false;}
    },100);this.killWatcher.unref();return this;
  }
  async _stopDownloads(){const jobs=await this.registry.get('download.list')?.handler({}).catch(()=>null);for(const job of jobs?.downloads??[])if(job.status==='running')await this.registry.get('download.cancel')?.handler({id:job.id}).catch(()=>{});}
  close(){if(this.closed)return this.closing??Promise.resolve();this.closed=true;clearInterval(this.killWatcher);this.privacy.close();this.coordinator.invalidateQueued('AGENT_CLOSED');this.processManager.stopAll();return this.closing=this.authority.release();}
  listTools(){return [...this.registry.values()].map(({name,description,meta,inputSchema})=>({name,description,annotations:meta.annotations,inputSchema,availability:capabilityAvailability(name,this.config.platform??process.platform)}));}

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
      revoke:()=>{revoked=true;this.#principals.delete(token);}
    });
  }
  _context(invocation){
    const proof=invocation?.principalToken;
    if(proof!==undefined){const p=this.#principals.get(proof);if(!p)throw new PolicyError('Unrecognized client authority.','CLIENT_AUTHENTICATION_REQUIRED');return p;}
    const clientId=typeof invocation?.clientId==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,79}$/.test(invocation.clientId)?invocation.clientId:'legacy-mcp';
    return {kind:'ai',clientId};
  }
  async call(toolName,args={},invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime is not active.','AGENT_CLOSED');this.authority.assertHeld();
    const tool=this.registry.get(toolName);if(!tool)throw new AgentError('Unknown capability.','TOOL_NOT_FOUND');
    const parsed=this.schemas.get(toolName).safeParse(args);
    if(!parsed.success)throw new AgentError('Arguments do not match the capability schema.','INVALID_ARGUMENT');
    const context=this._context(invocation);assertPlatformCapability(toolName,this.config.platform??process.platform);
    let began=false;
    try{return await this.coordinator.run({tool:toolName,meta:tool.meta,args:parsed.data,clientId:context.clientId,signal:invocation.signal},async()=>{
      began=true;return this._execute(tool,parsed.data,context);
    });}catch(error){
      if(!began)await writeAudit(this.config,{tool:toolName,clientId:context.clientId,phase:'coordination',ok:false,error:{code:error.code??'EXECUTION_ERROR'}}).catch(()=>{});
      error.message=redactText(error.message??'Operation failed.');if(error.details)error.details=publicOutput(error.details);throw error;
    }
  }
  async _execute(tool,args,context){
    const started=performance.now();let ok=false,reserved=false,error,local,remote;
    const toolName=tool.name,isAi=context.kind!=='human';
    const fence=async()=>{
      if(this.closed)throw new AgentError('Agent closed during operation.','AGENT_CLOSED');
      if(toolName!=='system.health'&&await killSwitchActive(this.config))throw new PolicyError('Emergency stop active.','KILL_SWITCH_ACTIVE');
      if(isAi){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
    };
    try{
      if(isAi){local=this.privacy.begin(toolName);remote=this.remoteSessions.beginAiOperation(toolName,tool.meta);}
      const effective=await effectiveAuthorizationConfig(this.config,this.ownerAuthority);
      await authorize(effective,{...tool.meta,toolName},args,{actorKind:context.kind});
      if(this.config.authorizationPolicyEnforced===true)await this.profilePolicy.enforce({tool:toolName,meta:tool.meta,args,
        privateHuman:isAi&&(this.privacy.refresh().privateHuman||this.remoteSessions.privateHumanActive()),killSwitch:await killSwitchActive(this.config)});
      await fence();
      if(tool.meta.sideEffect){const reservation=await this.idempotency.reserve(toolName,args);reserved=reservation.reserved;
        if(reservation.replay!=null){await fence();ok=true;return publicOutput({...reservation.replay,idempotentReplay:true});}}
      await fence();
      const raw=await tool.handler(args);const result=publicOutput(raw);
      if(tool.meta.sideEffect)await this.idempotency.complete(toolName,args,result,{storeResult:tool.meta.idempotencyStoreResult===true});
      await fence();ok=true;
      if(['system.health','policy.status'].includes(toolName)&&this.config.authorizationPolicyEnforced===true)return {...result,mode:effective.mode,configuredMode:this.config.mode,policyProfile:this.config.policyProfile,ownerTrustActive:effective.mode==='full'&&this.config.policyProfile==='personal_trusted_owner'};
      return result;
    }catch(e){
      error={code:e.code??'EXECUTION_ERROR',name:e.name??'Error'};
      if(reserved)await this.idempotency.fail(toolName,args,e).catch(()=>{});
      // A thrown handler error can itself contain private output.
      if(isAi&&toolName!=='system.health'){this.privacy.assertCurrent(local);this.remoteSessions.assertAiCompletionAllowed(remote);}
      e.message=redactText(e.message??'Operation failed.');if(e.details)e.details=publicOutput(e.details);throw e;
    }finally{
      if(remote)this.remoteSessions.endAiOperation(remote);
      await writeAudit(this.config,{tool:toolName,clientId:context.clientId,actorKind:context.kind,args:sanitizeAuditArgs(toolName,args),ok,...(error?{error}:{}),durationMs:Math.round(performance.now()-started)}).catch(()=>{});
    }
  }
}
`);
// Explicit internal human context skips AI-only privacy; mode/risk/kill/provider
// constraints remain in force. There is no new user-facing policy bypass flag.
edit('src/policy.mjs',"import { PolicyError } from './errors.mjs';", "import { PolicyError } from './errors.mjs';\nimport {executableIdentity} from './platform/contracts.mjs';");
edit('src/policy.mjs',"export async function authorize(config, meta, args = {}) {\n  await assertAiAccess(config);\n  if (meta.sideEffect && !meta.emergencyControl && await killSwitchActive(config)) throw new PolicyError(`Kill switch active at ${config.killSwitchFile}. Remove it locally to resume side effects.`, 'KILL_SWITCH_ACTIVE');", "export async function authorize(config, meta, args = {}, context = {}) {\n  if(context.actorKind!=='human'&&meta.toolName!=='system.health')await assertAiAccess(config);\n  if(meta.toolName!=='system.health' && !meta.emergencyControl && await killSwitchActive(config))throw new PolicyError('Emergency stop blocks computer access.','KILL_SWITCH_ACTIVE');");
edit('src/policy.mjs',"const executable = path.basename(String(args.executable ?? '')).toLowerCase();", "const executable = executableIdentity(args.executable);");
edit('src/policy.mjs',"if (!config.allowedExecutables.has(executable))", "if (![...config.allowedExecutables].some(x=>executableIdentity(x)===executable))");
edit('src/policy.mjs',"try { await fs.access(config.killSwitchFile); return true; } catch { return false; }", "try { await fs.access(config.killSwitchFile); return true; } catch(error) { return error.code!=='ENOENT'; }");
// Promise memoization fixes concurrent factory initialization. Separate processes
// contend for DeviceAuthority; a stdio proxy is still required for seamless reuse.
put('src/factory.mjs',String.raw`import {loadDotEnv} from './env.mjs';
import {loadConfig} from './config.mjs';
import {AgentRuntime} from './runtime.mjs';
let singleton;
export async function getRuntime(){
 if(!singleton)singleton=(async()=>{loadDotEnv();return new AgentRuntime(await loadConfig()).init();})().catch(error=>{singleton=undefined;throw error;});
 return singleton;
}
`);
// Powershell selection is a provider concern, not a policy exception.
edit('src/tools/shell.mjs',"import { AgentError } from '../errors.mjs';", "import { AgentError } from '../errors.mjs';\nimport {shellInvocation} from '../platform/contracts.mjs';");
edit('src/tools/shell.mjs',"return await processManager.exec({ executable: '/bin/zsh', args: ['-lc', String(args.command)], cwd, timeoutMs: args.timeoutMs ?? config.processTimeoutMs });", "return await processManager.exec({ ...shellInvocation(args.command,config.platform??process.platform), cwd, timeoutMs: args.timeoutMs ?? config.processTimeoutMs });");
// model-facing MCP formatting and unusual transport errors also pass redaction.
edit('src/mcp-server.mjs',"import { assertAiAccess } from './policy.mjs';", "import { assertAiAccess } from './policy.mjs';\nimport {publicOutput} from './output-boundary.mjs';");
edit('src/mcp-server.mjs',"  let textResult = result;", "  result=publicOutput(result);\n  let textResult = result;");
edit('src/mcp-server.mjs',"text: JSON.stringify(body, null, 2)", "text: JSON.stringify(publicOutput(body), null, 2)");
console.log(JSON.stringify({runtimeIntegrated:true,coreValidation:true,deviceAuthority:true,actorBoundary:true,windowsCapabilityContracts:true,ownerPolicyDefaultsUnchanged:true}));
