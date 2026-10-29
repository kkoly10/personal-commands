import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {composePasswordProviderActions} from '../scripts/stage-windows-password-input.mjs';

const source=await fs.readFile(new URL('../src/platform/windows.mjs',import.meta.url),'utf8');
const candidate=source.replace(/\r\n/g,'\n').split('\n').find(line=>line.startsWith('  }})),...Object.entries(actions)'));
assert(candidate);
const original=candidate.replace(',execute:async (args,context={})=>{',',execute:async args=>{').replace("${targeting} ${['ui.set_text','ui.type'].includes(tool)?passwordInput:''} Snapshot",'${targeting} Snapshot');
const clickNote="${tool==='ui.click_element'?'This semantically invokes/selects/toggles/expands a control; use ui.focus_element for an Edit field such as a browser address bar. ':''}";
const withNote=text=>text.replace('${targeting}',clickNote+'${targeting}');

test('the original exact provider line still composes to the committed password implementation',()=>{
 assert.equal(composePasswordProviderActions(original,candidate),candidate);
});

test('the verified newer semantic-click note is preserved byte-for-byte',()=>{
 const installed=withNote(original),composed=composePasswordProviderActions(installed,candidate);
 assert.equal(composed,withNote(candidate));
 assert.equal(composed.split(clickNote).length-1,1);
 assert(composed.includes(',execute:async (args,context={})=>{'));
 assert(composed.includes("${['ui.set_text','ui.type'].includes(tool)?passwordInput:''}"));
});

test('unknown or duplicated descriptions cannot pass the two exact accepted lines',()=>{
 const unknown=original.replace('${targeting}','Unknown provider behavior. ${targeting}');
 const changed=withNote(original).replace('This semantically invokes/','This differently invokes/');
 for(const installed of [unknown,changed,withNote(withNote(original))])assert.throws(()=>composePasswordProviderActions(installed,candidate),{code:'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'});
});

test('changed execute signatures and schemas remain rejected with the known description',()=>{
 assert.throws(()=>composePasswordProviderActions(withNote(original).replace(',execute:async args=>{',',execute:async other=>{'),candidate),{code:'PASSWORD_STAGE_PROVIDER_CONTEXT_CHANGED'});
 assert.throws(()=>composePasswordProviderActions(withNote(original).replace("expectedPid:{type:'integer',minimum:1}","expectedPid:{type:'integer',minimum:0}"),candidate),{code:'PASSWORD_STAGE_PROVIDER_ACTIONS_CHANGED'});
});
