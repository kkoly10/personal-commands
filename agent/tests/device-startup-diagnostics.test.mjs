import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {connectionDiagnostics} from '../src/devices/connection-diagnostics.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-startup-diagnostic-owned-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
 const scripts=path.join(root,'scripts'),devices=path.join(root,'src/devices'),state=path.join(root,'state');
 await fs.mkdir(scripts,{recursive:true});await fs.mkdir(devices,{recursive:true});await fs.mkdir(state);
 await fs.copyFile(new URL('../scripts/start-device.mjs',import.meta.url),path.join(scripts,'start-device.mjs'));
 return {root,scripts,devices,state};
}
function launch(f){return spawnSync(process.execPath,[path.join(f.scripts,'start-device.mjs')],{encoding:'utf8',timeout:10000,env:{...process.env,PC_DEVICE_STATE:f.state,NODE_OPTIONS:''}});}

test('bootstrap dependency failure creates a code-only first-party startup record',async t=>{
 const f=await fixture(t);
 // The entrypoint is real. Only its dependency tree is deliberately incomplete.
 await fs.writeFile(path.join(f.devices,'worker.mjs'),"import './owned-missing-dependency.mjs';export const terminalWorkerExitCode=()=>0;");
 const r=launch(f);assert.equal(r.status,1);
 const record=JSON.parse(await fs.readFile(path.join(f.state,'startup-error.json'),'utf8'));
 assert.equal(record.code,'ERR_MODULE_NOT_FOUND');assert.equal(record.phase,'startup_or_worker');assert(record.processId>0);
 assert(!JSON.stringify(record).includes(f.root));assert(!('message'in record));
});

test('bootstrap preserves terminal exit mapping and omits unsafe failure text',async t=>{
 const f=await fixture(t);
 await fs.writeFile(path.join(f.devices,'worker.mjs'),"export const terminalWorkerExitCode=c=>c==='DEVICE_SESSION_SUPERSEDED'?78:c==='DEVICE_AUTHENTICATION_REQUIRED'?77:0;");
 for(const [code,exit]of [['DEVICE_AUTHENTICATION_REQUIRED',77],['DEVICE_SESSION_SUPERSEDED',78],['EACCES',1],['PRIVATE secret',1]]){
  await fs.writeFile(path.join(f.scripts,'device-worker.mjs'),`throw Object.assign(Error('PRIVATE message'),{code:${JSON.stringify(code)}});`);
  const r=launch(f);assert.equal(r.status,exit);
  const record=JSON.parse(await fs.readFile(path.join(f.state,'startup-error.json'),'utf8'));
  assert.equal(record.code,code==='PRIVATE secret'?'DEVICE_STARTUP_FAILED':code);assert(!JSON.stringify(record).includes('PRIVATE'));
 }
});

test('safe health diagnostics retain known startup categories but exclude unknown text and credentials',async t=>{
 const f=await fixture(t),at='2026-10-25T02:41:04.248Z';
 const known=['DEVICE_AUTHORITY_BUSY','DEVICE_AUTHORITY_UNAVAILABLE','CLIENT_REVOKED','ERR_MODULE_NOT_FOUND','ERR_DLOPEN_FAILED','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT','DEVICE_TLS_REQUIRED','DEVICE_CONCURRENCY_INVALID'];
 for(const code of [...new Set(known)]){
  await fs.writeFile(path.join(f.state,'startup-error.json'),JSON.stringify({at,processId:12,phase:'startup_or_worker',code,message:'PRIVATE_CREDENTIAL'}));
  const d=await connectionDiagnostics({deviceConnectionStateDir:f.state});
  assert.equal(d.lastWorkerFailure.code,code);assert(!JSON.stringify(d).includes('PRIVATE'));
 }
 for(const code of ['PRIVATE_CREDENTIAL','DEVICE_FAKE_SECRET_123',{},null,33]){
  await fs.writeFile(path.join(f.state,'startup-error.json'),JSON.stringify({at,code,token:'PRIVATE_CREDENTIAL'}));
  const d=await connectionDiagnostics({deviceConnectionStateDir:f.state});assert.equal(d.lastWorkerFailure.code,'UNCLASSIFIED_FAILURE');assert(!JSON.stringify(d).includes('PRIVATE'));
 }
});

test('health preserves fixed Windows bootstrap helper and configuration failures',async t=>{
 const f=await fixture(t),at='2026-10-26T05:00:23.947Z';
 for(const code of ['WINDOWS_HELPER_FAILED','WINDOWS_HELPER_TIMEOUT','WINDOWS_DESKTOP_UNAVAILABLE','CONFIG_INVALID','CONFIG_REQUIRED','SELF_SIGNED_CERT_IN_CHAIN','DEPTH_ZERO_SELF_SIGNED_CERT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID']){
  await fs.writeFile(path.join(f.state,'startup-error.json'),JSON.stringify({at,processId:324,phase:'startup_or_worker',code,message:'PRIVATE_HELPER_STDERR',input:'PRIVATE_CONNECTION_TOKEN'}));
  const d=await connectionDiagnostics({deviceConnectionStateDir:f.state});
  assert.equal(d.lastWorkerFailure.code,code,'known bootstrap failure was hidden from the owner');
  assert.equal(d.lastWorkerFailure.processId,324);
  assert(!JSON.stringify(d).includes('PRIVATE'));
 }
});
