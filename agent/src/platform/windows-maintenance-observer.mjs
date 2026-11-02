import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {AgentError} from '../errors.mjs';
import {shellInvocation} from './contracts.mjs';
import {windowsPowerShellChildEnv} from './windows-powershell-environment.mjs';

const helper=fileURLToPath(new URL('./windows-maintenance-observer.ps1',import.meta.url));
const hash=/^[a-f0-9]{64}$/;
const states=new Set(['absent','submitted','running','completed','failed','cancelled','unknown','reconciliation_required']);
const fail=()=>new AgentError('Protected maintenance lifetime could not be verified.','MAINTENANCE_LIFETIME_UNAVAILABLE');
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function invokeObserver({stateDir,requests}){
 return new Promise((resolve,reject)=>{
  const executable=shellInvocation('', 'win32').executable;
  const child=execFile(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper,'-StateDirectory',stateDir],
   {windowsHide:true,timeout:20000,maxBuffer:4*1024*1024,encoding:'utf8',env:windowsPowerShellChildEnv(executable)},(error,stdout)=>{
    if(error)return reject(fail());
    try{resolve(JSON.parse(stdout.replace(/^\uFEFF/,'')));}catch{reject(fail());}
   });
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({version:1,requests}));
 });
}

// Pure observation: no status handler, wake, launch, lease, cancellation,
// replay, output capture, or completion/history write is permitted here.
export async function observeProtectedMaintenance(input,{invoke=invokeObserver}={}){
 if(!exact(input,['stateDir','platform','requests'])&&!exact(input,['stateDir','requests']))throw fail();
 const {stateDir,platform=process.platform,requests}=input;
 if(platform!=='win32'||typeof stateDir!=='string'||!path.isAbsolute(stateDir)||!Array.isArray(requests)||requests.length>10000)throw fail();
 const expected=new Map();
 for(const row of requests){if(!exact(row,['id','requestSha256'])||!hash.test(row.id)||!hash.test(row.requestSha256)||expected.has(row.id))throw fail();expected.set(row.id,row.requestSha256);}
 if(!expected.size)return new Map();
 let result;try{result=await invoke({stateDir,requests});}catch{throw fail();}
 if(!exact(result,['version','storageVerified','jobs'])||result.version!==1||result.storageVerified!==true||!Array.isArray(result.jobs)||result.jobs.length!==expected.size)throw fail();
 const observed=new Map();
 for(const row of result.jobs){
  const coldProof=exact(row,['id','requestSha256','state','completed','executionEnded','lifetimeBasis'])&&row.executionEnded===true&&row.completed===false&&row.lifetimeBasis==='verified_cold_boundary'&&['failed','cancelled','unknown','absent'].includes(row.state);
  if(!(exact(row,['id','requestSha256','state','completed','executionEnded'])||coldProof)||!expected.has(row.id)||observed.has(row.id)||row.requestSha256!==expected.get(row.id)||!states.has(row.state)||typeof row.completed!=='boolean'||row.completed!==(row.state==='completed')||typeof row.executionEnded!=='boolean'||row.completed&&!row.executionEnded||row.executionEnded&&!['completed','failed'].includes(row.state)&&!coldProof)throw fail();
  observed.set(row.id,Object.freeze({...row}));
 }
 return observed;
}
