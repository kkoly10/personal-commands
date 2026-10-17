import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';

// Explicit October 17 owner authorization: isolated test area on this production
// project. No business table, public API configuration or migration-history write.
if(process.argv[2]!=='--create-isolated-schema')throw Error('EXPLICIT_QA_SETUP_FLAG_REQUIRED');
const project='gotyqamdmjxadntkvhkk',schema='pc_g2_qa_20261017',role='pc_g2_qa_20261017';
const evidence=path.join(os.homedir(),'Documents/Codex/2026-10-12/i-want-you-to-find-my/personal-commands-g2-evidence-20261017');
await fs.mkdir(evidence,{recursive:true,mode:0o700});
const queryFile=path.join(evidence,'private-setup.sql');
const helper=path.join(evidence,'store-qa-credential');
const source=fileURLToPath(new URL('../benchmarks/g2-flagship/StoreQaCredential.swift',import.meta.url));
execFileSync('/usr/bin/xcrun',['swiftc',source,'-o',helper],{stdio:'pipe',timeout:30000});
const password=randomBytes(32).toString('hex');
const url=new URL('postgresql://'+role+'.'+project+'@aws-1-us-east-1.pooler.supabase.com:6543/postgres');
url.password=password;
const sql=`begin;
do $$begin
 if exists(select 1 from pg_namespace where nspname='${schema}') or exists(select 1 from pg_roles where rolname='${role}') then raise exception 'QA_TARGET_ALREADY_EXISTS'; end if;
end$$;
create schema ${schema};
revoke all on schema ${schema} from public,anon,authenticated;
create role ${role} login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 3 password '${password}';
alter role ${role} set statement_timeout='5s';
create table ${schema}.tasks(id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 1 and 200),done boolean not null default false,operation_key text unique not null,created_at timestamptz not null default now());
alter table ${schema}.tasks enable row level security;
alter table ${schema}.tasks force row level security;
revoke all on ${schema}.tasks from public,anon,authenticated;
grant usage on schema ${schema} to ${role};
grant select,insert,update,delete on ${schema}.tasks to ${role};
create policy qa_role_only on ${schema}.tasks to ${role} using(true) with check(true);
commit;
select '${schema}' as qa_schema,has_schema_privilege('anon','${schema}','USAGE') as anon_usage,has_schema_privilege('authenticated','${schema}','USAGE') as authenticated_usage,(select count(*) from pg_tables where schemaname not in ('${schema}','pg_catalog','information_schema') and has_table_privilege('${role}',format('%I.%I',schemaname,tablename),'SELECT')) as other_readable_tables,(select count(*) from supabase_migrations.schema_migrations) as migration_count;`;
try{
 await fs.writeFile(queryFile,sql,{mode:0o600,flag:'wx'});
 const raw=execFileSync('supabase',['db','query','--linked','--project-ref',project,'--file',queryFile,'--output','json'],{encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,cwd:evidence});
 const parsed=JSON.parse(raw),rows=Array.isArray(parsed)?parsed:parsed.rows;
 const check=rows?.[0];
 if(!check||check.anon_usage||check.authenticated_usage||Number(check.other_readable_tables)!==0||Number(check.migration_count)!==541)throw Error('QA_ISOLATION_POSTCONDITION_FAILED');
 execFileSync(helper,[],{input:JSON.stringify({service:'com.personalcommands.g2.qa',account:role,value:url.toString()}),stdio:['pipe','pipe','pipe']});
 const record={at:new Date().toISOString(),project,schema,role,connectionHost:url.hostname,connectionPort:Number(url.port),databaseCredentialStored:'macOS Keychain',...check};
 await fs.writeFile(path.join(evidence,'hosted-schema-setup.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify(record,null,2));
}catch(error){console.log(JSON.stringify({ok:false,code:error.message==='QA_ISOLATION_POSTCONDITION_FAILED'?error.message:'HOSTED_QA_SETUP_FAILED',exitCode:error.status??null,requiresInspection:true}));process.exitCode=1;}
finally{await fs.rm(queryFile,{force:true});}
