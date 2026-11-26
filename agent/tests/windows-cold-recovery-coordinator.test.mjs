import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';

const here=path.dirname(fileURLToPath(import.meta.url));
const source=path.join(here,'../scripts/coordinate-windows-cold-recovery.ps1');
const fixture=path.join(here,'fixtures/windows-cold-recovery-coordinator.ps1');

test('Windows cold coordinator syntax, task bindings and rollback boundaries',{
 skip:process.platform!=='win32',timeout:30000
},async()=>{
 const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const outcome=await new Promise((resolve,reject)=>{
  const child=spawn(powershell,['-NoProfile','-NonInteractive','-File',fixture,'-Source',source],{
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
  foreignUserProcessHost:true,meshProof:true
 });
});
