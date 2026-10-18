import fs from 'node:fs';import path from 'node:path';
const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const edit=(p,a,b)=>{const s=fs.readFileSync(p,'utf8');if(s.split(a).length!==2)throw Error('Exact replacement failed '+p+' '+a.slice(0,100));fs.writeFileSync(p,s.replace(a,b));};
put('src/tasks/task-journal.mjs',String.raw`import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError} from '../errors.mjs';
const keyOf=(client,id)=>createHash('sha256').update(client+'\0'+id).digest('hex');
const states=new Set(['queued','running','completed','uncertain']);
// Durable execution metadata and effect tombstones, not plaintext task inputs.
// Resuming an uncertain external effect needs reconciliation, never an implicit retry.
export class TaskJournal {
 constructor(config){this.dir=path.join(config.stateDir,'tasks');this.queue=new Map();}
 async init(){await fs.mkdir(this.dir,{recursive:true,mode:0o700});}
 async _serial(key,fn){const previous=this.queue.get(key)??Promise.resolve();const next=previous.catch(()=>{}).then(fn);this.queue.set(key,next);try{return await next;}finally{if(this.queue.get(key)===next)this.queue.delete(key);}}
 async _read(key){
  try{const file=path.join(this.dir,key+'.json');const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>16384)throw Error('Invalid journal file');
   const r=JSON.parse(await fs.readFile(file,'utf8'));if(r.version!==1||r.id!==key||!states.has(r.status)||typeof r.fingerprint!=='string')throw Error('Invalid journal');return r;
  }catch(e){if(e.code==='ENOENT')return null;throw new AgentError('Task history is corrupt; recovery required.','TASK_HISTORY_CORRUPT');}
 }
 async _write(record){const file=path.join(this.dir,record.id+'.json'),tmp=file+'.tmp-'+randomUUID();const h=await fs.open(tmp,'wx',0o600);try{await h.writeFile(JSON.stringify(record));await h.sync();}finally{await h.close();}try{await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}}
 async begin({clientId,operationId,fingerprint,steps}){
  const key=keyOf(clientId,operationId);
  return this._serial(key,async()=>{
   const prior=await this._read(key);
   if(prior){if(prior.fingerprint!==fingerprint)throw new AgentError('Task ID was already used for different steps.','TASK_CONFLICT');
    if(prior.status==='completed')return {...prior,replay:true};
    throw new AgentError('Task is pending or uncertain; inspect and reconcile before retrying.','TASK_RECONCILIATION_REQUIRED');}
   const record={version:1,id:key,fingerprint,status:'queued',steps,completedSteps:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await this._write(record);return record;
  });
 }
 async update(key,changes){return this._serial(key,async()=>{const r=await this._read(key);if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');if(r.status==='completed')return r;
  const next={...r,...changes,id:key,version:1,updatedAt:new Date().toISOString()};if(!states.has(next.status))throw new AgentError('Invalid task state.','TASK_STATE_INVALID');await this._write(next);return next;});}
 async status({clientId,operationId}){const r=await this._read(keyOf(clientId,operationId));if(!r)throw new AgentError('Task missing.','TASK_NOT_FOUND');return r;}
}
`);
// The coordinator now supports transactions and retains a declared workspace
// lease beyond process.start. The public tool schema cannot specify locks.
edit('src/coordination/resource-arbiter.mjs',"function resource(kind, key, scope = 'exact')", "export function workspaceLease(cwd){const p=canonicalPath(cwd);return p?[{kind:'path',key:p,scope:'subtree'}]:[{kind:'host',key:'host:opaque'}];}\nfunction resource(kind, key, scope = 'exact')");
edit('src/coordination/resource-arbiter.mjs',"  if (readOnly) return [];", "  if (readOnly) return [];\n  // Actual ownership is checked in AgentRuntime before these control calls.\n  if(['process.input','process.terminate'].includes(tool))return [];");
edit('src/coordination/resource-arbiter.mjs',"  async run({ tool, meta = {}, args = {}, clientId = 'legacy-mcp', waitMs = this.maxWaitMs, signal } = {}, work)", "  async run({ tool, meta = {}, args = {}, clientId = 'legacy-mcp', waitMs = this.maxWaitMs, signal, resourcesOverride } = {}, work)");
edit('src/coordination/resource-arbiter.mjs',"    const resources = resourcesForAction(tool, meta, args);", "    const resources = resourcesOverride ?? resourcesForAction(tool, meta, args);");
edit('src/coordination/resource-arbiter.mjs',"    await wait;\n    try {\n      if (signal?.aborted) throw err('Computer operation cancelled before execution.', 'ACTION_CANCELLED');\n      return await work();\n    } finally {\n      this.active.delete(entry.id);\n      this._drain();\n    }", "    await wait;\n    let retained;\n    const release=()=>{this.active.delete(entry.id);this._drain();};\n    const lease=Object.freeze({retainUntil:(completion,nextResources)=>{entry.resources=nextResources??entry.resources;retained=Promise.resolve(completion).catch(()=>{});this._drain();}});\n    try {\n      if (signal?.aborted) throw err('Computer operation cancelled before execution.', 'ACTION_CANCELLED');\n      return await work(lease);\n    } finally {\n      if(retained)retained.finally(release);else release();\n    }");
// Runtime associates process sessions with the initiating principal. Native
// Windows Job Object containment remains a separate native-provider task.
edit('src/process-manager.mjs',"  list() {", "  waitForExit(sessionId){const s=this.get(sessionId);if(s.status!=='running')return Promise.resolve();return new Promise(resolve=>{s.child.once('close',resolve);s.child.once('error',resolve);});}\n\n  list() {");
edit('src/runtime.mjs',"import {ResourceArbiter} from './coordination/resource-arbiter.mjs';", "import {ResourceArbiter,resourcesForAction,workspaceLease} from './coordination/resource-arbiter.mjs';\nimport {TaskJournal} from './tasks/task-journal.mjs';\nimport {jsonStable,sha256} from './utils.mjs';");
edit('src/runtime.mjs',"this.closed=false;", "this.closed=false;this.tasks=new TaskJournal(config);this.downloadOwners=new Map();");
edit('src/runtime.mjs',"await this.idempotency.init();this.privacy.init();", "await this.idempotency.init();await this.tasks.init();this.privacy.init();");
// Separate authenticated human activity from AI cancellation while Private Human.
edit('src/runtime.mjs',"this.wasStopped=true;this.processManager.stopAll('SIGKILL');await this._stopDownloads();", "this.wasStopped=true;for(const session of this.processManager.sessions.values())if(session.status==='running'&&(stopped||session.actorKind!=='human'))this.processManager.terminate(session.sessionId,'SIGKILL');await this._stopDownloads({includeHuman:stopped});");
edit('src/runtime.mjs',"  async _stopDownloads(){const jobs=await this.registry.get('download.list')?.handler({}).catch(()=>null);for(const job of jobs?.downloads??[])if(job.status==='running')await this.registry.get('download.cancel')?.handler({id:job.id}).catch(()=>{});}", "  async _stopDownloads({includeHuman=false}={}){const jobs=await this.registry.get('download.list')?.handler({}).catch(()=>null);for(const job of jobs?.downloads??[])if(job.status==='running'&&(includeHuman||this.downloadOwners.get(job.id)?.kind!=='human'))await this.registry.get('download.cancel')?.handler({id:job.id}).catch(()=>{});}");
edit('src/runtime.mjs',"onPrivateBarrier:async()=>{this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');this.processManager.stopAll('SIGKILL');await this._stopDownloads();}", "onPrivateBarrier:async()=>{this.coordinator.invalidateQueued('PRIVATE_HUMAN_ACTIVE');for(const s of this.processManager.sessions.values())if(s.status==='running'&&s.actorKind!=='human')this.processManager.terminate(s.sessionId,'SIGKILL');await this._stopDownloads();}");
edit('src/runtime.mjs',"      revoke:()=>{revoked=true;this.#principals.delete(token);}", "      runTask:request=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));return this.runTask(request,{principalToken:token});},\n      taskStatus:operationId=>this.tasks.status({clientId:p.clientId,operationId}),\n      revoke:()=>{revoked=true;this.#principals.delete(token);}");
edit('src/runtime.mjs',"signal:invocation.signal},async()=>{\n      began=true;return this._execute(tool,parsed.data,context);", "signal:invocation.signal},async lease=>{\n      began=true;this._context(invocation);\n      const result=await this._execute(tool,parsed.data,context);\n      if(toolName==='process.start'&&result?.sessionId){const process=this.processManager.sessions.get(result.sessionId);if(process){process.ownerClientId=context.clientId;process.actorKind=context.kind;lease.retainUntil(this.processManager.waitForExit(result.sessionId),workspaceLease(parsed.data.cwd));}}\n      return result;");
edit('src/runtime.mjs',"      const effective=await effectiveAuthorizationConfig", "      if(['process.input','process.terminate','process.read'].includes(toolName)){const session=this.processManager.sessions.get(args.sessionId);if(session?.ownerClientId&&session.ownerClientId!==context.clientId&&context.kind!=='human')throw new PolicyError('Process belongs to another authenticated client.','PROCESS_OWNER_MISMATCH');}\n      const effective=await effectiveAuthorizationConfig");
edit('src/runtime.mjs',"      const raw=await tool.handler(args);const result=publicOutput(raw);", "      const raw=await tool.handler(args);const result=publicOutput(raw);\n      if(toolName==='download.start'&&result?.id)this.downloadOwners.set(result.id,context);");
edit('src/runtime.mjs',"  async _execute(tool,args,context){", String.raw`  async runTask(request,invocation={}){
    if(this.closed||!this.initialized)throw new AgentError('Runtime inactive.','AGENT_CLOSED');this.authority.assertHeld();
    const schema=z.strictObject({operationId:z.string().min(8).max(128),steps:z.array(z.strictObject({tool:z.string(),args:z.record(z.string(),z.unknown())})).min(1).max(100)});
    const parsed=schema.safeParse(request);if(!parsed.success)throw new AgentError('Invalid task request.','INVALID_ARGUMENT');
    const context=this._context(invocation);
    const steps=parsed.data.steps.map(step=>{const tool=this.registry.get(step.tool);if(!tool)throw new AgentError('Unknown task capability.','TOOL_NOT_FOUND');
      if(['process.start','download.start'].includes(step.tool))throw new AgentError('Asynchronous jobs are separate task-lifetime operations.','TASK_ASYNC_STEP_UNSUPPORTED');
      const args=this.schemas.get(step.tool).safeParse(step.args);if(!args.success)throw new AgentError('Invalid task-step input.','INVALID_ARGUMENT');
      assertPlatformCapability(step.tool,this.config.platform??process.platform);return {tool,args:args.data};});
    const fingerprint=sha256(jsonStable(parsed.data.steps));
    if(context.kind!=='human'){this.privacy.begin('task.run');this.remoteSessions.assertAiToolAllowed('task.run');}
    const record=await this.tasks.begin({clientId:context.clientId,operationId:parsed.data.operationId,fingerprint,steps:steps.length});
    if(record.replay)return {taskId:record.id,status:'completed',idempotentReplay:true,priorResultUnavailable:true};
    const resources=steps.flatMap(step=>resourcesForAction(step.tool.name,step.tool.meta,step.args));
    try{return await this.coordinator.run({tool:'task.run',meta:{sideEffect:true},clientId:context.clientId,signal:invocation.signal,resourcesOverride:resources},async()=>{
      await this.tasks.update(record.id,{status:'running'});const results=[];
      for(let i=0;i<steps.length;i++){
        this._context(invocation);
        const {tool,args}=steps[i];const key=sha256(context.clientId+'\0'+parsed.data.operationId+'\0'+i);
        results.push(await this._execute(tool,{...args,...(tool.meta.sideEffect?{operationId:key}:{})},context));
        await this.tasks.update(record.id,{completedSteps:i+1});
      }
      await this.tasks.update(record.id,{status:'completed'});return {taskId:record.id,status:'completed',results};
    });}catch(error){await this.tasks.update(record.id,{status:'uncertain',reasonCode:error.code??'TASK_FAILED'}).catch(()=>{});throw error;}
  }

  async _execute(tool,args,context){`);
console.log(JSON.stringify({taskJournal:true,atomicTaskScopes:true,processWorkspaceLifetime:true,humanPrivateActivityPreserved:true}));
