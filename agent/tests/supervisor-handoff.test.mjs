import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fork} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {canonical,sha256} from '../src/updates/prototype-manifest.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {initializeSupervisorChild,attachSupervisorHost,setSupervisorIngressHooks,requestSupervisorHandoff,supervisorHandoffFile,verifySupervisorHandoff,selectSupervisorRelease} from '../src/companion/supervisor-handoff.mjs';
import {runSupervisorBootstrap} from '../src/companion/supervisor-bootstrap.mjs';
import {tempConfig} from './helpers.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {inventory} from '../src/installation/release-kit.mjs';
import {prepareExecutableReleasePackage} from '../src/updates/executable-release.mjs';

const deviceId='08808a32-c2cc-40f3-b94b-f1efad99ea75',accountId='a'.repeat(64),childKey=Symbol.for('personal-commands.supervisor-child.v1');
async function owned(t){const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-supervisor-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
async function fixture(t,{kind='cloud',closed=true,closeError}={}){
 const root=await owned(t),events=[],descriptor={root:path.join(root,'new'),digest:'e'.repeat(64),treeDigest:'f'.repeat(64),sourceCommit:'d'.repeat(40)};
 const originals=Object.fromEntries(['send','connected'].map(key=>[key,Object.getOwnPropertyDescriptor(process,key)]));
 Object.defineProperty(process,'send',{configurable:true,writable:true,value:()=>{}});Object.defineProperty(process,'connected',{configurable:true,writable:true,value:true});
 t.after(()=>{delete globalThis[childKey];for(const [key,value]of Object.entries(originals))if(value)Object.defineProperty(process,key,value);else delete process[key];});
 const context=initializeSupervisorChild({kind,nonce:'a'.repeat(64),sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId});
 const bootstrap={stateDir:root,connection:{deviceId},releaseTrust:{accountId,channel:'stable'}};
 const host={config:{},closeForHandoff:async()=>{events.push('retire');if(closeError)throw Object.assign(Error(),{code:closeError});host.closed=closed;return closed?{closed:true}:{closed:false,reason:'RUNTIME_BUSY'};}};
 attachSupervisorHost(host,{bootstrap});
 setSupervisorIngressHooks(host,{prepare:async()=>{events.push('prepare-ingress');return {decision:'quiesced',resume:()=>events.push('resume-ingress')};},close:async()=>events.push('close-ingress')});
 const options={select:async()=>{events.push('verify-target');return descriptor;},sendMessage:async message=>{events.push('send');const record=JSON.parse(await fs.readFile(supervisorHandoffFile(bootstrap),'utf8'));assert.equal(record.phase,'clean');assert.equal(host.closed,true);options.message=message;},exit:code=>{events.push('exit');assert.equal(code,0);}};
 return {root,events,descriptor,context,bootstrap,host,options};
}

test('full supervisor handoff verifies first, drains host and ingress, persists clean proof, then requests exit',async t=>{
 const f=await fixture(t);assert.equal((await requestSupervisorHandoff(f.host,f.options)).decision,'handoff');
 assert.deepEqual(f.events,['verify-target','prepare-ingress','retire','close-ingress','send','exit']);
 const record=await verifySupervisorHandoff(f.bootstrap,{nonce:f.context.nonce,requestId:f.options.message.requestId,fromDigest:f.context.digest,toDigest:f.descriptor.digest,fromPid:process.pid});assert.equal(record.toRoot,f.descriptor.root);
 await assert.rejects(verifySupervisorHandoff(f.bootstrap,{nonce:'f'.repeat(64),requestId:record.requestId,fromDigest:record.fromDigest,toDigest:record.toDigest,fromPid:process.pid}),{code:'SUPERVISOR_HANDOFF_UNCONFIRMED'});
});
test('busy and unknown outcomes never close ingress, emit clean proof or exit; a busy gate resumes',async t=>{
 const f=await fixture(t,{closed:false});assert.equal((await requestSupervisorHandoff(f.host,f.options)).decision,'defer');
 assert.deepEqual(f.events,['verify-target','prepare-ingress','retire','resume-ingress']);assert.equal(JSON.parse(await fs.readFile(supervisorHandoffFile(f.bootstrap),'utf8')).phase,'deferred');
 f.host.closeForHandoff=async()=>{throw Object.assign(Error(),{code:'RUNTIME_OUTCOME_UNKNOWN'});};
 await assert.rejects(requestSupervisorHandoff(f.host,f.options),{code:'RUNTIME_OUTCOME_UNKNOWN'});assert(!f.events.includes('exit'));assert(!f.events.includes('send'));
});
test('same-tree metadata renewal preserves the full host but a changed bundled tree at the same source updates it',async t=>{
 const f=await fixture(t);f.descriptor.treeDigest=f.context.treeDigest;f.descriptor.sourceCommit=f.context.sourceCommit;
 assert.equal((await requestSupervisorHandoff(f.host,f.options)).decision,'already_current');assert.deepEqual(f.events,['verify-target']);
 f.descriptor.treeDigest='f'.repeat(64);assert.equal((await requestSupervisorHandoff(f.host,f.options)).decision,'handoff');assert(f.events.includes('exit'));
});
test('stdio and live HTTP/SSE streams defer the supervisor before any host or protocol interruption',async t=>{
 const f=await fixture(t,{kind:'stdio'});assert.deepEqual(await requestSupervisorHandoff(f.host,f.options),{decision:'defer',reason:'SUPERVISOR_STDIO_SESSION_ACTIVE'});assert.deepEqual(f.events,['verify-target']);
 f.context.kind='http';setSupervisorIngressHooks(f.host,{prepare:async()=>({decision:'defer',reason:'SUPERVISOR_CLIENT_SESSION_ACTIVE'}),close:()=>assert.fail('must not close a live stream')});
 assert.deepEqual(await requestSupervisorHandoff(f.host,f.options),{decision:'defer',reason:'SUPERVISOR_CLIENT_SESSION_ACTIVE'});assert(!f.events.includes('retire'));
});
test('loss of the monitor is detected before retiring a working full host',async t=>{
 const f=await fixture(t);process.connected=false;await assert.rejects(requestSupervisorHandoff(f.host,f.options),{code:'SUPERVISOR_PARENT_UNAVAILABLE'});assert.deepEqual(f.events,[]);
});

test('actual OS child exits before a new selected supervisor is verified and launched',async t=>{
 const root=await owned(t),log=path.join(root,'events.jsonl'),entry=path.join(root,'owned-child.mjs');
 await fs.writeFile(entry,"import fs from 'node:fs';\nconst [kind,nonce,source,digest,device,tree]=process.argv.slice(2);const record=event=>fs.appendFileSync(process.env.PC_SUPERVISOR_TEST_LOG,JSON.stringify({event,pid:process.pid})+'\\n');record('start-'+source[0]);if(source[0]==='a'){process.send({protocol:1,type:'supervisor-handoff',nonce,requestId:'11111111-1111-4111-8111-111111111111',fromDigest:digest,toDigest:'e'.repeat(64)});setTimeout(()=>{record('exit-a');process.exit(0);},40);}else{record('exit-d');process.exit(0);}\n");
 const envBefore=Object.fromEntries(['PC_SUPERVISOR_TEST_LOG','NODE_OPTIONS','NODE_PATH'].map(key=>[key,process.env[key]]));
 Object.assign(process.env,{PC_SUPERVISOR_TEST_LOG:log,NODE_OPTIONS:'--invalid-if-inherited',NODE_PATH:'/untrusted-preload'});t.after(()=>{for(const [key,value]of Object.entries(envBefore))if(value===undefined)delete process.env[key];else process.env[key]=value;});
 const old={root:path.join(root,'old'),entryPath:entry,nodePath:process.execPath,sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId},next={...old,root:path.join(root,'new'),sourceCommit:'d'.repeat(40),digest:'e'.repeat(64),treeDigest:'f'.repeat(64)};
 const events=[];let selects=0;
 const result=await runSupervisorBootstrap({config:{},bootstrap:{},kind:'cloud',select:async()=>++selects===1?old:next,
  spawnChild:(file,args,options)=>{assert.equal(options.env.NODE_OPTIONS,undefined);assert.equal(options.env.NODE_PATH,undefined);events.push('spawn-'+args[2][0]);const child=fork(file,args,options);child.once('exit',()=>events.push('os-exit-'+args[2][0]));return child;},
  verifyHandoff:async(_bootstrap,intent)=>{events.push('verify-handoff');assert.equal(intent.fromDigest,old.digest);assert(events.includes('os-exit-a'));return {toRoot:next.root,toSourceCommit:next.sourceCommit};}});
 assert.equal(result.exitCode,0);assert.equal(result.handoffs,1);assert.deepEqual(events,['spawn-a','os-exit-a','verify-handoff','spawn-d','os-exit-d']);
 const rows=(await fs.readFile(log,'utf8')).trim().split('\n').map(JSON.parse);assert.deepEqual(rows.map(row=>row.event),['start-a','exit-a','start-d','exit-d']);assert.notEqual(rows[0].pid,rows[2].pid);
});
test('a signalled or failed child cannot authorize a replacement even after sending a handoff request',async()=>{
 let spawns=0;const selection={entryPath:'fixture',nodePath:process.execPath,sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId};
 await assert.rejects(runSupervisorBootstrap({config:{},bootstrap:{},kind:'cloud',select:async()=>selection,verifyHandoff:()=>assert.fail('unclean exit must not verify/launch'),spawnChild:(_file,args)=>{spawns++;const child=new EventEmitter();child.pid=123;queueMicrotask(()=>{child.emit('message',{protocol:1,type:'supervisor-handoff',nonce:args[1],requestId:randomUUID(),fromDigest:selection.digest,toDigest:'e'.repeat(64)});child.emit('exit',1,null);});return child;}}),{code:'SUPERVISOR_HANDOFF_UNCONFIRMED'});assert.equal(spawns,1);
});
test('forged child nonce is ignored and ordinary stop never restarts a new supervisor',async()=>{
 const selection={entryPath:'fixture',nodePath:process.execPath,sourceCommit:'a'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId};let child;
 const result=await runSupervisorBootstrap({config:{},bootstrap:{},kind:'cloud',select:async()=>selection,verifyHandoff:()=>assert.fail('no valid handoff'),spawnChild:()=>{child=new EventEmitter();child.pid=123;child.kill=signal=>{assert.equal(signal,'SIGTERM');queueMicrotask(()=>child.emit('exit',0,null));};return child;},onLaunch:()=>queueMicrotask(()=>{child.emit('message',{protocol:1,type:'supervisor-handoff',nonce:'wrong',requestId:randomUUID(),fromDigest:selection.digest,toDigest:'e'.repeat(64)});process.emit('SIGTERM');})});assert.equal(result.handoffs,0);assert.equal(result.exitCode,0);
});
test('selected supervisor is bound to durable account/device/HWM and an independently retained digest',async t=>{
 const root=await owned(t),{publicKey,privateKey}=generateKeyPairSync('ed25519');
 const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'supervisor-test',sourceCommit:'b'.repeat(40),sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:Date.now()-10000,expiresAt:Date.now()-1000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:process.arch,format:'tar.gz',url:'https://release.invalid/qa.tar.gz',bytes:1,sha256:'c'.repeat(64),treeDigest:'d'.repeat(64),entrypoint:'src/devices/runtime-child.mjs'}]};
 const envelope=signReleaseOffer(manifest,{keyId:'fixture',privateKey}),digest=sha256(Buffer.from(envelope.payload,'base64'));
 const bootstrap={stateDir:root,connection:{deviceId},releaseTrust:{accountId,channel:'stable',keys:new Map([['fixture',publicKey]]),artifactOrigins:['https://release.invalid']},initialRelease:{root,envelope},nativePins:null};
 const state={schemaVersion:1,accountId,deviceId,channel:'stable',highestSequence:1,highestDigest:digest,selected:{digest:'f'.repeat(64),input:{root,envelope}},transition:null};
 const write=async data=>fs.writeFile(path.join(root,'release-channel.json'),JSON.stringify({...data,checksum:sha256(canonical(data))}),{mode:0o600});
 await write(state);await assert.rejects(selectSupervisorRelease({config:{platform:'win32',arch:process.arch},bootstrap}),{code:'RELEASE_RETAINED_DIGEST_MISMATCH'});
 await write({...state,accountId:'f'.repeat(64)});await assert.rejects(selectSupervisorRelease({config:{platform:'win32',arch:process.arch},bootstrap}),{code:'SUPERVISOR_SELECTED_STATE_INVALID'});
 await write({...state,selected:{...state.selected,digest},highestDigest:'f'.repeat(64)});await assert.rejects(selectSupervisorRelease({config:{platform:'win32',arch:process.arch},bootstrap}),{code:'SUPERVISOR_SELECTED_STATE_INVALID'});
});

test('a pristine interrupted first initialization can retry its fresh signed package without resetting its watermark',async t=>{
 const root=await owned(t),sourceRoot=path.join(root,'source'),build=path.join(root,'build'),stateDir=path.join(root,'state');
 for(const directory of [sourceRoot,build,stateDir])await fs.mkdir(directory,{mode:0o700});
 const put=async(name,bytes)=>{const file=path.join(sourceRoot,name);await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});await fs.writeFile(file,bytes,{mode:0o600});};
 const native={};for(const name of ['DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe','MeshKvmHost.exe']){const bytes=Buffer.from('owned non-executed native fixture '+name);native[name]=sha256(bytes);await put('bin/windows/'+name,bytes);}
 await put('bin/windows/NATIVE-FEATURES.json',JSON.stringify({schemaVersion:1,profile:'extended',sha256:native}));await put('runtime/node.exe','owned non-executed Node fixture');await put('src/devices/runtime-child.mjs','export {};');await put('src/companion/supervisor-entry.mjs','export {};');
 const files=await inventory(sourceRoot),sourceCommit='b'.repeat(40);await put('RELEASE.json',JSON.stringify({schemaVersion:1,sourceCommit,treeDigest:sha256(JSON.stringify(files)),files}));
 const prepared=await prepareExecutableReleasePackage(sourceRoot,{directory:build,sourceCommit,platform:'win32',arch:process.arch});
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'first-supervisor',sourceCommit,sequence:1,channel:'stable',accountId,deviceIds:[deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:'win32',arch:process.arch,format:'tar.gz',url:'https://release.invalid/qa.tar.gz',bytes:1,sha256:'c'.repeat(64),treeDigest:prepared.treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]};
 const envelope=signReleaseOffer(manifest,{keyId:'fixture',privateKey}),digest=sha256(Buffer.from(envelope.payload,'base64'));
 const bootstrap={stateDir,connection:{deviceId},releaseTrust:{accountId,channel:'stable',keys:new Map([['fixture',publicKey]]),artifactOrigins:['https://release.invalid']},initialRelease:{root:prepared.root,envelope},nativePins:null},config={platform:'win32',arch:process.arch};
 const state={schemaVersion:1,accountId,deviceId,channel:'stable',highestSequence:0,highestDigest:null,selected:null,transition:null};
 const write=async data=>fs.writeFile(path.join(stateDir,'release-channel.json'),JSON.stringify({...data,checksum:sha256(canonical(data))}),{mode:0o600});
 await write(state);assert.equal((await selectSupervisorRelease({config,bootstrap})).digest,digest);
 await write({...state,highestSequence:1,highestDigest:digest});assert.equal((await selectSupervisorRelease({config,bootstrap})).root,prepared.root);
 await write({...state,highestSequence:1,highestDigest:'f'.repeat(64)});await assert.rejects(selectSupervisorRelease({config,bootstrap}),{code:'RELEASE_EQUIVOCATION_REJECTED'});
 await write({...state,highestSequence:2,highestDigest:'f'.repeat(64)});await assert.rejects(selectSupervisorRelease({config,bootstrap}),{code:'RELEASE_DOWNGRADE_REJECTED'});
 await write(state);await fs.mkdir(path.join(stateDir,'runtime-custody'),{mode:0o700});await fs.writeFile(path.join(stateDir,'runtime-custody','unconfirmed.json'),'{}',{mode:0o600});
 await assert.rejects(selectSupervisorRelease({config,bootstrap}),{code:'SUPERVISOR_INITIAL_STATE_NOT_PRISTINE'});
 await fs.unlink(path.join(stateDir,'release-channel.json'));
 await assert.rejects(selectSupervisorRelease({config,bootstrap}),{code:'SUPERVISOR_INITIAL_STATE_NOT_PRISTINE'});
});

test('actual supervisor IPC loss is latched before construction, during init, and while owned native process work drains',{timeout:25000},async t=>{
 const root=await owned(t),entry=path.join(root,'orphan-entry.mjs');
 const moduleUrl=file=>new URL(file,import.meta.url).href;
 await fs.writeFile(entry,[
  "import fs from 'node:fs/promises';import path from 'node:path';import {generateKeyPairSync} from 'node:crypto';",
  `import {initializeSupervisorChild,watchSupervisorParent,attachSupervisorHost,supervisorChildContext,setSupervisorIngressHooks} from ${JSON.stringify(moduleUrl('../src/companion/supervisor-handoff.mjs'))};`,
  `import {StableInstalledHost} from ${JSON.stringify(moduleUrl('../src/companion/installed-host.mjs'))};`,
  `import {currentRuntimeChild} from ${JSON.stringify(moduleUrl('../src/devices/runtime-bridge.mjs'))};`,
  `import {signReleaseOffer} from ${JSON.stringify(moduleUrl('../src/updates/release-offer.mjs'))};import {sha256} from ${JSON.stringify(moduleUrl('../src/updates/prototype-manifest.mjs'))};`,
  "const mode=process.argv[2],input=await new Promise(resolve=>process.once('message',resolve)),{config,connection}=input;const log=async event=>fs.appendFile(path.join(config.__root,'events.txt'),event+'\\n');",
  "initializeSupervisorChild({kind:'cloud',nonce:'a'.repeat(64),sourceCommit:'1'.repeat(40),digest:'b'.repeat(64),treeDigest:'c'.repeat(64),deviceId:connection.deviceId});watchSupervisorParent();",
  "const {publicKey,privateKey}=generateKeyPairSync('ed25519'),releaseTrust={keys:new Map([['fixture',publicKey]]),accountId:'owned-orphan',channel:'stable',artifactOrigins:['https://release.invalid']};",
  "const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'owned-orphan',sourceCommit:'1'.repeat(40),sequence:1,channel:'stable',accountId:releaseTrust.accountId,deviceIds:[connection.deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:process.platform,arch:process.arch,format:'tar.gz',url:'https://release.invalid/owned.tar.gz',bytes:1,sha256:sha256('x'),treeDigest:sha256('tree'),entrypoint:'src/devices/runtime-child.mjs'}]};",
  "const initialRelease={root:path.resolve('.'),envelope:signReleaseOffer(manifest,{keyId:'fixture',privateKey})},stateDir=path.join(config.__root,'host-state');",
  "const verifyTree=async input=>{if(mode==='init'){await log('init-await');process.send({phase:'init-await'});await new Promise(resolve=>setTimeout(resolve,150));}return {childPath:currentRuntimeChild,runtimeRoot:input.root,releaseDigest:sha256(Buffer.from(input.envelope.payload,'base64')),sourceCommit:manifest.sourceCommit,treeDigest:manifest.artifacts[0].treeDigest};};",
  "const options={config,connection,stateDir,releaseTrust,initialRelease,verifyTree,request:async()=>({job:null})};",
  "if(mode==='before'){process.send({phase:'before'});await new Promise(resolve=>process.once('disconnect',resolve));try{new StableInstalledHost(options);throw Error('constructor unexpectedly admitted orphan');}catch(error){if(error.code!=='SUPERVISOR_PARENT_UNAVAILABLE')throw error;await log('constructor-blocked');process.exit(1);}}",
  "else{const host=new StableInstalledHost(options);try{await host.init();}catch(error){if(mode!=='init'||error.code!=='UPDATE_CHANNEL_UNAVAILABLE')throw error;await log('init-blocked');await supervisorChildContext().orphanRetirement;}",
  "if(mode==='active'){attachSupervisorHost(host,{bootstrap:{stateDir,connection,releaseTrust,initialRelease}});setSupervisorIngressHooks(host,{prepare:async()=>await fs.access(path.join(config.__root,'release-ingress')).then(()=>({decision:'quiesced',resume:()=>{}}),()=>({decision:'defer',reason:'OWNED_RECEIPT_PENDING'})),close:()=>log('ingress-closed')});const client=await host.connectClient(config.localMcpToken),target=path.join(config.__root,'one-effect.txt');await client.call('process.start',{executable:'node',cwd:config.__root,args:['-e',\"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'one retained effect'),900)\",target],operationId:'owned-real-supervisor-disconnect'});process.send({phase:'active'});await new Promise(()=>{});}}"
 ].join('\n'));
 for(const mode of ['before','init','active']){
  const config=await tempConfig();config.localMcpToken='owned-supervisor-event-credential-123456789';
  // Match the production Windows authority: its TCP server can be transferred
  // over IPC; the temporary-directory named-pipe fallback cannot.
  if(process.platform==='win32')config.deviceAuthorityKey='personal-commands:win32:'+config.__root;
  t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
  const connection={url:'https://hub.invalid',deviceId:randomUUID(),token:'owned-supervisor-device-credential-123456789'},child=fork(entry,[mode],{stdio:['ignore','ignore','pipe','ipc'],serialization:'advanced',windowsHide:true});
  let diagnostics='';child.stderr.on('data',bytes=>diagnostics=(diagnostics+bytes).slice(-4096));t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  const ready=new Promise((resolve,reject)=>{child.once('message',resolve);child.once('exit',()=>reject(Error('Owned child exited before phase: '+diagnostics)));});
  child.send({config,connection});const phase=await ready;assert.equal(phase.phase,mode==='init'?'init-await':mode);child.disconnect();
  if(mode==='active'){
   const contender=new DeviceAuthority(config);await assert.rejects(contender.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
   for(let attempt=0;attempt<300;attempt++){if(await fs.access(path.join(config.__root,'one-effect.txt')).then(()=>true,()=>false))break;await new Promise(resolve=>setTimeout(resolve,10));}
   assert.equal(await fs.readFile(path.join(config.__root,'one-effect.txt'),'utf8'),'one retained effect');
   await assert.rejects(new DeviceAuthority(config).acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
   await fs.writeFile(path.join(config.__root,'release-ingress'),'owned receipt drained');
  }
  const outcome=await exited;assert.equal(outcome.code,1,diagnostics);assert.equal(outcome.signal,null,diagnostics);
  if(mode==='before')assert.match(await fs.readFile(path.join(config.__root,'events.txt'),'utf8'),/constructor-blocked/);
  if(mode==='active')assert.equal(await fs.readFile(path.join(config.__root,'one-effect.txt'),'utf8'),'one retained effect');
  const reacquired=new DeviceAuthority(config);await reacquired.acquire();await reacquired.release();
 }
});
