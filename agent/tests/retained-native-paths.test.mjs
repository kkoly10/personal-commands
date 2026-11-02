import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {sha256} from '../src/updates/prototype-manifest.mjs';
const exec=promisify(execFile),moduleUrl=new URL('../src/updates/native-paths.mjs',import.meta.url).href;
test('trusted native identity retains exact path and refuses changed bytes instead of relocating',async t=>{
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-native-pin-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));await fs.mkdir(path.join(root,'bin'));
 const file=path.join(root,'bin','helper'),bytes=Buffer.from('synthetic native identity');await fs.writeFile(file,bytes);
 const pins={root,files:[{path:'bin/helper',sha256:sha256(bytes),size:bytes.length}]};
 const code=`import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {configureRetainedNativePaths,retainedNativePath} from ${JSON.stringify(moduleUrl)};const pins=${JSON.stringify(pins)};configureRetainedNativePaths(pins);assert.equal(await retainedNativePath('bin/helper','/new/release'),${JSON.stringify(file)});await fs.writeFile(${JSON.stringify(file)},'changed');await assert.rejects(retainedNativePath('bin/helper','/new/release'),{code:'NATIVE_PATH_CONTENT_CHANGED'});await assert.rejects(retainedNativePath('bin/other','/new/release'),{code:'NATIVE_PATH_NOT_PINNED'});assert.throws(()=>configureRetainedNativePaths(pins),{code:'NATIVE_PATHS_ALREADY_CONFIGURED'});`;
 await exec(process.execPath,['--input-type=module','-e',code],{timeout:10000});
});
