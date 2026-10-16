import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {NativeOwnerTrustAuthority} from '../src/authorization/native-owner-authority.mjs';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Swift verification accepts genuine local signature and rejects tampering without Keychain', async t => {
  if(process.platform!=='darwin') {t.skip('macOS native Security framework required');return;}
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-owner-verify-fixture-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const bin=path.join(dir,'public-verifier');
  const sources=['OwnerTrust.swift','OwnerPublicVerifier.swift','OwnerPublicVerifierFixture.swift'].map(f=>path.join(root,'native',f));
  await run('/usr/bin/xcrun',['swiftc','-parse-as-library','-D','OWNER_TRUST_TESTS',...sources,'-o',bin],{timeout:90000});
  const {stdout}=await run(bin,[],{timeout:10000});
  assert.match(stdout,/OWNER_PUBLIC_VERIFIER_FIXTURE_PASS/);
});

test('Silent owner status needs a public verification anchor, not a noninteractive private-key login', async()=>{
  const trust=await fs.readFile(path.join(root,'native/OwnerTrust.swift'),'utf8');
  const verifier=await fs.readFile(path.join(root,'native/OwnerPublicVerifier.swift'),'utf8');
  const gui=await fs.readFile(path.join(root,'native/OwnerControl.swift'),'utf8');
  assert.match(trust,/func checkSignedRecord\(\) -> Bool \{\s*return ownerRecordStatus\(\) == \.valid/);
  assert.doesNotMatch(verifier,/ownerKey\(create:\s*false/);
  assert.match(verifier,/func readPinnedPublicBytes\(\) throws -> Data\?/);
  assert.match(verifier,/kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly/);
  assert.doesNotMatch(trust,/attributes\[kSecUseAuthenticationContext/);
  assert.match(verifier,/interactionNotAllowed = true/);
  assert.match(trust,/try pinOwnerPublicKey\(key\)/);
  assert.match(gui,/OWNER_KEY_CREATE_FAILED/);
  assert.match(gui,/enrollmentFailureMessage\(error\)/);
});

test('A failed silent native status returns a stable, sanitized diagnostic reason',async t=>{
  const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'pc-owner-reason-'));
  t.after(()=>fs.rm(fixture,{recursive:true,force:true}));
  await fs.mkdir(path.join(fixture,'bin'),{recursive:true});
  await fs.mkdir(path.join(fixture,'native'),{recursive:true});
  const src='source fixture',helper='binary fixture';
  await fs.writeFile(path.join(fixture,'native/OwnerTrust.swift'),src);
  await fs.writeFile(path.join(fixture,'bin/komlan-owner-trust'),helper);
  const sha=x=>createHash('sha256').update(x).digest('hex');
  await fs.writeFile(path.join(fixture,'bin/owner-trust-build.json'),
    JSON.stringify({version:1,sourceSha256:sha(src),binarySha256:sha(helper)}));
  let payload={active:false,persistent:false,reasonCode:'OWNER_PUBLIC_KEY_MISSING'};
  const authority=new NativeOwnerTrustAuthority({rootDir:fixture,platform:'darwin',
    probe:(_exe,_args,_options,callback)=>callback(null,JSON.stringify(payload),'')});
  assert.deepEqual(await authority.status(),{active:false,reasonCode:'OWNER_PUBLIC_KEY_MISSING'});
  payload={active:false,reasonCode:'UNTRUSTED_RAW_SECRET_MUST_NOT_ECHO'};
  assert.deepEqual(await authority.status(),{active:false,reasonCode:'OWNER_NOT_ENABLED'});
});

test('The native UI can finish a previously authenticated record without repeating the password dialog',async()=>{
  const gui=await fs.readFile(path.join(root,'native/OwnerControl.swift'),'utf8');
  const bridge=await fs.readFile(path.join(root,'scripts/owner-control.mjs'),'utf8');
  assert.match(gui,/if alreadyAuthenticated \{/);
  assert.match(gui,/bundleURL\.resolvingSymlinksInPath\(\)/);
  assert.match(gui,/control\("activate"\)/);
  assert.match(bridge,/nativeOwnerRecordActive:nativeProof.active===true/);
});
