import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {UpdatingCloudCompanion} from '../src/companion/updating-connection.mjs';
import {signReleaseOffer} from '../src/updates/release-offer.mjs';
import {inventory,sha256} from '../src/installation/release-kit.mjs';
import {tempConfig} from './helpers.mjs';

test('default signed-tree verifier launches actual copied runtime and refuses drift before retiring current source',async t=>{
 const config=await tempConfig(),agentRoot=fileURLToPath(new URL('../',import.meta.url)),children=[],launched=[],companions=[];
 t.after(async()=>{for(const child of children)if(child.exitCode===null&&child.signalCode===null)child.kill();await Promise.all(children.map(child=>child.exitCode!==null||child.signalCode!==null?Promise.resolve():new Promise(resolve=>child.once('exit',resolve))));for(const c of companions){c.bridge.controlWatcher?.close();await c.authority.release();}await fs.rm(config.__root,{recursive:true,force:true});});
 const connection={url:'https://owned-hub.example.test',deviceId:randomUUID(),token:'synthetic-tree-integration-token-12345'},results=[],principal='b'.repeat(64),jobs=[];
 const {publicKey,privateKey}=generateKeyPairSync('ed25519'),releases=[];
 const request=async(_connection,url,options={})=>{if(url.includes('/poll?'))return {job:jobs.shift()??null};if(url.endsWith('/result'))results.push(options.body);return {ok:true};};
 // These are full actual JS runtime/dependency copies. Internal npm links are
 // dereferenced in the owned fixture, not accepted as an archive link policy.
 for(const version of [1,2]){
  const root=path.join(config.__root,'runtime-'+version);await fs.mkdir(root);
  for(const name of ['src','protocol','node_modules'])await fs.cp(path.join(agentRoot,name),path.join(root,name),{recursive:true,dereference:true});
  const child=path.join(root,'src/devices/runtime-child.mjs');await fs.appendFile(child,'\n// owned version '+version+'\n');
  const files=await inventory(root),sourceCommit=String(version).repeat(40),treeDigest=sha256(JSON.stringify(files));
  await fs.writeFile(path.join(root,'RELEASE.json'),JSON.stringify({schemaVersion:1,sourceCommit,treeDigest,files}));
  const now=Date.now(),manifest={schemaVersion:1,kind:'personal-commands-runtime-v1',releaseId:'tree-'+version,sourceCommit,sequence:version,channel:'owner-test',accountId:'owned-tree-test',deviceIds:[connection.deviceId],issuedAt:now-1000,expiresAt:now+3600000,protocolVersion:1,stateVersion:1,artifacts:[{platform:process.platform,arch:process.arch,format:'tar.gz',url:'https://owned-releases.example.test/'+version+'.tar.gz',bytes:1,sha256:sha256('unused-download-fixture'),treeDigest,entrypoint:'src/devices/runtime-child.mjs'}]};
  releases.push({root,child,bytes:await fs.readFile(child),envelope:signReleaseOffer(manifest,{keyId:'owned-publisher',privateKey})});
 }
 const makeCompanion=name=>{const c=new UpdatingCloudCompanion({config,connection,stateDir:path.join(config.__root,name),releaseTrust:{keys:new Map([['owned-publisher',publicKey]]),accountId:'owned-tree-test',channel:'owner-test',artifactOrigins:['https://owned-releases.example.test']},request});const spawn=c.bridge.spawnChild;c.bridge.spawnChild=(...args)=>{launched.push(args[0]);const child=spawn(...args);children.push(child);return child;};companions.push(c);return c;};
 const positive=makeCompanion('positive');await positive.init(releases[0]);const firstPid=positive.bridge.childPid,positiveSession=positive.worker.session;
 for(const version of [1,2]){
  if(version===2){assert.equal((await positive.applyRelease(releases[1])).decision,'activated');assert.notEqual(positive.bridge.childPid,firstPid);}
  const target=path.join(config.__root,'effect-'+version+'.txt');jobs.push({id:randomUUID(),principal,deadline:Date.now()+30000,tool:'filesystem.write',args:{path:target,content:'actual verified source '+version,operationId:'verified-tree-write-'+version}});await positive.worker.once();assert.equal(await fs.readFile(target,'utf8'),'actual verified source '+version);assert.equal(positive.status().sourceCommit,String(version).repeat(40));
 }
 assert(results.every(row=>row.session===positiveSession&&!row.result.error));
 jobs.push({id:randomUUID(),principal,deadline:Date.now()+30000,tool:'filesystem.write',args:{path:releases[0].child,content:'must not corrupt retained rollback source',overwrite:true}});await positive.worker.once();
 assert.equal(results.at(-1).result.error.code,'PATH_PROTECTED');assert.deepEqual(await fs.readFile(releases[0].child),releases[0].bytes);
 assert.equal(positive.worker.session,positiveSession);assert.equal((await positive.close()).closed,true);
 const companion=makeCompanion('negative');
 await companion.init(releases[0]);const oldPid=companion.bridge.childPid,session=companion.worker.session;
 const staged=await companion.stageRelease(releases[1]);await fs.appendFile(releases[1].child,'// drift after stage\n');
 await assert.rejects(companion.activateStaged(staged),{code:'RELEASE_CONTENT_DRIFT'});assert.equal(companion.bridge.childPid,oldPid);
 // The selected worker was not retired; cleanup of the failed coordinator
 // transaction deliberately requires recovery before accepting more cloud work.
 assert.equal(companion.status().recoveryRequired,true);
 const persisted=JSON.parse(await fs.readFile(companion.stateFile,'utf8'));assert.equal(persisted.selected.digest,companion.status().actualReleaseDigest);assert.equal(persisted.highestSequence,2);
 assert.deepEqual(launched,[releases[0].child,releases[1].child,releases[0].child,releases[1].child]);assert.equal(companion.worker.session,session);assert.equal(results.length,3);
});
