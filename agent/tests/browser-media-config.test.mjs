import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadBrowserRelayUrl,validateBrowserRelayUrl,relayConfigName} from '../src/browser/media-config.mjs';
const url='wss://relay.example.test/browser/v1/media';
test('persistent operator relay configuration survives a new process and rejects website-selected endpoints',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-relay-config-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 assert.equal(await loadBrowserRelayUrl(dir,''),null);
 const cli=fileURLToPath(new URL('../scripts/configure-browser-relay.mjs',import.meta.url));
 const result=spawnSync(process.execPath,[cli,'--state-dir',dir,'--url',url],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
 assert.equal(await loadBrowserRelayUrl(dir,''),url);
 const before=await fs.readFile(path.join(dir,relayConfigName),'utf8');
 for(const invalid of ['http://relay.example.test/browser/v1/media','ws://127.0.0.1/browser/v1/media','wss://user:secret@relay.example.test/browser/v1/media',url+'?token=secret',url+'#secret','wss://relay.example.test/cdp']){
  assert.throws(()=>validateBrowserRelayUrl(invalid),{code:'BROWSER_RELAY_CONFIGURATION_INVALID'});
  const refused=spawnSync(process.execPath,[cli,'--state-dir',dir,'--url',invalid],{encoding:'utf8'});assert.equal(refused.status,1);assert(!refused.stderr.includes('secret'));assert.equal(await fs.readFile(path.join(dir,relayConfigName),'utf8'),before);
 }
 assert.equal(await loadBrowserRelayUrl(dir,'wss://operator.example.test/browser/v1/media'),'wss://operator.example.test/browser/v1/media');
});
test('malformed, oversized and extra-key relay settings cannot silently redirect the worker',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-relay-invalid-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const contents of ['bad',JSON.stringify({schemaVersion:1,url,owner:'not-allowed'}),' '.repeat(4097)]){
  await fs.writeFile(path.join(dir,relayConfigName),contents);await assert.rejects(loadBrowserRelayUrl(dir,''),{code:'BROWSER_RELAY_CONFIGURATION_INVALID'});
 }
});
