import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
const windows=process.platform==='win32',agent=fileURLToPath(new URL('../',import.meta.url));
const q=s=>"'"+s.replaceAll("'","''")+"'";
function run(source){const r=spawnSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from("$ErrorActionPreference='Stop';"+source,'utf16le').toString('base64')],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr||r.stdout);return r.stdout;}
async function invoke(root,desktop){
 const source=await fs.readFile(path.join(agent,'scripts/install-windows-device.ps1'),'utf8');
 if(source.includes('New-PcControlShortcut'))return run(`. ${q(path.join(agent,'native/windows/device-lifecycle.ps1'))};New-PcControlShortcut -InstallRoot ${q(root)} -Desktop ${q(desktop)} -StateDir ${q(path.join(desktop,'state'))} -TaskName 'PC Owned Shortcut' -PreviousInstallRoot ${q(path.join(path.dirname(path.dirname(root)),'first/agent'))}|ConvertTo-Json -Compress`);
 // Original installer block, with only the Desktop target redirected to our
 // owned fixture. It does not execute installer/task/owner-control operations.
 const block=source.slice(source.indexOf('if(-not $NoShortcut){'),source.indexOf('Write-Output "Personal Commands installed.'));
 assert(block.includes('CreateShortcut'));return run(`$InstallRoot=${q(root)};$StateDir=${q(path.join(desktop,'state'))};$TaskName='PC Owned Shortcut';$NoShortcut=$false;`+block.replace("([Environment]::GetFolderPath('Desktop'))",q(desktop)));
}
test('actual Windows control shortcut preserves the PWA and unrelated shortcuts across updates',{skip:!windows},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-shortcut-preserve-')),desktop=path.join(dir,'Desktop'),first=path.join(dir,'releases/first/agent'),second=path.join(dir,'releases/second/agent');await fs.mkdir(desktop);t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const root of [first,second])await fs.mkdir(path.join(root,'scripts'),{recursive:true});
 const pwa=path.join(desktop,'Personal Commands.lnk'),control=path.join(desktop,'Personal Commands Control.lnk');
 run(`$w=New-Object -ComObject WScript.Shell;$s=$w.CreateShortcut(${q(pwa)});$s.TargetPath='C:\\Program Files\\Google\\Chrome\\Application\\chrome_proxy.exe';$s.Arguments='--app-id=owned-synthetic-pwa';$s.Save()`);const pwaBytes=await fs.readFile(pwa);
 await invoke(first,desktop);assert((await fs.readFile(pwa)).equals(pwaBytes),'native setup overwrote the PWA shortcut');assert(await fs.stat(control));
 await invoke(second,desktop);assert.deepEqual(await fs.readFile(pwa),pwaBytes);const observed=JSON.parse(run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(control)});@{target=$s.TargetPath;arguments=$s.Arguments}|ConvertTo-Json -Compress`));assert(observed.arguments.includes(path.join(second,'scripts/device-control.ps1')));
 // A foreign shortcut can legitimately use the Control label too. Preserve it
 // and return a distinct native shortcut whose actual target is our release.
 run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(control)});$s.TargetPath='C:\\Windows\\System32\\notepad.exe';$s.Arguments='owned unrelated';$s.Save()`);const foreign=await fs.readFile(control);
 const fallback=JSON.parse(await invoke(second,desktop));assert.deepEqual(await fs.readFile(control),foreign);assert.notEqual(fallback.path,control);assert.deepEqual(await fs.readFile(pwa),pwaBytes);assert(fallback.created);
 // The selected release may remove its own versioned link, but neither the
 // PWA nor an unrelated Control label is an uninstall target.
 const commit='c'.repeat(40);await fs.writeFile(path.join(second,'COMPANION.json'),JSON.stringify({sourceCommit:commit,windowsService:true}));
 for(const link of [pwa,control,fallback.path])run(`& ${q(path.join(agent,'scripts/uninstall-windows-device.ps1'))} -InstallRoot ${q(second)} -ExpectedSourceCommit '${commit}' -TaskName 'PC Owned Absent ${randomUUID()}' -ShortcutPath ${q(link)}`);
 assert.deepEqual(await fs.readFile(pwa),pwaBytes);assert.deepEqual(await fs.readFile(control),foreign);await assert.rejects(fs.access(fallback.path));
 // A legacy *native* alias to the previous release is deliberately advanced;
 // it must not remain bound to a directory a later uninstall may remove.
 run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(pwa)});$s.TargetPath="$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";$s.Arguments='-NoProfile -File "'+${q(path.join(first,'scripts/device-control.ps1'))}+'"';$s.Save()`);
 const legacy=JSON.parse(await invoke(second,desktop));assert.equal(legacy.legacyNativeUpdated,true);
 const legacyTarget=JSON.parse(run(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(pwa)});@{arguments=$s.Arguments}|ConvertTo-Json -Compress`));assert(legacyTarget.arguments.includes(path.join(second,'scripts/device-control.ps1')));
});
test('all native setup surfaces preserve the dedicated Control shortcut and Finish opens its release through the persistent owner-UI launcher',async()=>{
 const setup=await fs.readFile(path.join(agent,'scripts/install-windows-device.ps1'),'utf8'),overlay=await fs.readFile(path.join(agent,'scripts/install-windows-runtime-overlay.ps1'),'utf8'),nsis=await fs.readFile(path.join(agent,'../cloud/connection/installer/windows/PersonalCommands.nsi'),'utf8'),opener=await fs.readFile(path.join(agent,'native/windows/open-device-control.ps1'),'utf8');
 assert.match(setup,/New-PcControlShortcut/);assert.match(overlay,/New-PcControlShortcut/);assert(!nsis.includes('$DESKTOP\\Personal Commands.lnk'));assert(nsis.includes('$INSTDIR\\agent\\native\\windows\\open-device-control.ps1'));
 assert.match(opener,/Join-Path \$InstallRoot 'scripts\\device-control\.ps1'/);assert.doesNotMatch(nsis,/ExecShell[^\n]*device-control\.ps1/);
});
