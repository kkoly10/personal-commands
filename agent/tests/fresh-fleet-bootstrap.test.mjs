import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {inventory,sha256} from '../src/installation/release-kit.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {provisionFreshFleetBootstrap,freshFleetTrust,freshFleetIntentFile} from '../src/companion/fresh-fleet-bootstrap.mjs';
import {loadInstalledHostConfig,installedHostBootstrapFile} from '../src/companion/bootstrap-config.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';

const sourceCommit='b'.repeat(40),origin='https://personal-commands-connection.vercel.app';
const write=async(root,name,value)=>{const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,value,{mode:0o600});};
async function fixture(t){
 const root=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'pc-fresh-fleet-'));t.after(async()=>{assert.equal(path.dirname(root),await fs.realpath(os.tmpdir()));assert(path.basename(root).startsWith('pc-fresh-fleet-'));await fs.rm(root,{recursive:true,force:true});});
 const input=path.join(root,'package'),builds=path.join(root,'builds'),state=path.join(root,'state');for(const directory of [input,builds,state,path.join(state,'runtime')])await fs.mkdir(directory,{mode:0o700});
 await write(input,'src/devices/runtime-child.mjs','// inert fixture only\n');await write(input,'runtime/node.exe','inert synthetic runtime');await write(input,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit,platform:'win32',arch:'x64'}));
 const hashes={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const value='inert '+name;await write(input,'bin/windows/'+name,value);hashes[name]=sha256(value);}await write(input,'bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:hashes}));
 const files=await inventory(input);await write(input,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
 const built=await prepareExecutableReleasePackage(input,{directory:builds,sourceCommit,platform:'win32',arch:'x64'}),{publicKey,privateKey}=generateKeyPairSync('ed25519');
 const config={stateDir:path.join(state,'runtime'),deviceConnectionStateDir:state,platform:'win32',arch:'x64',hostname:'Owned synthetic fixture',deviceAuthorityKey:'owned-fresh-bootstrap:'+randomUUID(),killSwitchFile:path.join(state,'runtime','STOP')};
 const connection={url:origin,deviceId:randomUUID(),token:'synthetic-device-credential-never-a-real-token'},enrollment={enrolled:true,deviceId:connection.deviceId};
 const publicTrust={schemaVersion:1,kind:'personal-commands-release-trust-v1',serviceOrigin:origin,channel:'owner-development',keys:{fixture:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:[origin]},now=Date.now();
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'fresh-owner-release',sourceCommit,sequence:1,channel:publicTrust.channel,accountId:'a'.repeat(64),deviceIds:[connection.deviceId],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:'x64',format:'tar.gz',url:origin+'/releases/owned.tar.gz',bytes:1,sha256:'c'.repeat(64),treeDigest:built.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]};
 const tools=[{name:'system.health',description:'Owned synthetic metadata only',inputSchema:{type:'object',properties:{},additionalProperties:false}}],calls=[];let offered=manifest;
 const request=async(_connection,route,{body}={})=>{calls.push({route,body});if(route.endsWith('/announce')){assert.equal(body.session.length,36);return {announced:true};}const envelope=signReleaseOffer(offered,{keyId:'fixture',privateKey});return {assigned:true,envelope,digest:sha256(Buffer.from(envelope.payload,'base64')),sourceCommit:offered.sourceCommit,sequence:offered.sequence};};
 const options={config,connectionStateDir:state,enrollment,installedRoot:built.root,tools,publicTrust,readConnection:async()=>connection,request};
 return {root,state,config,connection,enrollment,built,manifest,publicTrust,privateKey,tools,calls,options,setManifest:value=>{offered=value;}};
}
test('new enrollment provisions verified account/device-bound updater trust with no permissions or code-root changes',async t=>{
 const f=await fixture(t),full=path.join(f.config.stateDir,'full-control.json');await fs.writeFile(full,'synthetic owner selection retained',{mode:0o600});const before=await fs.readFile(full);
 const result=await provisionFreshFleetBootstrap(f.options);assert.equal(result.configured,true);assert.equal(result.fullControlChanged,false);assert.equal(result.administratorEnrollmentChanged,false);assert.equal(result.codeRootReplaced,false);
 assert.deepEqual(await fs.readFile(full),before);assert.equal(f.calls.length,2);assert.ok(f.calls[0].route.endsWith('/announce'));assert.ok(f.calls[1].route.includes('/release?session='+f.calls[0].body.session));
 const text=await fs.readFile(installedHostBootstrapFile(f.config),'utf8');assert.ok(!text.includes(f.connection.token));assert.ok(!text.includes('PRIVATE KEY'));
 const loaded=await loadInstalledHostConfig(f.config,{readConnection:async()=>f.connection});assert.equal(loaded.connection.deviceId,f.connection.deviceId);assert.equal(loaded.releaseTrust.accountId,f.manifest.accountId);assert.equal(loaded.initialRelease.root,f.built.root);
});
test('existing enrollment, existing bootstrap or prior watermark are never rewritten or announced',async t=>{
 const f=await fixture(t);assert.equal((await provisionFreshFleetBootstrap({...f.options,enrollment:{alreadyConnected:true,deviceId:f.connection.deviceId}})).reasonCode,'EXISTING_ENROLLMENT_UNCHANGED');assert.equal(f.calls.length,0);
 await fs.mkdir(path.dirname(installedHostBootstrapFile(f.config)),{recursive:true,mode:0o700});await fs.writeFile(installedHostBootstrapFile(f.config),'retain existing bootstrap bytes',{mode:0o600});
 assert.equal((await provisionFreshFleetBootstrap(f.options)).reasonCode,'EXISTING_FLEET_BOOTSTRAP_UNCHANGED');assert.equal(await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),'retain existing bootstrap bytes');assert.equal(f.calls.length,0);
 await fs.unlink(installedHostBootstrapFile(f.config));await fs.writeFile(path.join(f.state,'release-channel.json'),'retain prior watermark',{mode:0o600});await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'FLEET_FRESH_PRIOR_SELECTION_EXISTS'});assert.equal(f.calls.length,0);
});
test('an already running executor, observed worker or active owner stop prevents session supersession',async t=>{
 const f=await fixture(t),authority=new DeviceAuthority(f.config);await authority.acquire();try{await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'DEVICE_AUTHORITY_BUSY'});}finally{await authority.release();}assert.equal(f.calls.length,0);
 await fs.writeFile(path.join(f.state,'connection-status.json'),'{}',{mode:0o600});await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'FLEET_FRESH_WORKER_ALREADY_OBSERVED'});assert.equal(f.calls.length,0);await fs.unlink(path.join(f.state,'connection-status.json'));
 await fs.writeFile(f.config.killSwitchFile,'synthetic owner stop');await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'FLEET_FRESH_OWNER_CONTROL_ACTIVE'});assert.equal(f.calls.length,0);assert.equal(await fs.readFile(f.config.killSwitchFile,'utf8'),'synthetic owner stop');
});
test('a globally untrusted signer, other device audience or stale installed tree cannot configure initial selection',async t=>{
 const f=await fixture(t),other=generateKeyPairSync('ed25519');
 await assert.rejects(provisionFreshFleetBootstrap({...f.options,publicTrust:{...f.publicTrust,keys:{fixture:other.publicKey.export({type:'spki',format:'pem'})}}}),{code:'RELEASE_SIGNATURE_INVALID'});assert.equal(await fs.access(installedHostBootstrapFile(f.config)).then(()=>true,()=>false),false);
 const otherAudience=await fixture(t);otherAudience.setManifest({...otherAudience.manifest,deviceIds:[randomUUID()]});await assert.rejects(provisionFreshFleetBootstrap(otherAudience.options),{code:'RELEASE_DEVICE_MISMATCH'});
 const stale=await fixture(t);stale.setManifest({...stale.manifest,sourceCommit:'d'.repeat(40)});await assert.rejects(provisionFreshFleetBootstrap(stale.options),{code:'FLEET_FRESH_PACKAGE_STALE'});assert.equal(await fs.access(installedHostBootstrapFile(stale.config)).then(()=>true,()=>false),false);
});
test('a lost fresh announce resumes the same durable device/root/session without repeating enrollment',async t=>{
 const f=await fixture(t),sessions=[];let first=true;
 const request=async(connection,route,options)=>{if(route.endsWith('/announce')){sessions.push(options.body.session);if(first){first=false;throw Object.assign(Error('owned lost metadata acknowledgement'),{code:'DEVICE_NETWORK_TIMEOUT'});}}return f.options.request(connection,route,options);};
 await assert.rejects(provisionFreshFleetBootstrap({...f.options,request}),{code:'DEVICE_NETWORK_TIMEOUT'});
 const before=JSON.parse(await fs.readFile(freshFleetIntentFile(f.state),'utf8'));assert.equal(before.phase,'announcing');assert.ok(!JSON.stringify(before).includes(f.connection.token));
 await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'FLEET_FRESH_RESUME_REQUIRED'});
 const configured=await provisionFreshFleetBootstrap({...f.options,request,enrollment:undefined,resume:true});assert.equal(configured.configured,true);assert.deepEqual(sessions,[before.session,before.session]);
 const after=JSON.parse(await fs.readFile(freshFleetIntentFile(f.state),'utf8'));assert.equal(after.session,before.session);assert.equal(after.phase,'configured');
});
test('fresh resume is bound to its original package, trust, connection and absence of a running worker',async t=>{
 const f=await fixture(t);await assert.rejects(provisionFreshFleetBootstrap({...f.options,resume:true,enrollment:undefined}),{code:'FLEET_FRESH_INTENT_REQUIRED'});
 await assert.rejects(provisionFreshFleetBootstrap({...f.options,request:async()=>{throw Object.assign(Error(),{code:'DEVICE_NETWORK_TIMEOUT'});}}),{code:'DEVICE_NETWORK_TIMEOUT'});
 await assert.rejects(provisionFreshFleetBootstrap({...f.options,resume:true,readConnection:async()=>({...f.connection,token:'different-synthetic-device-token-credential'})}),{code:'FLEET_FRESH_INTENT_MISMATCH'});
 await fs.writeFile(path.join(f.state,'connection-status.json'),'{}',{mode:0o600});await assert.rejects(provisionFreshFleetBootstrap({...f.options,resume:true}),{code:'FLEET_FRESH_WORKER_ALREADY_OBSERVED'});
});
test('a committed bootstrap with a lost final local receipt reconciles without another announce or release selection',async t=>{
 const f=await fixture(t),rename=fs.rename.bind(fs),intentFile=freshFleetIntentFile(f.state);let injected=false;
 fs.rename=async(from,to)=>{if(to===intentFile){const value=JSON.parse(await fs.readFile(from,'utf8'));if(value.phase==='configured'&&!injected){injected=true;throw Object.assign(Error(),{code:'OWNED_FINAL_RECEIPT_FAILURE'});}}return rename(from,to);};
 try{await assert.rejects(provisionFreshFleetBootstrap(f.options),{code:'OWNED_FINAL_RECEIPT_FAILURE'});}finally{fs.rename=rename;}
 assert.equal(injected,true);const bootstrap=await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),calls=f.calls.length;
 const result=await provisionFreshFleetBootstrap({...f.options,enrollment:undefined,resume:true});assert.equal(result.configured,true);assert.equal(f.calls.length,calls);assert.equal(await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),bootstrap);
});
test('bundled updater trust rejects private keys, changed service origins and accidental owner credentials',()=>{
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),valid={schemaVersion:1,kind:'personal-commands-release-trust-v1',serviceOrigin:origin,channel:'owner-development',keys:{fixture:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:[origin]};
 assert.equal(freshFleetTrust(valid).keys.get('fixture').asymmetricKeyType,'ed25519');
 for(const change of [{keys:{fixture:privateKey.export({type:'pkcs8',format:'pem'})}},{serviceOrigin:'https://foreign.invalid'},{artifactOrigins:['https://foreign.invalid']},{owner:'synthetic accidental credential'}])assert.throws(()=>freshFleetTrust({...valid,...change}),{code:'FLEET_BUNDLED_TRUST_INVALID'});
});
