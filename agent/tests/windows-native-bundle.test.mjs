import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {nativeBundleReady,nativeBundleMetadata} from '../src/platform/windows-native-bundle.mjs';

test('extended native providers require every qualified binary to match the recorded bundle',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-bundle-fixture-'));
 try{
  assert.equal(nativeBundleReady(root),false);
  const sha256={};
  for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){
   const content=Buffer.from('synthetic non-executable '+name);
   await fs.writeFile(path.join(root,name),content);
   sha256[name]=createHash('sha256').update(content).digest('hex');
  }
  await fs.writeFile(path.join(root,'NATIVE-FEATURES.json'),JSON.stringify({schemaVersion:1,profile:'extended',sha256,desktopFeatures:['exact-window-v2']}));
  assert.equal(nativeBundleReady(root),true);
  assert.deepEqual(nativeBundleMetadata(root).desktopFeatures,['exact-window-v2']);
  await fs.appendFile(path.join(root,'ProcessHost.exe'),'changed');
  assert.equal(nativeBundleReady(root),false);
  assert.equal(nativeBundleMetadata(root),null);
  await fs.rm(path.join(root,'UtilityAgent.exe'));
  assert.equal(nativeBundleReady(root),false);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
