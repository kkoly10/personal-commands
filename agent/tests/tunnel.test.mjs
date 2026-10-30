import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));

test('retired experimental stdio wrapper cannot start a parallel runtime or proxy',{skip:process.platform!=='darwin'},()=>{
 const r=spawnSync('/bin/zsh',[path.join(root,'scripts/tunnel-mcp-stdio.sh')],{encoding:'utf8'});
 assert.equal(r.status,64);assert.match(r.stderr,/retired/);assert.equal(r.stdout,'');
});

test('single-instance tunnel lock rejects duplicate without deleting live health and releases after exit',{skip:process.platform!=='darwin'},async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tunnel-lock-'));
 const state=path.join(temp,'.komlan-agent');await fs.mkdir(state);
 const fake=path.join(temp,'fake-client');
 await fs.writeFile(fake,'#!/usr/bin/python3\nimport pathlib,os,time\n(pathlib.Path.home()/"ready").touch()\ntime.sleep(30)\n',{mode:0o700});
 const args=[path.join(root,'scripts/tunnel-single-instance.py'),'tunnel_'+'a'.repeat(32),fake,'run'];
 const env={...process.env,HOME:temp};
 const child=spawn('/usr/bin/python3',args,{env,stdio:'ignore'});
 try{
  let ready=false;for(let i=0;i<100;i++){try{await fs.access(path.join(temp,'ready'));ready=true;break;}catch{} await new Promise(r=>setTimeout(r,20));}assert.ok(ready);
  await fs.writeFile(path.join(state,'openai-tunnel-health.url'),'active');
  const duplicate=spawnSync('/usr/bin/python3',args,{env,encoding:'utf8'});
  assert.notEqual(duplicate.status,0);assert.match(duplicate.stderr,/already owns/);
  assert.equal(await fs.readFile(path.join(state,'openai-tunnel-health.url'),'utf8'),'active');
  const doctor=spawnSync('/usr/bin/python3',[...args.slice(0,2),'/usr/bin/true','doctor'],{env,encoding:'utf8'});
  assert.equal(doctor.status,0,doctor.stderr);
  assert.equal(await fs.readFile(path.join(state,'openai-tunnel-health.url'),'utf8'),'active');
  const exit=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exit;
  const released=spawnSync('/usr/bin/python3',[...args.slice(0,2),'/usr/bin/true','doctor'],{env,encoding:'utf8'});
  assert.equal(released.status,0,released.stderr);
 }finally{child.kill('SIGKILL');await fs.rm(temp,{recursive:true,force:true});}
});

test('tunnel LaunchAgent uses explicit zsh and secret store never passes key in argv',async()=>{
 const install=await fs.readFile(path.join(root,'scripts/install-tunnel-launchagent.sh'),'utf8');
 assert.match(install,/\["\/bin\/zsh", runner\]/);
 assert.match(install,/\/readyz/);
 assert.doesNotMatch(install,/launchctl kickstart -k/);
 const store=await fs.readFile(path.join(root,'scripts/store-tunnel-key.sh'),'utf8');
 assert.doesNotMatch(store,/-w "\$KEY"/);
 assert.match(store,/store-tunnel-key\.swift/);
 const runner=await fs.readFile(path.join(root,'scripts/run-openai-tunnel.sh'),'utf8');
 assert.match(runner,/TUNNEL_CLIENT_CODEX_APP_SERVER_CMD=\/usr\/bin\/false/);
 assert.match(runner,/LOG_HTTP_RAW_UNSAFE=false ALLOW_REMOTE_UI=false/);
 assert.match(runner,/LOG_LEVEL=warn LOG_FORMAT=json/);
});

test('standalone stdio is usable without an existing device authority and fails closed otherwise',async t=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tunnel-stdio-'));
 const home=path.join(temp,'home'),state=path.join(temp,'state');await fs.mkdir(home);await fs.mkdir(state);
 const child=spawn(process.execPath,[path.join(root,'apps/mcp-stdio/src/index.mjs')],{
   // No installed .env, owner profile, explicit state path or Keychain selector
   // belongs to this disposable stdio fixture. In particular HOME also binds
   // the production authority key; changing only AGENT_STATE_DIR is not enough.
   cwd:temp,env:{...process.env,HOME:home,USERPROFILE:home,AGENT_STATE_DIR:state,
    KILL_SWITCH_FILE:path.join(state,'KILL_SWITCH'),AUDIT_LOG_FILE:path.join(state,'audit.jsonl'),
    IDEMPOTENCY_FILE:path.join(state,'idempotency.jsonl'),HUMAN_VERIFICATION_GUARD_FILE:path.join(state,'HUMAN_VERIFICATION_REQUIRED.json'),
    ACCESS_SCOPE:'custom',ALLOWED_ROOTS:home,AGENT_MODE:'developer',POLICY_PROFILE:'developer',
    LOCAL_MCP_TOKEN:'',LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE:'',LOCAL_MCP_TOKEN_KEYCHAIN_ACCOUNT:'',
    PC_BROWSER_RELAY_URL:'',PC_DEVICE_STATE:path.join(state,'device'),ENABLE_BROWSER_CONTROL:'false',ENABLE_UI_AUTOMATION:'false',ENABLE_CREDENTIAL_BROKER:'false'},stdio:['pipe','pipe','pipe']
 });
 let buffer='',stderr='',next=0,exitStatus=null;
 const pending=new Map();
 let resolveExit;
 const exited=new Promise(resolve=>{resolveExit=resolve;});
 child.stdout.setEncoding('utf8');
 child.stderr.setEncoding('utf8');
 child.stderr.on('data',part=>{stderr=(stderr+part).slice(-8192);});
 child.stdout.on('data',part=>{
   buffer+=part;
   while(buffer.includes('\n')){
     const i=buffer.indexOf('\n'),line=buffer.slice(0,i);
     buffer=buffer.slice(i+1);
     let obj;try{obj=JSON.parse(line);}catch{continue;}
     if(pending.has(obj.id)){pending.get(obj.id).resolve(obj);pending.delete(obj.id);}
   }
 });
 child.once('exit',(code,signal)=>{
   exitStatus={code,signal};
   for(const p of pending.values())p.reject(Error('STANDALONE_EXITED'));
   pending.clear();
   resolveExit(exitStatus);
 });
 function rpc(method,params={}){
   if(exitStatus)return Promise.reject(Error('STANDALONE_EXITED'));
   const id=++next;
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>{pending.delete(id);reject(Error('STANDALONE_RPC_TIMEOUT'));},4000);
     const done={resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}};
     pending.set(id,done);
     child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n',err=>{
       if(err&&pending.has(id)){pending.delete(id);done.reject(Error('STANDALONE_STDIN_CLOSED'));}
     });
   });
 }
 try{
   let init;
   try{
     init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'local-tunnel-validation',version:'1'}});
   }catch(error){
     // This Mac already has the authoritative agent running. A second stdio
     // instance must refuse to seize its device resources, even with a
     // different fixture state directory. This is a safety pass, not a skip.
     if(exitStatus?.code!==0&&stderr.includes('DEVICE_AUTHORITY_BUSY')){
       assert.equal(exitStatus.code,1);
       return;
     }
     throw error;
   }
   assert.ok(init.result?.serverInfo);
   child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
   const listed=await rpc('tools/list'),actual=listed.result?.tools?.map(tool=>tool.name);
   assert.ok(Array.isArray(actual));assert.equal(new Set(actual).size,actual.length,'a stdio tool name must occur exactly once');
   // The roadmap registry is the union of native and cloud-connection sources;
   // it is not the local MCP surface. The source-qualified native catalog omits
   // local routing wrappers and the Windows-only signed administrator tools.
   const native=JSON.parse(await fs.readFile(new URL('../../cloud/connection/tool-catalog.json',import.meta.url),'utf8')).map(tool=>tool.name);
   const localRouting=['devices.list','devices.select','devices.capabilities','devices.call'];
   const windowsAdmin=process.platform==='win32'?['system.admin.exec','system.admin.status','system.admin.cancel']:[];
   const expected=[...native,...localRouting,...windowsAdmin];assert.equal(new Set(expected).size,expected.length,'native and local wrapper catalogs must not shadow each other');
   assert.deepEqual([...actual].sort(),expected.sort(),'the complete native stdio surface must match by name, not only count');
   const cloudOnly=['devices.add','devices.receipt','remote.desktop.observe','remote.desktop.act','mesh.recovery.inspect','mesh.recovery.call','browser.workspace','browser.viewer.renew','browser.workspace.executors','browser.workspace.profiles','browser.workspace.recover'];
   for(const name of cloudOnly)assert.equal(actual.includes(name),false,name+' belongs to the authenticated cloud connection, not local stdio');
   t.diagnostic(JSON.stringify({localStdioCatalog:{platform:process.platform,native:native.length,localRouting:localRouting.length,windowsAdmin:windowsAdmin.length,total:actual.length,duplicates:0,cloudOnlyAbsent:cloudOnly.length}}));
   const health=await rpc('tools/call',{name:'system.health',arguments:{}});assert.ok(!health.result?.isError);
   await fs.writeFile(path.join(state,'PRIVATE_HUMAN'),'private');
   for(const name of ['policy.status','agent.capabilities']){
     const denied=await rpc('tools/call',{name,arguments:{}});
     assert.equal(denied.result?.isError,true);assert.match(JSON.stringify(denied),/PRIVATE_HUMAN_ACTIVE/);
   }
   const privateHealth=await rpc('tools/call',{name:'system.health',arguments:{}});assert.ok(!privateHealth.result?.isError);
   await fs.unlink(path.join(state,'PRIVATE_HUMAN'));
   const restored=await rpc('tools/call',{name:'system.health',arguments:{}});assert.ok(!restored.result?.isError);
 }finally{
   if(!exitStatus){
     child.kill('SIGTERM');
     await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,1500))]);
   }
   if(!exitStatus){
     child.kill('SIGKILL');
     await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,1500))]);
   }
   await fs.rm(temp,{recursive:true,force:true});
 }
});

test('native HTTP runner keeps local authentication on MCP-only header references',{skip:process.platform!=='darwin'},async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'tunnel HTTP fixture '));
 try{
  const scripts=path.join(temp,'scripts');await fs.mkdir(scripts);
  const state=path.join(temp,'.komlan-agent');await fs.mkdir(state);
  await fs.writeFile(path.join(state,'openai-tunnel-id'),'tunnel_'+'b'.repeat(32));
  const security=path.join(temp,'fake-security');
  await fs.writeFile(security,'#!/usr/bin/python3\nimport sys\nprint("fixture-runtime-key" if "personal-commands-openai-tunnel" in sys.argv else "fixture-local-token")\n',{mode:0o700});
  let runner=await fs.readFile(path.join(root,'scripts/run-openai-tunnel.sh'),'utf8');
  runner=runner.replaceAll('/usr/bin/security',"'"+security.replaceAll("'","'\\''")+"'");
  await fs.writeFile(path.join(scripts,'run-openai-tunnel.sh'),runner);
  await fs.copyFile(path.join(root,'scripts/tunnel-single-instance.py'),path.join(scripts,'tunnel-single-instance.py'));
  const client=path.join(temp,'tunnel-client');
  await fs.writeFile(client,'#!/usr/bin/python3\nimport os,json,sys\nprint(json.dumps({"argv":sys.argv[1:],"env":dict(os.environ)}))\n',{mode:0o700});
  const r=spawnSync('/bin/zsh',[path.join(scripts,'run-openai-tunnel.sh'),'doctor'],{env:{HOME:temp,USER:'fixture',PATH:temp+':/usr/bin:/bin',MCP_COMMAND:'malicious-command',MCP_SERVER_URL:'https://wrong.example/mcp',CONTROL_PLANE_EXTRA_HEADERS:'Authorization: malicious',CONTROL_PLANE_BASE_URL:'https://wrong.example',OPENAI_ADMIN_KEY:'fixture-admin-key',LOG_HTTP_RAW_UNSAFE:'true',ALLOW_REMOTE_UI:'true',TUNNEL_CLIENT_CONFIG:'/wrong/config',LOCAL_MCP_TOKEN:'wrong'},encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const {env,argv}=JSON.parse(r.stdout);
  assert.deepEqual(argv,['doctor','--explain','--json']);
  assert.equal(env.MCP_SERVER_URL,'http://127.0.0.1:8790/mcp');
  assert.equal(env.CONTROL_PLANE_BASE_URL,'https://api.openai.com');
  assert.equal(env.CONTROL_PLANE_API_KEY,'fixture-runtime-key');
  assert.equal(env.PERSONAL_COMMANDS_MCP_AUTH,'Bearer fixture-local-token');
  assert.equal(env.MCP_EXTRA_HEADERS,'Authorization: env:PERSONAL_COMMANDS_MCP_AUTH');
  assert.equal(env.MCP_DISCOVERY_EXTRA_HEADERS,env.MCP_EXTRA_HEADERS);
  for(const name of ['MCP_COMMAND','CONTROL_PLANE_EXTRA_HEADERS','OPENAI_ADMIN_KEY','OPENAI_API_KEY','LOCAL_MCP_TOKEN','TUNNEL_CLIENT_CONFIG'])assert.equal(env[name],undefined,name);
  assert.equal(env.LOG_HTTP_RAW_UNSAFE,'false');assert.equal(env.ALLOW_REMOTE_UI,'false');
  assert.equal(env.TUNNEL_CLIENT_CODEX_APP_SERVER_CMD,'/usr/bin/false');
 }finally{await fs.rm(temp,{recursive:true,force:true});}
});
