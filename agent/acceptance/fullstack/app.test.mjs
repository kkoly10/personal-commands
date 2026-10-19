import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp,validTitle} from './server.mjs';

test('title validation rejects blank, overlong and non-text input',()=>{
  assert.equal(validTitle('  '),false);assert.equal(validTitle('a'.repeat(81)),false);
  assert.equal(validTitle(null),false);assert.equal(validTitle('café 🧪'),true);
});
test('HTTP validation, concurrent writes, missing routes and durable restart',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'pc-fullstack-'));
  let server;
  async function start(){server=await createApp({directory});await new Promise(r=>server.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+server.address().port;}
  async function stop(){if(server?.listening)await new Promise(r=>server.close(r));}
  try{
    let base=await start();const post=title=>fetch(base+'/api/items',{method:'POST',body:JSON.stringify({title})});
    assert.equal((await post('  ')).status,422);
    assert.equal((await fetch(base+'/api/items',{method:'POST',body:'{'})).status,400);
    assert.equal((await fetch(base+'/missing')).status,404);
    assert.equal((await fetch(base+'/api/items',{method:'POST',body:'x'.repeat(5000)})).status,413);
    const writes=await Promise.all(Array.from({length:8},(_,i)=>post('item '+i)));
    assert(writes.every(r=>r.status===201));
    const before=(await (await fetch(base+'/api/items')).json()).items;
    assert.equal(before.length,8);assert.equal(new Set(before.map(x=>x.id)).size,8);
    await stop();base=await start();
    assert.deepEqual((await (await fetch(base+'/api/items')).json()).items,before);
    assert.equal((await fs.readdir(directory)).filter(x=>x.endsWith('.tmp')).length,0);
  }finally{await stop();await fs.rm(directory,{recursive:true,force:true});}
});
