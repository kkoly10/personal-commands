import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';

async function runtime(t,overrides={}){const c=await tempConfig(overrides),r=await new AgentRuntime(c).init();t.after(async()=>{await r.close();await fs.rm(c.__root,{recursive:true,force:true});});return r;}
test('CAP-01 effective policy readiness distinguishes supported but disabled tools',async t=>{
 const r=await runtime(t,{platform:'darwin',mode:'full',enableAppleScript:false,enableUiAutomation:true,allowCoordinateClicks:false});
 const p=await r.call('policy.status',{});assert.equal(p.toolReadiness['automation.applescript'].state,'disabled');assert.equal(p.toolReadiness['ui.click_coordinates'].reasonCode,'COORDINATE_CLICK_DISABLED');assert.equal(p.toolReadiness['filesystem.read'].state,'enabled');assert.equal(p.toolReadiness['filesystem.read'].argumentChecksRequired,true);
});
test('CAP-01 observe readiness rejects side effects without pretending OS permission was probed',async t=>{
 const r=await runtime(t,{mode:'observe'}),p=await r.call('policy.status',{});
 assert.equal(p.toolReadiness['filesystem.write'].reasonCode,'MODE_READ_ONLY');assert.equal(p.toolReadiness['filesystem.read'].backend,'NOT_PROBED');
});
test('CAP-03 Windows shell description matches the actual PowerShell contract',async t=>{
 const r=await runtime(t,{platform:'win32'});assert.match(r.registry.get('shell.exec').description,/PowerShell/);assert.doesNotMatch(r.registry.get('shell.exec').description,/raw zsh/);
});
test('CAP-13 mutating broad executors and overwrite operations carry truthful risk hints',async t=>{
 const r=await runtime(t);for(const name of ['filesystem.write','filesystem.copy','archive.compress_zip','archive.extract_zip','process.exec'])assert.equal(r.registry.get(name).meta.annotations.destructiveHint,true,name);
 assert.equal(r.registry.get('process.exec').meta.annotations.openWorldHint,true);
});
test('CAP-03 Mac browser schemas declare the actual accepted native application names',async t=>{
 const r=await runtime(t,{platform:'darwin'});for(const name of ['browser.front_url','browser.front_title','browser.list_tabs','browser.navigate','browser.switch_tab'])assert.deepEqual(r.registry.get(name).inputSchema.properties.browser.enum,['Safari','Google Chrome','Chromium','Brave Browser','Microsoft Edge'],name);
});
