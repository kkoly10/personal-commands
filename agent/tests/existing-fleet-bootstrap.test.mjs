import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {inventory,sha256} from '../src/installation/release-kit.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {installedHostBootstrapFile,loadInstalledHostConfig} from '../src/companion/bootstrap-config.mjs';
import {provisionExistingFleetBootstrap,rollbackUnstartedExistingFleetBootstrap} from '../src/companion/existing-fleet-bootstrap.mjs';
import {parseExistingFleetAdoptionArgs,adoptExistingFleetMain} from '../scripts/adopt-existing-fleet.mjs';
import {parseMacColdAdoptionArgs,assertStoppedMacColdService,macColdAdoptionMain} from '../scripts/mac-cold-fleet-adoption.mjs';
import {parseWindowsColdBootstrapArgs,windowsColdBootstrapMain} from '../scripts/windows-cold-fleet-bootstrap.mjs';

const sourceCommit='b'.repeat(40),origin='https://personal-commands-connection.vercel.app',accountId='a'.repeat(64);
async function write(root,name,content){const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,content,{mode:0o600});}
async function fixture(t,platform='win32'){
 const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'pc-existing-fleet-'));
 t.after(async()=>{assert.equal(path.dirname(root),parent);assert(path.basename(root).startsWith('pc-existing-fleet-'));await fs.rm(root,{recursive:true,force:true});});
 const input=path.join(root,'package'),builds=path.join(root,'builds'),state=path.join(root,'connection'),runtime=path.join(root,'runtime');
 for(const directory of [input,builds,state,runtime])await fs.mkdir(directory,{mode:0o700});
 await write(input,'src/devices/runtime-child.mjs','// inert fixture, never executed\n');await write(input,platform==='win32'?'runtime/node.exe':'runtime/node','inert bundled runtime');
 await write(input,'COMPANION.json',JSON.stringify({schemaVersion:1,sourceCommit,platform,arch:'x64'}));
 if(platform==='win32'){
  const hashes={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const value='inert '+name;await write(input,'bin/windows/'+name,value);hashes[name]=sha256(value);}
  await write(input,'bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:hashes}));
 }else if(platform==='darwin'){
  for(const [binary,meta,source,version] of [['komlan-ax','native-build.json','Accessibility.swift',null],['komlan-dialogs','system-dialog-build.json','SystemDialogs.swift',null],['pc-document-ocr','document-ocr-build.json','DocumentOCR.swift',1]]){
   const bytes='inert '+binary,code='// inert '+source;await write(input,'bin/'+binary,bytes);await fs.chmod(path.join(input,'bin/'+binary),0o700);await write(input,'native/'+source,code);
   await write(input,'bin/'+meta,JSON.stringify({...version?{version}:{},binarySha256:sha256(bytes),sourceSha256:sha256(code)}));
  }
  await write(input,'personal-commands','#!/bin/sh\nexit 1\n');await write(input,'Start Personal Commands.command','#!/bin/sh\nexit 1\n');
 }else{
  await write(input,'personal-commands','#!/bin/sh\nexit 1\n');
  for(const name of ['supervisor-entry.mjs','supervisor-bootstrap.mjs','supervisor-handoff.mjs','installed-host.mjs','browser-installed-entry.mjs'])await write(input,'src/companion/'+name,'// inert browser host fixture\n');
 }
 const files=await inventory(input);await write(input,'RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
 const built=await prepareExecutableReleasePackage(input,{directory:builds,sourceCommit,platform,arch:'x64'}),{publicKey,privateKey}=generateKeyPairSync('ed25519');
 const publicTrust={schemaVersion:1,kind:'personal-commands-release-trust-v1',serviceOrigin:origin,channel:'owner-development',keys:{fixture:publicKey.export({type:'spki',format:'pem'})},artifactOrigins:[origin]};
 const connection={url:origin,deviceId:randomUUID(),token:'synthetic-existing-device-credential-never-a-real-token'},now=Date.now();
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'owned-existing-release',sourceCommit,sequence:1,channel:publicTrust.channel,accountId,deviceIds:[connection.deviceId],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform,arch:'x64',format:'tar.gz',url:origin+'/releases/owned.tar.gz',bytes:1,sha256:'c'.repeat(64),treeDigest:built.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]};
 const sign=value=>signReleaseOffer(value,{keyId:'fixture',privateKey}),runtimeRole=platform==='linux'?'browser-only-worker':'desktop';
 const config={stateDir:runtime,deviceConnectionStateDir:state,platform,arch:'x64',runtimeRole,killSwitchFile:path.join(runtime,'STOP')};
 const nativePins=platform==='darwin'?{root:input,files:JSON.parse(await fs.readFile(path.join(built.root,'EXECUTABLE.json'),'utf8')).native}:null;
 const options={config,connectionStateDir:state,installedRoot:built.root,envelope:sign(manifest),accountId,nativePins,runtimeRole,publicTrust,readConnection:async()=>({...connection})};
 await write(state,'connection-status.json',JSON.stringify({state:'connected',session:'historical legacy observation'}));
 return {root,input,state,runtime,config,built,connection,publicTrust,privateKey,manifest,sign,options};
}
const absent=file=>fs.access(file).then(()=>false,error=>{if(error.code==='ENOENT')return true;throw error;});

test('existing identity adopts an exact signed prepared tree while retaining legacy observation, permissions and receipts',async t=>{
 const f=await fixture(t),preserved={'full-control.json':'existing Full selection','maintenance-executor.json':'existing administrator enrollment','idempotency.jsonl':'existing operation receipts','PRIVATE_REMOTE.json':JSON.stringify({version:1,active:false,epoch:9})};
 for(const [name,value]of Object.entries(preserved))await write(f.runtime,name,value);
 const observation=await fs.readFile(path.join(f.state,'connection-status.json'));
 const result=await provisionExistingFleetBootstrap(f.options);assert.equal(result.configured,true);assert.equal(result.alreadyConfigured,false);assert.equal(result.serviceStarted,false);assert.equal(result.fullControlChanged,false);assert.equal(result.administratorEnrollmentChanged,false);assert.equal(result.codeRootReplaced,false);
 for(const [name,value]of Object.entries(preserved))assert.equal(await fs.readFile(path.join(f.runtime,name),'utf8'),value);
 assert.deepEqual(await fs.readFile(path.join(f.state,'connection-status.json')),observation);assert.equal(await absent(path.join(f.state,'fresh-fleet-bootstrap.json')),true);assert.equal(await absent(path.join(f.state,'release-channel.json')),true);
 const text=await fs.readFile(installedHostBootstrapFile(f.config),'utf8');assert.equal(text.includes(f.connection.token),false);assert.equal(text.includes('PRIVATE KEY'),false);
 if(process.platform!=='win32')assert.equal((await fs.stat(installedHostBootstrapFile(f.config))).mode&0o777,0o600);
 const loaded=await loadInstalledHostConfig(f.config,{readConnection:async()=>f.connection});assert.equal(loaded.connection.deviceId,f.connection.deviceId);assert.equal(loaded.releaseTrust.accountId,accountId);assert.equal(loaded.initialRelease.root,f.built.root);
 const again=await provisionExistingFleetBootstrap(f.options);assert.equal(again.alreadyConfigured,true);assert.equal(await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),text);
 await assert.rejects(provisionExistingFleetBootstrap({...f.options,envelope:f.sign({...f.manifest,sequence:2})}),{code:'FLEET_EXISTING_BOOTSTRAP_MISMATCH'});assert.equal(await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),text);
});

test('a running old worker holding real device authority prevents adoption and any bootstrap write',async t=>{
 const f=await fixture(t),old=new DeviceAuthority(f.config);await old.acquire();
 try{await assert.rejects(provisionExistingFleetBootstrap(f.options),{code:'DEVICE_AUTHORITY_BUSY'});}finally{await old.release();}
 assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
});

test('prior update selection, custody, dispatch and fresh-enrollment intent remain intact and block adoption',async t=>{
 for(const name of ['release-channel.json','supervisor-handoff.json','fresh-fleet-bootstrap.json','runtime-dispatch/receipt.json','runtime-custody/receipt.json']){
  const f=await fixture(t);await write(f.state,name,'retained prior history');await assert.rejects(provisionExistingFleetBootstrap(f.options));assert.equal(await fs.readFile(path.join(f.state,name),'utf8'),'retained prior history');assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 }
 const f=await fixture(t);await write(f.runtime,'fleet-updater/staging/receipt.json','retained staging history');await assert.rejects(provisionExistingFleetBootstrap(f.options),{code:'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'});
});

test('Stop, Private Human, paused connection and malformed or active remote privacy are preserved and block admission',async t=>{
 for(const [where,name,value]of [['runtime','STOP','owner stop'],['runtime','PRIVATE_HUMAN','owner privacy'],['state','CONNECTION_PAUSED','owner disconnect'],['runtime','PRIVATE_REMOTE.json','invalid privacy'],['runtime','PRIVATE_REMOTE.json',JSON.stringify({version:1,active:true,epoch:3})]]){
  const f=await fixture(t);await write(f[where],name,value);await assert.rejects(provisionExistingFleetBootstrap(f.options));assert.equal(await fs.readFile(path.join(f[where],name),'utf8'),value);assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 }
});

test('untrusted signer, account, audience, service and expired offer cannot adopt an existing identity',async t=>{
 const f=await fixture(t),other=generateKeyPairSync('ed25519');
 const cases=[
  [{publicTrust:{...f.publicTrust,keys:{fixture:other.publicKey.export({type:'spki',format:'pem'})}}},'RELEASE_SIGNATURE_INVALID'],
  [{accountId:'d'.repeat(64)},'RELEASE_ACCOUNT_MISMATCH'],
  [{envelope:f.sign({...f.manifest,deviceIds:[randomUUID()]})},'RELEASE_DEVICE_MISMATCH'],
  [{envelope:f.sign({...f.manifest,deviceIds:[f.connection.deviceId,randomUUID()]})},'FLEET_EXISTING_EXACT_DEVICE_REQUIRED'],
  [{readConnection:async()=>({...f.connection,url:'https://foreign.invalid'})},'FLEET_EXISTING_CONNECTION_MISMATCH'],
  [{envelope:f.sign({...f.manifest,issuedAt:Date.now()-10000,expiresAt:Date.now()-1000})},'RELEASE_EXPIRED']
 ];
 for(const [change,code]of cases){await assert.rejects(provisionExistingFleetBootstrap({...f.options,...change}),{code});assert.equal(await absent(installedHostBootstrapFile(f.config)),true);}
});

test('source/tree mismatch, drift and an uninventoried executable package cannot be bootstrapped',async t=>{
 const f=await fixture(t);await assert.rejects(provisionExistingFleetBootstrap({...f.options,envelope:f.sign({...f.manifest,sourceCommit:'d'.repeat(40)})}),{code:'RELEASE_CONTENT_MISMATCH'});
 await assert.rejects(provisionExistingFleetBootstrap({...f.options,installedRoot:f.input}));assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 await fs.appendFile(path.join(f.built.root,'src/devices/runtime-child.mjs'),'// drift');await assert.rejects(provisionExistingFleetBootstrap(f.options),{code:'RELEASE_CONTENT_DRIFT'});assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
});

test('Mac adoption requires the exact retained trusted native tree, and Linux requires browser-only role',async t=>{
 const mac=await fixture(t,'darwin');await assert.rejects(provisionExistingFleetBootstrap({...mac.options,nativePins:null}),{code:'RELEASE_NATIVE_PINS_REQUIRED'});
 const changed=structuredClone(mac.options.nativePins);changed.files[0].sha256='0'.repeat(64);await assert.rejects(provisionExistingFleetBootstrap({...mac.options,nativePins:changed}),{code:'RELEASE_NATIVE_PIN_MISMATCH'});
 assert.equal((await provisionExistingFleetBootstrap(mac.options)).configured,true);
 const linux=await fixture(t,'linux');await assert.rejects(provisionExistingFleetBootstrap({...linux.options,runtimeRole:'desktop'}),{code:'FLEET_EXISTING_CONFIGURATION_INVALID'});
 const result=await provisionExistingFleetBootstrap(linux.options);assert.equal(result.runtimeRole,'browser-only-worker');
 const loaded=await loadInstalledHostConfig(linux.config,{readConnection:async()=>linux.connection});assert.equal(loaded.runtimeRole,'browser-only-worker');
});

test('connection identity or owner controls changing during verification prevent publication',async t=>{
 const f=await fixture(t);let calls=0;
 await assert.rejects(provisionExistingFleetBootstrap({...f.options,readConnection:async()=>++calls===1?f.connection:{...f.connection,token:undefined}}),{code:'FLEET_EXISTING_CONNECTION_CHANGED'});assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 calls=0;await assert.rejects(provisionExistingFleetBootstrap({...f.options,readConnection:async()=>{if(++calls===2)await write(f.runtime,'STOP','owner stop during verification');return f.connection;}}),{code:'FLEET_EXISTING_OWNER_CONTROL_ACTIVE'});assert.equal(await fs.readFile(f.config.killSwitchFile,'utf8'),'owner stop during verification');assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
});

test('an interrupted publication reconciles its existing bytes without replacing a different bootstrap',async t=>{
 const f=await fixture(t),link=fs.link.bind(fs);let injected=false;
 fs.link=async(from,to)=>{await link(from,to);if(to===installedHostBootstrapFile(f.config)&&!injected){injected=true;throw Object.assign(Error(),{code:'OWNED_LOST_PUBLICATION_RESULT'});}};
 try{await assert.rejects(provisionExistingFleetBootstrap(f.options),{code:'OWNED_LOST_PUBLICATION_RESULT'});}finally{fs.link=link;}
 const before=await fs.readFile(installedHostBootstrapFile(f.config),'utf8');assert.equal((await provisionExistingFleetBootstrap(f.options)).alreadyConfigured,true);assert.equal(await fs.readFile(installedHostBootstrapFile(f.config),'utf8'),before);
 const other=await fixture(t);await write(other.runtime,'fleet-updater/bootstrap.json','retain foreign bootstrap');await assert.rejects(provisionExistingFleetBootstrap(other.options));assert.equal(await fs.readFile(installedHostBootstrapFile(other.config),'utf8'),'retain foreign bootstrap');
});

test('Windows cold bootstrap preflight, commit and unstarted rollback retain the old connection and owner state',async t=>{
 const f=await fixture(t,'win32'),offer=path.join(f.root,'offer.json');await fs.writeFile(offer,JSON.stringify(f.options.envelope),{mode:0o600});
 const args=['--offer',offer,'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role','desktop'];
 const invoke=(mode,expected)=>windowsColdBootstrapMain(['--mode',mode,...args,...(expected?['--expected-bootstrap-sha256',expected]:[])],{platform:'win32',loadConfiguration:async()=>({...f.config}),readExistingConnection:async()=>({...f.connection}),publicTrust:f.publicTrust});
 const originalStatus=await fs.readFile(path.join(f.state,'connection-status.json'));
 const protectedState={'full-control.json':'existing Full','maintenance-executor.json':'existing administrator','idempotency.jsonl':'existing effect receipts'};
 for(const [name,value]of Object.entries(protectedState))await write(f.runtime,name,value);
 const preflight=await invoke('preflight');assert.equal(preflight.preflight,true);assert.equal(preflight.configured,false);assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 const committed=await invoke('commit');assert.equal(committed.configured,true);assert.equal(committed.bootstrapSha256,preflight.bootstrapSha256);assert.equal(committed.treeDigest,f.built.treeDigest);
 const bootstrap=await fs.readFile(installedHostBootstrapFile(f.config));
 const rolled=await invoke('rollback',preflight.bootstrapSha256);assert.equal(rolled.rolledBack,true);assert.equal(rolled.serviceStarted,false);
 assert.equal(await absent(installedHostBootstrapFile(f.config)),true);assert.deepEqual(await fs.readFile(path.join(f.runtime,'fleet-updater','bootstrap.rollback-'+preflight.bootstrapSha256+'.json')),bootstrap);
 assert.deepEqual(await fs.readFile(path.join(f.state,'connection-status.json')),originalStatus);
 for(const [name,value]of Object.entries(protectedState))assert.equal(await fs.readFile(path.join(f.runtime,name),'utf8'),value);
 assert.equal((await invoke('rollback',preflight.bootstrapSha256)).alreadyRolledBack,true);
});

test('Windows cold rollback refuses evidence that the supervised host might have started work',async t=>{
 const f=await fixture(t,'win32'),offer=path.join(f.root,'offer.json');await fs.writeFile(offer,JSON.stringify(f.options.envelope),{mode:0o600});
 const args=['--offer',offer,'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role','desktop'];
 const invoke=(mode,expected)=>windowsColdBootstrapMain(['--mode',mode,...args,...(expected?['--expected-bootstrap-sha256',expected]:[])],{platform:'win32',loadConfiguration:async()=>({...f.config}),readExistingConnection:async()=>({...f.connection}),publicTrust:f.publicTrust});
 const committed=await invoke('commit'),bootstrap=await fs.readFile(installedHostBootstrapFile(f.config));
 await write(f.state,'release-channel.json','retained possible selection');
 await assert.rejects(invoke('rollback',committed.bootstrapSha256),{code:'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'});
 assert.deepEqual(await fs.readFile(installedHostBootstrapFile(f.config)),bootstrap);
 await fs.unlink(path.join(f.state,'release-channel.json'));
 await write(f.state,'runtime-dispatch/receipt.json','retained possible dispatch');
 await assert.rejects(invoke('rollback',committed.bootstrapSha256),{code:'FLEET_EXISTING_PRIOR_SELECTION_EXISTS'});
 assert.deepEqual(await fs.readFile(installedHostBootstrapFile(f.config)),bootstrap);
});

test('Windows cold bootstrap CLI accepts only its fixed local phases and exact rollback hash',()=>{
 const root=path.resolve(os.tmpdir(),'owned-windows-cold-cli'),base=['--offer',path.join(root,'offer.json'),'--account-id',accountId,'--installed-root',path.join(root,'release'),'--state-dir',path.join(root,'runtime'),'--connection-state-dir',path.join(root,'connection'),'--kill-switch-file',path.join(root,'runtime','STOP'),'--runtime-role','desktop'];
 assert.equal(parseWindowsColdBootstrapArgs(['--mode','preflight',...base],{platform:'win32'}).mode,'preflight');
 for(const args of [[...base],['--mode','retry',...base],['--mode','rollback',...base],['--mode','commit',...base,'--expected-bootstrap-sha256','b'.repeat(64)],['--mode','rollback',...base,'--expected-bootstrap-sha256','bad'],['--mode','preflight','--mode','commit',...base]])assert.throws(()=>parseWindowsColdBootstrapArgs(args,{platform:'win32'}),{code:'WINDOWS_COLD_ADOPTION_USAGE'});
 assert.throws(()=>parseWindowsColdBootstrapArgs(['--mode','preflight',...base],{platform:'darwin'}),{code:'WINDOWS_COLD_ADOPTION_WINDOWS_REQUIRED'});
});

test('adoption CLI requires explicit absolute state/offer paths and platform-specific role and pin inputs',()=>{
 const root=path.resolve(os.tmpdir(),'owned-adoption-cli'),base=['--offer',path.join(root,'offer.json'),'--account-id',accountId,'--installed-root',path.join(root,'release'),'--state-dir',path.join(root,'runtime'),'--connection-state-dir',path.join(root,'connection'),'--kill-switch-file',path.join(root,'runtime','STOP'),'--runtime-role','desktop'];
 assert.equal(parseExistingFleetAdoptionArgs(base,{platform:'win32'})['--account-id'],accountId);
 for(const args of [base.slice(2),[...base,'--offer',path.join(root,'other.json')],[...base,'--native-pins',path.join(root,'pins.json')],[...base,'--clear-history','yes']])assert.throws(()=>parseExistingFleetAdoptionArgs(args,{platform:'win32'}),{code:'FLEET_EXISTING_USAGE'});
 assert.throws(()=>parseExistingFleetAdoptionArgs(base,{platform:'darwin'}),{code:'FLEET_EXISTING_USAGE'});assert.equal(parseExistingFleetAdoptionArgs([...base,'--native-pins',path.join(root,'pins.json')],{platform:'darwin'})['--runtime-role'],'desktop');
 const linux=[...base.slice(0,-1),'browser-only-worker','--connection-file',path.join(root,'connection','device.json')];assert.equal(parseExistingFleetAdoptionArgs(linux,{platform:'linux'})['--runtime-role'],'browser-only-worker');
 assert.throws(()=>parseExistingFleetAdoptionArgs([...base.slice(0,-1),'browser-only-worker','--connection-file',path.join(root,'elsewhere','device.json')],{platform:'linux'}),{code:'FLEET_EXISTING_USAGE'});
});

test('adoption main reads the real bounded offer and configures the verified package without exposing credentials',async t=>{
 const f=await fixture(t,process.platform),offer=path.join(f.root,'public-offer.json'),pins=path.join(f.root,'native-pins.json');await fs.writeFile(offer,JSON.stringify(f.options.envelope),{mode:0o600});
 const args=['--offer',offer,'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role',f.options.runtimeRole];
 if(process.platform==='darwin'){await fs.writeFile(pins,JSON.stringify(f.options.nativePins),{mode:0o600});args.push('--native-pins',pins);}
 if(process.platform==='linux')args.push('--connection-file',path.join(f.state,'device.json'));
 // The ordinary platform configuration/credential loading and a synthetic
 // public signer are substituted; parsing, file reading and adoption are real.
 // The actual command accepts no trust override argument.
 const trustFile=new URL('../protocol/fleet-release-trust.json',import.meta.url),bundled=JSON.parse(await fs.readFile(trustFile,'utf8'));
 const before={AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE};let configurations=0,connections=0;
 await assert.rejects(adoptExistingFleetMain(args,{loadConfiguration:async({runtimeRole})=>{configurations++;assert.equal(runtimeRole,f.options.runtimeRole);assert.equal(process.env.AGENT_STATE_DIR,f.runtime);return {...f.config};},readConnection:async()=>{connections++;return f.connection;}}),{code:'RELEASE_SIGNER_UNTRUSTED'});
 assert.equal(configurations,1);assert.equal(connections,1);assert.deepEqual({AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE},before);assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 assert.notEqual(bundled.keys.fixture,f.publicTrust.keys.fixture);
 const result=await adoptExistingFleetMain(args,{loadConfiguration:async()=>({...f.config}),readConnection:async()=>f.connection,publicTrust:f.publicTrust});
 assert.equal(result.configured,true);assert.equal(result.deviceId,f.connection.deviceId);assert.equal(JSON.stringify(result).includes(f.connection.token),false);assert.equal((await loadInstalledHostConfig(f.config,{readConnection:async()=>f.connection})).initialRelease.root,f.built.root);
 assert.deepEqual({AGENT_STATE_DIR:process.env.AGENT_STATE_DIR,KILL_SWITCH_FILE:process.env.KILL_SWITCH_FILE},before);
});

test('adoption main rejects aliased or overlapping state before its configuration loader can normalize anything',async t=>{
 const f=await fixture(t,process.platform),alias=path.join(f.root,'state-parent-alias');await fs.symlink(f.root,alias,process.platform==='win32'?'junction':'dir');
 const base=['--offer',path.join(f.root,'offer.json'),'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role',f.options.runtimeRole];
 if(process.platform==='darwin')base.push('--native-pins',path.join(f.root,'pins.json'));if(process.platform==='linux')base.push('--connection-file',path.join(f.state,'device.json'));
 let loads=0;const loadConfiguration=async()=>{loads++;throw Error('configuration loader must not run');};
 const aliased=[...base];aliased[aliased.indexOf('--state-dir')+1]=path.join(alias,'runtime');await assert.rejects(adoptExistingFleetMain(aliased,{loadConfiguration}),{code:'FLEET_EXISTING_STATE_INVALID'});assert.equal(loads,0);assert.equal((await fs.lstat(alias)).isSymbolicLink(),true);
 const overlap=[...base];overlap[overlap.indexOf('--state-dir')+1]=f.built.root;await assert.rejects(adoptExistingFleetMain(overlap,{loadConfiguration}),{code:'FLEET_EXISTING_STATE_CODE_OVERLAP'});assert.equal(loads,0);
});

test('adoption main does not repair permissive state directory modes before refusal',{skip:process.platform==='win32'?'POSIX owner/mode checks do not claim Windows ACL qualification':false},async t=>{
 const f=await fixture(t,process.platform);await fs.chmod(f.runtime,0o770);
 const args=['--offer',path.join(f.root,'offer.json'),'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role',f.options.runtimeRole];
 if(process.platform==='darwin')args.push('--native-pins',path.join(f.root,'pins.json'));if(process.platform==='linux')args.push('--connection-file',path.join(f.state,'device.json'));
 let loads=0;await assert.rejects(adoptExistingFleetMain(args,{loadConfiguration:async()=>{loads++;throw Error('must not normalize state');}}),{code:'FLEET_EXISTING_STATE_INVALID'});assert.equal(loads,0);assert.equal((await fs.stat(f.runtime)).mode&0o777,0o770);
});

test('Mac cold preflight verifies exact offer and authority without publishing or clearing retained history',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,'darwin'),retained={'full-control.json':'owner full selection','idempotency.jsonl':'uncertain historical tombstone','documents/read-old/source.pdf':'private captured source'};
 for(const [name,content]of Object.entries(retained))await write(f.runtime,name,content);
 const before=await Promise.all(Object.keys(retained).map(name=>fs.readFile(path.join(f.runtime,name))));
 const result=await provisionExistingFleetBootstrap({...f.options,publish:false});
 assert.equal(result.preflight,true);assert.equal(result.configured,false);assert.match(result.bootstrapSha256,/^[a-f0-9]{64}$/);
 assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 assert.deepEqual(await Promise.all(Object.keys(retained).map(name=>fs.readFile(path.join(f.runtime,name)))),before);
 const held=new DeviceAuthority(f.config);await held.acquire();
 try{await assert.rejects(provisionExistingFleetBootstrap({...f.options,publish:false}),{code:'DEVICE_AUTHORITY_BUSY'});}finally{await held.release();}
});

test('Mac cold rollback retains exact bootstrap bytes and all owner history before any new admission',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,'darwin'),history={'full-control.json':'owner selection','idempotency.jsonl':'old uncertain effect','documents/read-frozen/source.pdf':'private owner document'};
 for(const [name,content]of Object.entries(history))await write(f.runtime,name,content);
 const before=await Promise.all(Object.keys(history).map(name=>fs.readFile(path.join(f.runtime,name))));
 const preflight=await provisionExistingFleetBootstrap({...f.options,publish:false});
 const committed=await provisionExistingFleetBootstrap(f.options);
 assert.equal(committed.bootstrapSha256,preflight.bootstrapSha256);
 const file=installedHostBootstrapFile(f.config),bytes=await fs.readFile(file);
 const result=await rollbackUnstartedExistingFleetBootstrap({...f.options,expectedBootstrapSha256:preflight.bootstrapSha256});
 assert.equal(result.rolledBack,true);assert.equal(result.alreadyRolledBack,false);assert.equal(await absent(file),true);
 assert.deepEqual(await fs.readFile(path.join(f.runtime,'fleet-updater','bootstrap.rollback-'+preflight.bootstrapSha256+'.json')),bytes);
 assert.deepEqual(await Promise.all(Object.keys(history).map(name=>fs.readFile(path.join(f.runtime,name)))),before);
 const again=await rollbackUnstartedExistingFleetBootstrap({...f.options,expectedBootstrapSha256:preflight.bootstrapSha256});assert.equal(again.alreadyRolledBack,true);
});

test('Mac cold rollback accepts an expired retained offer only when exact committed bytes match',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,'darwin');
 const now=Date.now(),envelope=f.sign({...f.manifest,issuedAt:now-1000,expiresAt:now+1200});
 const options={...f.options,envelope},committed=await provisionExistingFleetBootstrap(options);
 await new Promise(resolve=>setTimeout(resolve,1300));
 const rolled=await rollbackUnstartedExistingFleetBootstrap({...options,expectedBootstrapSha256:committed.bootstrapSha256});
 assert.equal(rolled.rolledBack,true);
 assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
});

test('Mac cold rollback refuses a wrong hash, active authority, changed bootstrap or any selection/dispatch/custody/staging evidence',{skip:process.platform!=='darwin'},async t=>{
 for(const changed of ['wrong-hash','changed-offer','active-authority','changed-bootstrap','selection','dispatch','custody','staging','updater-alias']){
  const f=await fixture(t,'darwin'),committed=await provisionExistingFleetBootstrap(f.options),file=installedHostBootstrapFile(f.config),before=await fs.readFile(file);
  const options={...f.options,expectedBootstrapSha256:changed==='wrong-hash'?'0'.repeat(64):committed.bootstrapSha256};
  if(changed==='changed-offer')options.envelope=f.sign({...f.manifest,releaseId:'another-valid-release'});
  let held;
  if(changed==='active-authority'){held=new DeviceAuthority(f.config);await held.acquire();}
  if(changed==='changed-bootstrap')await fs.appendFile(file,' ');
  if(changed==='selection')await write(f.state,'release-channel.json','retained');
  if(changed==='dispatch')await write(f.state,'runtime-dispatch/receipt.json','retained');
  if(changed==='custody')await write(f.state,'runtime-custody/receipt.json','retained');
  if(changed==='staging')await write(f.runtime,'fleet-updater/staging/receipt.json','retained');
  if(changed==='updater-alias'){const updater=path.join(f.runtime,'fleet-updater'),moved=path.join(f.runtime,'updater-retained');await fs.rename(updater,moved);await fs.symlink(moved,updater);}
  try{await assert.rejects(rollbackUnstartedExistingFleetBootstrap(options));}finally{await held?.release();}
  assert.equal(await absent(file),false,changed);assert.deepEqual(await fs.readFile(file),changed==='changed-bootstrap'?Buffer.concat([before,Buffer.from(' ')]):before);
 }
});

test('Mac cold CLI requires exact old identity and stopped LaunchAgent before preflight, commit, rollback',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,'darwin'),oldSource='5'.repeat(40),offer=path.join(f.root,'offer.json'),pins=path.join(f.root,'pins.json');
 await fs.writeFile(offer,JSON.stringify(f.options.envelope),{mode:0o600});await fs.writeFile(pins,JSON.stringify(f.options.nativePins),{mode:0o600});
 const base=['--offer',offer,'--account-id',accountId,'--installed-root',f.built.root,'--state-dir',f.runtime,'--connection-state-dir',f.state,'--kill-switch-file',f.config.killSwitchFile,'--runtime-role','desktop','--native-pins',pins,'--expected-old-source',oldSource,'--expected-old-pid','99999999'];
 assert.throws(()=>parseMacColdAdoptionArgs([...base,'--mode','rollback']),{code:'MAC_COLD_ADOPTION_USAGE'});
 let calls=0;const deps={loadConfiguration:async()=>({...f.config}),readConnection:async()=>f.connection,publicTrust:f.publicTrust,assertStopped:async()=>{calls++;}};
 const preflight=await macColdAdoptionMain([...base,'--mode','preflight'],deps);assert.equal(preflight.configured,false);assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
 const committed=await macColdAdoptionMain([...base,'--mode','commit'],deps);assert.equal(committed.configured,true);assert.equal(committed.bootstrapSha256,preflight.bootstrapSha256);
 const rolled=await macColdAdoptionMain([...base,'--mode','rollback','--expected-bootstrap-sha256',preflight.bootstrapSha256],deps);assert.equal(rolled.rolledBack,true);assert.equal(calls,6);
 await assert.rejects(macColdAdoptionMain([...base,'--mode','commit'],{...deps,assertStopped:async()=>{throw Object.assign(Error(),{code:'MAC_COLD_ADOPTION_SERVICE_ACTIVE'});}}),{code:'MAC_COLD_ADOPTION_SERVICE_ACTIVE'});
 assert.equal(await absent(installedHostBootstrapFile(f.config)),true);
});

test('Mac cold service proof rejects loaded label, old PID and wrong retained source',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,'darwin'),home=path.join(f.root,'home'),plist=path.join(home,'Library','LaunchAgents','com.komlan.computer-agent.plist'),oldSource='5'.repeat(40),oldRoot=path.join(f.root,oldSource),node=path.join(f.root,'node');
 await write(home,'Library/LaunchAgents/com.komlan.computer-agent.plist','test plist');await write(oldRoot,'apps/mcp-http/src/index.mjs','inert old agent');await write(f.root,'node','inert node');
 const run=async(_command,args)=>{if(args[0]==='-extract')return {stdout:args[1]==='ProgramArguments'?JSON.stringify([node,path.join(oldRoot,'apps/mcp-http/src/index.mjs')]):oldRoot};
  throw Object.assign(Error('not found'),{code:113,stderr:'Could not find service "com.komlan.computer-agent" in domain for user gui: '+process.getuid()});};
 const proof=await assertStoppedMacColdService({oldSource,oldPid:99999999},{run,home,uid:process.getuid()});assert.equal(proof.serviceStopped,true);
 await assert.rejects(assertStoppedMacColdService({oldSource:'6'.repeat(40),oldPid:99999999},{run,home,uid:process.getuid()}),{code:'MAC_COLD_ADOPTION_SERVICE_CHANGED'});
 await assert.rejects(assertStoppedMacColdService({oldSource,oldPid:process.pid},{run,home,uid:process.getuid()}),{code:'MAC_COLD_ADOPTION_OLD_PROCESS_ACTIVE'});
 const loaded=async(_command,args)=>args[0]==='-extract'?run(_command,args):{stdout:'loaded'};
 await assert.rejects(assertStoppedMacColdService({oldSource,oldPid:99999999},{run:loaded,home,uid:process.getuid()}),{code:'MAC_COLD_ADOPTION_SERVICE_ACTIVE'});
 assert.equal((await fs.stat(plist)).mode&0o777,0o600);
});
