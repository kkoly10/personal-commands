import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
test('real PowerShell stages locked dependencies without changing the old release and stops failed installs before activation',{skip:process.platform!=='win32'},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-overlay-deps-'));t.after(()=>fs.rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:100}));
 const old=path.join(dir,'old'),nodeDir=path.join(dir,'node'),npm=path.join(nodeDir,'node_modules/npm/bin/npm-cli.js'),helper=fileURLToPath(new URL('../scripts/stage-windows-runtime-dependencies.ps1',import.meta.url));
 await fs.mkdir(path.join(old,'node_modules'),{recursive:true});await fs.writeFile(path.join(old,'package-lock.json'),'old-lock');await fs.writeFile(path.join(old,'node_modules/unchanged'),'old-native-dependency');
 await fs.mkdir(path.dirname(npm),{recursive:true});await fs.copyFile(process.execPath,path.join(nodeDir,'node.exe'));
 await fs.writeFile(npm,"import('node:fs').then(fs=>{if(process.env.PC_FIXTURE_NPM_FAIL)process.exit(7);const a=process.argv.slice(2);if(a.slice(0,4).join(',')!=='ci,--ignore-scripts,--no-audit,--no-fund'||a[4]!=='--prefix')process.exit(8);fs.mkdirSync(a[5]+'/node_modules');fs.writeFileSync(a[5]+'/node_modules/staged','locked-only');})");
 const script=path.join(dir,'stage.ps1');await fs.writeFile(script,"param([string]$Helper,[string]$Previous,[string]$Candidate,[string]$Node,[switch]$Install)\n$ErrorActionPreference='Stop'\n. $Helper\nSet-PcRuntimeDependencies -PreviousRoot $Previous -CandidateRoot $Candidate -NodePath $Node -InstallDependencies:$Install\n");
 for(const [name,lock,install,fail,expected] of [['reuse','old-lock',false,false,0],['refuse','new-lock',false,false,1],['stage','new-lock',true,false,0],['failure','new-lock',true,true,1]]){
  const candidate=path.join(dir,name);await fs.mkdir(candidate);await fs.writeFile(path.join(candidate,'package-lock.json'),lock);
  const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-File',script,'-Helper',helper,'-Previous',old,'-Candidate',candidate,'-Node',path.join(nodeDir,'node.exe'),...(install?['-Install']:[])],{encoding:'utf8',env:{...process.env,...(fail?{PC_FIXTURE_NPM_FAIL:'true'}:{})}});
  assert.equal(r.status,expected,r.stderr);assert.equal(await fs.readFile(path.join(old,'node_modules/unchanged'),'utf8'),'old-native-dependency');assert.equal(await fs.readFile(path.join(old,'package-lock.json'),'utf8'),'old-lock');
  if(name==='stage')assert.equal(await fs.readFile(path.join(candidate,'node_modules/staged'),'utf8'),'locked-only');
  if(name==='reuse')assert.equal(await fs.readFile(path.join(candidate,'node_modules/unchanged'),'utf8'),'old-native-dependency');
  if(expected===1)assert.equal(await fs.stat(path.join(candidate,'node_modules')).catch(()=>null),null);
 }
});
