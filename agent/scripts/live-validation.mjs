// Run from an independent local Terminal/orchestrator, not inside terminal.exec.
// A managed shell holds the opaque-host lease; nested MCP side effects wait on it.
import {validationExitCode} from './validation-result.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import {call,rpc} from './mcp-client.mjs';
const root=path.join(os.homedir(),'Documents','KomlanAgentValidation',Date.now().toString());
const rows=[];
async function step(name,fn){try{await fn();rows.push({name,status:'pass'});console.log('PASS',name);}catch(e){rows.push({name,status:'fail',code:e.code??'ERROR',message:e.message});console.log('FAIL',name,e.code??'',e.message);}}
async function rejects(name,args,code){try{await call(name,args);throw Error('Expected refusal');}catch(e){if(!(Array.isArray(code)?code:[code]).includes(e.code))throw e;}}
// Initialize the MCP session before tool calls. Do not create any QA files
// if the real owner's emergency stop is active or unavailable.
const initialization=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'komlan-installed-live-validation',version:'1'}});
const initialHealth=await call('system.health',{});
if(initialHealth.killSwitchActive){
  console.error('LIVE_QA_ABORTED_OWNER_EMERGENCY_STOP_ACTIVE');
  process.exit(2);
}
await fs.mkdir(root,{recursive:true,mode:0o700});
await step('MCP initialize/list',async()=>{if(!initialization.serverInfo)throw Error('Missing server');if((await rpc('tools/list')).tools.length<99)throw Error('Missing tools');});
await step('unauthenticated HTTP denied',async()=>{try{await rpc('tools/list',{},false);throw Error('Expected 401');}catch(e){if(e.status!==401)throw e;}});
await step('new home project filesystem workflow',async()=>{
 const a=path.join(root,'a.txt'),b=path.join(root,'b.txt'),c=path.join(root,'c.txt');await call('filesystem.write',{path:a,content:'live-validation-ok',operationId:crypto.randomUUID()});
 if(!(await call('filesystem.read',{path:a})).text?.includes('live-validation-ok'))throw Error('Read mismatch');
 if((await call('filesystem.search',{path:root,pattern:'live-validation-ok'})).resultCount!==1)throw Error('Search mismatch');
 await call('filesystem.copy',{source:a,destination:b});await call('filesystem.move',{source:b,destination:c});await call('filesystem.trash',{path:c});if(await fs.stat(c).catch(()=>null))throw Error('Trash did not remove source');
});
await step('protected state + symlink + root traversal denied',async()=>{
 await rejects('filesystem.list',{path:path.join(os.homedir(),'.komlan-agent')},'PATH_PROTECTED');await rejects('filesystem.read',{path:'/etc/hosts'},'PATH_OUTSIDE_ROOT');
 const link=path.join(root,'escape');await fs.symlink('/etc',link);await rejects('filesystem.read',{path:path.join(link,'hosts')},'SYMLINK_ESCAPE');
 await rejects('filesystem.copy',{source:os.homedir(),destination:path.join(root,'home-copy')},'PATH_PROTECTED');
});
await step('process one-shot/output/input/cancel',async()=>{
 const x=await call('process.exec',{executable:'node',args:['-e','console.log("one-shot-ok")'],cwd:root});if(!x.rendered.includes('one-shot-ok'))throw Error('No process output');
 const p=await call('process.start',{executable:'node',args:['-e','process.stdin.on("data",d=>console.log("echo:"+d.toString().trim()));setInterval(()=>console.log("tick"),100)'],cwd:root,interactive:true});
 await call('process.input',{sessionId:p.sessionId,text:'stdin-ok'});await new Promise(r=>setTimeout(r,300));const r=await call('process.read',{sessionId:p.sessionId});if(!r.rendered.includes('stdin-ok')||!r.rendered.includes('tick'))throw Error('Missing session output');await call('process.terminate',{sessionId:p.sessionId});
});
await step('Git disposable workflow',async()=>{
 const dir=path.join(root,'git');await fs.mkdir(dir);for(const args of [['init'],['config','user.name','Komlan Agent Validation'],['config','user.email','validation@example.invalid']])await call('process.exec',{executable:'git',args,cwd:dir});
 await call('filesystem.write',{path:path.join(dir,'test.txt'),content:'one'});await call('git.add',{cwd:dir,paths:['test.txt']});await call('git.commit',{cwd:dir,message:'Disposable local validation'});await call('git.status',{cwd:dir});await call('filesystem.append',{path:path.join(dir,'test.txt'),content:'two'});if(!(await call('git.diff',{cwd:dir})).output.includes('two'))throw Error('Diff missing');
 await call('git.switch_branch',{cwd:dir,branch:'validation',create:true});await rejects('git.push',{cwd:dir},['REMOTE_WRITE_DISABLED','AUTHORIZATION_REQUIRED']);
});
await step('ZIP archive roundtrip',async()=>{const source=path.join(root,'a.txt'),destination=path.join(root,'normal.zip'),out=path.join(root,'unpacked');await call('archive.compress_zip',{source,destination});await call('archive.extract_zip',{source:destination,destination:out});if(!await fs.stat(path.join(out,'a.txt')))throw Error('Missing extracted file');});
await step('HTTPS download/SHA/quarantine/progress/list',async()=>{
 const destination=path.join(root,'download.txt');const job=await call('download.start',{url:'https://raw.githubusercontent.com/github/gitignore/main/Node.gitignore',destination});let s;
 for(let i=0;i<100;i++){s=await call('download.status',{id:job.id});if(s.status!=='running')break;await new Promise(r=>setTimeout(r,100));}
 if(s.status!=='completed')throw Error('Download status '+s.status);if(!s.quarantineApplied)throw Error('No quarantine');const hash=crypto.createHash('sha256').update(await fs.readFile(destination)).digest('hex');if(!(await call('download.verify',{path:destination,expectedSha256:hash})).matches)throw Error('SHA mismatch');await call('download.list',{limit:5});
});
// Automated live QA must NEVER write to the installed owner's emergency-stop
// marker. A test process can be SIGKILLed by the safety watcher before any
// JavaScript finally block, leaving a permanent false stop. Separate isolated
// policy tests cover emergency-stop enforcement without touching owner state.
await step('read-only owner emergency-stop status',async()=>{
 const health=await call('system.health',{});
 if(health.killSwitchActive)throw Error('Owner emergency stop active; never toggle it from live QA');
});
await step('Finder reveal',async()=>{await call('finder.reveal',{path:root});});
await step('storage/battery/audio/volume inventory',async()=>{for(const n of ['system.storage','system.battery','system.volume','system.volumes'])await call(n,{});});
await step('app inventory/update discovery',async()=>{if((await call('app.inventory',{limit:100})).count<1)throw Error('Empty inventory');await call('app.update_check',{});});
await step('background screenshot',async()=>{const s=await call('screen.capture',{path:path.join(root,'screen.png')});if(!s.bytes)throw Error('Empty screenshot');});
await fs.mkdir('validation-artifacts',{recursive:true,mode:0o700});await fs.writeFile('validation-artifacts/live-basic.json',JSON.stringify({root,rows},null,2),{mode:0o600});console.log('REPORT',JSON.stringify({root,passed:rows.filter(x=>x.status==='pass').length,failed:rows.filter(x=>x.status==='fail')}));

process.exitCode=validationExitCode(rows);
