// Explicit October 17 owner-approved, disposable protected Preview lifecycle.
// Fresh test credentials travel only through creator memory and CLI stdin.
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {spawnSync} from 'node:child_process';import {randomBytes,createHash} from 'node:crypto';
import {Pool} from 'pg';import {poolOptions} from '../api/tasks.mjs';
import {connectAfterRotation} from './pooler-rotation.mjs';
import {previewTarget as t,checkProject,checkSecret,checkDeployment} from './preview-guards.mjs';
const resume=process.argv[2]==='--resume-owned-qa-and-deploy';
if(!resume&&process.argv[2]!=='--create-approved-preview')throw Error('EXPLICIT_PREVIEW_FLAG_REQUIRED');
const staging=path.join(os.homedir(),'Documents/PC-G2-Preview-20261017-b2');
const evidence=path.join(os.homedir(),'Documents/PC-QA-Preview-20261017-c1');
await fs.mkdir(evidence,{recursive:true,mode:0o700});await fs.chmod(evidence,0o700);
const previous=resume?JSON.parse(await fs.readFile(path.join(evidence,'preview-lifecycle.json'),'utf8')):null;
if(resume&&(!previous.createdSchema||previous.deployments.length||previous.envs.length))throw Error('QA_RESUME_PRECONDITION_MISMATCH');
if(resume)await fs.writeFile(path.join(evidence,'preview-lifecycle-first-failure.json'),JSON.stringify(previous,null,2)+'\n',{mode:0o600,flag:'wx'}).catch(e=>{if(e.code!=='EEXIST')throw e;});
const expectedQaRows=resume?previous.expectedQaRows??0:0;
if(![0,1].includes(expectedQaRows))throw Error('QA_EXPECTED_ROW_COUNT_MISMATCH');
const record={at:new Date().toISOString(),phase:'preflight',createdSchema:resume,expectedQaRows,envs:[],deployments:[],secretValueRecorded:false,configurationScope:resume?'single deployment encrypted runtime env':'branch-scoped Preview Secret'};
const save=()=>fs.writeFile(path.join(evidence,'preview-lifecycle.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});
let password,canary,url,probe;
function cli(exe,args,{input,cwd=staging,timeout=45000,env=process.env}={}){
 const r=spawnSync(exe,args,{cwd,input,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout});
 if(r.status!==0){const detail=r.stderr||r.stdout||'';const forbidden=[password,canary,url?.toString()].filter(Boolean);let safe=detail;for(const v of forbidden)safe=safe.replaceAll(v,'[REDACTED]');throw Object.assign(Error('QA_CLI_FAILED'),{code:'QA_CLI_FAILED',cli:exe,exit:r.status,detail:safe.slice(-1800)});}
 return r.stdout;
}
const api=endpoint=>JSON.parse(cli('vercel',['api',endpoint,'--method','GET','--scope',t.scope,'--raw']));
const management=sql=>JSON.parse(cli('supabase',['db','query','--linked','--project-ref',t.databaseProject,'--file','/dev/stdin','--output','json'],{input:sql,cwd:path.join(os.homedir(),'Documents/PC-QA-Continuation-20261017-b2')}));
try{
 const link=JSON.parse(await fs.readFile(path.join(staging,'.vercel/project.json'),'utf8'));
 if(link.projectId!==t.project||link.orgId!==t.team)throw Error('QA_LOCAL_LINK_MISMATCH');
 checkProject(api('/v9/projects/'+t.project));
 const branch=cli('git',['branch','--show-current']).trim(),head=cli('git',['rev-parse','HEAD']).trim();
 if(branch!==t.branch||head!=='73b126bb2ff88aabc4b853aead5bc3fa1e1a3d16')throw Error('QA_PREVIEW_SOURCE_MISMATCH');
 if(cli('git',['status','--porcelain']).trim())throw Error('QA_PREVIEW_SOURCE_DIRTY');
 record.sourceCommit=head;
 const envs=api('/v10/projects/'+t.project+'/env').envs;
 if(!Array.isArray(envs)||envs.some(e=>['PC_G2_DATABASE_URL','PC_G2_SECRET'].includes(e.key)))throw Error('QA_PREVIEW_ENV_ALREADY_EXISTS');
 const before=management("select (select count(*) from pg_namespace where nspname='"+t.schema+"') as schemas,(select count(*) from pg_roles where rolname='"+t.schema+"') as roles,(select count(*) from supabase_migrations.schema_migrations) as migrations")[0];
 if(Number(before.schemas)!==(resume?1:0)||Number(before.roles)!==(resume?1:0)||Number(before.migrations)!==541)throw Error('QA_DATABASE_PRECONDITION_MISMATCH');
 record.phase='create-isolated-database';await save();
 password=randomBytes(32).toString('hex');canary='pcqa_'+randomBytes(32).toString('hex');
 url=new URL('postgresql://'+t.schema+'.'+t.databaseProject+'@aws-1-us-east-1.pooler.supabase.com:6543/postgres');url.password=password;
 if(!resume)management(`begin;create role ${t.schema} login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 3 password '${password}';create schema ${t.schema};revoke all on schema ${t.schema} from public,anon,authenticated,service_role;create table ${t.schema}.tasks(id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 1 and 200),done boolean not null default false,operation_key text not null unique,created_at timestamptz not null default now());alter table ${t.schema}.tasks enable row level security;alter table ${t.schema}.tasks force row level security;grant usage on schema ${t.schema} to ${t.schema};grant select,insert,update on ${t.schema}.tasks to ${t.schema};create policy qa_role_only on ${t.schema}.tasks for all to ${t.schema} using(true) with check(true);commit;select true as qa_created;`);
 record.createdSchema=true;
 const check=management(`select (select count(*) from ${t.schema}.tasks) as qa_rows,(select count(*) from supabase_migrations.schema_migrations) as migrations,(select count(*) from pg_tables where schemaname not in ('${t.schema}','pg_catalog','information_schema') and has_table_privilege('${t.schema}',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as outside_accessible,(select count(*) from pg_auth_members where member=(select oid from pg_roles where rolname='${t.schema}')) as memberships,has_schema_privilege('anon','${t.schema}','USAGE') as anon_usage,has_schema_privilege('authenticated','${t.schema}','USAGE') as authenticated_usage`)[0];
 if(Number(check.qa_rows)!==expectedQaRows||Number(check.migrations)!==541||Number(check.outside_accessible)!==0||Number(check.memberships)!==0||check.anon_usage||check.authenticated_usage)throw Error('QA_ISOLATION_MISMATCH');
 if(resume)management(`alter role ${t.schema} password '${password}';select true as qa_rotated;`);
 record.database=check;record.phase='native-tls-check';await save();
 const attempts=[];const connected=await connectAfterRotation(()=>new Pool({...poolOptions(url.toString()),max:1}),{onAttempt:a=>attempts.push(a)});probe=connected.pool;
 const stream=connected.client.connection.stream;if(!stream.encrypted||!stream.authorized)throw Error('QA_TLS_UNVERIFIED');
 record.tls={encrypted:true,authorized:true,protocol:stream.getProtocol(),attempts};connected.client.release();await probe.end();probe=null;
 record.phase='create-preview-secrets';await save();
 for(const [key,value]of (resume?[]:[['PC_G2_DATABASE_URL',url.toString()],['PC_G2_SECRET',canary]])){
  cli('vercel',['env','add',key,'preview','--git-branch',t.branch,'--sensitive','--yes','--project',t.project,'--scope',t.scope],{input:value+'\n'});
  const created=api('/v10/projects/'+t.project+'/env').envs.filter(e=>e.key===key&&e.gitBranch===t.branch);
  if(created.length!==1)throw Error('QA_ENV_READBACK_MISMATCH');record.envs.push(checkSecret(created[0],key));await save();
 }
 record.expectedCanarySha256=createHash('sha256').update(canary).digest('hex');
 record.phase='create-preview-deployment';await save();
 record.deploymentEnvNames=resume?['PC_G2_DATABASE_URL','PC_G2_SECRET']:[];
 const args=['deploy','--yes','--target','preview','--no-wait','--json','--project',t.project,'--scope',t.scope,'--meta','pcQaRun=g2-c1-20261017'];
 if(resume)for(const key of record.deploymentEnvNames)args.push('--env',key);
 const created=JSON.parse(cli('vercel',args,{env:resume?{...process.env,PC_G2_DATABASE_URL:url.toString(),PC_G2_SECRET:canary}:process.env}));
 const d=created.deployment??created;record.deployments.push({id:d.id,url:d.url});await save();
 const details=api('/v13/deployments/'+d.id);record.deployments=[checkDeployment(details)];
 if(['ERROR','BLOCKED','CANCELED'].includes(details.readyState))throw Error('QA_PREVIEW_BUILD_'+details.readyState);
 record.gitMetadata=details.gitMetadata&&{commitRef:details.gitMetadata.commitRef,commitSha:details.gitMetadata.commitSha};
 record.phase='PREVIEW_CREATED_AWAITING_BUILD';await save();console.log(JSON.stringify({ok:true,...record}));
}catch(e){await probe?.end().catch(()=>{});record.ok=false;record.error={code:e.code??e.message,cli:e.cli,exit:e.exit,detail:e.detail};await save();console.log(JSON.stringify(record));process.exitCode=1;}
