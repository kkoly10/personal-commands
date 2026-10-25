import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';

test('native Windows maintenance heartbeat atomically replaces an existing status repeatedly', {skip:process.platform!=='win32'}, async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-heartbeat-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const executable=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const fixture=fileURLToPath(new URL('./fixtures/windows-maintenance-heartbeat.ps1',import.meta.url));
  const library=fileURLToPath(new URL('../src/platform/windows-maintenance-readiness.ps1',import.meta.url));
  const result=await new Promise((resolve,reject)=>{
    const child=execFile(executable,['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fixture,'-Library',library,'-OutputRoot',root],{windowsHide:true,timeout:20000,encoding:'utf8'},(error,stdout,stderr)=>error?reject(Object.assign(error,{stdout,stderr})):resolve(JSON.parse(stdout.trim())));
    child.stdin.on('error',()=>{});child.stdin.end();
  });
  assert.deepEqual(result,{updates:20,finalSequence:20,temporaryFiles:0,productionReplacementExecuted:true,administratorInstallationTested:false});
});
