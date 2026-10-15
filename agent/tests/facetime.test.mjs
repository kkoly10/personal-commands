import test from 'node:test';import assert from 'node:assert/strict';
import {createFaceTimeTools,normalizeTarget,recipientMatches} from '../src/tools/facetime.mjs';
const target='test@example.invalid';
function fixture(rows) {let calls=[];return {calls,adapter:{inspect:async()=>({window:'',elements:rows}),focus:async()=>{},press:async n=>calls.push(n),set:async()=>{},commit:async()=>{}}};}
test('FaceTime requires exact sole recipient, not substring or four digits',()=>{
 assert.equal(recipientMatches({elements:[{role:'AXPopUpButton',description:'other'+target}]},target),false);
 assert.equal(recipientMatches({elements:[{role:'AXPopUpButton',description:target},{role:'AXPopUpButton',description:'other@example.invalid'}]},target),false);
 assert.equal(normalizeTarget('+1 (555) 010-1234'),'15550101234');
});
test('FaceTime confirm without prepare cannot call',async()=>{const f=fixture([]);const t=createFaceTimeTools({},f);await assert.rejects(t.confirmCall({target}),e=>e.code==='FACETIME_NOT_PREPARED');assert.deepEqual(f.calls,[]);});
test('FaceTime missing live controls fail closed',async()=>{const f=fixture([]);const t=createFaceTimeTools({},f);for(const n of ['answer','decline','end'])await assert.rejects(t[n](),e=>e.code==='CONTROL_MISSING');assert.deepEqual(f.calls,[]);});
test('FaceTime changed recipient blocks confirm after preparation',async()=>{
 let rows=[{role:'AXTextField'}];let calls=[];
 const t=createFaceTimeTools({}, {adapter:{focus:async()=>{},inspect:async()=>({elements:rows}),set:async()=>{},commit:async()=>{rows=[{role:'AXPopUpButton',description:target},{role:'AXButton',description:'FaceTime',enabled:true}]},press:async n=>calls.push(n)}});
 await t.prepareCall({target});rows[0].description='other@example.invalid';await assert.rejects(t.confirmCall({target}),e=>e.code==='FACETIME_TARGET_MISMATCH');assert.deepEqual(calls,[]);
});

test('FaceTime phone chip duplicate representations and call-options menu preserve exact identity',()=>{const elements=[{role:'AXPopUpButton',description:'\u200e+1 (202) 555-0130, +12025550130'},{role:'AXPopUpButton',description:'call-options-dropdown'}];assert.equal(recipientMatches({elements},'+12025550130'),true);elements[0].description='+1 (202) 555-0130, +12025550131';assert.equal(recipientMatches({elements},'+12025550130'),false);elements[0].description='Someone, +12025550130';assert.equal(recipientMatches({elements},'+12025550130'),false);});

test('concurrent FaceTime confirmations consume preparation once',async()=>{let rows=[{role:'AXTextField'}],calls=[];const t=createFaceTimeTools({}, {adapter:{focus:async()=>{},inspect:async()=>{await new Promise(r=>setTimeout(r,20));return{elements:rows}},set:async()=>{},commit:async()=>{rows=[{role:'AXPopUpButton',description:target},{role:'AXButton',description:'FaceTime',enabled:true}]},press:async n=>calls.push(n)}});await t.prepareCall({target});const results=await Promise.allSettled([t.confirmCall({target}),t.confirmCall({target})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.deepEqual(calls,['FaceTime']);assert.equal(results.find(r=>r.status==='rejected').reason.code,'FACETIME_NOT_PREPARED');});
