import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {sanitizeWindowsRecoveryError} from '../scripts/recover-windows-custody.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const source=path.join(here,'../scripts/coordinate-windows-cold-recovery.ps1');
const fixture=path.join(here,'fixtures/windows-cold-recovery-coordinator.ps1');

test('Windows recovery errors expose only the bounded cold-observer vocabulary',()=>{
 const code='WINDOWS_COLD_OBSERVATION_UNAVAILABLE';
 const details={stage:'socket_query',exceptionType:'System.ArgumentException',errorId:'ROOT',line:123};
 assert.deepEqual(sanitizeWindowsRecoveryError({code,details,message:'PRIVATE',stack:'PRIVATE'}),{code,details});
 for(const stage of ['helper_launch','helper_timeout'])assert.deepEqual(sanitizeWindowsRecoveryError({code,details:{stage}}),{code,details:{stage}});
 for(const invalid of [
  {...details,stage:'PRIVATE'}, {...details,exceptionType:'PRIVATE'}, {...details,errorId:'PRIVATE'},
  {...details,line:-1}, {...details,line:20000}, {...details,line:1.5}, {...details,line:'123'},
  {...details,message:'PRIVATE'}, {stage:'helper_timeout',message:'PRIVATE'}, ['PRIVATE'],null
 ])assert.deepEqual(sanitizeWindowsRecoveryError({code,details:invalid}),{code});
 assert.deepEqual(sanitizeWindowsRecoveryError({code:'WINDOWS_REPAIR_HISTORY_INVALID',details}),{code:'WINDOWS_REPAIR_HISTORY_INVALID'});
 assert.deepEqual(sanitizeWindowsRecoveryError({code:'PRIVATE\nVALUE',details}),{code:'WINDOWS_CUSTODY_RECOVERY_FAILED'});
 assert.deepEqual(sanitizeWindowsRecoveryError({code:[code],details}),{code:'WINDOWS_CUSTODY_RECOVERY_FAILED'});
 assert.deepEqual(sanitizeWindowsRecoveryError({code:{toString(){return code;},secret:'PRIVATE'},details}),{code:'WINDOWS_CUSTODY_RECOVERY_FAILED'});
 assert.deepEqual(sanitizeWindowsRecoveryError(null),{code:'WINDOWS_CUSTODY_RECOVERY_FAILED'});
});

test('Windows cold coordinator syntax, task bindings and rollback boundaries',{
 skip:process.platform!=='win32',timeout:45000
},async()=>{
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const outcome=await new Promise((resolve,reject)=>{
  const child=spawn(powershell,['-NoProfile','-NonInteractive','-File',fixture,'-Source',source,'-NodePath',process.execPath],{
   windowsHide:true,stdio:['ignore','pipe','pipe']
  });
  let stdout='',stderr='';
  child.stdout.on('data',chunk=>stdout+=chunk);
  child.stderr.on('data',chunk=>stderr+=chunk);
  child.once('error',reject);
  child.once('exit',code=>resolve({code,stdout,stderr}));
 });
 assert.equal(outcome.code,0,outcome.stderr.slice(0,2500));
 assert.deepEqual(JSON.parse(outcome.stdout.trim()),{
  syntax:true,prepareTaskConstruction:true,prepareActionPreserved:true,taskNamespace:true,primaryBinding:true,meshBinding:true,exactCommit:true,
  mixedRollback:true,postcommitNoRollback:true,stopPreserved:true,sddlPreserved:true,
  coordinatorAcl:true,
  absentStatus:true,orphanWatchdog:true,prelockFailure:true,
  foreignUserProcessHost:true,meshProof:true,statusSelfDisable:true,statusTamperRejected:true,
  nativeStderrExit:true,nativeBoundedDrain:true,nativeArgumentRoundTrip:true,nativeMalformedRejected:true,
  failureDiagnosticBounded:true,nativeUncertainHeld:true,nativeHelperDetails:true,nativeProofUuidGuard:true,nativeProofContextGuard:true
 });
});
