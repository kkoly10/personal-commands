import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
if(process.argv[2]!=='--remove-exact-owned-qa-area')throw Error('EXPLICIT_QA_CLEANUP_REQUIRED');
const root=path.join(os.homedir(),'Documents/PC-QA-Preview-20261017-c1');
const provider=JSON.parse(await fs.readFile(path.join(root,'preview-provider-cleanup.json'),'utf8'));
assert.equal(provider.ok,true);assert.equal(provider.ownedAutomationTokenRevoked,true);assert.equal(provider.absentFromProjectDeploymentList,true);
const sql=`begin;
do $qa$ begin
 if (select count(*) from supabase_migrations.schema_migrations)<>541 then raise exception 'QA migration history changed';end if;
 if (select count(*) from pc_g2_qa_20261017.tasks)<>4 then raise exception 'QA row count mismatch';end if;
 if (select count(*) from pc_g2_qa_20261017.tasks where
  (id='805720d1-de54-4396-94e1-a838d811d62d' and title='QA protected preview — Cotonou 🌍' and done=false and operation_key='ada80b4c-e79f-4aae-a827-090f992bf9e0') or
  (id='bf45aaec-9b66-4925-96bb-8f078d364454' and title='QA preview HTTP Unicode 🌍' and done=true and operation_key='qa-preview-c1-replay') or
  (id='5c734eb1-795d-40af-a36f-8b0fb94eaea8' and title='QA preview HTTP concurrent' and done=false and operation_key='qa-preview-c1-concurrent') or
  (id='3e91c393-4c3f-4f7d-aae1-03c06e49a666' and title='QA final repaired preview — Porto-Novo 🌍' and done=false and operation_key='b2597c49-022a-4c28-9de7-55b1cb4162da'))<>4 then raise exception 'QA rows not owned';end if;
 if (select count(*) from pg_tables where schemaname='pc_g2_qa_20261017')<>1 then raise exception 'QA object count changed';end if;
 if (select count(*) from pg_tables where schemaname not in ('pc_g2_qa_20261017','pg_catalog','information_schema') and has_table_privilege('pc_g2_qa_20261017',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))<>0 then raise exception 'QA outside grants changed';end if;
 if (select count(*) from pg_auth_members where member=(select oid from pg_roles where rolname='pc_g2_qa_20261017'))<>0 then raise exception 'QA membership changed';end if;
end $qa$;
drop table pc_g2_qa_20261017.tasks;
drop schema pc_g2_qa_20261017;
drop role pc_g2_qa_20261017;
commit;
select (select count(*) from pg_namespace where nspname='pc_g2_qa_20261017') as qa_schemas,(select count(*) from pg_roles where rolname='pc_g2_qa_20261017') as qa_roles,(select count(*) from supabase_migrations.schema_migrations) as migrations;`;
const r=spawnSync('supabase',['db','query','--linked','--project-ref','gotyqamdmjxadntkvhkk','--file','/dev/stdin','--output','json'],{cwd:path.join(os.homedir(),'Documents/PC-QA-Continuation-20261017-b2'),input:sql,encoding:'utf8',timeout:45000,stdio:['pipe','pipe','pipe']});
if(r.status!==0)throw Error('QA_DATABASE_CLEANUP_FAILED_'+r.status);
const data=JSON.parse(r.stdout)[0];assert.equal(Number(data.qa_schemas),0);assert.equal(Number(data.qa_roles),0);assert.equal(Number(data.migrations),541);
const result={at:new Date().toISOString(),ok:true,project:'gotyqamdmjxadntkvhkk',...data,exactSyntheticRowsRemoved:4,cascadeUsed:false};
await fs.writeFile(path.join(root,'preview-database-cleanup.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result));
