// Opt-in bounded demonstration. Does not install or restart Personal Commands.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {rig,fixtureChannel,makeRoot,stableTransport,until,effects} from '../tests/fixtures/account-update-fixture.mjs';
import {prototypeChildCount} from '../src/updates/prototype-supervisor.mjs';
async function waitForActivationGate(gate,activation){
 let timer;try{
  // Observe activation rejection immediately, including failures before the
  // selection hook can open the gate. A completed activation cannot supply it.
  await Promise.race([gate,activation.then(()=>{throw Error('DEMO_ACTIVATION_GATE_NOT_REACHED');}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('DEMO_ACTIVATION_GATE_TIMEOUT')),6000);})]);
 }finally{clearTimeout(timer);}
}
const args=process.argv.slice(2);if(args.length!==4||args[0]!=='--expected-hostname'||args[2]!=='--out'||os.hostname()!==args[1]||!path.isAbsolute(args[3]))throw Error('Explicit exact hostname and absolute new evidence path required.');
const out=args[3];await fs.lstat(out).then(()=>{throw Error('EVIDENCE_ALREADY_EXISTS');},error=>{if(error.code!=='ENOENT')throw error;});await fs.mkdir(path.dirname(out),{recursive:true});const claim=await fs.open(out+'.claim','wx');await claim.close();
const record={schema:1,scope:'ISOLATED_UPDATE_PROTOTYPE_NOT_INSTALLED',startedAt:new Date().toISOString(),hostname:os.hostname(),platform:process.platform,osRelease:os.release(),arch:process.arch,node:process.version,status:'running',installedServicesChanged:false,permissionChanges:false,samples:[],cleanup:{}};
let setup,channel,fixtureRoot,transport,lease,work,activation,queued,unblock,armed=false;
try{
 let entered;const atGate=new Promise(r=>{entered=r}),gateWait=new Promise(r=>{unblock=r});
 channel=await fixtureChannel();fixtureRoot=await makeRoot();
 setup=await rig(null,{channel,root:fixtureRoot,bootstrap:false,hooks:{beforeSelection:async()=>{if(armed){entered();await gateWait;}}}});const s=setup.supervisor;
 await s.receive(channel.offer('v1',1));await s.activate();
 transport=await stableTransport(s);const before=await transport.request('health');record.before=before;
 lease=s.acquire('human-browser');
 work=transport.request('append',{operationId:'demo-existing-work',input:{marker:'started-before-offer',delayMs:900}});await until(()=>s.active.size===1,'existing operation started');
 const envelope=setup.channel.offer('v2',2);setup.channel.publish(envelope);const fetched=await fetch(setup.channel.origin+'/release');await s.receive(await fetched.json());
 record.offer={publicationCount:1,digest:s.journal.highestDigest,sequence:s.journal.highestSequence,stagedWhileOldWorkRunning:s.active.size===1};assert.equal(record.offer.stagedWhileOldWorkRunning,true);
 await s.activate();record.busy=s.status();assert.equal(record.busy.activeRelease,'v1');assert(record.busy.blockers.includes('human-browser'));
 for(let i=0;i<10;i++){record.samples.push(await transport.request('health'));await delay(20);}
 record.existingWork=await work;assert.equal(record.existingWork.version,'v1');await s.activate();assert.equal(s.current.version,'v1');
 lease.release();lease=null;armed=true;activation=s.activate();await waitForActivationGate(atGate,activation);
 queued=transport.request('append',{operationId:'demo-boundary-work',input:{marker:'arrived-during-switch'}});await until(()=>s.queue.length===1,'new operation queued');
 record.boundary=await transport.request('health');assert.equal(record.boundary.gateClosed,true);assert.equal((await effects(setup.root)).length,1);
 unblock();await activation;record.queuedWork=await queued;assert.equal(record.queuedWork.version,'v2');
 record.after=await transport.request('health');assert.equal(record.after.connectionId,before.connectionId);assert.equal(record.after.supervisorPid,before.supervisorPid);assert.notEqual(record.after.workerPid,before.workerPid);assert.equal(record.after.activeRelease,'v2');
 const replay=await transport.request('append',{operationId:'demo-existing-work',input:{marker:'started-before-offer',delayMs:900}});assert.equal(replay.replayed,true);
 record.observedEffects=await effects(setup.root);assert.equal(record.observedEffects.length,2);assert.equal(new Set(record.observedEffects.map(x=>x.operationId)).size,2);
 record.connection={sameConnection:true,sameSupervisor:true,workerChanged:true,unexpectedClosures:transport.closures,healthSamples:record.samples.length+3};assert.equal(transport.closures,0);assert(record.samples.every(x=>x.connectionId===before.connectionId));
 record.events=s.events;record.finalJournal=JSON.parse(await fs.readFile(path.join(setup.root,'coordinator.json'),'utf8'));record.status='passed';
}catch(error){record.status='failed';record.failure={code:error.code??error.name,message:error.message};process.exitCode=1;}
finally{
 const attempt=async(step,fn)=>{try{await fn();return true;}catch(error){const code=error.code??error.message;record.status='failed';record.cleanup.error??=code;(record.cleanup.errors??=[]).push({step,code});process.exitCode=1;return false;}};
 await attempt('activation-gate',()=>unblock?.());await attempt('lease',()=>lease?.release());await Promise.allSettled([work,activation,queued].filter(Boolean));
 if(transport)await attempt('transport',()=>transport.close());
 if(setup)await attempt('supervisor',()=>setup.close());if(channel)await attempt('channel',()=>channel.close());
 if(fixtureRoot)await attempt('fixture-directory',async()=>{await fs.rm(fixtureRoot,{recursive:true,force:true});record.cleanup.fixtureDirectoryAbsent=await fs.lstat(fixtureRoot).then(()=>false,e=>{if(e.code==='ENOENT')return true;throw e;});assert.equal(record.cleanup.fixtureDirectoryAbsent,true);});
 await attempt('fixture-children',()=>{record.cleanup.remainingFixtureChildren=prototypeChildCount();assert.equal(record.cleanup.remainingFixtureChildren,0);});
 const agent=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');record.sourceHashes={};for(const file of ['src/updates/prototype-manifest.mjs','src/updates/prototype-supervisor.mjs','tests/fixtures/account-update-fixture.mjs','scripts/prototype-account-updates.mjs'])await attempt('source-hash:'+file,async()=>{record.sourceHashes[file]=createHash('sha256').update(await fs.readFile(path.join(agent,file))).digest('hex');});
 record.finishedAt=new Date().toISOString();const render=()=>JSON.stringify(record,null,2)+'\n',evidence=await fs.open(out,'wx');
 try{
  await evidence.writeFile(render());await evidence.sync();
  // Keep the claim if evidence cannot be saved. If releasing it fails, retain
  // that failure in the evidence through the handle for this newly owned file.
  if(!await attempt('evidence-claim',()=>fs.unlink(out+'.claim'))){await evidence.truncate(0);await evidence.write(render(),0,'utf8');await evidence.sync();}
 }finally{await evidence.close();}
 console.log(JSON.stringify({status:record.status,hostname:record.hostname,scope:record.scope,connection:record.connection,observedEffects:record.observedEffects?.length,cleanup:record.cleanup,evidence:out}));
}
