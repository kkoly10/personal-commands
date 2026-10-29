import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {composePasswordProviderActions,baselineMetadata,baselineMetadataInventory,inventoryRuntime,validateRuntimeRoots} from '../scripts/stage-windows-password-input.mjs';

const source=await fs.readFile(new URL('../src/platform/windows.mjs',import.meta.url),'utf8');
const currentCandidate=source.replace(/\r\n/g,'\n').split('\n').find(line=>line.startsWith('  }})),...Object.entries(actions)'));
assert(currentCandidate);
const clickNote="${tool==='ui.click_element'?'This semantically invokes/selects/toggles/expands a control; use ui.focus_element for an Edit field such as a browser address bar. ':''}";
const withNote=text=>text.replace('${targeting}',clickNote+'${targeting}');
const candidate=currentCandidate.replace(clickNote,'');
assert(currentCandidate===candidate||currentCandidate===withNote(candidate));
const original=candidate.replace(',execute:async (args,context={})=>{',',execute:async args=>{').replace("${targeting} ${['ui.set_text','ui.type'].includes(tool)?passwordInput:''} Snapshot",'${targeting} Snapshot');
const references=[candidate,withNote(candidate)];

test('the original exact provider line still composes to the committed password implementation',()=>{
 for(const reference of references)assert.equal(composePasswordProviderActions(original,reference),candidate);
});

test('the verified newer semantic-click note is preserved byte-for-byte',()=>{
 const installed=withNote(original);
 for(const reference of references){
 const composed=composePasswordProviderActions(installed,reference);
 assert.equal(composed,withNote(candidate));
 assert.equal(composed.split(clickNote).length-1,1);
 assert(composed.includes(',execute:async (args,context={})=>{'));
 assert(composed.includes("${['ui.set_text','ui.type'].includes(tool)?passwordInput:''}"));
 }
});

test('unknown or duplicated descriptions cannot pass the two exact accepted lines',()=>{
 const unknown=original.replace('${targeting}','Unknown provider behavior. ${targeting}');
 const changed=withNote(original).replace('This semantically invokes/','This differently invokes/');
 for(const reference of references)for(const installed of [unknown,changed,withNote(withNote(original))])assert.throws(()=>composePasswordProviderActions(installed,reference),{code:'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'});
 assert.throws(()=>composePasswordProviderActions(original,withNote(withNote(candidate))),{code:'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'});
});

test('changed execute signatures and schemas remain rejected with the known description',()=>{
 for(const reference of references){
 assert.throws(()=>composePasswordProviderActions(withNote(original).replace(',execute:async args=>{',',execute:async other=>{'),reference),{code:'PASSWORD_STAGE_PROVIDER_CONTEXT_CHANGED'});
 assert.throws(()=>composePasswordProviderActions(withNote(original).replace("expectedPid:{type:'integer',minimum:1}","expectedPid:{type:'integer',minimum:0}"),reference),{code:'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'});
 }
});

async function runtimeFixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-password-stage-layout-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 for(const name of ['native','bin','src','scripts','protocol','node_modules'])await fs.mkdir(path.join(root,name));
 for(const name of ['package.json','package-lock.json','RUNTIME-OVERLAY.json'])await fs.writeFile(path.join(root,name),'owned runtime fixture');
 return root;
}

test('only the two known baseline backups are accepted and excluded from runtime inventory',async t=>{
 const root=await runtimeFixture(t);
 await validateRuntimeRoots(root);
 for(const name of baselineMetadata)await fs.writeFile(path.join(root,name),'owned backup fixture '+name);
 await validateRuntimeRoots(root);
 const backups=await baselineMetadataInventory(root),runtime=await inventoryRuntime(root,{exclude:baselineMetadata});
 assert.deepEqual(baselineMetadata,['previous-task.xml','previous-mesh-kvm-task.xml']);
 assert.deepEqual(backups.map(file=>file.path).sort(),[...baselineMetadata].sort());
 assert(backups.every(file=>file.size>0&&/^[a-f0-9]{64}$/.test(file.sha256)));
 assert(runtime.every(file=>!baselineMetadata.includes(file.path)));
 assert.deepEqual(await baselineMetadataInventory(root),backups);
 for(const name of baselineMetadata)assert.equal(await fs.readFile(path.join(root,name),'utf8'),'owned backup fixture '+name);
});

test('unknown baseline root files remain rejected before any content read',async t=>{
 const root=await runtimeFixture(t);
 await fs.writeFile(path.join(root,'connection.json'),'owned unrelated fixture');
 await assert.rejects(validateRuntimeRoots(root),{code:'PASSWORD_STAGE_RUNTIME_LAYOUT_CHANGED'});
});

test('candidate layouts reject either backup, so baseline metadata cannot be copied into a candidate',async t=>{
 const root=await runtimeFixture(t);
 await validateRuntimeRoots(root,{candidate:true});
 for(const name of baselineMetadata){
  await fs.writeFile(path.join(root,name),'owned backup fixture');
  await assert.rejects(validateRuntimeRoots(root,{candidate:true}),{code:'PASSWORD_STAGE_RUNTIME_LAYOUT_CHANGED'});
  await fs.unlink(path.join(root,name));
 }
});
