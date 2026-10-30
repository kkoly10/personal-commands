import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {loadInstalledHostConfig,installedHostBootstrapFile} from '../src/companion/bootstrap-config.mjs';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';

async function fixture(t){
 const stateDir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-fleet-bootstrap-')));t.after(()=>fs.rm(stateDir,{recursive:true,force:true}));
 const config={stateDir,platform:'win32',arch:'x64',deviceConnectionStateDir:path.join(stateDir,'connection')};await fs.mkdir(config.deviceConnectionStateDir,{mode:0o700});
 const connection={deviceId:'faf59894-0a66-48d4-80bc-1b1972ef3a6c',token:'t'.repeat(32),url:'https://hub.example'};
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'bootstrap-1',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId:'a'.repeat(64),deviceIds:[connection.deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+60000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'tar.gz',url:'https://releases.example/qa.tar.gz',bytes:50,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}]};
 const value={schemaVersion:1,accountId:manifest.accountId,deviceId:connection.deviceId,channel:'stable',keys:{qa:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:['https://releases.example'],initialRelease:{root:path.join(stateDir,'initial'),envelope:signReleaseOffer(manifest,{keyId:'qa',privateKey})},nativePins:null,pollIntervalMs:30000};
 const write=async changes=>{const raw={...value,...changes};await fs.mkdir(path.dirname(installedHostBootstrapFile(config)),{recursive:true,mode:0o700});await fs.writeFile(installedHostBootstrapFile(config),JSON.stringify({...raw,checksum:sha256(canonical(raw))}),{mode:0o600});};
 const options={readConnection:async()=>connection};return {stateDir,config,connection,value,write,options};
}
test('unprovisioned startup stays legacy without reading credentials',async t=>{
 const f=await fixture(t);assert.equal(await loadInstalledHostConfig(f.config,{readConnection:()=>assert.fail('unexpected credential read')}),null);
});
test('valid local trust loads existing exact-device credentials without exporting them into bootstrap',async t=>{
 const f=await fixture(t);await f.write();const result=await loadInstalledHostConfig(f.config,f.options);
 assert.equal(result.connection,f.connection);assert.equal(result.releaseTrust.keys.get('qa').asymmetricKeyType,'ed25519');assert.equal(result.stateDir,f.config.deviceConnectionStateDir);
 assert.ok(!(await fs.readFile(installedHostBootstrapFile(f.config),'utf8')).includes(f.connection.token));
});
test('configured corrupt trust refuses startup rather than falling back to old execution',async t=>{
 const f=await fixture(t);await f.write();const file=installedHostBootstrapFile(f.config),raw=JSON.parse(await fs.readFile(file,'utf8'));raw.channel='other';await fs.writeFile(file,JSON.stringify(raw));
 await assert.rejects(loadInstalledHostConfig(f.config,f.options),{code:'FLEET_BOOTSTRAP_INVALID'});
});
test('different device connection and untrusted artifact origins cannot inherit provisioning',async t=>{
 const f=await fixture(t);await f.write();await assert.rejects(loadInstalledHostConfig(f.config,{readConnection:async()=>({...f.connection,deviceId:'other'})}),{code:'FLEET_CONNECTION_INVALID'});
 await f.write({artifactOrigins:['https://other.example']});await assert.rejects(loadInstalledHostConfig(f.config,f.options),{code:'RELEASE_ARTIFACT_ORIGIN_DENIED'});
});
test('private or non-Ed25519 keys cannot be imported as endpoint release trust',async t=>{
 const f=await fixture(t),{privateKey}=generateKeyPairSync('ed25519');await f.write({keys:{qa:privateKey.export({type:'pkcs8',format:'pem'})}});await assert.rejects(loadInstalledHostConfig(f.config,f.options),{code:'FLEET_TRUST_INVALID'});
});
