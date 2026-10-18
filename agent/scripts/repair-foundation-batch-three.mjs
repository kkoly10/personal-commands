import fs from 'node:fs';import path from 'node:path';
const put=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
const edit=(p,a,b)=>{const s=fs.readFileSync(p,'utf8');if(s.split(a).length!==2)throw Error('Exact replacement failed '+p+' '+a.slice(0,80));fs.writeFileSync(p,s.replace(a,b));};
// Preserve the previously reviewed native guard implementations rather than
// leaving the newly integrated classifier as an unused utility.
for(const p of ['src/native-ui.mjs','src/tools/mac.mjs'])fs.copyFileSync('../.audit-snapshots/owner/agent/'+p,p);
// Cheap known-surface blocking before native enumeration; then existing post-check.
edit('src/native-ui.mjs',"export async function nativeUI(request) {\n await assertNativeBuild", "export async function nativeUI(request) {\n assertNativeSnapshotSafe(request,{});\n await assertNativeBuild");
// Capture handling remains foreground-only; explicitly not whole-desktop privacy certification.
edit('src/tools/process.mjs',"    const executable = path.basename(String(args.executable ?? ''));", "    const executable = String(args.executable ?? '');\n    if(/[\\0\\r\\n]/.test(executable)||(!path.isAbsolute(executable)&&/[\\\\/]/.test(executable)))throw new AgentError('Executable must be a name or absolute path.','INVALID_ARGUMENT');");
// Wire common path policy instead of just unit-testing an unused Windows utility.
edit('src/path-policy.mjs',"import { PolicyError } from './errors.mjs';", "import { PolicyError } from './errors.mjs';\nimport {pathIsWithin} from './platform/contracts.mjs';");
edit('src/path-policy.mjs',"  const rel = path.relative(root, candidate);\n  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));", "  return pathIsWithin(candidate,root,process.platform);");
// Never accidentally treat an unreadable or removed durable privacy record as a handback.
edit('src/privacy-state.mjs',"    }catch(e){if(e.code!=='ENOENT'){this.faulted=true;remote={version:1,active:true,epoch:0};}}", "    }catch(e){if(e.code!=='ENOENT'||this.remoteRecordSeen){this.faulted=true;remote={version:1,active:true,epoch:0};}}\n    if(remote.epoch>0)this.remoteRecordSeen=true;");
// Narrow metadata endpoints must honor the same remote/local privacy and stop.
edit('src/runtime.mjs',"  listTools(){", "  async assertAiMetadataAccess(){this.privacy.begin('agent.capabilities');this.remoteSessions.assertAiToolAllowed('agent.capabilities');if(await killSwitchActive(this.config))throw new PolicyError('Kill switch active.','KILL_SWITCH_ACTIVE');}\n  listTools(){");
edit('src/mcp-server.mjs',"        await assertAiAccess(runtime.config);", "        await runtime.assertAiMetadataAccess();");
// Validate configured profile before it can become an opt-in policy selection.
edit('src/config.mjs',"  let stateDir = path.resolve", "  const policyProfile=(process.env.POLICY_PROFILE??'developer').toLowerCase();\n  if(!['observe','developer','personal_trusted_owner','commercial_guarded'].includes(policyProfile))throw new AgentError('Invalid policy profile.','CONFIG_INVALID');\n  let stateDir = path.resolve");
edit('src/config.mjs',"policyProfile: process.env.POLICY_PROFILE ?? 'developer',", "policyProfile,");
// Lease resources are device-neutral. Canonical case handling is conservative on
// default macOS/Windows filesystems (over-locking is safer than under-locking).
for(const p of ['src/coordination/resource-arbiter.mjs','src/remote/session-manager.mjs']){
 let s=fs.readFileSync(p,'utf8').replaceAll('mac:foreground','device:foreground').replaceAll('mac:app-management','device:app-management');
 s=s.replace("process.platform === 'darwin' ? resolved.toLowerCase() : resolved", "['darwin','win32'].includes(process.platform) ? resolved.toLowerCase() : resolved");
 fs.writeFileSync(p,s);
}
// Versioned wire adapter: do not leak authentication receipts/credentials by
// serializing internal state or force other clients to depend on private names.
put('protocol/session.schema.json',fs.readFileSync('../shared/protocol/session.schema.json','utf8'));
put('src/remote/session-protocol.mjs',String.raw`import fs from 'node:fs';
import * as z from 'zod/v4';
import {AgentError} from '../errors.mjs';
const schema=JSON.parse(fs.readFileSync(new URL('../../protocol/session.schema.json',import.meta.url),'utf8'));
const validator=z.fromJSONSchema(schema);
export function validateWireSession(value){const r=validator.safeParse(value);if(!r.success)throw new AgentError('Remote session message is incompatible with protocol version 1.','REMOTE_PROTOCOL_INVALID');return Object.freeze(r.data);}
export function sessionToWire(session,{deviceId,privacyEpoch=0}={}){
 return validateWireSession({protocol_version:1,session_id:session.sessionId,mode:session.mode,
   control_owner:session.controlOwner,lease_epoch:session.leaseEpoch,privacy_epoch:privacyEpoch,
   human_scopes:[...session.humanScopes],ai_scopes:[...session.aiScopes],created_at:session.createdAt,expires_at:session.expiresAt,
   ...(deviceId?{device_id:deviceId}:{})});
}
`);
edit('src/remote/session-manager.mjs',"import { resourcesForAction } from '../coordination/resource-arbiter.mjs';", "import { resourcesForAction } from '../coordination/resource-arbiter.mjs';\nimport {sessionToWire} from './session-protocol.mjs';");
edit('src/remote/session-manager.mjs',"  getSession(args) {", "  getWireSession(args){return sessionToWire(this.getSession(args),{privacyEpoch:this.privacyEpoch});}\n\n  getSession(args) {");
// Independent one-time consumption tombstone prevents restoring one approved
// file from re-enabling it. Full rollback of all local authority still is a
// stronger threat model and remains explicitly outside this guarantee.
edit('src/approval-store.mjs',"    this.maxTtlMs = 5 * 60_000;", "    this.maxTtlMs = 5 * 60_000;\n    this.consumedDir=path.join(config.stateDir,'consumed-approvals');");
edit('src/approval-store.mjs',"    await fs.chmod(this.dir,0o700);", "    await fs.chmod(this.dir,0o700);\n    await fs.mkdir(this.consumedDir,{recursive:true,mode:0o700});");
edit('src/approval-store.mjs',"      const consumed={...record,status:'consumed',consumedAt:new Date().toISOString()};", "      const tombstone=path.join(this.consumedDir,record.id+'.json');\n      let handle;try{handle=await fs.open(tombstone,'wx',0o600);await handle.writeFile(JSON.stringify({id:record.id,fingerprint:record.fingerprint,at:new Date().toISOString()}));await handle.sync();}\n      catch(error){if(error.code==='EEXIST')throw new PolicyError('Approval has already been consumed.','APPROVAL_NOT_APPROVED');throw error;}finally{await handle?.close();}\n      const consumed={...record,status:'consumed',consumedAt:new Date().toISOString()};");
console.log(JSON.stringify({nativeGuardWired:true,actualExecutablePreserved:true,windowsPathPolicyWired:true,protocolAdapter:true,consumptionTombstone:true}));
