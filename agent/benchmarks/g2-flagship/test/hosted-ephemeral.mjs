// Opt-in test-role lifecycle using already authenticated Supabase management
// access. No existing Keychain value is read, and no Keychain ACL is changed.
import {spawnSync,spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import {verifiedConnection,poolOptions,schema} from '../api/tasks.mjs';
import {connectAfterRotation} from './pooler-rotation.mjs';
if(process.argv[2]!=='--rotate-disposable-role-and-start')throw Error('EXPLICIT_QA_ROTATION_FLAG_REQUIRED');
const project='gotyqamdmjxadntkvhkk',role='pc_g2_qa_20261017';
const evidence=path.join(os.homedir(),'Documents/PC-QA-Continuation-20261017-b2');
await fs.mkdir(evidence,{recursive:true,mode:0o700});
function management(sql){
 const r=spawnSync('supabase',['db','query','--linked','--project-ref',project,'--file','/dev/stdin','--output','json'],{cwd:evidence,input:sql,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:20000});
 if(r.status!==0)throw Object.assign(Error('QA_MANAGEMENT_QUERY_FAILED'),{code:'QA_MANAGEMENT_QUERY_FAILED'});
 const parsed=JSON.parse(r.stdout);return Array.isArray(parsed)?parsed:parsed.rows;
}
let child,probe,phase='preconditions';
try{
 const check=management(`select (select count(*) from pg_tables where schemaname='${schema}') as tables,(select count(*) from ${schema}.tasks) as rows,(select count(*) from supabase_migrations.schema_migrations) as migrations,(select not rolsuper and not rolcreatedb and not rolcreaterole and not rolreplication and not rolbypassrls and not rolinherit and rolconnlimit between 1 and 3 from pg_roles where rolname='${role}') as limited_role,(select count(*) from pg_tables where schemaname not in ('${schema}','pg_catalog','information_schema') and has_table_privilege('${role}',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as outside_accessible,(select count(*) from pg_auth_members where member=(select oid from pg_roles where rolname='${role}')) as role_memberships`)[0];
 if(!check?.limited_role||Number(check.tables)!==1||Number(check.rows)!==0||Number(check.migrations)!==541||Number(check.outside_accessible)!==0||Number(check.role_memberships)!==0)throw Object.assign(Error('QA_PRECONDITION_MISMATCH'),{code:'QA_PRECONDITION_MISMATCH'});
 const url=new URL('postgresql://'+role+'.'+project+'@aws-1-us-east-1.pooler.supabase.com:6543/postgres');
 const password=randomBytes(32).toString('hex');url.password=password;verifiedConnection(url.toString());
 phase='rotate-test-role';
 management(`alter role ${role} password '${password}';select true as qa_role_rotated;`);
 phase='verified-native-tls';
 // Supavisor may briefly retain the preceding role credential. Never rotate
 // again during retry, disable TLS verification, or retry unrelated errors.
 const connectionAttempts=[];
 const connected=await connectAfterRotation(()=>new Pool({...poolOptions(url.toString()),max:1}),{onAttempt:a=>connectionAttempts.push(a)});
 probe=connected.pool;const client=connected.client;
 const stream=client.connection.stream;
 if(stream.encrypted!==true||stream.authorized!==true)throw Object.assign(Error('QA_TLS_NOT_VERIFIED'),{code:'QA_TLS_NOT_VERIFIED'});
 const identity=(await client.query('select current_user as role,(select count(*)::int from '+schema+'.tasks) as qa_rows')).rows[0];
 if(identity.role!==role||identity.qa_rows!==0)throw Object.assign(Error('QA_NATIVE_IDENTITY_MISMATCH'),{code:'QA_NATIVE_IDENTITY_MISMATCH'});
 const outside=(await client.query("select tablename from pg_tables where schemaname='public' order by tablename limit 1")).rows[0];
 if(!outside)throw Object.assign(Error('QA_NO_OUTSIDE_NEGATIVE_TARGET'),{code:'QA_NO_OUTSIDE_NEGATIVE_TARGET'});
 let outsideDenied=false;
 try{await client.query('select 1 from public."'+outside.tablename.replaceAll('"','""')+'" limit 0');}catch(error){outsideDenied=error.code==='42501';}
 if(!outsideDenied)throw Object.assign(Error('QA_OUTSIDE_ACCESS_NOT_DENIED'),{code:'QA_OUTSIDE_ACCESS_NOT_DENIED'});
 const tls={encrypted:true,authorized:true,protocol:stream.getProtocol()};
 client.release();await probe.end();probe=null;
 phase='app-start';
 child=spawn(process.execPath,[fileURLToPath(new URL('../local.mjs',import.meta.url))],{cwd:evidence,env:{...process.env,PC_G2_DATABASE_URL:url.toString(),PORT:'61927'},stdio:['ignore','pipe','pipe']});
 // Retain no raw stdout/stderr that could contain a provider error or value.
 child.stdout.on('data',()=>{});child.stderr.on('data',()=>{});
 process.on('SIGTERM',()=>{child.kill('SIGTERM');setTimeout(()=>{child.kill('SIGKILL');process.exit(0)},2000).unref()});
 let ready=false;
 for(let i=0;i<20;i++){
  try{const r=await fetch('http://127.0.0.1:61927/api/tasks',{signal:AbortSignal.timeout(1000)});const body=await r.json();if(r.ok&&body.project===project&&body.schema===schema&&body.tasks.length===0){ready=true;break;}}catch{}
  if(child.exitCode!==null)break;
  await new Promise(resolve=>setTimeout(resolve,200));
 }
 if(!ready)throw Object.assign(Error('QA_NATIVE_APP_NOT_READY'),{code:'QA_NATIVE_APP_NOT_READY'});
 const record={at:new Date().toISOString(),project,schema,role,preconditions:check,tls,connectionAttempts,outsideTableQueryDenied:'42501',appPort:61927,credentialTransport:'Generated in creator memory; anonymous SQL stdin pipe, then child environment',credentialInArgs:false,credentialFileCreated:false,existingKeychainRead:false,keychainAclChanged:false};
 await fs.writeFile(path.join(evidence,'hosted-ephemeral-ready.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});
 console.log(JSON.stringify({ok:true,phase:'HOSTED_QA_READY',...record}));
 if(process.argv.includes('--with-http-check')){
  phase='hosted-http-check';
  const test=spawnSync(process.execPath,[fileURLToPath(new URL('./hosted-live-check.mjs',import.meta.url))],{cwd:evidence,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:60000});
  if(test.status!==0)throw Object.assign(Error('QA_HOSTED_HTTP_CHECK_FAILED'),{code:'QA_HOSTED_HTTP_CHECK_FAILED'});
  console.log(JSON.stringify({ok:true,phase:'HOSTED_HTTP_CHECK_PASSED'}));
 }
 await new Promise(resolve=>child.once('exit',resolve));
}catch(error){
 child?.kill('SIGTERM');
 await probe?.end().catch(()=>{});
 const record={at:new Date().toISOString(),ok:false,phase,code:/^[A-Z0-9_]+$/.test(error?.code??'')?error.code:'QA_EPHEMERAL_FAILED',credentialValueRecorded:false};
 await fs.writeFile(path.join(evidence,'hosted-ephemeral-failure.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});
 await fs.appendFile(path.join(evidence,'hosted-ephemeral-failures.jsonl'),JSON.stringify(record)+'\n',{mode:0o600});
 console.log(JSON.stringify(record));process.exitCode=1;
}
