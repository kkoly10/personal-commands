import fs from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';
import {AgentError} from '../errors.mjs';
const target=z.strictObject({provider:z.enum(['git','github','vercel','supabase']),id:z.string().min(1).max(512),workspaceRoot:z.string().min(1).max(4096),environment:z.enum(['local','development','preview','staging','production']),protectedTarget:z.boolean().optional(),remoteName:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).optional(),protectedBranches:z.array(z.string().min(1).max(200)).max(100).optional(),allowedBranches:z.array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/)).min(1).max(100).optional()});
const schema=z.strictObject({version:z.literal(1),trustedTargets:z.array(target).max(1000).default([]),standingPermissions:z.record(z.string().regex(/^[a-z][a-z0-9._-]*$/i),z.enum(['allow','ask','block'])).default({})});
export async function loadOwnerSettings(stateDir){
 const file=path.join(stateDir,'owner-settings.json');
 try{const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>512*1024)throw Error('Invalid settings');
  const r=schema.safeParse(JSON.parse(await fs.readFile(file,'utf8')));if(!r.success)throw Error('Invalid settings');
  for(const t of r.data.trustedTargets){if(!path.isAbsolute(t.workspaceRoot))throw Error('Invalid workspace');if(t.id.includes('://')){const u=new URL(t.id);if(u.password||u.username&&u.username!=='git')throw Error('Credential-bearing target');}}
  return r.data;
 }catch(e){if(e.code==='ENOENT')return {version:1,trustedTargets:[],standingPermissions:{}};throw new AgentError('Owner settings are invalid; correct them locally before starting.','OWNER_SETTINGS_INVALID');}
}
