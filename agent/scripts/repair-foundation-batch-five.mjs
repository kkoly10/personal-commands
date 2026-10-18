import fs from 'node:fs';import path from 'node:path';
const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const edit=(p,a,b)=>{const s=fs.readFileSync(p,'utf8');if(s.split(a).length!==2)throw Error('Exact replacement failed '+p+' '+a.slice(0,100));fs.writeFileSync(p,s.replace(a,b));};
// Owner settings are read from protected local state, never repository prose or
// MCP arguments. No live permissions/settings are written by this implementation.
put('src/authorization/owner-settings.mjs',String.raw`import fs from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';
import {AgentError} from '../errors.mjs';
const target=z.strictObject({provider:z.enum(['git','github','vercel','supabase']),id:z.string().min(1).max(512),workspaceRoot:z.string().min(1).max(4096),environment:z.enum(['local','development','preview','staging','production']),protectedTarget:z.boolean().optional(),remoteName:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).optional(),protectedBranches:z.array(z.string().min(1).max(200)).max(100).optional()});
const schema=z.strictObject({version:z.literal(1),trustedTargets:z.array(target).max(1000).default([]),standingPermissions:z.record(z.string().regex(/^[a-z][a-z0-9._-]*$/i),z.enum(['allow','ask','block'])).default({})});
export async function loadOwnerSettings(stateDir){
 const file=path.join(stateDir,'owner-settings.json');
 try{const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>512*1024)throw Error('Invalid settings');
  const r=schema.safeParse(JSON.parse(await fs.readFile(file,'utf8')));if(!r.success)throw Error('Invalid settings');
  for(const t of r.data.trustedTargets){if(!path.isAbsolute(t.workspaceRoot))throw Error('Invalid workspace');if(t.id.includes('://')){const u=new URL(t.id);if(u.password||u.username&&u.username!=='git')throw Error('Credential-bearing target');}}
  return r.data;
 }catch(e){if(e.code==='ENOENT')return {version:1,trustedTargets:[],standingPermissions:{}};throw new AgentError('Owner settings are invalid; correct them locally before starting.','OWNER_SETTINGS_INVALID');}
}
`);
edit('src/config.mjs',"import { keychainToken } from './mcp-auth.mjs';", "import { keychainToken } from './mcp-auth.mjs';\nimport {loadOwnerSettings} from './authorization/owner-settings.mjs';");
edit('src/config.mjs',"  return {\n    name:", "  const ownerSettings=await loadOwnerSettings(stateDir);\n  return {\n    trustedTargets:ownerSettings.trustedTargets,standingPermissions:ownerSettings.standingPermissions,\n    name:");
// Non-network target attestation of a registered Git push. Unknown/reconfigured
// targets remain ASK; routine registered feature pushes need no extra prompt.
edit('src/authorization/target-registry.mjs',"import path from 'node:path';", "import path from 'node:path';\nimport {execFile} from 'node:child_process';\nimport {promisify} from 'node:util';\nconst runGit=promisify(execFile);");
edit('src/authorization/target-registry.mjs',"      protectedTarget:e.protectedTarget===true", "      remoteName:e.remoteName??'origin',protectedBranches:Object.freeze([...(e.protectedBranches??['main','master'])]),\n      protectedTarget:e.protectedTarget===true");
edit('src/authorization/target-registry.mjs',"  async resolve({tool,meta,args={}}) {", String.raw`  async _git(args){
    const remote=args.remote??'origin',branch=args.branch;
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote)||typeof branch!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch))return {};
    const cwd=args.cwd?await fs.realpath(args.cwd).catch(()=>null):null;if(!cwd)return {};
    const matches=this.entries.filter(e=>e.provider==='git'&&e.remoteName===remote);
    for(const e of matches){
      const root=await fs.realpath(e.workspaceRoot).catch(()=>null);if(!root||!within(root,cwd))continue;
      try{
        const opts={cwd,encoding:'utf8',timeout:5000,maxBuffer:8192,windowsHide:true};
        const top=(await runGit('git',['rev-parse','--show-toplevel'],opts)).stdout.trim();
        if(await fs.realpath(top)!==root)continue;
        const urls=(await runGit('git',['remote','get-url','--push','--all',remote],opts)).stdout.trim().split(/\r?\n/);
        if(urls.length!==1||urls[0]!==e.id)continue;
        return {verifiedEnvironment:e.environment,targetVerified:true,verifiedExternalTarget:true,protectedTarget:e.protectedTarget||e.protectedBranches.includes(branch),provider:'git'};
      }catch{return {};}
    }
    return {};
  }
  async resolve({tool,meta,args={}}) {
    if(tool==='git.push')return this._git(args);`);
edit('src/authorization/target-registry.mjs',"    const argv=Array.isArray(args.args)?args.args.map(String):[];", "    const argv=Array.isArray(args.args)?args.args.map(String):[];\n    // Routing overrides need their own attestation, not the cwd's standing grant.\n    if(argv.some(a=>/^(?:--cwd|--workdir|--db-url|--local-config|--global-config|--scope|--target|--environment|-C)(?:=|$)/.test(a)))return {};");
// Exact git command identification: unusual global flags are not allowed to
// downgrade a push to a harmless local effect.
edit('src/authorization/action-manifest.mjs',"exe === 'git' && argv[0] === 'push'", "exe === 'git' && argv.includes('push')");
edit('src/authorization/action-manifest.mjs',"force: clean.force === true || (Array.isArray(clean.args) && clean.args.some(x=>/^--force(?:-with-lease)?$/.test(String(x))))", "force: clean.force === true || /^[:+]/.test(String(clean.branch??'')) || (Array.isArray(clean.args) && clean.args.some(x=>/^(?:--force(?:-with-lease)?|-f)$/.test(String(x))||/^[:+]/.test(String(x))))");
// A request-scoped verified context can be invalidated while it is queued or
// active; a copied clientId string never grants the same authority.
edit('src/runtime.mjs',"taskStatus:operationId=>this.tasks.status({clientId:p.clientId,operationId}),", "taskStatus:operationId=>{if(revoked)return Promise.reject(new PolicyError('Client revoked.','CLIENT_REVOKED'));return this.tasks.status({clientId:p.clientId,operationId});},");
edit('src/runtime.mjs',"return p;}\n    const clientId=", "return {...p,assertActive:()=>{if(!this.#principals.has(proof))throw new PolicyError('Client revoked during operation.','CLIENT_REVOKED');}};}\n    const clientId=");
edit('src/runtime.mjs',"    if(context.kind!=='human'){this.privacy.begin('task.run');this.remoteSessions.assertAiToolAllowed('task.run');}", "    const taskPrivacy=context.kind!=='human'?this.privacy.begin('task.run'):null;\n    if(context.kind!=='human')this.remoteSessions.assertAiToolAllowed('task.run');");
edit('src/runtime.mjs',"      await this.tasks.update(record.id,{status:'completed'});return {taskId:record.id,status:'completed',results};", "      await this.tasks.update(record.id,{status:'completed'});context.assertActive?.();if(taskPrivacy)this.privacy.assertCurrent(taskPrivacy);return {taskId:record.id,status:'completed',results};");
edit('src/runtime.mjs',"    const fence=async()=>{\n      if(this.closed)", "    const fence=async()=>{\n      context.assertActive?.();\n      if(this.closed)");
// Remove a lower-layer stale Developer flag that prevented authorized owner
// moves. The runtime passes request-scoped effective mode, never global mutation.
edit('src/runtime.mjs',"const raw=await tool.handler(args);", "const raw=await tool.handler(args,{effectiveConfig:effective,actorKind:context.kind});");
edit('src/tools/filesystem.mjs',"  async function move(args) {", "  async function move(args,execution={}) {");
edit('src/tools/filesystem.mjs',"if (exists && config.mode !== 'full')", "if (exists && (execution.effectiveConfig??config).mode !== 'full')");
console.log(JSON.stringify({localOwnerSettings:true,registeredGitTargetChecks:true,routeOverrideDenied:true,revocationFence:true,effectiveConfigPropagation:true}));
