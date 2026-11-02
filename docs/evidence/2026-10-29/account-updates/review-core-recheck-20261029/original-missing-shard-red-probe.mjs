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
 assert.equal((await effects(root)).filter(e=>e.operationId==='archived-op').length,1);
 await setup.close();
 const journalPath=path.join(root,'coordinator.json');
 const journal=JSON.parse(await fs.readFile(journalPath,'utf8'));
 const oldIndexRoots=Object.keys(journal.archiveIndex).length;
 delete journal.archiveIndex[sha256('archived-op').slice(0,2)];
 await fs.writeFile(journalPath,JSON.stringify(journal));
 restored=await new PrototypeUpdateSupervisor({...s.options,root}).init();
 const replay=await restored.submit('archived-op',{marker:'once'});
 const duplicateCount=(await effects(root)).filter(e=>e.operationId==='archived-op').length;
 console.log(JSON.stringify({probe:'missing_single_archive_shard_root_metadata',oldIndexRoots,archivedReceipts:journal.archivedReceipts,initialized:true,result:replay,duplicateCount}));
}finally {
 await restored?.close();await setup.close();await channel.close();
 assert(path.basename(root).startsWith('pc-update-fixture-'));
 await fs.rm(root,{recursive:true,force:true});
 console.log(JSON.stringify({cleanupChildren:prototypeChildCount()}));
}