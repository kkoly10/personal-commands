import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {create as createTar} from 'tar';
import {verifyHostedReleaseArtifact} from '../src/hosted-release-verifier.mjs';
import {windowsRecoveryFiles} from '../src/windows-recovery-files.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const commit='a'.repeat(40);
const origin='https://personal-commands-connection.vercel.app';
const needed=['src/companion/supervisor-entry.mjs','src/companion/supervisor-bootstrap.mjs','src/companion/supervisor-handoff.mjs','src/companion/installed-host.mjs','src/companion/bootstrap-config.mjs','src/companion/fleet-updater.mjs','src/companion/browser-installed-entry.mjs','src/devices/browser-hosted-runtime.mjs','src/devices/runtime-child.mjs','runtime/node','personal-commands'];
const file=async(root,name,value)=>{const target=path.join(root,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,value);};
const artifactFor=buffer=>({platform:'linux',arch:'x64',format:'tar.gz',url:origin+'/releases/fixture.tar.gz',bytes:buffer.length,sha256:sha(buffer),treeDigest:null});

async function fixture({profileChange=null,extra=null}={}){
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'pc-hosted-verifier-test-'));
 const root=path.join(temporary,'payload');await fs.mkdir(root);
 for(const name of needed)await file(root,name,'fixture '+name);
 await file(root,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit:commit,sourceDirty:false,platform:'linux',arch:'x64',distribution:'development',nodeVersion:'v24.22.2',publisherAuthenticated:false,browserService:true}));
 const names=[...needed,'COMPANION.json','EXECUTABLE.json'];
 const profile={schemaVersion:1,profile:'personal-commands-executable-v1',sourceCommit:commit,platform:'linux',arch:'x64',files:names.map(name=>({path:name,mode:['runtime/node','personal-commands'].includes(name)?0o700:0o600})),native:[]};
 profileChange?.(profile);await file(root,'EXECUTABLE.json',JSON.stringify(profile));
 const rows=[];for(const name of names){const bytes=await fs.readFile(path.join(root,name));rows.push({path:name,kind:'file',sha256:sha(bytes),size:bytes.length});}
 const treeDigest=sha(JSON.stringify(rows));await file(root,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit:commit,treeDigest,files:rows}));
 await extra?.(root);
 const archive=path.join(temporary,'package.tar.gz');await createTar({file:archive,cwd:temporary,gzip:true,portable:true,strict:true},['payload']);
 const buffer=await fs.readFile(archive),artifact={...artifactFor(buffer),treeDigest};
 return {temporary,buffer,artifact};
}

async function withFixture(options,fn){const made=await fixture(options);try{return await fn(made);}finally{await fs.rm(made.temporary,{recursive:true,force:true});}}
const response=buffer=>new Response(buffer,{status:200,headers:{'content-length':String(buffer.length)}});
const verify=(artifact,buffer,fetchImpl=async()=>response(buffer),options={})=>verifyHostedReleaseArtifact(artifact,{sourceCommit:commit,fetchImpl,...options});

async function windowsFixture({omitCoordinator=false,omitWindowsRecoveryFile=null}={}){
 const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'pc-hosted-windows-test-'));
 const root=path.join(temporary,'payload');await fs.mkdir(root);
 const native=['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe'].map(name=>'bin/windows/'+name);
 const protectedFiles=['windows-maintenance.ps1','windows-maintenance-broker.ps1','windows-maintenance-readiness.ps1','windows-portable-os.ps1','windows-signed-driver.ps1','windows-driver-update.ps1','windows-upgrade-evidence.ps1','windows-admin-operations.ps1','windows-admin-ticket.ps1','windows-admin-exec.ps1'].map(name=>'src/platform/'+name);
 const scripts=['scripts/cloud-device.mjs','scripts/start-device.mjs','scripts/read-windows-protected-upgrade.ps1',
  ...windowsRecoveryFiles.filter(name=>name!==omitWindowsRecoveryFile&&(!omitCoordinator||name!=='scripts/coordinate-windows-cold-recovery.ps1'))];
 const names=[...needed.filter(name=>!['src/companion/browser-installed-entry.mjs','src/devices/browser-hosted-runtime.mjs','runtime/node','personal-commands'].includes(name)),
  'apps/mcp-http/src/index.mjs','apps/mcp-http/src/shutdown.mjs','apps/mcp-stdio/src/index.mjs','runtime/node.exe',...native,...protectedFiles,...scripts];
 for(const name of names)await file(root,name,'fixture '+name);
 const features={schemaVersion:1,profile:'extended',sha256:Object.fromEntries(await Promise.all(native.map(async name=>[path.basename(name),sha(await fs.readFile(path.join(root,name)))])))};
 await file(root,'bin/windows/NATIVE-FEATURES.json',JSON.stringify(features));names.push('bin/windows/NATIVE-FEATURES.json');
 await file(root,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit:commit,sourceDirty:false,platform:'win32',arch:'x64',distribution:'development',nodeVersion:'v24.22.2',publisherAuthenticated:false,windowsService:true}));names.push('COMPANION.json');
 const executable=new Set(['runtime/node.exe',...native]);
 const profile={schemaVersion:1,profile:'personal-commands-executable-v1',sourceCommit:commit,platform:'win32',arch:'x64',files:[...names,'EXECUTABLE.json'].map(name=>({path:name,mode:executable.has(name)?0o700:0o600})),native:await Promise.all([...native,'bin/windows/NATIVE-FEATURES.json'].map(async name=>{const bytes=await fs.readFile(path.join(root,name));return {path:name,sha256:sha(bytes),size:bytes.length};}))};
 await file(root,'EXECUTABLE.json',JSON.stringify(profile));names.push('EXECUTABLE.json');
 const rows=[];for(const name of names){const bytes=await fs.readFile(path.join(root,name));rows.push({path:name,kind:'file',sha256:sha(bytes),size:bytes.length});}
 const treeDigest=sha(JSON.stringify(rows));await file(root,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit:commit,treeDigest,files:rows}));
 const archive=path.join(temporary,'package.tar.gz');await createTar({file:archive,cwd:temporary,gzip:true,portable:true,strict:true},['payload']);
 const buffer=await fs.readFile(archive),artifact={...artifactFor(buffer),platform:'win32',treeDigest};
 return {temporary,buffer,artifact};
}
async function withWindowsFixture(options,fn){const made=await windowsFixture(options);try{return await fn(made);}finally{await fs.rm(made.temporary,{recursive:true,force:true});}}

// Keep the malicious archive's own SHA/length correct so the parser, rather
// than the transport integrity guard, is responsible for its rejection.
function renameFirstHeader(buffer,replace){
 const tar=gunzipSync(buffer),raw=Buffer.from(tar);
 for(let offset=0;offset+512<=raw.length;){
  const header=raw.subarray(offset,offset+512),name=header.toString('utf8',0,100).replace(/\0.*$/s,'');
  if(name.includes('supervisor-entry.mjs')){
   const changed=replace(name);assert.ok(Buffer.byteLength(changed)<100);
   header.fill(0,0,100);header.write(changed,0,100,'utf8');header.fill(32,148,156);
   const sum=header.reduce((a,b)=>a+b,0);header.write(sum.toString(8).padStart(6,'0')+'\0 ',148,8,'ascii');
   return gzipSync(raw);
  }
  const size=Number.parseInt(header.toString('ascii',124,136).replace(/\0.*$/s,'').trim()||'0',8);
  offset+=512+Math.ceil(size/512)*512;
 }
 assert.fail('fixture tar header absent');
}

test('verifies a complete hosted executable package without running it',async()=>withFixture({},async({buffer,artifact})=>{
 const result=await verify(artifact,buffer);
 assert.equal(result.sha256,artifact.sha256);
 assert.equal(result.treeDigest,artifact.treeDigest);
 assert.equal(result.executableProfileVerified,true);
 assert.equal(result.platformMetadataVerified,true);
 assert.ok(result.files.some(row=>row.path==='src/devices/runtime-child.mjs'));
 assert.ok(!result.files.some(row=>row.path==='RELEASE.json'));
}));

test('Windows hosted package must include the cold recovery coordinator before signing',async()=>{
 await withWindowsFixture({},async({buffer,artifact})=>{
  const result=await verify(artifact,buffer,undefined,{requireWindowsColdCoordinator:true});
  assert.ok(result.files.some(row=>row.path==='scripts/coordinate-windows-cold-recovery.ps1'));
 });
 await withWindowsFixture({omitCoordinator:true},async({buffer,artifact})=>{
  await assert.rejects(verify(artifact,buffer,undefined,{requireWindowsColdCoordinator:true}),{code:'HOSTED_RELEASE_REQUIRED_FILE'});
  const historical=await verify(artifact,buffer);
  assert.equal(historical.executableProfileVerified,true);
 });
});

test('the Windows-only recovery profile requires actual archive entries for the recovery CLI and v2 proof',async()=>{
 const options={requireWindowsRecoveryCoordinator:true};
 await withWindowsFixture({},async({buffer,artifact})=>{
  const result=await verify(artifact,buffer,undefined,options);
  assert.ok(result.files.some(row=>row.path==='scripts/recover-windows-custody.mjs'));
  assert.ok(result.files.some(row=>row.path==='src/platform/windows-offline-coordinator-proof.ps1'));
 });
 for(const omitWindowsRecoveryFile of ['scripts/recover-windows-custody.mjs','src/platform/windows-offline-coordinator-proof.ps1']){
  await withWindowsFixture({omitWindowsRecoveryFile},async({buffer,artifact})=>{
   await assert.rejects(verify(artifact,buffer,undefined,options),{code:'HOSTED_RELEASE_REQUIRED_FILE'});
   assert.equal((await verify(artifact,buffer,undefined,{requireWindowsColdCoordinator:true})).executableProfileVerified,true);
  });
 }
});

test('refuses a wrong hosted byte hash before archive interpretation',async()=>withFixture({},async({buffer,artifact})=>{
 await assert.rejects(verify({...artifact,sha256:'f'.repeat(64)},buffer),{code:'HOSTED_RELEASE_HASH_MISMATCH'});
}));

test('refuses redirect responses and oversized streams',async()=>withFixture({},async({buffer,artifact})=>{
 await assert.rejects(verify(artifact,buffer,async()=>new Response(null,{status:302,headers:{location:origin+'/other.tar.gz'}})),{code:'HOSTED_RELEASE_UNAVAILABLE'});
 await assert.rejects(verify({...artifact,bytes:buffer.length-1},buffer,async()=>new Response(buffer,{status:200})),{code:'HOSTED_RELEASE_SIZE_MISMATCH'});
}));

test('refuses an inventoried package with malformed executable profile',async()=>withFixture({profileChange:profile=>{profile.native=[{path:'untracked',sha256:'f'.repeat(64),size:1}];}},async({buffer,artifact})=>{
 await assert.rejects(verify(artifact,buffer),{code:'HOSTED_RELEASE_NATIVE_INVALID'});
}));

test('refuses symlinks even when archive bytes match the claimed hash',async()=>withFixture({extra:async root=>fs.symlink('runtime/node',path.join(root,'alias'))},async({buffer,artifact})=>{
 await assert.rejects(verify(artifact,buffer),{code:'HOSTED_RELEASE_ENTRY_TYPE'});
}));

test('refuses an extra file absent from the signed tree inventory',async()=>withFixture({extra:async root=>file(root,'extra.txt','untracked')},async({buffer,artifact})=>{
 await assert.rejects(verify(artifact,buffer),{code:'HOSTED_RELEASE_CONTENT_DRIFT'});
}));

test('refuses a nonzero hidden tar member after the end marker',async()=>withFixture({},async({buffer,artifact})=>{
 const hidden=gzipSync(Buffer.concat([gunzipSync(buffer),Buffer.from('hidden archive payload')]));
 await assert.rejects(verify({...artifact,bytes:hidden.length,sha256:sha(hidden)},hidden),{code:'HOSTED_RELEASE_TRAILING_DATA'});
}));

test('refuses archive traversal and case-colliding members',async()=>withFixture({},async({buffer,artifact})=>{
 const traversal=renameFirstHeader(buffer,name=>name.replace('src/companion/supervisor-entry.mjs','../outside'));
 await assert.rejects(verify({...artifact,bytes:traversal.length,sha256:sha(traversal)},traversal),{code:'HOSTED_RELEASE_PATH_INVALID'});
 const collision=renameFirstHeader(buffer,name=>name.replace('supervisor-entry.mjs','supervisor-bootstrap.mjs'));
 await assert.rejects(verify({...artifact,bytes:collision.length,sha256:sha(collision)},collision),{code:'HOSTED_RELEASE_PATH_COLLISION'});
}));
