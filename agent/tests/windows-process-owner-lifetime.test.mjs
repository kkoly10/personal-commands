import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFile} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {tempConfig} from './helpers.mjs';
import {windowsProcessHostPath} from '../src/platform/windows-process-preflight.mjs';
import {readWindowsPrivileges} from '../src/platform/windows-maintenance.mjs';
const native={skip:process.platform!=='win32'};
function capture(executable,args){return new Promise((resolve,reject)=>{const p=execFile(executable,args,{windowsHide:true,timeout:8000,encoding:'utf8'},(error,stdout)=>error?reject(error):resolve(stdout));p.stdin.on('error',()=>{});p.stdin.end();});}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
const idle=()=>spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});
async function until(predicate,label){for(let i=0;i<100;i++){if(await predicate())return;await delay(50);}assert.fail(label);}
test('the compiled process host advertises parent lifetime enforcement',native,async()=>{const result=JSON.parse(await capture(windowsProcessHostPath,['--capabilities']));assert.equal(result.version,2);assert.equal(result.ownerLifetimeBinding,true);assert.equal(result.atomicJobAssignment,true);});
test('a dead parent retires only its actual process job including descendants',native,async t=>{
 const config=await tempConfig(),owner=idle(),unrelated=idle();let host,childPid,descendantPid;
 t.after(async()=>{owner.kill();host?.kill();unrelated.kill();await delay(150);await fs.rm(config.__root,{recursive:true,force:true});});
 const identity=await readWindowsPrivileges({runtimePid:owner.pid});
 const code="const {spawn}=require('node:child_process');const p=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true});console.log(JSON.stringify({child:process.pid,descendant:p.pid}));setInterval(()=>{},1000);";
 const requestFile=path.join(config.__root,'request.json');await fs.writeFile(requestFile,JSON.stringify({executable:process.execPath,args:['-e',code],memoryLimitMb:512,visible:false,ownerPid:owner.pid,ownerStartTimeUtcTicks:identity.subjectStartTicks}));
 host=spawn(windowsProcessHostPath,['--request-file',requestFile],{cwd:config.__root,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';host.stdout.on('data',v=>{stdout+=v;});host.stderr.on('data',v=>{stderr+=v;});
 const done=new Promise(resolve=>host.once('exit',(code,signal)=>resolve({code,signal})));await until(()=>stdout.includes('\n'),'Owned child did not become ready: '+stderr);
 ({child:childPid,descendant:descendantPid}=JSON.parse(stdout.trim().split(/\r?\n/)[0]));assert(alive(childPid));assert(alive(descendantPid));assert(alive(unrelated.pid));
 owner.kill();await until(()=>host.exitCode!==null,'Parent lifetime did not retire the host');const result=await done;assert.equal(result.code,125);assert.match(stderr,/PROCESS_OWNER_GONE/);
 await until(()=>!alive(childPid)&&!alive(descendantPid),'Owned descendants survived parent exit');assert(alive(unrelated.pid),'Unrelated process was affected');
});
test('a substituted parent start identity fails before the command starts',native,async t=>{
 const config=await tempConfig(),owner=idle();t.after(async()=>{owner.kill();await fs.rm(config.__root,{recursive:true,force:true});});
 const identity=await readWindowsPrivileges({runtimePid:owner.pid});const requestFile=path.join(config.__root,'request.json'),marker=path.join(config.__root,'must-not-exist');
 await fs.writeFile(requestFile,JSON.stringify({executable:process.execPath,args:['-e',"require('node:fs').writeFileSync(process.argv[1],'bad')",marker],visible:false,ownerPid:owner.pid,ownerStartTimeUtcTicks:(BigInt(identity.subjectStartTicks)+1n).toString()}));
 await assert.rejects(capture(windowsProcessHostPath,['--request-file',requestFile]),{code:125});assert.equal(await fs.stat(marker).catch(()=>null),null);
});
