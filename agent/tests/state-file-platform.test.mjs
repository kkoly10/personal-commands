import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ownerModeMatches,syncDirectory,syncDirectorySync} from '../src/state-file-platform.mjs';
import {ClientRegistry} from '../src/client-registry.mjs';

test('state platform handling preserves POSIX owner checks without mistaking Windows mode bits for ACLs',()=>{
 const uid=process.getuid?.()??0;
 assert.equal(ownerModeMatches({mode:0o600,uid},0o077,'linux'),true);
 assert.equal(ownerModeMatches({mode:0o644,uid},0o077,'linux'),false);
 assert.equal(ownerModeMatches({mode:0o666,uid},0o077,'win32'),true);
});
test('client records persist revocation and fail on corrupt state rather than reseeding an owner',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-state-fixture-'));
 try{
  const config={stateDir:root,localMcpToken:'synthetic-local-token-'.repeat(3)};
  const registry=new ClientRegistry(config).init();
  registry.enroll({clientId:'fixture-ai',kind:'ai',digest:'f'.repeat(64)});
  registry.revoke('fixture-ai');
  const restored=new ClientRegistry(config).init();
  assert.equal(restored.read().clients.find(p=>p.clientId==='fixture-ai').revoked,true);
  await fs.writeFile(restored.file,'not a registry');
  assert.throws(()=>new ClientRegistry(config).init(),{code:'CLIENT_REVOKED'});
  assert.equal(await fs.readFile(restored.file,'utf8'),'not a registry');
  assert.equal(syncDirectorySync(root),process.platform!=='win32');
  assert.equal(await syncDirectory(root),process.platform!=='win32');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
