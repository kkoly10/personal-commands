import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

export const MANAGED_ENROLLMENT_MIGRATION_SHA256='ad370fcc165c0728ff4e762fdf46e64b014f1fc84d06921685d6f85aae2fcb00';
export const MANAGED_ENROLLMENT_MIGRATION=new URL('../migrations/20261203-kocre-managed-enrollment.sql',import.meta.url);
const hash=value=>createHash('sha256').update(value).digest('hex');
const literal=value=>"'"+value.replaceAll("'","''")+"'";

export function prepareManagedEnrollmentRelease(source,{expectedDispatcherSha256}={}){
 if(typeof expectedDispatcherSha256!=='string'||!/^[a-f0-9]{64}$/.test(expectedDispatcherSha256))throw Error('OWNER_DISPATCHER_SHA256_REQUIRED');
 if(typeof source!=='string'||hash(source)!==MANAGED_ENROLLMENT_MIGRATION_SHA256)throw Error('MANAGED_ENROLLMENT_SOURCE_CHANGED');
 const expected=literal(expectedDispatcherSha256),sourceHash=literal(MANAGED_ENROLLMENT_MIGRATION_SHA256);
 const sql=`-- Guarded additive Kocre managed-enrollment release.
-- Source SHA-256: ${MANAGED_ENROLLMENT_MIGRATION_SHA256}
-- Existing owner dispatcher SHA-256: ${expectedDispatcherSha256}
-- No credential is embedded, read back to the operator, or rotated.
begin isolation level repeatable read;
set local lock_timeout='1500ms';
set local statement_timeout='10000ms';
set local idle_in_transaction_session_timeout='15000ms';
do $pc_managed_preflight$
declare owner_oid oid; expected_column record;
begin
 if to_regnamespace('pc_connection') is null then raise exception 'PC_MANAGED_TRANSPORT_SCHEMA_REQUIRED';end if;
 foreach owner_oid in array array[to_regclass('pc_connection.config')::oid,to_regclass('pc_connection.devices')::oid,to_regclass('pc_connection.invitations')::oid,to_regclass('pc_connection.requests')::oid] loop
  if owner_oid is null or not exists(select 1 from pg_class where oid=owner_oid and relkind='r') then raise exception 'PC_MANAGED_TRANSPORT_SCHEMA_REQUIRED';end if;
 end loop;
 for expected_column in select * from (values
  ('config','singleton','boolean'),('config','transport_hash','text'),
  ('devices','id','uuid'),('devices','token_hash','text'),('devices','platform','text'),('devices','capabilities','jsonb'),('devices','tool_catalog','jsonb'),('devices','revoked','boolean'),
  ('invitations','token_hash','text'),('invitations','expires_at','timestamptz'),
  ('requests','id','uuid'),('requests','device_id','uuid'),('requests','principal','text'),('requests','args','jsonb'),('requests','state','text'),
  ('requests','deadline','timestamptz'),('requests','dispatch_deadline','timestamptz'),('requests','fingerprint','text'),('requests','result_sha256','text'),
  ('requests','admin_ticket','text'),('requests','admin_args_canonical','text')) as shape(relation_name,column_name,type_name) loop
  if not exists(select 1 from pg_attribute where attrelid=to_regclass('pc_connection.'||expected_column.relation_name)
   and attname=expected_column.column_name and atttypid=expected_column.type_name::regtype and not attisdropped) then raise exception 'PC_MANAGED_TRANSPORT_SHAPE_MISMATCH';end if;
 end loop;
 owner_oid:=to_regprocedure('public.pc_connection_dispatch(text,text,jsonb)');
 if owner_oid is null or encode(sha256(convert_to(pg_get_functiondef(owner_oid),'UTF8')),'hex')<>${expected} then raise exception 'PC_MANAGED_OWNER_DISPATCHER_MISMATCH';end if;
 if exists(select 1 from pg_class where relnamespace='pc_connection'::regnamespace and relname like 'managed_enrollment%')
  or exists(select 1 from pg_type where typnamespace='pc_connection'::regnamespace and typname like 'managed_enrollment%')
  or exists(select 1 from pg_proc where pronamespace='pc_connection'::regnamespace and proname='managed_enrollment_status'
   or pronamespace='public'::regnamespace and proname='pc_integration_dispatch') then raise exception 'PC_MANAGED_UNEXPECTED_PREEXISTING_STATE';end if;
 if (select count(*) from pc_connection.config)<>1 then raise exception 'PC_MANAGED_TRANSPORT_CONFIG_REQUIRED';end if;
end $pc_managed_preflight$;
-- ACCESS SHARE blocks destructive DDL, while heartbeat and request DML continue.
lock table pc_connection.config,pc_connection.devices,pc_connection.invitations,pc_connection.requests in access share mode;
create temporary table pc_managed_release_before(snapshot jsonb not null) on commit preserve rows;
create function pg_temp.pc_managed_release_snapshot() returns jsonb language plpgsql as $pc_managed_snapshot$
declare result jsonb; rows_snapshot jsonb:='{}'::jsonb; name text; row_hash text; row_count bigint;
begin
 foreach name in array array['config','devices','invitations','requests'] loop
  execute format('select count(*),encode(sha256(convert_to(coalesce(string_agg(row_hash,''|'' order by row_hash),''''),''UTF8'')),''hex'') from (select encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') row_hash from pc_connection.%I t) hashes',name) into row_count,row_hash;
  rows_snapshot:=rows_snapshot||jsonb_build_object(name,jsonb_build_object('count',row_count,'sha256',row_hash));
 end loop;
 select jsonb_build_object('rows',rows_snapshot,
  'namespace',(select to_jsonb(n) from pg_namespace n where n.oid='pc_connection'::regnamespace),
  'functions',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]'::jsonb) from pg_proc p
   where p.pronamespace in ('public'::regnamespace,'pc_connection'::regnamespace)
    and not (p.pronamespace='public'::regnamespace and p.proname='pc_integration_dispatch')
    and not (p.pronamespace='pc_connection'::regnamespace and p.proname='managed_enrollment_status')),
  'tables',(select jsonb_agg(jsonb_build_object('relation',to_jsonb(c)-array['relpages','reltuples','relallvisible','relallfrozen'],
   'attributes',(select jsonb_agg(to_jsonb(a) order by a.attnum) from pg_attribute a where a.attrelid=c.oid),
   'defaults',(select coalesce(jsonb_agg(to_jsonb(a) order by a.oid),'[]'::jsonb) from pg_attrdef a where a.adrelid=c.oid),
   'constraints',(select coalesce(jsonb_agg(to_jsonb(a) order by a.oid),'[]'::jsonb) from pg_constraint a where a.conrelid=c.oid),
   'triggers',(select coalesce(jsonb_agg(to_jsonb(t) order by t.oid),'[]'::jsonb) from pg_trigger t where t.tgrelid=c.oid
    and not (t.tgisinternal and exists(select 1 from pg_constraint k where k.oid=t.tgconstraint and k.conrelid=to_regclass('pc_connection.managed_enrollments') and k.confrelid=to_regclass('pc_connection.devices')))),
   'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]'::jsonb) from pg_policy p where p.polrelid=c.oid)) order by c.oid)
   from pg_class c where c.oid in ('pc_connection.config'::regclass,'pc_connection.devices'::regclass,'pc_connection.invitations'::regclass,'pc_connection.requests'::regclass))) into result;
 return result;
end $pc_managed_snapshot$;
insert into pc_managed_release_before values(pg_temp.pc_managed_release_snapshot());
-- BEGIN PINNED MIGRATION
${source}
-- END PINNED MIGRATION
do $pc_managed_postflight$
declare before_value jsonb; after_value jsonb; proc_oid oid; name text; role_name text;
begin
 select snapshot into strict before_value from pc_managed_release_before;
 after_value:=pg_temp.pc_managed_release_snapshot();
 if before_value is distinct from after_value then raise exception 'PC_MANAGED_EXISTING_STATE_CHANGED';end if;
 if encode(sha256(convert_to(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure),'UTF8')),'hex')<>${expected} then raise exception 'PC_MANAGED_OWNER_DISPATCHER_MISMATCH';end if;
 if (select count(*) from pc_connection.managed_enrollments)<>0 or (select count(*) from pc_connection.managed_enrollment_receipts)<>0 then raise exception 'PC_MANAGED_NEW_ROWS_UNEXPECTED';end if;
 if (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='pc_integration_dispatch')<>1
  or (select count(*) from pg_proc where pronamespace='pc_connection'::regnamespace and proname='managed_enrollment_status')<>1 then raise exception 'PC_MANAGED_FUNCTION_SHAPE_INVALID';end if;
 proc_oid:='public.pc_integration_dispatch(text,text,jsonb)'::regprocedure;
 if not exists(select 1 from pg_proc where oid=proc_oid and prosecdef and proconfig=array['search_path=pg_catalog, pc_connection']) then raise exception 'PC_MANAGED_FUNCTION_AUTHORITY_INVALID';end if;
 if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=proc_oid and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PC_MANAGED_PUBLIC_EXECUTE_UNEXPECTED';end if;
 foreach role_name in array array['anon','authenticated'] loop
  foreach name in array array['pc_connection.managed_enrollments','pc_connection.managed_enrollment_receipts'] loop
   if has_table_privilege(role_name,name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'PC_MANAGED_TABLE_PRIVILEGE_UNEXPECTED';end if;
  end loop;
  if has_function_privilege(role_name,'pc_connection.managed_enrollment_status(pc_connection.managed_enrollments)','EXECUTE') then raise exception 'PC_MANAGED_HELPER_PRIVILEGE_UNEXPECTED';end if;
  if not has_function_privilege(role_name,proc_oid,'EXECUTE') then raise exception 'PC_MANAGED_RPC_PRIVILEGE_MISSING';end if;
 end loop;
 if not has_function_privilege('service_role',proc_oid,'EXECUTE') then raise exception 'PC_MANAGED_RPC_PRIVILEGE_MISSING';end if;
end $pc_managed_postflight$;
notify pgrst,'reload schema';
commit;
-- A fresh post-commit read is separate from the repeatable-read preservation proof.
select jsonb_build_object('release','kocre-managed-enrollment-v1','committed',true,'migrationSha256',${sourceHash},
 'ownerDispatcherSha256',encode(sha256(convert_to(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure),'UTF8')),'hex'),
 'ownerDispatcherMatches',encode(sha256(convert_to(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure),'UTF8')),'hex')=${expected},
 'existingStatePreserved',true,'initialManagedEnrollments',0,'initialManagedReceipts',0) as managed_enrollment_release;
`;
 return {sql,migrationSha256:MANAGED_ENROLLMENT_MIGRATION_SHA256,wrapperSha256:hash(sql),expectedDispatcherSha256};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),options={};
 for(let i=0;i<args.length;i+=2){if(!['--owner-dispatcher-sha256','--out'].includes(args[i])||!args[i+1]||options[args[i]])throw Error('Use --owner-dispatcher-sha256 HEX --out NEW_ABSOLUTE_SQL_PATH');options[args[i]]=args[i+1];}
 if(!options['--out']||!path.isAbsolute(options['--out']))throw Error('NEW_ABSOLUTE_SQL_PATH_REQUIRED');
 const result=prepareManagedEnrollmentRelease(await fs.readFile(MANAGED_ENROLLMENT_MIGRATION,'utf8'),{expectedDispatcherSha256:options['--owner-dispatcher-sha256']});
 await fs.writeFile(options['--out'],result.sql,{flag:'wx',mode:0o600});
 console.log(JSON.stringify({path:options['--out'],migrationSha256:result.migrationSha256,wrapperSha256:result.wrapperSha256,expectedDispatcherSha256:result.expectedDispatcherSha256}));
}
