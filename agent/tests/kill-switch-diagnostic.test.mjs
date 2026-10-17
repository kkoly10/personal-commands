import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempConfig} from './helpers.mjs';
import {killSwitchActive,killSwitchStatus,authorize} from '../src/policy.mjs';
import {createSystemTools} from '../src/tools/system.mjs';

async function isolated(callback) {
  const config=await tempConfig();
  try {await callback(config);} finally {await fs.rm(config.__root,{recursive:true,force:true});}
}

test('missing marker reports inactive without authorizing any hidden writes',async()=>{
  await isolated(async config=>{
    const state=await killSwitchStatus(config);
    assert.deepEqual(state,{active:false,reason:'MARKER_ABSENT'});
    assert.equal(await killSwitchActive(config),false);
    const health=await createSystemTools(config,{list:()=>[]}).health();
    assert.equal(health.killSwitchActive,false);
    assert.equal(health.killSwitch.reason,'MARKER_ABSENT');
  });
});

test('legacy live-validation marker is diagnosed but still BLOCKS access',async()=>{
  await isolated(async config=>{
    await fs.writeFile(config.killSwitchFile,'live-validation',{mode:0o600});
    const state=await killSwitchStatus(config);
    assert.equal(state.active,true);
    assert.equal(state.reason,'LEGACY_LIVE_VALIDATION_MARKER');
    assert.equal(state.markerType,'regular_file');
    assert.match(state.modifiedAt,/^\d{4}-\d{2}-\d{2}T/);
    assert.equal(await killSwitchActive(config),true);
    const health=await createSystemTools(config,{list:()=>[]}).health();
    assert.equal(health.killSwitchActive,true);
    assert.equal(health.killSwitch.reason,'LEGACY_LIVE_VALIDATION_MARKER');
    assert.equal(JSON.stringify(health).includes('live-validation'),false);
    await assert.rejects(
      ()=>authorize(config,{sideEffect:false,capability:'filesystem',toolName:'filesystem.read'},{}),
      error=>error.code==='KILL_SWITCH_ACTIVE'
    );
  });
});

test('unknown marker remains active without disclosing arbitrary contents',async()=>{
  await isolated(async config=>{
    await fs.writeFile(config.killSwitchFile,'unrecognized local control text',{mode:0o600});
    const state=await killSwitchStatus(config);
    assert.equal(state.active,true);
    assert.equal(state.reason,'MARKER_PRESENT');
    assert.equal(state.markerType,'regular_file');
    assert.equal(JSON.stringify(state).includes('unrecognized local control text'),false);
  });
});

test('dangling symlink and unreadable marker lookup fail closed',async()=>{
  await isolated(async config=>{
    await fs.symlink('missing-marker',config.killSwitchFile);
    const alias=await killSwitchStatus(config);
    assert.equal(alias.active,true);
    assert.equal(alias.markerType,'symlink');
    await fs.unlink(config.killSwitchFile);
    const parent=path.join(config.__root,'ordinary-file');
    await fs.writeFile(parent,'not a directory');
    const unreadable=await killSwitchStatus({...config,killSwitchFile:path.join(parent,'KILL_SWITCH')});
    assert.equal(unreadable.active,true);
    assert.equal(unreadable.reason,'MARKER_STATE_UNREADABLE');
    assert.equal(unreadable.errorCode,'ENOTDIR');
  });
});

test('live validation script never toggles owner real kill switch',async()=>{
  const here=path.dirname(fileURLToPath(import.meta.url));
  const script=await fs.readFile(path.join(here,'../scripts/live-validation.mjs'),'utf8');
  assert.doesNotMatch(script,/fs\.writeFile\(switchFile/);
  assert.doesNotMatch(script,/fs\.rm\(switchFile/);
  assert.doesNotMatch(script,/\.komlan-agent\/KILL_SWITCH/);
  assert.match(script,/initialHealth=await call\('system\.health'/);
  assert.match(script,/LIVE_QA_ABORTED_OWNER_EMERGENCY_STOP_ACTIVE/);
  assert.match(script,/read-only owner emergency-stop status/);
});
