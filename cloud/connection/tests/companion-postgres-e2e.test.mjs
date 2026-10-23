import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {ConnectionStore} from '../src/store.mjs';
import {createCloudCompanion,connectCompanion,readConnection} from '../../../agent/src/companion/connection.mjs';
import {AgentRuntime} from '../../../agent/src/runtime.mjs';
import {tempConfig} from '../../../agent/tests/helpers.mjs';
import {companionTools} from '../../../agent/src/companion/connection.mjs';
import {hubRequest} from '../../../agent/src/devices/transport.mjs';

const pg=process.env.PC_TEST_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin';
const available=await fs.access(path.join(pg,'initdb')).then(()=>true,()=>false);
const literal=v=>"'"+String(v).replaceAll("'","''")+"'";
const sha=v=>createHash('sha256').update(v).digest('hex');

test('whole local companion path: HTTPS MCP → real PostgreSQL queue → authenticated AgentRuntime → independently read owned files',{skip:!available,timeout:90000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-companion-e2e-')),cluster=path.join(root,'db'),socket=path.join(root,'s');await fs.mkdir(socket,{mode:0o700});
 t.diagnostic('Owned full-path fixture: '+root);
 const env={...process.env,PGTZ:'UTC'};for(const key of Object.keys(env))if(key.startsWith('PG')&&key!=='PGTZ')delete env[key];
 const companions=[],configs=[];let server;
 t.after(async()=>{
  for(const c of companions)await c.close();
  if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
  if(await fs.access(path.join(cluster,'postmaster.pid')).then(()=>true,()=>false))execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-m','fast','-w','stop'],{env,stdio:'pipe',timeout:15000});
  for(const c of configs)await fs.rm(c.__root,{recursive:true,force:true});await fs.rm(root,{recursive:true,force:true});
 });
 execFileSync(path.join(pg,'initdb'),['-D',cluster,'--auth=trust','--no-locale','--encoding=UTF8','--no-instructions'],{env,stdio:'pipe',timeout:30000});
 try{execFileSync(path.join(pg,'pg_ctl'),['-D',cluster,'-l',path.join(root,'postgres.log'),'-o',`-k ${socket} -h '' -p 5432 -c shared_buffers=16MB -c max_connections=10`,'-w','start'],{env,stdio:'pipe',timeout:15000});}
 catch(error){t.diagnostic('Owned PostgreSQL startup log: '+(await fs.readFile(path.join(root,'postgres.log'),'utf8').catch(()=>'unavailable')).slice(-8192));throw error;}
 const sql=s=>execFileSync(path.join(pg,'psql'),['-X','-v','ON_ERROR_STOP=1','-h',socket,'-d','postgres','-U',os.userInfo().username,'-tA','-q'],{input:s,env,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:10000}).trim();
 sql('create role anon; create role authenticated; create role service_role;');sql(await fs.readFile(new URL('../schema.sql',import.meta.url),'utf8'));
 sql(`insert into pc_connection.config values(true,${literal(sha('synthetic-transport'))});`);
 // Test transport bridge only: exact production SQL function and store queue
 // behavior, without provider credentials or a production PostgREST endpoint.
 let resultReadFault=null;
 t.mock.method(ConnectionStore.prototype,'rpc',async(action,body={})=>{
  if(action==='result'&&body.id===resultReadFault)throw Object.assign(Error('synthetic receipt ACK loss'),{code:'CONNECTION_DATABASE_TIMEOUT'});
  try{return JSON.parse(sql(`select coalesce(public.pc_connection_dispatch('synthetic-transport',${literal(action)},${literal(JSON.stringify(body))}::jsonb),'null'::jsonb);`));}
  catch(e){const code=String(e.stderr??'').match(/ERROR:\s+([A-Z_]+)/)?.[1]??'SYNTHETIC_PG_ERROR';throw Object.assign(Error(code),{code});}
 });
 const vars={PC_DB_TRANSPORT:'synthetic-transport',PC_OWNER_TOKEN:'synthetic-owner',PC_SUPABASE_URL:'https://fixture.invalid',PC_SUPABASE_KEY:'synthetic-key',PC_DEFAULT_DEVICE_ID:randomUUID()};
 const old=Object.fromEntries(Object.keys(vars).map(k=>[k,process.env[k]]));Object.assign(process.env,vars);
 t.after(()=>{for(const [k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const cert=await fs.readFile(new URL('../../../agent/tests/fixtures/device-tls/test.crt',import.meta.url)),key=await fs.readFile(new URL('../../../agent/tests/fixtures/device-tls/test.key',import.meta.url));
 const {default:handler}=await import('../api/index.mjs?owned-e2e='+randomUUID());
 let dropNextCallResponse=false;
 server=https.createServer({cert,key},(req,res)=>{
  if(dropNextCallResponse&&req.url.startsWith('/mcp/device/')){
   dropNextCallResponse=false;const end=res.end.bind(res);res.end=(...args)=>{res.destroy();return end(...args);};
  }
  void handler(req,res);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const service={url:'https://127.0.0.1:'+server.address().port,ca:cert,token:'synthetic-owner'};
 const native=async(id,method,params={},query='')=>new Promise((resolve,reject)=>{
  const data=JSON.stringify({jsonrpc:'2.0',id:1,method,params}),req=https.request(service.url+'/mcp/device/'+id+query,{method:'POST',ca:cert,servername:'personal-commands-hub',headers:{authorization:'Bearer synthetic-owner','content-type':'application/json',accept:'application/json, text/event-stream','content-length':Buffer.byteLength(data)}},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('error',reject);res.on('end',()=>{try{const text=Buffer.concat(chunks).toString(),body=JSON.parse(text.includes('data:')?text.split('\n').findLast(l=>l.startsWith('data:')).slice(5):text);resolve({status:res.statusCode,body});}catch(e){reject(e);}});
  });req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('OWNED_MCP_TIMEOUT')));req.end(data);
 });
 const values=r=>JSON.parse(r.body.result.content.filter(c=>c.type==='text').at(-1).text);
 async function enroll(label){
  const config=await tempConfig(),stateDir=path.join(config.stateDir,'devices/cloud');configs.push(config);t.diagnostic('Owned runtime fixture: '+config.__root);
  const inv=await hubRequest(service,'/admin/invite',{body:{label,platform:process.platform}}),file=path.join(config.__root,'connection.pcdevice');
  await fs.writeFile(file,JSON.stringify({...inv,url:service.url,platform:process.platform,protocolVersion:1}));
  const tools=companionTools(new AgentRuntime(config));
  await connectCompanion({file,stateDir,tools,request:(c,route,opts)=>hubRequest({...c,ca:cert},route,opts)});
  const connection={...await readConnection(stateDir),ca:cert};
  const c=await createCloudCompanion({config,connection,stateDir});companions.push(c);
  return {config,c,connection};
 }
 const a=await enroll('owned workstation A'),b=await enroll('owned workstation B');
 const fileA=path.join(a.config.__root,'outcome café.txt'),fileB=path.join(b.config.__root,'outcome B.txt');await fs.writeFile(fileA,'initial\n');await fs.writeFile(fileB,'initial\n');
 async function execute(device,tool,args,{requestId=randomUUID(),loseWorkerAck=false}={}){
  const call=native(device.connection.deviceId,'tools/call',{name:tool,arguments:args,_meta:{'personalcommands/requestId':requestId}});
  const original=device.c.worker.request;
  if(loseWorkerAck)device.c.worker.request=async(...params)=>{const value=await original(...params);if(params[1].endsWith('/result'))throw Object.assign(Error('synthetic lost ACK after actual commit'),{code:'DEVICE_NETWORK_TIMEOUT'});return value;};
  await new Promise(r=>setTimeout(r,25));
  let workerError;try{await device.c.worker.once();}catch(e){workerError=e;}finally{device.c.worker.request=original;}
  return {response:await call,requestId,workerError};
 }
 await t.test('two independently targeted specialist connections produce only their actual owned outcomes',async()=>{
  const nonceA=randomUUID(),nonceB=randomUUID();
  const results=await Promise.all([execute(a,'filesystem.append',{path:fileA,content:nonceA+'\n'}),execute(b,'filesystem.append',{path:fileB,content:nonceB+'\n'})]);
  for(const r of results)assert(!r.response.body.result.isError);
  assert.equal(await fs.readFile(fileA,'utf8'),'initial\n'+nonceA+'\n');assert.equal(await fs.readFile(fileB,'utf8'),'initial\n'+nonceB+'\n');
  const filtered=await native(a.connection.deviceId,'tools/list',{},'?tools=filesystem.read,filesystem.append');assert.equal(filtered.body.result.tools.length,3);
  const wrong=await execute(a,'filesystem.read',{path:fileB});assert(wrong.response.body.result.isError);assert.match(values(wrong.response).error.code,/PATH|ROOT|DENIED/);
 });
 await t.test('real database dispatch completes health while an owned process is still waiting, then observes its file effect once',async()=>{
  const started=path.join(a.config.__root,'long-started'),release=path.join(a.config.__root,'long-release'),effect=path.join(a.config.__root,'long-effect'),nonce=randomUUID();
  const script='const fs=require("fs");fs.writeFileSync(process.argv[1],"started");const timer=setInterval(()=>{if(fs.existsSync(process.argv[2])){clearInterval(timer);fs.writeFileSync(process.argv[3],process.argv[4],{flag:"wx"});}},10);';
  const pending=native(a.connection.deviceId,'tools/call',{name:'process.exec',arguments:{executable:process.execPath,cwd:a.config.__root,args:['-e',script,started,release,effect,nonce],timeoutMs:10000},_meta:{'personalcommands/requestId':randomUUID()}});
  try{
   await new Promise(r=>setTimeout(r,25));await a.c.worker.once({background:true});
   for(let i=0;i<100&&!await fs.access(started).then(()=>true,()=>false);i++)await new Promise(r=>setTimeout(r,10));
   assert.equal(await fs.readFile(started,'utf8'),'started');
   const health=native(a.connection.deviceId,'tools/call',{name:'system.health',arguments:{},_meta:{'personalcommands/requestId':randomUUID()}});
   await new Promise(r=>setTimeout(r,25));await a.c.worker.once({background:true});
   assert.equal(values(await health).ok,true);
   await assert.rejects(fs.stat(effect),{code:'ENOENT'},'health must finish before the long effect is released');
  }finally{await fs.writeFile(release,'release');}
  const response=await pending;assert(!response.body.result.isError);assert.equal(values(response).exitCode,0);
  await Promise.all(a.c.worker.activeJobs.values());assert.equal(await fs.readFile(effect,'utf8'),nonce);
 });
 await t.test('caller loses the actual response; stable submission replays only the receipt and never appends twice',async()=>{
  const nonce=randomUUID(),requestId=randomUUID(),args={path:fileA,content:nonce+'\n'};dropNextCallResponse=true;
  const call=native(a.connection.deviceId,'tools/call',{name:'filesystem.append',arguments:args,_meta:{'personalcommands/requestId':requestId}}).then(()=>false,()=>true);
  await new Promise(r=>setTimeout(r,25));await a.c.worker.once();assert.equal(await call,true);
  const receipt=values(await native(a.connection.deviceId,'tools/call',{name:'connection.receipt',arguments:{requestId}}));assert.equal(receipt.state,'completed');
  const replay=await native(a.connection.deviceId,'tools/call',{name:'filesystem.append',arguments:args,_meta:{'personalcommands/requestId':requestId}});assert.equal(values(replay).requestState,'completed');
  assert.equal((await fs.readFile(fileA,'utf8')).split(nonce).length-1,1);assert.equal(sql(`select count(*) from pc_connection.requests where id=${literal(requestId)};`),'1');
 });
 await t.test('worker result ACK loss after database commit preserves the confirmed receipt and effect once',async()=>{
  const nonce=randomUUID(),r=await execute(b,'filesystem.append',{path:fileB,content:nonce+'\n'},{loseWorkerAck:true});assert.equal(r.workerError.code,'DEVICE_NETWORK_TIMEOUT');assert.equal(values(r.response).requestState,'completed');
  const receipt=values(await native(b.connection.deviceId,'tools/call',{name:'connection.receipt',arguments:{requestId:r.requestId}}));assert.equal(receipt.state,'completed');assert.equal((await fs.readFile(fileB,'utf8')).split(nonce).length-1,1);
 });
 await t.test('durable invocation identifiers conflict on changed payload instead of creating another effect',async()=>{
  const requestId=randomUUID(),r=await execute(a,'filesystem.append',{path:fileA,content:'original approved fixture\n'},{requestId});assert(!r.response.body.result.isError);
  const conflict=await native(a.connection.deviceId,'tools/call',{name:'filesystem.append',arguments:{path:fileA,content:'MUST_NOT_APPEND\n'},_meta:{'personalcommands/requestId':requestId}});assert.equal(values(conflict).error.code,'DEVICE_REQUEST_ID_CONFLICT');assert(!(await fs.readFile(fileA,'utf8')).includes('MUST_NOT_APPEND'));
 });
 await t.test('process loss after the local effect but before result submission remains uncertain after reconnect and cannot rerun',async()=>{
  const requestId=randomUUID(),nonce=randomUUID(),args={path:fileA,content:nonce+'\n'},original=a.c.worker.request;
  a.c.worker.request=async(...p)=>{if(p[1].endsWith('/result')){resultReadFault=requestId;throw Object.assign(Error('synthetic crash before result commit'),{code:'DEVICE_NETWORK_TIMEOUT'});}return original(...p);};
  const pending=native(a.connection.deviceId,'tools/call',{name:'filesystem.append',arguments:args,_meta:{'personalcommands/requestId':requestId}});
  await new Promise(r=>setTimeout(r,25));await assert.rejects(a.c.worker.once(),{code:'DEVICE_NETWORK_TIMEOUT'});
  const unknown=values(await pending);assert.equal(unknown.effectOutcome,'unknown');assert.equal(unknown.requestId,requestId);resultReadFault=null;
  a.c.worker.request=original;await a.c.close();a.c=await createCloudCompanion({config:a.config,connection:a.connection,stateDir:path.join(a.config.stateDir,'devices/cloud')});companions.push(a.c);
  const receipt=values(await native(a.connection.deviceId,'tools/call',{name:'connection.receipt',arguments:{requestId}}));assert.equal(receipt.state,'unknown');
  const replay=await native(a.connection.deviceId,'tools/call',{name:'filesystem.append',arguments:args,_meta:{'personalcommands/requestId':requestId}});assert(replay.body.result.isError);assert.equal(values(replay).requestState,'unknown');
  assert.equal((await fs.readFile(fileA,'utf8')).split(nonce).length-1,1);
 });
 await t.test('disposable Private Human blocks native calls while another authorized fixture remains usable',async()=>{
  a.c.runtime.agent.privacy.setRemote(true);
  try{
   const r=await execute(a,'filesystem.read',{path:fileA});assert.equal(values(r.response).error.code,'PRIVATE_HUMAN_ACTIVE');
   const other=await execute(b,'filesystem.read',{path:fileB});assert(!other.response.body.result.isError);
  }finally{a.c.runtime.agent.privacy.setRemote(false);}
 });
 await t.test('only disposable human Stop is honored through this new interface with no fallback',async()=>{
  const before=await fs.readFile(fileA);await fs.writeFile(a.config.killSwitchFile,'STOP');const r=await execute(a,'filesystem.append',{path:fileA,content:'MUST_NOT_APPEND\n'});assert.equal(values(r.response).error.code,'KILL_SWITCH_ACTIVE');assert.deepEqual(await fs.readFile(fileA),before);
  assert(!(await fs.readFile(fileB,'utf8')).includes('MUST_NOT_APPEND'));await fs.rm(a.config.killSwitchFile);
 });
 t.diagnostic(JSON.stringify({actualQueuedRequests:Number(sql('select count(*) from pc_connection.requests;')),files:[{sha256:sha(await fs.readFile(fileA)),bytes:(await fs.stat(fileA)).size},{sha256:sha(await fs.readFile(fileB)),bytes:(await fs.stat(fileB)).size}],provider:'owned local PostgreSQL transport bridge; no hosted service touched',nativeGui:'not exercised'}));
});
