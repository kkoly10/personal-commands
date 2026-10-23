import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  controlBundle,replaceOwnedDesktopShortcut,restoreOwnedDesktopShortcut,
  retireObsoleteOwnerShortcut
} from '../src/installation/desktop-control-shortcut.mjs';

async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-shortcut-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const releases=path.join(root,'releases');
  const prior=path.join(releases,'a'.repeat(40));
  const next=path.join(releases,'b'.repeat(40));
  const desktop=path.join(root,'Desktop');
  await fs.mkdir(desktop);
  await fs.mkdir(controlBundle(prior),{recursive:true});
  await fs.mkdir(controlBundle(next),{recursive:true});
  return {root,releases,prior,next,desktop,link:path.join(desktop,'Personal Commands.app')};
}

test('upgrade replaces only the owned Desktop shortcut, leaving app bundles untouched',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 await fs.symlink(controlBundle(f.prior),f.link);
 const result=await replaceOwnedDesktopShortcut({
   previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop
 });
 assert.equal(result.status,'updated');
 assert.equal(await fs.readlink(f.link),controlBundle(f.next));
 assert.ok((await fs.lstat(controlBundle(f.prior))).isDirectory());
 assert.ok((await fs.lstat(controlBundle(f.next))).isDirectory());
 const again=await replaceOwnedDesktopShortcut({previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop});
 assert.equal(again.status,'already_current');
});

test('rollback restores the previous app shortcut',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 await fs.symlink(controlBundle(f.prior),f.link);
 await replaceOwnedDesktopShortcut({previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop});
 const restored=await restoreOwnedDesktopShortcut({
   previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop
 });
 assert.equal(restored.status,'updated');
 assert.equal(await fs.readlink(f.link),controlBundle(f.prior));
});

test('a nonmanaged Desktop item is never overwritten or deleted',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 await fs.writeFile(f.link,"private user's document",{mode:0o600});
 const result=await replaceOwnedDesktopShortcut({previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop});
 assert.equal(result.status,'preserved_unmanaged');
 assert.equal(await fs.readFile(f.link,'utf8'),"private user's document");
});

test('first installation creates a shortcut, and rollback removes only that new shortcut if no prior app exists',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 await fs.rm(controlBundle(f.prior),{recursive:true});
 const result=await replaceOwnedDesktopShortcut({previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop});
 assert.equal(result.status,'created');
 const restored=await restoreOwnedDesktopShortcut({previousRoot:f.prior,releaseRoot:f.next,desktop:f.desktop});
 assert.equal(restored.status,'removed_new_only');
 await assert.rejects(fs.lstat(f.link),e=>e.code==='ENOENT');
});

test('the exact legacy Owner app shortcut can be retired without deleting its target',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 const old=path.join(f.prior,'bin/Personal Commands Owner.app');
 await fs.mkdir(old,{recursive:true});
 const link=path.join(f.desktop,'Personal Commands Owner.app');
 await fs.symlink(old,link);
 const result=await retireObsoleteOwnerShortcut({desktop:f.desktop,releaseParent:f.releases});
 assert.equal(result.status,'retired_legacy_shortcut');
 await assert.rejects(fs.lstat(link),e=>e.code==='ENOENT');
 assert.ok((await fs.lstat(old)).isDirectory());
});

test('a legacy-named shortcut pointing anywhere else is preserved',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t);
 const link=path.join(f.desktop,'Personal Commands Owner.app');
 await fs.symlink(controlBundle(f.prior),link);
 const result=await retireObsoleteOwnerShortcut({desktop:f.desktop,releaseParent:f.releases});
 assert.equal(result.status,'preserved_unmanaged');
 assert.ok((await fs.lstat(link)).isSymbolicLink());
});
