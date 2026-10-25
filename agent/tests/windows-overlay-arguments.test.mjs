import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
test('overlay stages every supervisor and installer script dependency before activation',async()=>{
 const source=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8'),line=source.split('\n').find(s=>s.startsWith("foreach($pcPart in @('launch-device.ps1'"));assert(line);
 for(const name of ['launch-device.ps1','device-lifecycle.ps1','process-job.ps1','installer-handoff.ps1','system.ps1'])assert(line.includes("'"+name+"'"),'overlay omitted '+name);
});
test('actual overlay copy stages new helpers and preserves unrelated old native bytes',{skip:process.platform!=='win32'},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-overlay-native-scripts-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const source=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8'),line=source.split('\n').find(s=>s.startsWith("foreach($pcPart in @('launch-device.ps1'"));assert(line);
 const from=path.join(root,'source'),to=path.join(root,'candidate');for(const base of [from,to])await fs.mkdir(path.join(base,'native/windows'),{recursive:true});
 const names=['launch-device.ps1','device-lifecycle.ps1','process-job.ps1','installer-handoff.ps1','system.ps1'];for(const name of names)await fs.writeFile(path.join(from,'native/windows',name),'new source '+name);await fs.writeFile(path.join(to,'native/windows/owner-native.exe'),'unrelated preserved bytes');
 const fixture=path.join(root,'copy.ps1');await fs.writeFile(fixture,'param([string]$pcSourceRoot,[string]$pcCandidate)\n$ErrorActionPreference="Stop"\n'+line+'\n');const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-File',fixture,'-pcSourceRoot',from,'-pcCandidate',to],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 for(const name of names)assert.equal(await fs.readFile(path.join(to,'native/windows',name),'utf8'),'new source '+name);assert.equal(await fs.readFile(path.join(to,'native/windows/owner-native.exe'),'utf8'),'unrelated preserved bytes');
});
test('actual native preflight CLI rejects split, duplicate and conflicting flags without launching helpers',()=>{
 const script=fileURLToPath(new URL('../scripts/preflight-windows-native.mjs',import.meta.url));
 for(const flags of [['-','-','r','e','c'],['--unknown'],['--legacy','--legacy'],['--legacy','--record-manifest']]){const r=spawnSync(process.execPath,[script,...flags],{encoding:'utf8'});assert.equal(r.status,1);assert.equal(JSON.parse(r.stderr).code,'WINDOWS_NATIVE_ARGUMENTS_INVALID');}
});
test('real PowerShell forwards the overlay singleton flags as whole arguments and requalifies preserved extended helpers',{skip:process.platform!=='win32'},async t=>{
 const d=await fs.mkdtemp(path.join(os.tmpdir(),'pc-overlay-arguments-'));t.after(()=>fs.rm(d,{recursive:true,force:true}));
 const source=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8');
 const preflight=source.split('\n').filter(line=>line.includes('$pcPreflightArgs=if(')),provenance=source.split('\n').filter(line=>line.includes('$pcProvenanceArgs=if('));assert.equal(preflight.length,1);assert.equal(provenance.length,1);
 const probe=path.join(d,'argv.mjs'),script=path.join(d,'actual-assignments.ps1');await fs.writeFile(probe,'console.log(JSON.stringify(process.argv.slice(2)))');
 const cases=[{rebuilt:true,extended:false,assignment:preflight[0],name:'pcPreflightArgs',expected:['--record-manifest']},{rebuilt:false,extended:true,assignment:preflight[0],name:'pcPreflightArgs',expected:['--record-manifest']},{rebuilt:false,extended:false,assignment:preflight[0],name:'pcPreflightArgs',expected:['--legacy']},{rebuilt:true,extended:true,assignment:provenance[0],name:'pcProvenanceArgs',expected:['--rebuilt-native']},{rebuilt:false,extended:true,assignment:provenance[0],name:'pcProvenanceArgs',expected:[]}];
 for(const c of cases){await fs.writeFile(script,'param([string]$NodePath,[string]$ProbeFile)\n$pcRebuildNative=$'+c.rebuilt+'\n$pcExtended=$'+c.extended+'\n'+c.assignment+'\n& $NodePath $ProbeFile @'+c.name+'\n');const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-File',script,'-NodePath',process.execPath,'-ProbeFile',probe],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),c.expected,JSON.stringify(c));}
});
test('real updater preserve/rebuild options bind the actual native parameter contract without null collections',{skip:process.platform!=='win32'},async t=>{
 const d=await fs.mkdtemp(path.join(os.tmpdir(),'pc-updater-options-'));t.after(()=>fs.rm(d,{recursive:true,force:true}));
 const source=await fs.readFile(new URL('../scripts/launch-windows-runtime-update.ps1',import.meta.url),'utf8');
 const lines=source.split('\n'),begin=lines.findIndex(line=>line.trim().startsWith('$installOptions=@{')),end=lines.findIndex((line,index)=>index>begin&&line.includes('$result=&')&&line.includes('@installOptions'));assert(begin>=0&&end>begin);
 const calleeSource=await fs.readFile(new URL('../scripts/install-windows-runtime-overlay.ps1',import.meta.url),'utf8'),parameter=calleeSource.split('\n')[0];assert(parameter.startsWith('param('));
 const callee=path.join(d,'callee.ps1'),caller=path.join(d,'caller.ps1');await fs.writeFile(callee,parameter+'\n@{nativeBound=$PSBoundParameters.ContainsKey("NativeComponents");components=@($NativeComponents);root=$InstallRoot}|ConvertTo-Json -Compress\n');
 for(const component of ['preserve','DesktopAgent','all']){await fs.writeFile(caller,'param([string]$Callee,[string]$NativeComponent)\n$candidate="owned candidate"\n'+lines.slice(begin,end).join('\n')+'\n& $Callee @installOptions\n');const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-File',caller,'-Callee',callee,'-NativeComponent',component],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);const actual=JSON.parse(r.stdout);assert.equal(actual.root,'owned candidate');assert.equal(actual.nativeBound,component!=='preserve');assert.deepEqual(actual.components,component==='preserve'?[]:component==='all'?['DesktopAgent','ProcessHost','UtilityAgent']:['DesktopAgent']);}
});
