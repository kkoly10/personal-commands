import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareManagedProcessEnvironment} from '../src/process-resource-policy.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ProcessManager} from '../src/process-manager.mjs';
import {tempConfig} from './helpers.mjs';
import {spawnSync} from 'node:child_process';
test('macOS GUI launches get a UTF-8 CLI locale only when no locale preference is available',()=>{
 for(const executable of ['node','git','/opt/homebrew/bin/postgres']){
  const r=prepareManagedProcessEnvironment(executable,[],{}, {},1024,'darwin');assert.equal(r.env.LANG,'en_US.UTF-8');
 }
});
test('explicit requested and inherited locale choices remain authoritative',()=>{
 for(const inherited of [{LANG:'fr_FR.UTF-8'},{LC_ALL:'C'},{LC_ALL:'fr_FR.UTF-8',LANG:'en_US.UTF-8'}])assert.deepEqual(prepareManagedProcessEnvironment('git',[],{},inherited,1024,'darwin').env,inherited);
 assert.equal(prepareManagedProcessEnvironment('git',[],{LANG:''},{},1024,'darwin').env.LANG,'');
 assert.equal(prepareManagedProcessEnvironment('git',[],{LANG:'C'},{LANG:'fr_FR.UTF-8'},1024,'darwin').env.LANG,'C');
 assert.equal(prepareManagedProcessEnvironment('git',[],{}, {LC_TIME:'fr_FR.UTF-8'},1024,'darwin').env.LC_TIME,'fr_FR.UTF-8');
});
test('locale fallback does not alter Windows/Linux or mutate caller dictionaries',()=>{
 const requested={},inherited={OTHER:'preserve'};for(const platform of ['win32','linux'])assert.deepEqual(prepareManagedProcessEnvironment('git',[],requested,inherited,1024,platform).env,inherited);
 prepareManagedProcessEnvironment('git',[],requested,inherited,1024,'darwin');assert.deepEqual(requested,{});assert.deepEqual(inherited,{OTHER:'preserve'});
});

const pg='/opt/homebrew/opt/postgresql@17/bin',pgAvailable=process.platform==='darwin'&&await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
test('actual Mac managed process starts PostgreSQL from a GUI-like environment and completes owned UTF-8 SQL',{skip:!pgAvailable,timeout:45000},async t=>{
 const c=await tempConfig(),manager=new ProcessManager(c),script=path.join(c.__root,'postgres-probe.mjs');
 t.after(async()=>{manager.stopAll('SIGTERM');await Promise.all([...manager.sessions.values()].map(s=>s.done));const db=path.join(c.__root,'db');if(await fs.access(path.join(db,'postmaster.pid')).then(()=>true,()=>false)){const stopped=spawnSync(path.join(pg,'pg_ctl'),['-D',db,'-m','fast','-w','stop'],{encoding:'utf8',timeout:15000});assert.equal(stopped.status,0,'Owned PostgreSQL cleanup failed; retained '+c.__root+': '+stopped.stderr);}await fs.rm(c.__root,{recursive:true,force:true});});
 await fs.writeFile(script,`import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const root=process.cwd(),db=path.join(root,'db'),socket=path.join(root,'s'),bin=${JSON.stringify(pg)},env={...process.env};for(const k of Object.keys(env))if(k.startsWith('PG'))delete env[k];env.PGTZ='UTC';await fs.mkdir(socket,{mode:0o700});let started=false;
function run(name,args,input){const r=spawnSync(path.join(bin,name),args,{env,encoding:'utf8',input,timeout:15000});if(r.status!==0)throw Error(name+':'+r.stderr);return r.stdout.trim();}
try{run('initdb',['-D',db,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions']);run('pg_ctl',['-D',db,'-l',path.join(root,'postgres.log'),'-o',"-k "+socket+" -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10",'-w','start']);started=true;const value=run('psql',['-X','-v','ON_ERROR_STOP=1','-h',socket,'-d','postgres','-U',os.userInfo().username,'-tA','-q'],"create table owned(v text,n integer);insert into owned values('Cotonou café',42);select v||':'||n from owned;");if(value!=='Cotonou café:42')throw Error('SQL_READBACK');console.log(JSON.stringify({locale:env.LANG,value}));}
catch(e){console.error(e.message);console.error(await fs.readFile(path.join(root,'postgres.log'),'utf8').catch(()=>''));process.exitCode=1;}
finally{if(started)run('pg_ctl',['-D',db,'-m','fast','-w','stop']);}
`);
 const previous={LANG:process.env.LANG,LC_ALL:process.env.LC_ALL};let session;
 try{delete process.env.LANG;delete process.env.LC_ALL;session=manager.start({executable:process.execPath,args:[script],cwd:c.__root});}
 finally{for(const [k,v]of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;}
 await manager.waitForExit(session.sessionId);const actual=manager.read(session.sessionId,{offset:0,limit:100});assert.equal(actual.exitCode,0,actual.rendered);assert.equal(actual.resourceLimitExceeded,null);const output=actual.lines.find(l=>l.kind==='stdout'&&l.text.startsWith('{'));assert.deepEqual(JSON.parse(output.text),{locale:'en_US.UTF-8',value:'Cotonou café:42'});
});
