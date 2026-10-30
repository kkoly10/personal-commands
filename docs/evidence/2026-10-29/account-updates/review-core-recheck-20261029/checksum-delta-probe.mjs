import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {rig,effects} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/tests/fixtures/account-update-fixture.mjs';
import {PrototypeUpdateSupervisor,prototypeChildCount} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/updates/prototype-supervisor.mjs';
import {sha256} from 'file:///C:/Users/Komlan/Documents/New%20project/personal-commands-pr49-review/agent/src/updates/prototype-manifest.mjs';
const setup=await rig(null);const {supervisor:s,root,channel}=setup;let restored;
try {
 await s.submit('archived-op',{marker:'once'});
 for(let i=0;i<255;i++)s.journal.receipts['padding-'+i]={fingerprint:sha256('padding-'+i),status:'not_started'};
 await s.submit('trigger',{marker:'trigger'});
 assert(!Object.hasOwn(s.journal.receipts,'archived-op'));
 await setup.close();
 const journalPath=path.join(root,'coordinator.json');
 const original=await fs.readFile(journalPath,'utf8');
 for(const corruption of ['delete-single-shard','delete-whole-index','delete-checksum']){
  const journal=JSON.parse(original);
  if(corruption==='delete-single-shard')delete journal.archiveIndex[sha256('archived-op').slice(0,2)];
  else if(corruption==='delete-whole-index')delete journal.archiveIndex;
  else delete journal.archiveIndexDigest;
  await fs.writeFile(journalPath,JSON.stringify(journal));
  await assert.rejects(new PrototypeUpdateSupervisor({...s.options,root}).init(),{code:'UPDATE_JOURNAL_INVALID'});
  console.log(JSON.stringify({probe:'archive_root_checksum',corruption,result:'UPDATE_JOURNAL_INVALID',archivedOperationEffects:(await effects(root)).filter(e=>e.operationId==='archived-op').length}));
 }
 await fs.writeFile(journalPath,original);
 restored=await new PrototypeUpdateSupervisor({...s.options,root}).init();
 const replay=await restored.submit('archived-op',{marker:'once'});
 assert.equal(replay.replayed,true);assert.equal((await effects(root)).filter(e=>e.operationId==='archived-op').length,1);
 console.log(JSON.stringify({probe:'archive_root_checksum',corruption:'none',replayed:true,archivedOperationEffects:1}));
}finally {
 await restored?.close();await setup.close();await channel.close();
 assert(path.basename(root).startsWith('pc-update-fixture-'));
 await fs.rm(root,{recursive:true,force:true});
 console.log(JSON.stringify({cleanupChildren:prototypeChildCount()}));
}