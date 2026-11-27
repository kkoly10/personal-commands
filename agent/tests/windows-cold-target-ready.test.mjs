import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';

const here=path.dirname(fileURLToPath(import.meta.url));
test('Windows cold readiness accepts native lifecycle dictionaries and preserves identity/marker rejection',{
 skip:process.platform!=='win32',timeout:20000
},async()=>{
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const outcome=await new Promise((resolve,reject)=>{
  const child=spawn(powershell,['-NoProfile','-NonInteractive','-File',path.join(here,'fixtures/windows-cold-target-ready.ps1'),
   '-Source',path.join(here,'../scripts/coordinate-windows-cold-recovery.ps1'),
   '-LifecycleSource',path.join(here,'../native/windows/device-lifecycle.ps1')],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',oversized=false;
  const receive=(kind,chunk)=>{
   if(kind==='stdout')stdout+=chunk;else stderr+=chunk;
   if(Buffer.byteLength(stdout)+Buffer.byteLength(stderr)>32768){oversized=true;child.kill();}
  };
  child.stdout.on('data',chunk=>receive('stdout',chunk));
  child.stderr.on('data',chunk=>receive('stderr',chunk));
  child.once('error',reject);
  child.once('close',code=>resolve({code,stdout,stderr,oversized}));
 });
 assert.equal(outcome.oversized,false,'fixture output exceeded its bounded schema');
 assert.equal(outcome.stderr,'','fixture must not emit unbounded native error text');
 const result=JSON.parse(outcome.stdout.trim());
 assert.equal(outcome.code,0,JSON.stringify(result.checks.filter(check=>!check.passed)));
 assert.equal(result.schemaVersion,1);
 assert.equal(result.nativePowerShellMajor,5);
 assert.equal(result.productionViewType,'System.Collections.Hashtable');
 assert.equal(result.failed,0);
 assert.equal(result.passed,result.checks.length);
 assert.equal(result.checks.length,77);
 assert.equal(new Set(result.checks.map(check=>check.name)).size,result.checks.length);
 for(const name of ['actual_lifecycle_returns_connected_hashtable','actual_lifecycle_view_is_ready',
  'reject_present_marker_hashtable','reject_present_marker_object','reject_present_marker_ordered','reject_null_view',
  'member_name_key_hashtable_PSObject','member_name_key_ordered_Count']){
  assert.equal(result.checks.find(check=>check.name===name)?.passed,true,name);
 }
});
