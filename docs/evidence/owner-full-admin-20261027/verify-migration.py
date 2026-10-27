"""Exercise already-generated migration files in a disposable local database only."""
from pathlib import Path
import os,subprocess,tempfile,json,shutil,getpass
pg=Path('/opt/homebrew/opt/postgresql@17/bin');root=Path(tempfile.mkdtemp(prefix='pc-owner-migration-'));db=root/'db';socket=root/'s';socket.mkdir(mode=0o700)
env={k:v for k,v in os.environ.items() if not k.startswith('PG')};env['PGTZ']='UTC'
def invoke(tool,args,input=None):
 r=subprocess.run([str(pg/tool),*args],input=input,capture_output=True,text=True,env=env,timeout=25)
 if r.returncode:raise RuntimeError(r.stderr)
 return r.stdout.strip()
def sql(text):return invoke('psql',['-X','-v','ON_ERROR_STOP=1','-h',str(socket),'-d','postgres','-U',getpass.getuser(),'-tA','-q'],text)
results=[]
try:
 invoke('initdb',['-D',str(db),'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'])
 invoke('pg_ctl',['-D',str(db),'-l',str(root/'pg.log'),'-o',f"-k {socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10",'-w','start'])
 sql('create role anon;create role authenticated;create role service_role;')
 baseline=Path('cloud/connection/tests/fixtures/schema-before-owner-admin.sql').read_text();forward=Path('cloud/connection/migrations/20261027-owner-admin-ticket-forward.sql').read_text();rollback=Path('cloud/connection/migrations/20261027-owner-admin-ticket-rollback.sql').read_text()
 sql(baseline)
 query="select md5(pg_get_functiondef('public.pc_connection_dispatch(text,text,jsonb)'::regprocedure));"
 identity="select proowner||'|'||proacl::text||'|'||prosecdef||'|'||proconfig::text from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;"
 original=sql(identity);assert sql(query)=='c0e455db2799126836668ccebc62b8a5';results.append('exact_production_baseline')
 sql(forward);sql(forward);assert sql(identity)==original;assert sql("select md5(prosrc) from pg_proc where oid='public.pc_connection_dispatch(text,text,jsonb)'::regprocedure;")=='fc9c5d87569f3b60c5cc30d3cc74d18e';results.extend(['forward','idempotent_forward','owner_acl_search_path_preserved'])
 sql(rollback);sql(rollback);assert sql(query)=='c0e455db2799126836668ccebc62b8a5';assert sql(identity)==original;results.extend(['exact_rollback','idempotent_rollback'])
 sql("alter function public.pc_connection_dispatch(text,text,jsonb) set statement_timeout='1s';")
 try:sql(forward)
 except RuntimeError as e:assert 'PC_ADMIN_DISPATCH_DEFINITION_DRIFT' in str(e);results.append('drift_refused_without_changes')
 else:raise AssertionError('Unexpected function drift accepted')
 print(json.dumps({'fixtureOnly':True,'checks':results,'passed':len(results),'failed':0,'productionChanged':False}))
finally:
 if (db/'postmaster.pid').exists():invoke('pg_ctl',['-D',str(db),'-m','fast','-w','stop'])
 shutil.rmtree(root)
