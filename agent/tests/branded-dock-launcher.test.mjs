import {directoryAlias} from './helpers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {installStableLauncher,launcherBuildVerified} from '../src/installation/dock-launcher.mjs';

async function fixture(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-branded-launcher-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const source=path.join(dir,'release');
  const applications=path.join(dir,'Applications');
  const backupRoot=path.join(dir,'backups');
  await fs.mkdir(path.join(source,'bin/Personal Commands.app/Contents/MacOS'),{recursive:true});
  await fs.writeFile(path.join(source,'bin/Personal Commands.app/Contents/MacOS/PersonalCommandsLauncher'),'new launcher');
  await fs.writeFile(path.join(source,'bin/Personal Commands.app/Contents/Info.plist'),
    '<plist><string>com.personalcommands.launcher</string></plist>');
  return {dir,source,applications,backupRoot};
}
test('branded, stable Applications location is installed without altering owner settings',async t=>{
  const f=await fixture(t);
  const a=await installStableLauncher({...f,sourceRoot:f.source,verify:async()=>true});
  assert.equal(a.ok,true);
  assert.equal(a.app,path.join(f.applications,'Personal Commands.app'));
  assert.equal(a.existingReplaced,false);
  assert.ok((await fs.lstat(a.app)).isDirectory());
});
test('updating Dock launcher leaves previous signed app in backup',async t=>{
  const f=await fixture(t);
  await installStableLauncher({...f,sourceRoot:f.source,verify:async()=>true});
  const bin=path.join(f.source,'bin/Personal Commands.app/Contents/MacOS/PersonalCommandsLauncher');
  await fs.writeFile(bin,'updated launcher');
  const b=await installStableLauncher({...f,sourceRoot:f.source,verify:async()=>true});
  assert.equal(b.existingReplaced,true);
  assert.equal(await fs.readFile(path.join(b.previousBackup,'Contents/MacOS/PersonalCommandsLauncher'),'utf8'),'new launcher');
  assert.equal(await fs.readFile(path.join(b.app,'Contents/MacOS/PersonalCommandsLauncher'),'utf8'),'updated launcher');
});
test('existing unrecognized app is never overwritten',async t=>{
  const f=await fixture(t);const dest=path.join(f.applications,'Personal Commands.app');
  await fs.mkdir(dest,{recursive:true});
  await fs.writeFile(path.join(dest,'README'),'unrelated app');
  await assert.rejects(installStableLauncher({...f,sourceRoot:f.source,verify:async()=>true}),
    e=>e.code==='LAUNCHER_APP_NAME_CONFLICT');
  assert.equal(await fs.readFile(path.join(dest,'README'),'utf8'),'unrelated app');
});
test('symlink to another app is never overwritten',async t=>{
  const f=await fixture(t);
  await fs.mkdir(f.applications,{recursive:true});
  const other=path.join(f.dir,'Other.app');await fs.mkdir(other);
  await directoryAlias(other,path.join(f.applications,'Personal Commands.app'));
  await assert.rejects(installStableLauncher({...f,sourceRoot:f.source,verify:async()=>true}),
    e=>e.code==='LAUNCHER_APP_NAME_CONFLICT');
});
test('a release with a corrupted launcher build manifest does not install',async t=>{
  const f=await fixture(t);
  await assert.rejects(installStableLauncher({...f,sourceRoot:f.source,verify:async()=>false}),
    e=>e.code==='LAUNCHER_BUILD_UNVERIFIED');
});
test('native builder has a bundled macOS Dock icon, no Apple developer enrollment',async()=>{
  const p=await fs.readFile(new URL('../scripts/build-dock-launcher.mjs',import.meta.url),'utf8');
  assert.match(p,/com\.personalcommands\.launcher/);
  assert.match(p,/AppIcon\.icns/);
  assert.match(p,/--sign','-'/);
  assert.doesNotMatch(p,/SecureEnclave|OwnerTrust|Apple Development/);
});
test('owner app builder includes icon and source-mark hashes',async()=>{
  const p=await fs.readFile(new URL('../scripts/build-local-control.mjs',import.meta.url),'utf8');
  assert.match(p,/CFBundleIconFile/);
  assert.match(p,/AppIcon\.icns/);
  assert.match(p,/BrandMark\.png/);
  const swift=await fs.readFile(new URL('../native/PersonalControlPanel.swift',import.meta.url),'utf8');
  assert.match(swift,/brandHeader/);
  assert.match(swift,/NSApp\.applicationIconImage/);
});
