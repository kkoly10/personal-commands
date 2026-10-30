import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {generateKeyPairSync,sign} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {canonical,verifyOffer,UPDATE_CHANNEL,PROTOTYPE_MARKER} from '../src/updates/prototype-manifest.mjs';

function signedOffer(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),now=Date.now(),digest='a'.repeat(64),origin='http://127.0.0.1:43123';
 const manifest={schema:1,kind:'owned-fixture-mjs-v1',channel:UPDATE_CHANNEL,accountId:'fixture-account',deviceIds:['fixture-device'],releaseId:'v2',sequence:2,issuedAt:now-1000,expiresAt:now+60000,protocolVersion:1,stateVersion:1,requiredCapabilities:['commands'],artifacts:[{platform:process.platform,arch:process.arch,sha256:digest,bytes:100,url:origin+'/artifacts/'+digest+'.mjs'}]};
 const envelope=value=>{const payload=Buffer.from(canonical(value));return {keyId:'fixture-key',payload:payload.toString('base64'),signature:sign(null,payload,privateKey).toString('base64')};};
 return {manifest,envelope,context:{keys:new Map([['fixture-key',publicKey]]),accountId:manifest.accountId,deviceId:manifest.deviceIds[0],platform:process.platform,arch:process.arch,origin,now}};
}

test('signed string artifact fields retain the exact selected artifact',()=>{
 const {manifest,envelope,context}=signedOffer();assert.deepEqual(verifyOffer(envelope(manifest),context).artifact,manifest.artifacts[0]);
});

for(const field of ['sha256','url'])test('signed '+field+' must be a string rather than a coercible array',()=>{
 const {manifest,envelope,context}=signedOffer();manifest.artifacts[0][field]=[manifest.artifacts[0][field]];
 assert.throws(()=>verifyOffer(envelope(manifest),context),{code:'UPDATE_ARTIFACT_INVALID'});
});

async function runDemo(t,mode){
 const temp=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(temp,'pc-update-demo-regression-')),out=path.join(root,'evidence.json'),capture=path.join(root,'fixture-roots.jsonl'),preload=path.join(root,'fault.mjs');
 const supervisorUrl=new URL('../src/updates/prototype-supervisor.mjs',import.meta.url).href;
 await fs.writeFile(preload,`import fs from 'node:fs/promises';
import net from 'node:net';
import {PrototypeUpdateSupervisor} from ${JSON.stringify(supervisorUrl)};
const init=PrototypeUpdateSupervisor.prototype.init;
PrototypeUpdateSupervisor.prototype.init=async function(...args){await fs.appendFile(${JSON.stringify(capture)},JSON.stringify(this.root)+'\\n');return init.apply(this,args);};
if(['preflight-failure','bootstrap-failure','gate-timeout'].includes(${JSON.stringify(mode)})){
 const start=PrototypeUpdateSupervisor.prototype.start;
 PrototypeUpdateSupervisor.prototype.start=async function(descriptor,...args){const version=JSON.parse(Buffer.from(descriptor.envelope.payload,'base64')).releaseId;if(${JSON.stringify(mode)}==='bootstrap-failure'&&version==='v1')throw Object.assign(Error('DEMO_TEST_BOOTSTRAP_FAILURE'),{code:'DEMO_TEST_BOOTSTRAP_FAILURE'});if(version==='v2'){if(${JSON.stringify(mode)}==='gate-timeout')await new Promise(resolve=>setTimeout(resolve,6500));else throw Object.assign(Error('DEMO_TEST_PREFLIGHT_FAILURE'),{code:'DEMO_TEST_PREFLIGHT_FAILURE'});}return start.call(this,descriptor,...args);};
}
if(${JSON.stringify(mode)}==='gate-not-reached'){
 const activate=PrototypeUpdateSupervisor.prototype.activate;
 PrototypeUpdateSupervisor.prototype.activate=function(...args){return this.journal?.highestSequence===2?Promise.resolve(this.status()):activate.apply(this,args);};
}
if(${JSON.stringify(mode)}==='cleanup-failure'){
 const close=net.Server.prototype.close;let injected=false;
 net.Server.prototype.close=function(...args){const result=close.apply(this,args);if(!injected){injected=true;throw Object.assign(Error('DEMO_TEST_TRANSPORT_CLEANUP_FAILURE'),{code:'DEMO_TEST_TRANSPORT_CLEANUP_FAILURE'});}return result;};
}
if(${JSON.stringify(mode)}==='claim-failure'){
 const unlink=fs.unlink;
 fs.unlink=async function(file,...args){if(String(file).endsWith('.claim'))throw Object.assign(Error('DEMO_TEST_CLAIM_RELEASE_FAILURE'),{code:'DEMO_TEST_CLAIM_RELEASE_FAILURE'});return unlink.call(this,file,...args);};
}
`);
 t.after(async()=>{
  const fixtures=await fs.readFile(capture,'utf8').then(text=>text.trim().split('\n').filter(Boolean).map(JSON.parse),error=>{if(error.code==='ENOENT')return [];throw error;});
  for(const fixture of fixtures){
   const actual=await fs.realpath(fixture).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(!actual)continue;
   assert.equal(path.dirname(actual),temp);assert(path.basename(actual).startsWith('pc-update-fixture-'));assert.equal(await fs.readFile(path.join(actual,'.prototype-only'),'utf8'),PROTOTYPE_MARKER);
   await fs.rm(actual,{recursive:true,force:true,maxRetries:10,retryDelay:50});
  }
  assert.equal(path.dirname(root),temp);assert(path.basename(root).startsWith('pc-update-demo-regression-'));await fs.rm(root,{recursive:true,force:true});
 });
 const result=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,fileURLToPath(new URL('../scripts/prototype-account-updates.mjs',import.meta.url)),'--expected-hostname',os.hostname(),'--out',out],{encoding:'utf8',timeout:15000,windowsHide:true});
 assert.equal(result.error,undefined,result.stderr);assert.equal(result.signal,null,result.stderr);
 assert.equal(await fs.lstat(out).then(()=>true,()=>false),true,result.stderr);
 return {result,record:JSON.parse(await fs.readFile(out,'utf8')),claimExists:await fs.lstat(out+'.claim').then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})};
}

test('demo preflight rejection records failure and reaches all fixture cleanup',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,'preflight-failure');assert.equal(result.status,1);assert.equal(record.status,'failed');assert.equal(record.failure.code,'DEMO_TEST_PREFLIGHT_FAILURE');assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,false);
});

test('demo bootstrap rejection still closes the channel and removes its fixture root',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,'bootstrap-failure');assert.equal(result.status,1);assert.equal(record.status,'failed');assert.equal(record.failure.code,'DEMO_TEST_BOOTSTRAP_FAILURE');assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,false);
});

for(const mode of ['gate-not-reached','gate-timeout'])test('demo '+mode+' records a bounded failure and cleans up',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,mode);assert.equal(result.status,1);assert.equal(record.status,'failed');assert.equal(record.failure.message,mode==='gate-timeout'?'DEMO_ACTIVATION_GATE_TIMEOUT':'DEMO_ACTIVATION_GATE_NOT_REACHED');assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,false);
});

test('demo continues remaining cleanup after a transport cleanup error',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,'cleanup-failure');assert.equal(result.status,1);assert.equal(record.status,'failed');assert.equal(record.cleanup.error,'DEMO_TEST_TRANSPORT_CLEANUP_FAILURE');assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,false);
});

test('demo preserves its claim and records failure when releasing the claim fails',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,'claim-failure');assert.equal(result.status,1);assert.equal(record.status,'failed');assert.equal(record.cleanup.error,'DEMO_TEST_CLAIM_RELEASE_FAILURE');assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,true);
});

test('normal demo still proves continuity, two effects and complete cleanup',{timeout:18000},async t=>{
 const {result,record,claimExists}=await runDemo(t,'normal');assert.equal(result.status,0);assert.equal(record.status,'passed');assert.equal(record.connection.sameConnection,true);assert.equal(record.connection.sameSupervisor,true);assert.equal(record.connection.workerChanged,true);assert.equal(record.connection.unexpectedClosures,0);assert.equal(record.observedEffects.length,2);assert.equal(record.cleanup.fixtureDirectoryAbsent,true);assert.equal(record.cleanup.remainingFixtureChildren,0);assert.equal(claimExists,false);
});
