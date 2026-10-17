import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const launcher=fileURLToPath(new URL('../local.mjs',import.meta.url));
test('missing QA credential fails without an unexpected Keychain authentication prompt',()=>{
 // Check before launching: this regression must never invoke the old reader.
 assert.doesNotMatch(fs.readFileSync(launcher,'utf8'),/find-generic-password|child_process/);
 const env={...process.env};delete env.PC_G2_DATABASE_URL;
 const r=spawnSync(process.execPath,[launcher],{env,encoding:'utf8',timeout:3000});
 assert.equal(r.status,1);assert.match(r.stderr,/QA_DATABASE_URL_REQUIRED/);assert.equal(r.error,undefined);
});
test('wrong database target is rejected before starting a listening app',()=>{
 assert.doesNotMatch(fs.readFileSync(launcher,'utf8'),/find-generic-password|child_process/);
 const r=spawnSync(process.execPath,[launcher],{env:{...process.env,PC_G2_DATABASE_URL:'postgresql://qa:fake@wrong.invalid:6543/postgres'},encoding:'utf8',timeout:3000});
 assert.equal(r.status,1);assert.match(r.stderr,/QA_CONNECTION_TARGET_MISMATCH/);assert.equal(r.error,undefined);
});
