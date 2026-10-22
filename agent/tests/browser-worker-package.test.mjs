import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {buildBrowserWorkerPackage} from '../src/browser/worker-package.mjs';

test('relocated browser package retains UI/protocol/source hashes and excludes private local state',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-browser-package-test-')),repo=path.join(root,'repo'),output=path.join(root,'worker.tar.gz'),extract=path.join(root,'extract');
  const git=args=>execFileSync('git',args,{cwd:repo,stdio:'pipe'});
  try{
    await fs.mkdir(repo);git(['init']);
    const files={'agent/package.json':'{}','agent/package-lock.json':'{}','agent/scripts/browser-worker.mjs':'// entry','agent/src/browser/cloud-worker.mjs':'// cloud worker','agent/src/browser/viewer.html':'<title>Viewer fixture</title>','agent/protocol/browser-input.v2.schema.json':'{}','.gitignore':'agent/.env\nagent/node_modules/\nagent/profiles/\nagent/bin/\n'};
    for(const [name,text]of Object.entries(files)){const p=path.join(repo,name);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,text);}
    git(['add','.']);git(['-c','user.name=Fixture','-c','user.email=fixture@localhost','commit','-m','owned package fixture']);
    for(const name of ['agent/.env','agent/node_modules/private.txt','agent/profiles/cookies','agent/bin/private.exe']){const p=path.join(repo,name);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,'PRIVATE_FIXTURE_DO_NOT_PACKAGE');}
    const built=await buildBrowserWorkerPackage({repo,output});assert.equal(built.files,6);assert.equal(built.digitalOceanQualified,false);
    await fs.mkdir(extract);execFileSync('tar',['-xzf',output,'-C',extract],{stdio:'pipe'});
    const manifest=JSON.parse(await fs.readFile(path.join(extract,'BROWSER-WORKER.json'),'utf8'));assert.equal(manifest.sourceCommit,git(['rev-parse','HEAD']).toString().trim());
    for(const row of manifest.files){const bytes=await fs.readFile(path.join(extract,row.path));assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256);assert(!bytes.includes('PRIVATE_FIXTURE_DO_NOT_PACKAGE'));}
    assert(!execFileSync('tar',['-tzf',output]).toString().match(/node_modules|profiles|\.env|private\.exe/));
    await assert.rejects(buildBrowserWorkerPackage({repo,output}),{code:'EEXIST'});
    await fs.appendFile(path.join(repo,'agent/src/browser/cloud-worker.mjs'),'\n// changed');await assert.rejects(buildBrowserWorkerPackage({repo,output:path.join(root,'dirty.tar.gz')}),{code:'BROWSER_PACKAGE_SOURCE_DIRTY'});
  }finally{const resolved=path.resolve(root);if(path.dirname(resolved)!==path.resolve(os.tmpdir()))throw Error('Owned fixture cleanup path changed');await fs.rm(resolved,{recursive:true,force:true});}
});
