import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {windowsCloudRuntime} from '../src/devices/windows-cloud-runtime.mjs';
import {createMeshRecoveryLoopback,meshRecoveryProof,meshLocateProof} from '../src/devices/mesh-recovery-loopback.mjs';
import {MESH_RECOVERY_PORT,readMeshRecoveryKey,provisionMeshRecoveryKey} from '../src/devices/mesh-recovery-key.mjs';
import {runAnnouncedWorker} from '../src/devices/announced-worker.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049',principal='a'.repeat(64);
const token=()=>randomBytes(32).toString('base64url');
const signed=(credential,tool,args={},extra={})=>{
 const request={version:1,requestId:randomUUID(),deviceId,principal,tool,args,...extra};
 return {...request,proof:meshRecoveryProof(credential,request)};
};
async function rpc(port,request,{chunks=null,abort=false}={}){
 return new Promise((resolve,reject)=>{
  const socket=net.connect(port,'127.0.0.1');let bytes='';
  socket.on('connect',()=>{const input=Buffer.from(JSON.stringify(request)+'\n');if(chunks){socket.write(input.subarray(0,chunks));setTimeout(()=>socket.write(input.subarray(chunks)),10);}else socket.write(input);if(abort){socket.destroy();resolve(null);}});
  socket.on('data',data=>bytes+=data.toString());socket.on('error',reject);socket.on('end',()=>{if(!abort)try{resolve(JSON.parse(bytes.trim()));}catch(e){reject(e);}});
 });
}
async function fixture(config={}){
 const c=await tempConfig({mode:'full',...config}),credential=token(),runtime=windowsCloudRuntime(c,{deviceToken:token()});await runtime.agent.init();
 let listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
 return {c,credential,runtime,get listener(){return listener;},set listener(x){listener=x;},get port(){return listener.address().port;},async close(){await listener.close();await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});}};
}

test('exact device, HMAC proof and AI identity gate the loopback; listener is not public',async()=>{
 const f=await fixture();try{
  assert.equal(f.listener.address().address,'127.0.0.1');
  const ok=await rpc(f.port,signed(f.credential,'system.info'));
  assert.equal(ok.effectOutcome,'completed');assert.equal(ok.deviceId,deviceId);assert.equal(typeof ok.result.hostname,'string');
  await assert.rejects(fs.access(path.join(f.c.stateDir,'mesh-recovery-requests')));
  const wrongDevice=signed(f.credential,'system.info',{}, {deviceId:randomUUID()});
  assert.equal((await rpc(f.port,wrongDevice)).error.code,'MESH_RECOVERY_REQUEST_INVALID');
  const wrongKey=signed(token(),'system.info');assert.equal((await rpc(f.port,wrongKey)).error.code,'MESH_RECOVERY_AUTHENTICATION_FAILED');
  const wrongIdentity=signed(f.credential,'system.info');wrongIdentity.principal='b'.repeat(64);
  assert.equal((await rpc(f.port,wrongIdentity)).error.code,'MESH_RECOVERY_AUTHENTICATION_FAILED');
  const injected=signed(f.credential,'system.info',{}, {kind:'human'});
  assert.equal((await rpc(f.port,injected)).error.code,'MESH_RECOVERY_REQUEST_INVALID');
 }finally{await f.close();}
});

test('read-only HMAC locator identifies only the exact paired device without invoking a tool',async()=>{
 const f=await fixture();try{
  const request={version:1,kind:'locate',deviceId,nonce:randomUUID()};request.proof=meshLocateProof(f.credential,request);
  const canonical=`{"deviceId":"${deviceId}","kind":"locate","nonce":"${request.nonce}","version":1}`;
  assert.equal(request.proof,createHmac('sha256',f.credential).update('pc-mesh-locate-v1:'+canonical).digest('base64url'));
  const result=await rpc(f.port,request);
  assert.deepEqual(result,{version:1,kind:'locate',deviceId,nonce:request.nonce,matched:true,proof:meshLocateProof(f.credential,request,true)});
  assert.equal((await rpc(f.port,{...request,deviceId:randomUUID()})).matched,false);
  assert.equal((await rpc(f.port,{...request,proof:meshLocateProof(token(),request)})).matched,false);
  assert.equal((await rpc(f.port,{...request,extra:'ignored'})).matched,false);
  assert.equal((await rpc(f.port,{...request,nonce:randomUUID()})).matched,false);
  await assert.rejects(fs.access(path.join(f.c.stateDir,'mesh-recovery-requests')));
 }finally{await f.close();}
});

test('UTF-8 split inside Unicode JSON preserves a valid HMAC and real file result',async()=>{
 const f=await fixture();try{
  const file=path.join(f.c.__root,'résumé 🧪.txt'),req=signed(f.credential,'filesystem.write',{path:file,content:'café 🧪',operationId:'mesh-unicode-file-01'});
  const encoded=Buffer.from(JSON.stringify(req)+'\n'),split=encoded.indexOf(Buffer.from('é'))+1;
  const receipt=await rpc(f.port,req,{chunks:split});
  assert.equal(receipt.effectOutcome,'completed');assert.equal(await fs.readFile(file,'utf8'),'café 🧪');
 }finally{await f.close();}
});

test('lost acknowledgement and worker restart do not execute the same request twice',async()=>{
 const f=await fixture();try{
  const file=path.join(f.c.__root,'effect.txt'),req=signed(f.credential,'filesystem.write',{path:file,content:'once',operationId:'mesh-lost-ack-01'});
  await rpc(f.port,req,{abort:true});
  for(let i=0;i<100;i++){if(await fs.readFile(file,'utf8').catch(()=>null)==='once')break;await new Promise(r=>setTimeout(r,20));}
  assert.equal(await fs.readFile(file,'utf8'),'once');
  const duplicate=await rpc(f.port,req);
  assert.match(duplicate.error.code,/MESH_RECOVERY_(RESULT_ALREADY_RECORDED|OUTCOME_UNKNOWN)/);
  await f.listener.close();f.listener=createMeshRecoveryLoopback({runtime:f.runtime,deviceId,credential:f.credential,stateDir:f.c.stateDir,port:0});await f.listener.start();
  assert.match((await rpc(f.port,req)).error.code,/MESH_RECOVERY_(RESULT_ALREADY_RECORDED|OUTCOME_UNKNOWN)/);
  assert.equal(await fs.readFile(file,'utf8'),'once');
  const conflict=signed(f.credential,'filesystem.write',{path:file,content:'twice',operationId:'mesh-lost-ack-02'},{requestId:req.requestId});
  assert.equal((await rpc(f.port,conflict)).error.code,'MESH_RECOVERY_REQUEST_CONFLICT');
 }finally{await f.close();}
});

test('closing after a lost acknowledgement waits for the exact durable Mesh journal',async t=>{
 const c=await tempConfig({mode:'full'}),credential=token(),file=path.join(c.__root,'close-effect.txt');
 let enterJournal,releaseJournal,effects=0,closed=false;
 const journalEntered=new Promise(resolve=>enterJournal=resolve),journalGate=new Promise(resolve=>releaseJournal=resolve);
 const journalDir=path.join(c.stateDir,'mesh-recovery-requests'),rename=fs.rename.bind(fs);
 t.mock.method(fs,'rename',async(from,to)=>{if(String(to).startsWith(journalDir)){enterJournal();await journalGate;}return rename(from,to);});
 const runtime={agent:{closed:false,registry:new Map([['owned.write',{meta:{sideEffect:true},inputSchema:{properties:{}}}]])},call:async()=>{effects++;await fs.writeFile(file,'once');return {ok:true};}};
 const listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
 let restarted,socket;
 try{
  const request=signed(credential,'owned.write');
  socket=net.connect(listener.address().port,'127.0.0.1');socket.on('error',()=>{});
  await new Promise(resolve=>socket.once('connect',resolve));socket.write(JSON.stringify(request)+'\n');
  await journalEntered;socket.destroy();assert.equal(await fs.readFile(file,'utf8'),'once');
  const pendingClose=listener.close().then(result=>{closed=true;return result;});
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(closed,false,'socket close must not outrun the durable tombstone');
  releaseJournal();assert.deepEqual(await pendingClose,{drained:true});
  const tombstone=JSON.parse(await fs.readFile(path.join(journalDir,createHash('sha256').update(request.requestId).digest('hex')+'.json'),'utf8'));
  assert.equal(tombstone.state,'completed');
  restarted=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await restarted.start();
  assert.equal((await rpc(restarted.address().port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');
  assert.equal(effects,1);
 }finally{socket?.destroy();releaseJournal();await listener.close();await restarted?.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('bounded close retains unknown replay when an admitted Mesh effect has not settled',async()=>{
 const c=await tempConfig({mode:'full'}),credential=token(),file=path.join(c.__root,'pending-close-effect.txt');
 let enterEffect,releaseEffect,effects=0;
 const entered=new Promise(resolve=>enterEffect=resolve),gate=new Promise(resolve=>releaseEffect=resolve);
 const runtime={agent:{closed:false,registry:new Map([['owned.write',{meta:{sideEffect:true},inputSchema:{properties:{}}}]])},call:async()=>{effects++;enterEffect();await gate;await fs.writeFile(file,'once');return {ok:true};}};
 const listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0,closeDrainMs:25});await listener.start();
 let observer,socket;
 try{
  const request=signed(credential,'owned.write');
  socket=net.connect(listener.address().port,'127.0.0.1');socket.on('error',()=>{});
  await new Promise(resolve=>socket.once('connect',resolve));socket.write(JSON.stringify(request)+'\n');await entered;socket.destroy();
  assert.deepEqual(await listener.close(),{drained:false});
  const journal=path.join(c.stateDir,'mesh-recovery-requests',createHash('sha256').update(request.requestId).digest('hex')+'.json');
  assert.equal(JSON.parse(await fs.readFile(journal,'utf8')).state,'attempted');
  observer=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await observer.start();
  assert.equal((await rpc(observer.address().port,request)).error.code,'MESH_RECOVERY_OUTCOME_UNKNOWN');
  releaseEffect();for(let i=0;i<100&&listener.handoffStatus().operations;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(listener.handoffStatus().operations,0);assert.equal(JSON.parse(await fs.readFile(journal,'utf8')).state,'completed');
  assert.equal((await rpc(observer.address().port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');
  assert.equal(effects,1);
 }finally{socket?.destroy();releaseEffect();await listener.close();await observer?.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('case-distinct signed request IDs retain distinct journals on case-insensitive Windows filesystems',async()=>{
 const f=await fixture();try{
  const file=path.join(f.c.__root,'case-distinct.txt'),args={path:file,content:'same',overwrite:true};
  const upper=signed(f.credential,'filesystem.write',args,{requestId:'CaseSensitive01'});
  const lower=signed(f.credential,'filesystem.write',args,{requestId:'casesensitive01'});
  const first=await rpc(f.port,upper),second=await rpc(f.port,lower);
  assert.equal(first.effectOutcome,'completed',JSON.stringify(first));
  assert.equal(second.effectOutcome,'completed',JSON.stringify(second));
  assert.equal(await fs.readFile(file,'utf8'),'same');
  assert.equal((await fs.readdir(path.join(f.c.stateDir,'mesh-recovery-requests'))).length,2);
 }finally{await f.close();}
});

test('an optional side-effect operationId is pinned to the authenticated request ID',async()=>{
 const f=await fixture();try{
  const file=path.join(f.c.__root,'pinned.txt'),request=signed(f.credential,'filesystem.write',{path:file,content:'one'});
  assert.equal((await rpc(f.port,request)).effectOutcome,'completed');
  const history=await fs.readFile(f.c.idempotencyFile,'utf8');
  const ownerBoundId=createHash('sha256').update('hub-'+principal+'\0'+request.requestId).digest('hex');
  assert.ok(history.split('\n').some(line=>line.includes(`"operationId":"${ownerBoundId}"`)));
  assert.equal((await rpc(f.port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');
 }finally{await f.close();}
});

test('a full agent-runtime restart preserves recovery replay refusal and the original file',async()=>{
 const c=await tempConfig({mode:'full'}),credential=token(),deviceToken=token(),file=path.join(c.__root,'restart.txt');
 let runtime=windowsCloudRuntime(c,{deviceToken}),listener;
 try{
  await runtime.agent.init();listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
  const request=signed(credential,'filesystem.write',{path:file,content:'first',operationId:'mesh-runtime-restart-01'});
  assert.equal((await rpc(listener.address().port,request)).effectOutcome,'completed');
  await listener.close();await runtime.close();
  runtime=windowsCloudRuntime(c,{deviceToken});await runtime.agent.init();listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
  assert.equal((await rpc(listener.address().port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');
  assert.equal(await fs.readFile(file,'utf8'),'first');
 }finally{await listener?.close();await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('owner Stop and Private mode deny AI operations; Full mode remains runtime policy',async()=>{
 const f=await fixture({mode:'full'});try{
  const blockedFile=path.join(f.c.__root,'blocked-by-owner.txt');
  await fs.writeFile(path.join(f.c.stateDir,'PRIVATE_HUMAN'),'owned fixture');
  assert.equal((await rpc(f.port,signed(f.credential,'filesystem.write',{path:blockedFile,content:'bad',operationId:'mesh-private-denied-01'}))).error.code,'PRIVATE_HUMAN_ACTIVE');
  await assert.rejects(fs.access(blockedFile));
  await fs.rm(path.join(f.c.stateDir,'PRIVATE_HUMAN'));
  await fs.writeFile(f.c.killSwitchFile,'STOP');
  assert.equal((await rpc(f.port,signed(f.credential,'filesystem.write',{path:blockedFile,content:'bad',operationId:'mesh-stop-denied-01'}))).error.code,'KILL_SWITCH_ACTIVE');
  await assert.rejects(fs.access(blockedFile));
  await fs.rm(f.c.killSwitchFile);
  const health=await rpc(f.port,signed(f.credential,'system.health'));
  assert.equal(health.result.killSwitchActive,false);
 }finally{await f.close();}
 const restricted=await fixture({mode:'developer',enableHostShell:true});try{
  const receipt=await rpc(restricted.port,signed(restricted.credential,'shell.exec',{command:'echo should-not-run',operationId:'mesh-restricted-01'}));
  assert.equal(receipt.error.code,'FULL_MODE_REQUIRED');assert.notEqual(receipt.effectOutcome,'completed');
 }finally{await restricted.close();}
});

test('a privacy transition during one in-flight request suppresses the result',async()=>{
 const c=await tempConfig({mode:'full'}),credential=token();let enter,release;
 const entered=new Promise(r=>enter=r),waiting=new Promise(r=>release=r),file=path.join(c.__root,'must-not-appear.txt');
 const runtime=windowsCloudRuntime(c,{deviceToken:token(),capabilityProviders:[{tool:'filesystem.write',platform:process.platform,execute:async(_args,context)=>{enter();await waiting;await context.assertActive();await fs.writeFile(file,'bad');return {ok:true};}}]});
 await runtime.agent.init();const listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
 try{
  const pending=rpc(listener.address().port,signed(credential,'filesystem.write',{path:file,content:'bad',operationId:'mesh-inflight-private-01'}));
  await entered;await fs.writeFile(path.join(c.stateDir,'PRIVATE_HUMAN'),'owned fixture');release();
  const receipt=await pending;assert.match(receipt.error.code,/PRIVATE_HUMAN/);await assert.rejects(fs.access(file));
 }finally{release();await listener.close();await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('reply timeout marks the outcome unknown and never replays an in-flight effect',async t=>{
 const c=await tempConfig({mode:'full'}),credential=token();let enter,release,enterReturn,releaseReturn,dispatches=0,effects=0;
 const entered=new Promise(r=>enter=r),waiting=new Promise(r=>release=r),returnEntered=new Promise(r=>enterReturn=r),returnGate=new Promise(r=>releaseReturn=r),file=path.join(c.__root,'timeout.txt');
 const runtime=windowsCloudRuntime(c,{deviceToken:token(),capabilityProviders:[{tool:'filesystem.write',platform:process.platform,execute:async(_args,context)=>{effects++;enter();await waiting;await context.assertActive();await fs.writeFile(file,'once');return {ok:true};}}]});
 // A file effect is not completion of its enclosing dispatch or durable Mesh
 // receipt. Hold that distinction explicitly instead of assuming all remaining
 // policy/audit/journal work finishes within 100 ten-millisecond polls.
 const call=runtime.call.bind(runtime);t.mock.method(runtime,'call',async(...args)=>{dispatches++;const result=await call(...args);enterReturn();await returnGate;return result;});
 const within=async(promise,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Owned Mesh fixture did not reach '+label)),10000);})]);}finally{clearTimeout(timer);}};
 await runtime.agent.init();const listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0,replyMs:35});await listener.start();
 // Only the deliberately blocked first response has the short reply deadline.
 // Duplicate observations use the ordinary budget and the same durable store.
 const observer=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await observer.start();
 const idle=async()=>{while(listener.handoffStatus().operations)await new Promise(r=>setTimeout(r,10));};
 let request,phase='first-dispatch';
 try{
  request=signed(credential,'filesystem.write',{path:file,content:'once',operationId:'mesh-timeout-01'});
  const pending=rpc(listener.address().port,request);await within(entered,'effect admission');
  const timedOut=await pending;assert.equal(timedOut.error.code,'MESH_RECOVERY_REPLY_TIMEOUT');assert.equal(timedOut.effectOutcome,'unknown');
  assert.equal((await rpc(observer.address().port,request)).error.code,'MESH_RECOVERY_OUTCOME_UNKNOWN');
  phase='awaiting-runtime-return';release();await within(returnEntered,'completed runtime call');
  assert.equal(await fs.readFile(file,'utf8'),'once');
  assert.equal(listener.handoffStatus().operations,1);
  assert.equal((await rpc(observer.address().port,request)).error.code,'MESH_RECOVERY_OUTCOME_UNKNOWN','visible file bytes cannot complete the still-pending transport receipt');
  t.diagnostic(JSON.stringify({completionOracleProof:{fileEffectObserved:true,meshOperations:1,receiptStillUnknown:true,dispatches,effects}}));
  phase='awaiting-mesh-completion';releaseReturn();await within(idle(),'durable request completion');
  const tombstone=JSON.parse(await fs.readFile(path.join(c.stateDir,'mesh-recovery-requests',createHash('sha256').update(request.requestId).digest('hex')+'.json'),'utf8'));
  const canonicalRequest=JSON.stringify({args:{content:'once',operationId:'mesh-timeout-01',path:file},deviceId,principal,tool:'filesystem.write'});
  assert.equal(tombstone.state,'completed');assert.equal(tombstone.fingerprint,createHash('sha256').update(canonicalRequest).digest('hex'));
  phase='completed-replay-check';assert.equal((await rpc(observer.address().port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');assert.equal(dispatches,1);assert.equal(effects,1);
 }catch(error){
  let receiptState='unavailable';if(request)try{receiptState=JSON.parse(await fs.readFile(path.join(c.stateDir,'mesh-recovery-requests',createHash('sha256').update(request.requestId).digest('hex')+'.json'),'utf8')).state;}catch{}
  t.diagnostic(JSON.stringify({ownedMeshTimeoutFixture:{phase,dispatches,effects,receiptState,listener:listener.handoffStatus(),errorCode:error.code??error.name}}));throw error;
 }finally{release();releaseReturn();await within(idle(),'owned cleanup');await listener.close();await observer.close();await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});}
});

test('recovery credential is device-bound, sealed locally, and refreshed through device-authenticated route',async()=>{
 const c=await tempConfig(),credential=token(),connection={deviceId,url:'https://example.test',token:token()};try{
  assert.equal(await readMeshRecoveryKey({stateDir:c.stateDir,deviceId,unprotect:async s=>Buffer.from(s,'base64').toString()}),null);
  const saved=await provisionMeshRecoveryKey({stateDir:c.stateDir,connection,session:'fixture-session-01',request:async(_connection,route,options)=>{assert.equal(route,`/devices/${deviceId}/recovery-key`);assert.deepEqual(options.body,{session:'fixture-session-01'});assert.equal(options.timeoutMs,10000);return {version:1,deviceId,port:MESH_RECOVERY_PORT,credential};},protect:async s=>Buffer.from(s).toString('base64')});
  assert.equal(saved,credential);assert.ok(!(await fs.readFile(path.join(c.stateDir,'mesh-recovery.dpapi'),'utf8')).includes(credential));
  assert.equal(await readMeshRecoveryKey({stateDir:c.stateDir,deviceId,unprotect:async s=>Buffer.from(s,'base64').toString()}),credential);
  await assert.rejects(readMeshRecoveryKey({stateDir:c.stateDir,deviceId:randomUUID(),unprotect:async s=>Buffer.from(s,'base64').toString()}),{code:'MESH_RECOVERY_CREDENTIAL_INVALID'});
 }finally{await fs.rm(c.__root,{recursive:true,force:true});}
});

test('initial cloud announce failure retries without ending the local recovery process',async()=>{
 const calls=[];let attempts=0;const worker={stopped:false,status:async(...args)=>calls.push(['status',...args]),run:async()=>calls.push(['run']),stop:code=>{calls.push(['stop',code]);}};
 await runAnnouncedWorker({worker,announce:async()=>{attempts++;if(attempts<3)throw Object.assign(Error('unavailable'),{code:'DEVICE_DATABASE_UNAVAILABLE'});calls.push(['announce']);},afterAnnounce:async()=>calls.push(['credential']),pause:async()=>{}});
 assert.equal(attempts,3);assert.deepEqual(calls.map(x=>x[0]),['status','status','announce','credential','run']);
});

test('supervisor handoff waits for receive, disconnected effects, durable tombstone and socket drain',async t=>{
 const c=await tempConfig(),credential=token(),file=path.join(c.__root,'owned-handoff-effect.txt');
 let enterEffect,releaseEffect,enterJournal,releaseJournal,effects=0;
 const effectEntered=new Promise(resolve=>enterEffect=resolve),effectGate=new Promise(resolve=>releaseEffect=resolve),journalEntered=new Promise(resolve=>enterJournal=resolve),journalGate=new Promise(resolve=>releaseJournal=resolve);
 const runtime={agent:{closed:false,registry:new Map([['owned.write',{meta:{sideEffect:true},inputSchema:{properties:{}}}]])},call:async()=>{effects++;enterEffect();await effectGate;await fs.writeFile(file,'once');return {ok:true};}};
 const originalRename=fs.rename.bind(fs);t.mock.method(fs,'rename',async(from,to)=>{if(String(to).startsWith(path.join(c.stateDir,'mesh-recovery-requests'))){enterJournal();await journalGate;}return originalRename(from,to);});
 const listener=createMeshRecoveryLoopback({runtime,deviceId,credential,stateDir:c.stateDir,port:0});await listener.start();
 const request=signed(credential,'owned.write'),encoded=Buffer.from(JSON.stringify(request)+'\n'),socket=net.connect(listener.address().port,'127.0.0.1');socket.on('error',()=>{});
 const until=async condition=>{for(let i=0;i<200;i++){if(condition())return;await new Promise(resolve=>setTimeout(resolve,5));}assert.fail('owned listener did not reach expected bounded state');};
 try{
  await new Promise(resolve=>socket.once('connect',resolve));socket.write(encoded.subarray(0,7));await until(()=>listener.handoffStatus().sockets===1);
  assert.equal(listener.pauseForHandoff().decision,'defer');assert.equal(effects,0);
  socket.write(encoded.subarray(7));await effectEntered;assert.equal(listener.pauseForHandoff().decision,'defer');
  socket.destroy();await until(()=>listener.handoffStatus().sockets===0);assert.equal(listener.handoffStatus().operations,1);assert.equal(listener.pauseForHandoff().decision,'defer');
  releaseEffect();await journalEntered;assert.equal(await fs.readFile(file,'utf8'),'once');assert.equal(listener.pauseForHandoff().decision,'defer');
  releaseJournal();await until(()=>listener.handoffStatus().operations===0);
  const lease=listener.pauseForHandoff();assert.equal(lease.decision,'quiesced');
  await assert.rejects(rpc(listener.address().port,signed(credential,'owned.write')));assert.equal(effects,1);
  const tombstone=JSON.parse(await fs.readFile(path.join(c.stateDir,'mesh-recovery-requests',createHash('sha256').update(request.requestId).digest('hex')+'.json'),'utf8'));assert.equal(tombstone.state,'completed');
  lease.resume();assert.equal((await rpc(listener.address().port,request)).error.code,'MESH_RECOVERY_RESULT_ALREADY_RECORDED');assert.equal(effects,1);
 }finally{socket.destroy();releaseEffect();releaseJournal();await listener.close();await fs.rm(c.__root,{recursive:true,force:true});}
});
