import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fork} from 'node:child_process';
import {generateKeyPairSync,randomUUID,randomBytes,createHmac,createHash} from 'node:crypto';
import {StableInstalledHost} from '../src/companion/installed-host.mjs';
import {DeviceAuthority} from '../src/device-authority.mjs';
import {currentRuntimeChild} from '../src/devices/runtime-bridge.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {sha256} from '../src/updates/prototype-manifest.mjs';
import {tempConfig} from './helpers.mjs';
import {createMeshRecoveryLoopback,meshRecoveryProof} from '../src/devices/mesh-recovery-loopback.mjs';
import net from 'node:net';
import {createInstalledCloudShutdown} from '../src/companion/installed-entry.mjs';
import {ensureWindowsAttachCredential,createWindowsAttachServer,windowsAttachRequest,createWindowsAttachLifecycle} from '../src/companion/windows-local-attach.mjs';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function fixture(t,overrides={},nativePause=false){
 const config=await tempConfig(overrides);config.localMcpToken='local-host-fixture-credential-123456789';
 // Production Windows uses an explicit authority key, which selects a TCP
 // server that Node can transfer to a hosted child over IPC.
 if(process.platform==='win32')config.deviceAuthorityKey='personal-commands:win32:'+config.__root;
 const connection={url:'https://fixture.example.test',deviceId:randomUUID(),token:'owned-device-fixture-credential-123456789'},stateDir=path.join(config.__root,'host-state'),children=[];
 if(nativePause)config.deviceConnectionStateDir=stateDir;
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const releaseTrust={keys:new Map([['fixture-publisher',publicKey]]),accountId:'host-fixture',channel:'owner-development',artifactOrigins:['https://releases.example.test']};
 const offer=version=>{
  const manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'release-'+version,sourceCommit:String(version).repeat(40),sequence:version,channel:releaseTrust.channel,accountId:releaseTrust.accountId,deviceIds:[connection.deviceId],issuedAt:Date.now()-1000,expiresAt:Date.now()+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:process.platform,arch:process.arch,format:'tar.gz',url:'https://releases.example.test/'+version+'.tar.gz',bytes:1,sha256:sha256('x'),treeDigest:sha256('tree-'+version),entrypoint:'src/devices/runtime-child.mjs'}]};
  return {root:path.resolve('.'),envelope:signReleaseOffer(manifest,{keyId:'fixture-publisher',privateKey})};
 };
 // Real IPC/AgentRuntime/registry/policy and cryptographic offer checks. This
 // trusted fixture substitutes only release inventory bytes, tested separately.
 const verifyTree=async input=>{const manifest=JSON.parse(Buffer.from(input.envelope.payload,'base64'));return {childPath:currentRuntimeChild,runtimeRoot:input.root,releaseDigest:sha256(Buffer.from(input.envelope.payload,'base64')),sourceCommit:manifest.sourceCommit,treeDigest:manifest.artifacts[0].treeDigest};};
 const options={config,connection,stateDir,releaseTrust,verifyTree,request:async()=>({ok:true})};
 const make=()=>{const host=new StableInstalledHost({...options,initialRelease:offer(1)});host.controller.bridge.spawnChild=(...args)=>{const child=fork(...args);children.push(child);return child;};return host;};
 const host=make();
 t.after(async()=>{for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();await Promise.all(children.map(c=>c.exitCode!==null||c.signalCode!==null?Promise.resolve():new Promise(r=>c.once('exit',r))));host.controller.bridge.controlWatcher?.close();await host.controller.authority.release();await fs.rm(config.__root,{recursive:true,force:true});});
 return {host,config,connection,offer,children,make};
}

test('installed host holds one real OS authority and preserves authenticated local clients across child updates',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const duplicate=new DeviceAuthority(f.config);await assert.rejects(duplicate.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
 const client=await h.runtimeFacade.connectClient(f.config.localMcpToken),target=path.join(f.config.__root,'one-owned-effect.txt'),pid=h.status().workerPid,session=h.status().session;
 await client.call('filesystem.write',{path:target,content:'one owned effect',operationId:'host-owned-write'});
 assert.equal(await fs.readFile(target,'utf8'),'one owned effect');
 const next=f.offer(2),accepted=await h.controller.acceptOffer(next.envelope);assert.equal(accepted.manifest.sequence,2);assert.equal(h.status().desiredSequence,2);assert.equal(h.status().sourceCommit,'1'.repeat(40));
 assert.equal((await h.controller.applyRelease(next)).decision,'activated');
 assert.notEqual(h.status().workerPid,pid);assert.equal(h.status().session,session);assert.equal(h.catalogGeneration,2);
 assert.equal((await client.call('filesystem.read',{path:target})).content,'one owned effect');
 h.clientRegistry.revoke('legacy-mcp');await assert.rejects(client.call('filesystem.read',{path:target}),{code:'CLIENT_REVOKED'});
 assert.equal((await h.close()).closed,true);
});

test('hosted human identity stays human, AI cannot select privacy, revocation survives replacement',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const token='human-fixture-credential-with-entropy-123456';
 const {tokenDigest}=await import('../src/client-registry.mjs');h.clientRegistry.enroll({clientId:'owned-human-fixture',kind:'human',digest:tokenDigest(token)});
 const human=await h.connectClient(token),ai=await h.connectClient(f.config.localMcpToken);
 await assert.rejects(ai.setPrivateHuman(true),{code:'HUMAN_REQUIRED'});
 const selected=await human.setPrivateHuman(true);assert.equal(selected.privateHuman,true);
 assert.equal((await human.personalStatus()).privacy.privateHuman,true);
 await human.setPrivateHuman(false);
 // The privacy-file watcher may deliver its final event during the
 // non-atomic retirement scan. A changed control epoch must defer that scan;
 // retry only after the same idle, privacy-off state has been observed.
 let closing;
 for(let attempt=0;attempt<20;attempt++){
  closing=await h.close();
  if(closing.closed)break;
  assert.equal(closing.decision,'defer');
  assert.equal(closing.readiness?.resourceState,'observed_idle');
  assert.equal(closing.readiness?.controls?.privateHuman,false);
  assert.equal(closing.readiness?.reasons?.every(reason=>['OBSERVATION_CHANGED','STABLE_TRANSPORT_NOT_INTEGRATED'].includes(reason)),true);
  await pause(20);
 }
 assert.equal(closing.closed,true);
});

test('clean child retirement receipts permit exact retained restart; missing receipt fails before effects',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();await h.close();
 const restarted=f.make();await restarted.init();assert.equal(restarted.status().sourceCommit,'1'.repeat(40));await restarted.close();
 const saved=JSON.parse(await fs.readFile(h.controller.stateFile,'utf8'));
 await fs.unlink(path.join(h.controller.custodyDirectory,saved.selected.custodyId+'.json'));
 const blocked=f.make();await assert.rejects(blocked.init(),{code:'UPDATE_CHANNEL_RECOVERY_REQUIRED'});assert.equal(blocked.status().workerPid,null);
 await blocked.controller.authority.release();
});

test('installed Windows host shutdown retires an idle held worker without allowing handoff or clearing owner controls',{timeout:30000,skip:process.platform!=='win32'},async t=>{
 const f=await fixture(t,{platform:'win32'},true),h=f.host;await h.init();
 const nativePause=path.join(f.config.deviceConnectionStateDir,'CONNECTION_PAUSED');
 await fs.writeFile(nativePause,'owned pause bytes',{mode:0o600});
 const handoff=await h.closeForHandoff();
 assert.equal(handoff.closed,false);
 assert.equal(handoff.decision,'defer');
 assert(handoff.readiness.reasons.includes('CONNECTION_PAUSED'));
 assert(h.status().workerPid);
 const markers=new Map([
  [f.config.killSwitchFile,'owned safety hold bytes'],
  [path.join(f.config.stateDir,'PRIVATE_HUMAN'),'owned privacy bytes'],
  [nativePause,'owned pause bytes'],
 ]);
 for(const [file,bytes] of markers)if(file!==nativePause)await fs.writeFile(file,bytes,{mode:0o600});

 const {selected}=JSON.parse(await fs.readFile(h.controller.stateFile,'utf8'));
 const retirement=await createInstalledCloudShutdown({host:h})();
 assert.deepEqual(retirement,{closed:true});
 assert.equal(h.status().workerPid,null);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(h.controller.custodyDirectory,selected.custodyId+'.json'),'utf8')),
  {version:1,custodyId:selected.custodyId,releaseDigest:selected.digest,clean:true});
 for(const [file,bytes] of markers)assert.equal(await fs.readFile(file,'utf8'),bytes);
});

test('retained non-Windows hosted shutdown keeps the original runtime protocol',async()=>{
 for(const platform of ['darwin','linux']){
  let options;
  const host={
   config:{platform},
   controller:{worker:{pausePolling(){}},async close(value){options=value;return {closed:true};}},
  };
  assert.deepEqual(await StableInstalledHost.prototype.retireOrphanedSupervisor.call(host),{closed:true});
  assert.deepEqual(options,{resumeOnDefer:false});
 }
});

test('hosted restart and signed update preserve a completed effect when only its cloud result ACK was lost',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const controlFiles=[path.join(f.config.stateDir,'full-control.json'),f.config.killSwitchFile],controlBytes=await Promise.all(controlFiles.map(file=>fs.readFile(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;})));
 const worker=h.controller.worker,request=worker.request,target=path.join(f.config.__root,'delivery-unknown-once.txt'),requestId=randomUUID();
 worker.request=(connection,url,options)=>url.endsWith('/result')?Promise.reject(Object.assign(Error('lost ACK'),{code:'CONNECTION_DATABASE_TIMEOUT'})):request(connection,url,options);
 await assert.rejects(worker.execute({id:requestId,principal:'e'.repeat(64),deadline:Date.now()+10000,tool:'filesystem.write',args:{path:target,content:'executed once',operationId:'delivery-unknown-effect'}}),{code:'CONNECTION_DATABASE_TIMEOUT'});
 assert.equal(await fs.readFile(target,'utf8'),'executed once');
 const receiptFile=path.join(h.controller.bridge.stateDir,sha256(requestId)+'.json'),receipt=await fs.readFile(receiptFile,'utf8');
 assert.equal(JSON.parse(receipt).state,'unknown');assert.match(JSON.parse(receipt).resultSha256,/^[a-f0-9]{64}$/);
 assert.equal(h.controller.bridge.unknownJobs.size,0);assert.equal(h.controller.bridge.deliveryUnknownJobs.size,1);
 assert.equal((await h.close()).closed,true);
 const restarted=f.make();await restarted.init();
 try{
  assert.equal(restarted.status().sourceCommit,'1'.repeat(40));assert.equal(restarted.status().recoveryRequired,false);
  assert.equal(restarted.controller.bridge.unknownJobs.size,0);assert.equal(restarted.controller.bridge.deliveryUnknownJobs.size,1);
  assert.equal((await restarted.controller.applyRelease(f.offer(2))).decision,'activated');
  assert.equal(await fs.readFile(receiptFile,'utf8'),receipt);
  assert.equal(await fs.readFile(target,'utf8'),'executed once');
  assert.deepEqual(await Promise.all(controlFiles.map(file=>fs.readFile(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;}))),controlBytes);
  assert.equal((await restarted.close()).closed,true);
 }finally{restarted.controller.bridge.controlWatcher?.close();await restarted.controller.authority.release();}
});

test('parent disconnection retains child OS custody until real process work drains; restart never overlaps the orphan',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const client=await h.connectClient(f.config.localMcpToken),target=path.join(f.config.__root,'orphan-owned-effect.txt');
 await client.call('process.start',{executable:'node',cwd:f.config.__root,args:['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished once'),1200)",target],operationId:'owned-orphan-drain'});
 const peer=h.controller.bridge.active,exited=peer.exited;peer.child.disconnect();await h.controller.authority.release();
 const contender=new DeviceAuthority(f.config);await assert.rejects(contender.acquire(),{code:'DEVICE_AUTHORITY_BUSY'});
 let timer;try{await Promise.race([exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Owned orphan did not drain within 8 seconds')),8000);})]);}catch(error){const rows=await fs.readdir(h.controller.custodyDirectory);for(const row of rows.filter(x=>x.endsWith('.hold.json')))t.diagnostic(await fs.readFile(path.join(h.controller.custodyDirectory,row),'utf8'));throw error;}finally{clearTimeout(timer);}
 assert.equal(await fs.readFile(target,'utf8'),'finished once');
 const restarted=f.make();await restarted.init();assert.equal(restarted.status().sourceCommit,'1'.repeat(40));await restarted.close();
});

test('pre-aborted host RPC cannot dispatch a filesystem effect',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();const target=path.join(f.config.__root,'cancelled-host-effect.txt');
 const controller=new AbortController();controller.abort();const client=await h.connectClient(f.config.localMcpToken);
 await assert.rejects(client.call('filesystem.write',{path:target,content:'must never write',operationId:'cancelled-host-write'},{signal:controller.signal}),{code:'ACTION_CANCELLED'});
 await assert.rejects(fs.stat(target),{code:'ENOENT'});assert.equal(h.controller.bridge.unknownJobs.size,0);await h.close();
});

test('authenticated Mesh preserves separate tombstones and invokes hosted wrappers without fabricating cloud result ACKs',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();const credential='k'.repeat(43),principal='a'.repeat(64),target=path.join(f.config.__root,'mesh-owned-effect.txt');
 const listener=createMeshRecoveryLoopback({runtime:h.meshRuntime,deviceId:f.connection.deviceId,credential,stateDir:h.controller.stateDir,port:0});await listener.start();t.after(()=>listener.close());
 const request={version:1,requestId:'owned_mesh_request_001',deviceId:f.connection.deviceId,principal,tool:'filesystem.write',args:{path:target,content:'one mesh effect'}};request.proof=meshRecoveryProof(credential,request);
 const send=()=>new Promise((resolve,reject)=>{const socket=net.connect(listener.address().port,'127.0.0.1');let text='';socket.on('connect',()=>socket.write(JSON.stringify(request)+'\n'));socket.on('data',chunk=>text+=chunk);socket.on('end',()=>resolve(JSON.parse(text)));socket.on('error',reject);});
 assert.equal((await send()).effectOutcome,'completed');assert.equal(await fs.readFile(target,'utf8'),'one mesh effect');
 assert.equal((await send()).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');assert.equal(h.controller.bridge.awaitingDelivery.size,0);await listener.close();await h.close();
});

test('a busy host close keeps the updater and transport alive until an ordinary process finishes',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();const target=path.join(f.config.__root,'busy-close-effect.txt'),client=await h.connectClient(f.config.localMcpToken);let pollerClosed=0;
 h.fleetUpdater={close:async()=>{pollerClosed++;}};
 await client.call('process.start',{executable:'node',cwd:f.config.__root,args:['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished normally'),800)",target],operationId:'owned-busy-close'});
 const result=await h.close();assert.equal(result.closed,false);assert.equal(result.decision,'defer');assert.equal(pollerClosed,0);assert.equal(h.controller.worker.pollingPaused,false);assert.equal(h.controller.worker.stopped,false);
 for(let attempt=0;attempt<100;attempt++){if(await fs.readFile(target,'utf8').catch(()=>null)==='finished normally')break;await pause(20);}
 let closed;for(let attempt=0;attempt<50;attempt++){closed=await h.close();if(closed.closed)break;await pause(20);}
 assert.equal(closed.closed,true);assert.equal(pollerClosed,1);
});

test('an orphaned supervisor permanently stops new claims and local ingress while existing child work drains',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();const target=path.join(f.config.__root,'orphan-supervisor-effect.txt'),forbidden=path.join(f.config.__root,'orphan-must-not-write.txt'),client=await h.connectClient(f.config.localMcpToken);
 await client.call('process.start',{executable:'node',cwd:f.config.__root,args:['-e',"setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'one retained effect'),800)",target],operationId:'owned-supervisor-orphan'});
 const retired=h.retireOrphanedSupervisor();assert.equal(h.controller.worker.pollingPaused,true);
 await assert.rejects(client.call('filesystem.write',{path:forbidden,content:'must not execute',operationId:'orphan-forbidden-ingress'}),{code:'UPDATE_CHANNEL_UNAVAILABLE'});
 assert.equal((await retired).closed,true);assert.equal(await fs.readFile(target,'utf8'),'one retained effect');await assert.rejects(fs.stat(forbidden),{code:'ENOENT'});assert.equal(h.controller.worker.stopped,true);
});

test('native Control telemetry freshly observes actual child authorization and health separates parent from execution source',{timeout:30000},async t=>{
 const f=await fixture(t,{mode:'full',policyProfile:'personal_trusted_owner',authorizationPolicyEnforced:true,controlBasis:'local_user_consent',supervisorSourceCommit:'f'.repeat(40),supervisorReleaseDigest:'a'.repeat(64),supervisorTreeDigest:'b'.repeat(64),supervisorProcessId:process.pid}),h=f.host;await h.init();
 const readStatus=async()=>{await h.controller.worker.status('connected');return JSON.parse(await fs.readFile(path.join(h.controller.stateDir,'connection-status.json'),'utf8'));};
 const before=await readStatus();assert.deepEqual(before.control,{configuredMode:'full',effectiveMode:'developer',selectionReason:'LOCAL_CONTROL_NOT_SELECTED',sourceCommit:'1'.repeat(40)});
 if(process.platform==='win32'){
  const evidence={phase:'unavailable',reasonCode:'WINDOWS_RESTART_EVIDENCE_INELIGIBLE'};
  assert.deepEqual(h.status().restartEvidence,evidence);assert.deepEqual(before.telemetry.restartEvidence,evidence);
 }else assert.equal(before.telemetry.restartEvidence,undefined);

 // This synthetic preference exists only in the disposable test profile.
 const select=async mode=>fs.writeFile(path.join(f.config.stateDir,'full-control.json'),JSON.stringify({version:1,mode,noticeVersion:1,confirmedOnDevice:true,updatedAt:new Date().toISOString()}),{mode:0o600});
 await select('full');h.controller.config.mode='observe';const full=await readStatus();assert.equal(full.control.configuredMode,'full','telemetry comes from the actual child, not the parent config');assert.equal(full.control.effectiveMode,'full');assert.equal(full.control.selectionReason,'LOCAL_USER_FULL_CONTROL');h.controller.config.mode='full';
 const client=await h.connectClient(f.config.localMcpToken),health=await client.call('system.health',{});
 assert.deepEqual(health.supervisor,{sourceCommit:'f'.repeat(40),releaseDigest:'a'.repeat(64),treeDigest:'b'.repeat(64),processId:process.pid});assert.equal(health.release.sourceCommit,'1'.repeat(40));assert.notEqual(health.processId,health.supervisor.processId);
 await select('restricted');const restricted=await readStatus();assert.equal(restricted.control.effectiveMode,'developer');assert.equal(restricted.control.selectionReason,'LOCAL_USER_RESTRICTED');
 const peer=h.controller.bridge.active;peer.child.kill();await peer.exited;const unavailable=await readStatus();assert.deepEqual(unavailable.control,{configuredMode:'unknown',effectiveMode:'unknown',selectionReason:'LOCAL_CONTROL_STATUS_UNAVAILABLE',sourceCommit:null});
 // A deliberately killed test child has no clean retirement proof. Teardown
 // releases only this fixture parent's lease; no restart/effect is attempted.
 h.controller.bridge.controlWatcher?.close();await h.controller.authority.release();
});

test('normal installed shutdown drains a job claimed by an already-issued cloud poll without rejecting or replaying it',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();const target=path.join(f.config.__root,'claimed-before-shutdown.txt');let resolvePoll,receipts=0;
 const poll=new Promise(resolve=>{resolvePoll=resolve;});h.controller.worker.request=async(_connection,url,options)=>{if(url.includes('/poll?'))return poll;if(url.endsWith('/result')){receipts++;assert.equal(options.body.result.error,undefined);}return {ok:true};};
 const once=h.controller.worker.once({background:true});assert.equal(h.controller.worker.inFlightPolls,1);
 const shutdown=createInstalledCloudShutdown({host:h}),stopping=shutdown();assert.equal(shutdown(),stopping);assert.equal(h.controller.worker.pollingPaused,true);assert.equal(h.controller.worker.stopped,false);
 resolvePoll({job:{id:randomUUID(),principal:'d'.repeat(64),deadline:Date.now()+15000,tool:'filesystem.write',args:{path:target,content:'one exact claimed effect',operationId:'claimed-before-stop'}}});
 await once;assert.equal((await stopping).closed,true);assert.equal(receipts,1);assert.equal(await fs.readFile(target,'utf8'),'one exact claimed effect');
});


test('local attach uses exact signed requests, real host effects, revocation and a separate protected enrollment',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const provision={stateDir:f.config.stateDir,deviceId:f.connection.deviceId,registry:h.clientRegistry,assertHeld:()=>h.controller.authority.assertHeld()};
 // Windows uses the real CurrentUser DPAPI helper. Other platforms exercise
 // the transport/registry contract with an explicitly synthetic codec.
 if(process.platform!=='win32')Object.assign(provision,{seal:async s=>Buffer.from(s).toString('base64'),unseal:async s=>Buffer.from(s,'base64').toString('utf8')});
 const credential=await ensureWindowsAttachCredential(provision);
 assert.notEqual(credential.token,f.connection.token);
 assert.equal(h.clientRegistry.authenticate(credential.token).clientId,'windows-local-attach');
 assert.deepEqual(await ensureWindowsAttachCredential(provision),credential);
 const credentialPath=path.join(f.config.stateDir,'local-attach.dpapi'),saved=await fs.readFile(credentialPath);
 if(process.platform==='win32')assert.equal(saved.includes(Buffer.from(credential.token)),false);
 const server=createWindowsAttachServer({runtime:h.runtimeFacade,credential,port:0}),port=await server.start(),endpoint='http://127.0.0.1:'+port+'/mcp';
 t.after(()=>server.close());
 assert.equal(server.server.address().address,'127.0.0.1');
 let next=0;
 const rpc=async(method,params={})=>{
  const {body}=await windowsAttachRequest(endpoint,credential,JSON.stringify({jsonrpc:'2.0',id:++next,method,params}));
  const parsed=JSON.parse(body.includes('data:')?body.split('\n').findLast(l=>l.startsWith('data:')).slice(5):body);
  assert(!parsed.error,JSON.stringify(parsed.error));return parsed.result;
 };
 await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'owned-fixture',version:'1'}});
 await windowsAttachRequest(endpoint,credential,JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'}));
 const call=(name,args={})=>rpc('tools/call',{name,arguments:args});
 const health=await call('system.health');assert.equal(JSON.parse(health.content[0].text).ok,true);
 const target=path.join(f.config.__root,'local-attach-effect.txt'),write={jsonrpc:'2.0',id:50,method:'tools/call',params:{name:'filesystem.write',arguments:{path:target,content:'one local effect',operationId:'owned-local-attach-effect'}}};
 const raw=JSON.stringify(write);
 const clientNonce=randomBytes(32).toString('hex');
 const hello=await fetch(endpoint.replace('/mcp','/attach/challenge'),{headers:{'x-pc-attach-client':clientNonce},redirect:'error'});
 assert.equal(hello.status,200);const challenge=await hello.json();
 const signature=createHmac('sha256',credential.token).update(JSON.stringify(['pc-local-request-v1',credential.deviceId,challenge.challenge,createHash('sha256').update(raw).digest('hex')])).digest('hex');
 const headers={'content-type':'application/json',accept:'application/json, text/event-stream','x-pc-attach-challenge':challenge.challenge,'x-pc-attach-proof':signature};
 const bare=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+f.connection.token},body:raw,redirect:'error'});
 assert.equal(bare.status,401);await bare.text();
 const good=await fetch(endpoint,{method:'POST',headers,body:raw,redirect:'error'});assert.equal(good.status,200);await good.text();
 assert.equal(await fs.readFile(target,'utf8'),'one local effect');
 const replay=await fetch(endpoint,{method:'POST',headers,body:raw,redirect:'error'});assert.equal(replay.status,401);await replay.text();
 // The same signed proof cannot authorize altered request bytes.
 const nextHello=await fetch(endpoint.replace('/mcp','/attach/challenge'),{headers:{'x-pc-attach-client':clientNonce},redirect:'error'});
 const fresh=await nextHello.json(),freshSignature=createHmac('sha256',credential.token).update(JSON.stringify(['pc-local-request-v1',credential.deviceId,fresh.challenge,createHash('sha256').update(raw).digest('hex')])).digest('hex');
 const altered=await fetch(endpoint,{method:'POST',headers:{...headers,'x-pc-attach-challenge':fresh.challenge,'x-pc-attach-proof':freshSignature},body:JSON.stringify({...write,params:{...write.params,arguments:{...write.params.arguments,content:'not authorized'}}}),redirect:'error'});
 assert.equal(altered.status,401);await altered.text();assert.equal(await fs.readFile(target,'utf8'),'one local effect');
 const pause=server.prepare();assert.equal(pause.decision,'quiesced');
 await assert.rejects(windowsAttachRequest(endpoint,credential,raw),{code:'MCP_LOOPBACK_HTTP_503'});
 pause.resume();
 await fs.writeFile(f.config.killSwitchFile,'owned fixture stop',{mode:0o600});
 const blocked=await call('filesystem.write',{path:target,content:'must not write',operationId:'owned-local-attach-stopped'});
 assert.equal(blocked.isError,true);assert.equal(await fs.readFile(target,'utf8'),'one local effect');
 await fs.unlink(f.config.killSwitchFile);
 h.clientRegistry.revoke('windows-local-attach');
 await assert.rejects(windowsAttachRequest(endpoint,credential,raw),{code:'MCP_LOOPBACK_HTTP_401'});
 await assert.rejects(ensureWindowsAttachCredential(provision),{code:'LOCAL_ATTACH_ENROLLMENT_UNAVAILABLE'});
 assert.deepEqual(await fs.readFile(credentialPath),saved);
 assert.equal(h.clientRegistry.read().clients.find(x=>x.clientId==='windows-local-attach').revoked,true);
 await server.close();
 const closed=await h.close();if(!closed.closed)await h.retireOrphanedSupervisor();
});


test('optional Windows local attachment can fail to bind without stopping the existing host',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const occupied=net.createServer();
 await new Promise(resolve=>occupied.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>occupied.close(resolve)));
 const reports=[],credential={version:1,deviceId:f.connection.deviceId,clientId:'windows-local-attach',token:randomBytes(32).toString('base64url')};
 const lifecycle=createWindowsAttachLifecycle({host:h,port:occupied.address().port,ensure:async()=>credential,report:async v=>reports.push(v)});
 await lifecycle.start();
 assert.equal(reports.at(-1).code,'EADDRINUSE');assert.equal(reports.at(-1).listening,false);
 assert.equal(lifecycle.pauseForHandoff().decision,'quiesced');
 const client=await h.connectClient(f.config.localMcpToken),health=await client.call('system.health',{});
 assert.equal(health.ok,true);assert.equal(h.controller.worker.stopped,false);
 await lifecycle.close();assert.equal(reports.at(-1).code,'STOPPED');
 assert.equal((await h.close()).closed,true);
});

test('durable encrypted result outbox reconciles an accepted result before new session announcement, without repeating effects or reviving revoked clients',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const worker=h.controller.worker,priorSession=worker.session,request=worker.request,packets=[];
 const good=randomUUID(),revoked=randomUUID(),allowedPrincipal='d'.repeat(64),revokedPrincipal='c'.repeat(64);
 const target=path.join(f.config.__root,'durable-outbox-owned.txt'),other=path.join(f.config.__root,'revoked-outbox-owned.txt');
 worker.request=async(connection,url,options)=>{
  if(url.endsWith('/result')){packets.push(structuredClone(options.body));throw Object.assign(Error('owned lost result response'),{code:'CONNECTION_DATABASE_TIMEOUT'});}
  return request(connection,url,options);
 };
 for(const [id,principal,file,content] of [[good,allowedPrincipal,target,'durable owned effect'],[revoked,revokedPrincipal,other,'revoked owned effect']]){
  await assert.rejects(worker.execute({id,principal,deadline:Date.now()+15000,tool:'filesystem.write',args:{path:file,content,operationId:id}}),{code:'CONNECTION_DATABASE_TIMEOUT'});
 }
 assert.equal(packets.length,4);
 assert.deepEqual(packets[0],packets[1]);assert.deepEqual(packets[2],packets[3]);
 assert.equal(await fs.readFile(target,'utf8'),'durable owned effect');assert.equal(await fs.readFile(other,'utf8'),'revoked owned effect');
 const before=await h.controller.resultOutbox.scan();assert.equal(before.entries.length,2);assert.equal(before.invalid,0);
 for(const entry of before.entries){
  assert.equal(entry.body.session,priorSession);assert.deepEqual(entry.body,packets.find(p=>p.id===entry.body.id));
  const wire=await fs.readFile(path.join(h.controller.resultOutbox.directory,entry.name),'utf8');
  assert.ok(!wire.includes(f.connection.token));assert.ok(!wire.includes('owned effect'));assert.ok(!wire.includes(priorSession));
 }
 h.clientRegistry.revoke('hub-'+revokedPrincipal);
 assert.equal((await h.close()).closed,true);
 const restarted=f.make(),observed=[];
 const deliver=async(_connection,url,options)=>{
  if(url.endsWith('/result')){observed.push({result:structuredClone(options.body)});return {accepted:true,existing:true};}
  if(url.endsWith('/announce'))observed.push({announce:options.body.session});
  return {ok:true};
 };
 restarted.controller.request=deliver;restarted.controller.worker.request=deliver;
 await restarted.init();
 try{
  assert.notEqual(restarted.status().session,priorSession);assert.equal(observed.length,0);
  await restarted.controller.worker.announce(restarted.status().session);
  assert.deepEqual(observed[0],{result:packets[0]});assert.equal(observed[1].announce,restarted.status().session);assert.equal(observed.filter(x=>x.result).length,1);
  assert.equal(restarted.status().resultOutbox.recovered,1);
  const after=await restarted.controller.resultOutbox.scan();assert.deepEqual(after.entries.map(e=>e.body.id),[revoked]);
  const journal=id=>path.join(restarted.controller.bridge.stateDir,sha256(id)+'.json');
  assert.equal(JSON.parse(await fs.readFile(journal(good),'utf8')).state,'completed');
  assert.equal(JSON.parse(await fs.readFile(journal(revoked),'utf8')).state,'unknown');
  assert.equal(restarted.controller.bridge.deliveryUnknownJobs.size,1);
  assert.equal(await fs.readFile(target,'utf8'),'durable owned effect');assert.equal(await fs.readFile(other,'utf8'),'revoked owned effect');
  assert.equal((await restarted.close()).closed,true);
 }finally{restarted.controller.bridge.controlWatcher?.close();await restarted.controller.authority.release();}
});

test('optional fleet reporting corruption preserves the verified host, real local and cloud effects, and reports degraded update state',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const {startFleetUpdater}=await import('../src/companion/fleet-updater.mjs');
 const storageDir=path.join(f.config.__root,'owned-update-reporting');await fs.mkdir(storageDir,{mode:0o700});
 const journal=path.join(storageDir,'poller.json'),bad=Buffer.from(JSON.stringify({schemaVersion:1,deviceId:f.connection.deviceId,channel:'owner-development',counter:1,checksum:'0'.repeat(64)}));
 await fs.writeFile(journal,bad,{mode:0o600});
 const before=await fs.readFile(h.controller.stateFile),originalPid=h.status().workerPid;
 let requested=0,signal;
 const waiting=new Promise(resolve=>{signal=resolve;});
 const updater=await startFleetUpdater(h,{storageDir,stateDir:f.config.__root,connection:f.connection,releaseTrust:h.controller.releaseTrust,request:async()=>{requested++;throw Error('invalid journal must not reach update feed');},wait:async(_ms,_value,{signal:abort})=>{signal();if(abort.aborted)return;await new Promise(resolve=>abort.addEventListener('abort',resolve,{once:true}));}});
 t.after(()=>updater.close());
 await waiting;
 assert.equal(updater.status().phase,'blocked');assert.equal(updater.status().reasonCode,'FLEET_JOURNAL_INVALID');
 assert.equal(h.status().fleetUpdate.reasonCode,'FLEET_JOURNAL_INVALID');
 assert.equal(h.status().workerPid,originalPid);
 assert.equal(await startFleetUpdater(h,{}),updater);
 const client=await h.connectClient(f.config.localMcpToken),local=path.join(f.config.__root,'owned-local-while-update-blocked.txt'),remote=path.join(f.config.__root,'owned-cloud-while-update-blocked.txt');
 await client.call('filesystem.write',{path:local,content:'local effect',operationId:'owned-local-degraded-update'});
 assert.equal(await fs.readFile(local,'utf8'),'local effect');
 const worker=h.controller.worker;let posted;
 worker.request=async(_config,url,opts)=>{
  if(url.includes('/poll?'))return {job:{id:randomUUID(),principal:'c'.repeat(64),deadline:Date.now()+10000,tool:'filesystem.write',args:{path:remote,content:'cloud effect',operationId:'owned-cloud-degraded-update'}}};
  if(url.endsWith('/result')){posted=opts.body;return {accepted:true};}
  return {ok:true};
 };
 await worker.once();assert.equal(await fs.readFile(remote,'utf8'),'cloud effect');assert.ok(posted);assert.equal(posted.result.error,undefined);
 const status=JSON.parse(await fs.readFile(path.join(h.controller.stateDir,'connection-status.json'),'utf8'));
 assert.equal(status.telemetry.fleetUpdate.phase,'blocked');assert.equal(status.telemetry.fleetUpdate.reasonCode,'FLEET_JOURNAL_INVALID');
 assert.deepEqual(await fs.readFile(journal),bad);assert.deepEqual(await fs.readFile(h.controller.stateFile),before);assert.equal(requested,0);
 assert.equal((await h.close()).closed,true);
});

test('local startup and file execution stay available while cloud catalog announcement is stalled and retried',{timeout:20000},async t=>{
 const f=await fixture(t),h=f.host,controller=h.controller,worker=controller.worker;
 let entered,release,finished,announcements=0,polls=0;const pending=new Promise(r=>entered=r),hold=new Promise(r=>release=r),remoteDone=new Promise(r=>finished=r);
 const target=path.join(f.config.__root,'owned-local-offline-startup.txt'),remote=path.join(f.config.__root,'owned-cloud-after-outage.txt');
 controller.request=worker.request=async(_connection,url,options)=>{
  if(url.endsWith('/announce')){if(++announcements===1){entered();await hold;throw Object.assign(Error('fixture unavailable relay'),{code:'DEVICE_NETWORK_TIMEOUT'});}return {ok:true};}
  if(url.includes('/poll?')){assert.equal(worker.announced,true);if(++polls===1)return {job:{id:randomUUID(),principal:'a'.repeat(64),deadline:Date.now()+10000,tool:'filesystem.write',args:{path:remote,content:'remote effect',operationId:'owned-after-network-outage'}}};await remoteDone;worker.stop();return {job:null};}
  if(url.endsWith('/result')){assert.equal(options.body.result.error,undefined);finished();return {accepted:true};}
  return {ok:true};
 };
 let running;t.after(async()=>{release();finished();worker.stop();await running?.catch(()=>{});});
 await h.init();assert.equal(announcements,0);assert.equal(h.status().metadataPublicationPending,true);
 const client=await h.connectClient(f.config.localMcpToken),pid=h.status().workerPid;running=h.run();
 await pending;
 await client.call('filesystem.write',{path:target,content:'local effect during outage',operationId:'owned-offline-startup'});
 assert.equal(await fs.readFile(target,'utf8'),'local effect during outage');assert.equal(worker.announced,false);assert.equal(polls,0);
 assert.equal(h.status().workerPid,pid);assert.equal(controller.bridge.transition,null);assert.equal(controller.activationFence,null);
 release();await running;
 assert.equal(announcements,2);assert.equal(await fs.readFile(remote,'utf8'),'remote effect');assert.equal(h.status().workerPid,pid);
 assert.equal((await h.close()).closed,true);
});

test('an old catalog ACK cannot authorize polling after the verified runtime changes during publication',{timeout:20000},async t=>{
 const f=await fixture(t),h=f.host,controller=h.controller,worker=controller.worker;
 let entered,release,attempts=0,polls=0;const pending=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 const sessions=[];
 controller.request=worker.request=async(_connection,url,options)=>{
  if(url.endsWith('/announce')){sessions.push(options.body.session);if(++attempts===1){entered();await hold;}return {ok:true};}
  if(url.includes('/poll?')){polls++;assert.equal(attempts,2);assert.equal(worker.announced,true);worker.stop();return {job:null};}
  return {ok:true};
 };
 let running;t.after(async()=>{release();worker.stop();await running?.catch(()=>{});});
 await h.init();const before=h.status().workerPid;running=h.run();await pending;
 assert.equal((await controller.applyRelease(f.offer(2))).decision,'activated');assert.notEqual(h.status().workerPid,before);
 const client=await h.connectClient(f.config.localMcpToken),target=path.join(f.config.__root,'owned-new-source-offline.txt');
 await client.call('filesystem.write',{path:target,content:'new source is available',operationId:'owned-new-source-local'});
 assert.equal(await fs.readFile(target,'utf8'),'new source is available');assert.equal(polls,0);assert.equal(worker.announced,false);
 release();await running;assert.equal(attempts,2);assert.equal(polls,1);assert.deepEqual(sessions,[worker.session,worker.session]);assert.equal(h.status().metadataPublicationPending,false);
 assert.equal((await h.close()).closed,true);
});

test('retained hosted restart accepts its own torn temporary dispatch publication without replay or evidence loss',{timeout:30000},async t=>{
 const f=await fixture(t),h=f.host;await h.init();
 const client=await h.connectClient(f.config.localMcpToken),requestId=randomUUID(),target=path.join(f.config.__root,'owned-before-crash-residue.txt'),operation={action:'call',tool:'filesystem.write',args:{path:target,content:'one original effect',operationId:'owned-original-residue-effect'}};
 await h.dispatch(operation,client.identity,{requestId});
 assert.equal(await fs.readFile(target,'utf8'),'one original effect');
 const name=sha256('host:'+requestId)+'.json',canonical=path.join(h.controller.bridge.stateDir,name),temp=canonical+'.'+randomUUID()+'.tmp',before=await fs.readFile(canonical);
 assert.equal(JSON.parse(before).state,'completed');
 assert.equal((await h.close()).closed,true);
 const residue=before.subarray(0,20);await fs.writeFile(temp,residue,{mode:0o600});
 const restarted=f.make();await restarted.init();
 try{
  assert.equal(restarted.status().dispatchResidueCount,1);
  assert.equal(restarted.controller.bridge.unknownJobs.size,0);
  const next=await restarted.connectClient(f.config.localMcpToken);
  await assert.rejects(restarted.dispatch(operation,next.identity,{requestId}),{code:'RUNTIME_JOB_ALREADY_DISPATCHED'});
  const independent=path.join(f.config.__root,'owned-after-crash-residue.txt');
  await next.call('filesystem.write',{path:independent,content:'independent new effect',operationId:'owned-independent-residue-effect'});
  assert.equal(await fs.readFile(independent,'utf8'),'independent new effect');
  assert.equal(await fs.readFile(target,'utf8'),'one original effect');
  assert.deepEqual(await fs.readFile(canonical),before);assert.deepEqual(await fs.readFile(temp),residue);
  assert.equal((await restarted.close()).closed,true);
 }finally{restarted.controller.bridge.controlWatcher?.close();await restarted.controller.authority.release();}
});
