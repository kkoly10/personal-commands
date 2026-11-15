import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {atomicPrivateWrite} from '../src/installation/release-kit.mjs';

test('Windows transient sharing denial retries the same atomic rename and persistent denial preserves the previous file',
  {skip:process.platform!=='win32'},async t=>{
    const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-atomic-rename-'));
    t.after(()=>fs.rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:40}));
    const file=path.join(directory,'state.json'),rename=fs.rename.bind(fs);
    await fs.writeFile(file,'previous');
    let attempts=0;
    fs.rename=async(from,to)=>{
      if(to===file&&attempts++<2)throw Object.assign(new Error('synthetic sharing denial'),{code:'EPERM'});
      return rename(from,to);
    };
    try{await atomicPrivateWrite(file,'committed');}finally{fs.rename=rename;}
    assert.equal(attempts,3);
    assert.equal(await fs.readFile(file,'utf8'),'committed');

    attempts=0;
    fs.rename=async(from,to)=>{
      if(to===file){attempts++;throw Object.assign(new Error('persistent access denial'),{code:'EPERM'});}
      return rename(from,to);
    };
    try{await assert.rejects(atomicPrivateWrite(file,'uncommitted'),{code:'EPERM'});}
    finally{fs.rename=rename;}
    assert.equal(attempts,7);
    assert.equal(await fs.readFile(file,'utf8'),'committed');
    assert.deepEqual((await fs.readdir(directory)).filter(name=>name.includes('.tmp-')),[]);
  });
