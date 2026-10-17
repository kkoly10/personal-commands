import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {resolveAppInstallSource} from '../src/tools/app-management.mjs';
import {tempConfig} from './helpers.mjs';

test('an Apple-signed built-in .app is a valid app installer source even outside ordinary project roots',async()=>{
  if(process.platform!=='darwin')return;
  const c=await tempConfig();
  const value=await resolveAppInstallSource('/System/Applications/Chess.app',c);
  assert.equal(value,'/System/Applications/Chess.app');
});

test('ZIP/DMG/PKG outside ordinary filesystem roots do not inherit the signed-app exception',async()=>{
  const c=await tempConfig();
  for(const value of ['/System/Applications/anything.zip','/Applications/fake-installer.dmg','/Applications/no.pkg']){
    await assert.rejects(resolveAppInstallSource(value,c),e=>e.code==='PATH_OUTSIDE_ROOT',value);
  }
});

test('symlinks in allowed roots cannot use an .app extension to escape to system app data',async()=>{
  if(process.platform!=='darwin')return;
  const c=await tempConfig();
  const local=path.join(c.__root,'escape.app');
  await fs.symlink('/System/Applications/Chess.app',local);
  await assert.rejects(resolveAppInstallSource(local,c),e=>e.code==='SYMLINK_ESCAPE');
});

test('existing local package files inside the fixture root remain valid candidates',async()=>{
  const c=await tempConfig();
  const zip=path.join(c.__root,'fixture.zip');
  await fs.writeFile(zip,'fixture package header', {mode:0o600});
  assert.equal(await resolveAppInstallSource(zip,c),zip);
});
