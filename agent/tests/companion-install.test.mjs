import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {inventory,sha256,verifyRelease} from '../src/installation/release-kit.mjs';
import {installDevelopmentCompanion,rollbackDevelopmentCompanion,recoverDevelopmentInstallation,developmentInstallationStatus} from '../src/companion/install.mjs';

const run=promisify(execFile);
async function fixture(t){const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-install-model-')));t.after(()=>fs.rm(root,{recursive:true,force:true}));t.diagnostic('Owned installer fixture: '+root);return root;}
// Model fixtures exercise actual filesystem transactions. Native/runtime
// acceptance separately uses the full built package in companion-package.test.
async function pkg(root,letter){
 const dir=path.join(root,'source-'+letter);await fs.mkdir(dir);
 await fs.writeFile(path.join(dir,'personal-commands'),'#!/bin/sh\nprintf '+letter+'\n',{mode:0o755});
 const files=await inventory(dir),m={schemaVersion:1,sourceCommit:letter.repeat(40),treeDigest:sha256(JSON.stringify(files)),files};await fs.writeFile(path.join(dir,'RELEASE.json'),JSON.stringify(m));return dir;
}
const verify=async root=>({...await verifyRelease(root),distribution:'development',publisherAuthenticated:false});
const probe=async()=>({startup:'model_only'});
const opts={verify,probe};

test('new install, update and rollback use actual retained bytes and one stable launcher',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'Managed café 🧪');
 const state=path.join(root,'unrelated-state');await fs.mkdir(state);await fs.writeFile(path.join(state,'KILL_SWITCH'),'owned human-stop fixture');await fs.writeFile(path.join(state,'journal'),'retained task');
 const before=await fs.readFile(path.join(state,'KILL_SWITCH'));
 const first=await installDevelopmentCompanion({source:a,destination,...opts});
 assert.equal(first.current.sourceCommit,'a'.repeat(40));assert.equal(first.takesEffect,'next_start');assert.equal(first.publisherAuthenticated,false);
 const command=path.join(destination,'personal-commands');assert.equal((await run(command,[])).stdout,'a');
 const changed=await installDevelopmentCompanion({source:b,destination,...opts});assert.equal(changed.current.sourceCommit,'b'.repeat(40));assert.equal((await run(command,[])).stdout,'b');
 const rolled=await rollbackDevelopmentCompanion({destination,...opts});assert.equal(rolled.current.sourceCommit,'a'.repeat(40));assert.equal((await run(command,[])).stdout,'a');
 assert.equal((await fs.readdir(path.join(destination,'releases'))).length,2);
 assert.deepEqual(await fs.readFile(path.join(state,'KILL_SWITCH')),before);assert.equal(await fs.readFile(path.join(state,'journal'),'utf8'),'retained task');
});

test('corrupt candidate and failed startup preserve the current selection',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});
 await assert.rejects(installDevelopmentCompanion({source:b,destination,verify,probe:async()=>{throw Object.assign(Error(),{code:'MODEL_STARTUP_FAILED'});}}),{code:'MODEL_STARTUP_FAILED'});
 assert.equal((await developmentInstallationStatus({destination,verify})).current.sourceCommit,'a'.repeat(40));
 await fs.appendFile(path.join(b,'personal-commands'),'corrupt');await assert.rejects(installDevelopmentCompanion({source:b,destination,...opts}),{code:'RELEASE_CONTENT_DRIFT'});
 assert.equal((await run(path.join(destination,'personal-commands'),[])).stdout,'a');
 assert(!(await fs.readdir(destination)).some(n=>n.includes('.staging-')));
});

test('unmanaged data, nested output, symlink roots and unknown selectors are preserved',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),destination=path.join(root,'unrelated');await fs.mkdir(destination);await fs.writeFile(path.join(destination,'important.txt'),'keep');
 await assert.rejects(installDevelopmentCompanion({source:a,destination,...opts}),{code:'COMPANION_INSTALL_UNMANAGED_DIRECTORY'});assert.equal(await fs.readFile(path.join(destination,'important.txt'),'utf8'),'keep');
 await assert.rejects(installDevelopmentCompanion({source:a,destination:path.join(a,'nested'),...opts}),{code:'COMPANION_INSTALL_NESTED_PATH'});
 const link=path.join(root,'link');await fs.symlink(destination,link);await assert.rejects(installDevelopmentCompanion({source:a,destination:link,...opts}),{code:'COMPANION_INSTALL_ROOT_INVALID'});
 const managed=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination:managed,...opts});await fs.unlink(path.join(managed,'current'));await fs.symlink('../unrelated',path.join(managed,'current'));
 await assert.rejects(rollbackDevelopmentCompanion({destination:managed,...opts}),{code:'COMPANION_INSTALL_SELECTOR_INVALID'});assert.equal(await fs.readlink(path.join(managed,'current')),'../unrelated');
});

test('idempotent install and competing installers never overwrite a different selection',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});
 const same=await installDevelopmentCompanion({source:a,destination,...opts});assert.equal(same.changed,false);
 let entered,release;const ready=new Promise(r=>entered=r),wait=new Promise(r=>release=r);
 const first=installDevelopmentCompanion({source:b,destination,verify,probe:async()=>{entered();await wait;return {startup:'model_only'};}});await ready;
 await assert.rejects(installDevelopmentCompanion({source:a,destination,...opts}),{code:'DEVICE_AUTHORITY_BUSY'});release();await first;
 assert.equal((await developmentInstallationStatus({destination,verify})).current.sourceCommit,'b'.repeat(40));
});

test('failure after selector commit rolls back executable selection without restoring runtime state',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});
 await assert.rejects(installDevelopmentCompanion({source:b,destination,...opts,afterSwitch:async()=>{throw Object.assign(Error(),{code:'MODEL_POST_SWITCH_FAILURE'});}}),{code:'COMPANION_INSTALL_ROLLED_BACK'});
 const status=await developmentInstallationStatus({destination,verify});assert.equal(status.current.sourceCommit,'a'.repeat(40));assert.equal(status.pending,null);assert.equal((await run(path.join(destination,'personal-commands'),[])).stdout,'a');
});

test('recovery observes a prepared transition instead of guessing or running a task',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});await installDevelopmentCompanion({source:b,destination,...opts});
 const record=path.join(destination,'INSTALLATION.json'),saved=JSON.parse(await fs.readFile(record,'utf8'));saved.pending={from:saved.previous,to:saved.current};saved.current=saved.previous;saved.previous=null;await fs.writeFile(record,JSON.stringify(saved));
 assert.equal((await developmentInstallationStatus({destination,verify})).needsReconciliation,true);
 await assert.rejects(installDevelopmentCompanion({source:a,destination,...opts}),{code:'COMPANION_INSTALL_RECOVERY_REQUIRED'});
 const recovered=await recoverDevelopmentInstallation({destination,...opts});assert.equal(recovered.current.sourceCommit,'b'.repeat(40));assert.equal(recovered.pending,null);assert.equal(recovered.reconciled,true);
});

test('an interrupted initial layout can finish without deleting or replacing owned files',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),destination=path.join(root,'managed');await fs.mkdir(destination);
 await fs.writeFile(path.join(destination,'INSTALLATION.json'),JSON.stringify({schemaVersion:1,kind:'development-companion',current:null,previous:null,pending:null,events:[]}));
 const result=await installDevelopmentCompanion({source:a,destination,...opts});assert.equal(result.current.sourceCommit,'a'.repeat(40));assert.equal((await run(result.stableCommand,[])).stdout,'a');
});

test('a concurrent unexpected valid selector is preserved, not overwritten by rollback',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),c=await pkg(root,'c'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});
 const meta=await verify(c),id=meta.sourceCommit+'-'+meta.treeDigest;await fs.cp(c,path.join(destination,'releases',id),{recursive:true});
 await assert.rejects(installDevelopmentCompanion({source:b,destination,...opts,afterSwitch:async()=>{await fs.unlink(path.join(destination,'current'));await fs.symlink('releases/'+id,path.join(destination,'current'));throw Error('external edit');}}),{code:'COMPANION_INSTALL_RECOVERY_REQUIRED'});
 assert.equal(await fs.readlink(path.join(destination,'current')),'releases/'+id);assert.equal((await run(path.join(destination,'personal-commands'),[])).stdout,'c');
 await assert.rejects(recoverDevelopmentInstallation({destination,...opts}),{code:'COMPANION_INSTALL_CONCURRENT_CHANGE'});
});

test('crashes before and after selector publication reconcile the actual files and release the mutex',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b');
 for(const phase of ['afterPrepared','afterSwitch']){
  const destination=path.join(root,phase);await installDevelopmentCompanion({source:a,destination,...opts});
  const script=`import {installDevelopmentCompanion} from ${JSON.stringify(new URL('../src/companion/install.mjs',import.meta.url).href)};import {verifyRelease} from ${JSON.stringify(new URL('../src/installation/release-kit.mjs',import.meta.url).href)};await installDevelopmentCompanion({source:process.argv[1],destination:process.argv[2],verify:async root=>({...await verifyRelease(root),distribution:'development',publisherAuthenticated:false}),probe:async()=>({startup:'model_only'}),${phase}:async()=>process.exit(86)});`;
  await assert.rejects(run(process.execPath,['--input-type=module','-e',script,b,destination]),e=>e.code===86);
  const pending=await developmentInstallationStatus({destination,verify});assert.equal(pending.needsReconciliation,true);assert.equal(pending.current.sourceCommit,(phase==='afterPrepared'?'a':'b').repeat(40));
  const result=await recoverDevelopmentInstallation({destination,...opts});assert.equal(result.reconciled,true);assert.equal(result.needsReconciliation,false);assert.equal((await run(result.stableCommand,[])).stdout,phase==='afterPrepared'?'a':'b');
 }
});

test('copied bytes must match the independent source identity before selector publication',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed');await installDevelopmentCompanion({source:a,destination,...opts});
 await assert.rejects(installDevelopmentCompanion({source:b,destination,probe,verify:async directory=>{if(path.basename(directory).startsWith('.staging-'))await fs.appendFile(path.join(directory,'personal-commands'),'corruption');return verify(directory);}}),{code:'RELEASE_CONTENT_DRIFT'});
 assert.equal((await run(path.join(destination,'personal-commands'),[])).stdout,'a');assert(!(await fs.readdir(destination)).some(n=>n.startsWith('.staging-')));
});

test('a missing installation package does not incorrectly request cloud pairing',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t);
 await assert.rejects(run(process.execPath,[fileURLToPath(new URL('../cli/personal-commands.mjs',import.meta.url)),'install-local',path.join(root,'missing-package'),path.join(root,'destination')]),error=>{
  assert.equal(error.code,1);assert.doesNotMatch(error.stderr,/No saved connection/);return true;
 });
 assert.deepEqual(await fs.readdir(root),[]);
});

test('an already-starting process stays bound to its immutable version during an update',{skip:process.platform!=='darwin'},async t=>{
 const root=await fixture(t),a=await pkg(root,'a'),b=await pkg(root,'b'),destination=path.join(root,'managed'),ready=path.join(root,'ready'),gate=path.join(root,'continue');
 await fs.writeFile(path.join(a,'personal-commands'),'#!/bin/sh\nset -eu\npc_package_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\n: > "$1"\nwhile [ ! -f "$2" ]; do /bin/sleep 0.02; done\n/bin/cat "$pc_package_root/variant.txt"\n',{mode:0o755});
 for(const [directory,value]of [[a,'a'],[b,'b']]){await fs.writeFile(path.join(directory,'variant.txt'),value);const old=JSON.parse(await fs.readFile(path.join(directory,'RELEASE.json'),'utf8')),files=await inventory(directory);await fs.writeFile(path.join(directory,'RELEASE.json'),JSON.stringify({...old,files,treeDigest:sha256(JSON.stringify(files))}));}
 await installDevelopmentCompanion({source:a,destination,...opts});
 const outcome=run(path.join(destination,'personal-commands'),[ready,gate],{timeout:10000});
 const until=Date.now()+5000;while(!await fs.stat(ready).catch(()=>false)){assert(Date.now()<until,'owned process started');await new Promise(r=>setTimeout(r,20));}
 await installDevelopmentCompanion({source:b,destination,...opts});await fs.writeFile(gate,'continue');
 assert.equal((await outcome).stdout,'a');assert.equal((await run(path.join(destination,'personal-commands'),[])).stdout,'b');
});
