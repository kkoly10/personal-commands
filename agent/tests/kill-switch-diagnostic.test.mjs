import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tempConfig} from './helpers.mjs';
import {killSwitchActive,killSwitchStatus,authorize} from '../src/policy.mjs';
import {createSystemTools} from '../src/tools/system.mjs';
import {targetsOwnerPermissionUI,isOwnerControlNavigation} from '../src/authorization/control-app-launch.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
async function isolated(callback) {
  const config=await tempConfig();
  try {await callback(config);} finally {await fs.rm(config.__root,{recursive:true,force:true});}
}
async function stateWith(config,content) {
  await fs.writeFile(config.killSwitchFile,content,{mode:0o600});
  return killSwitchStatus(config);
}

test('absent emergency marker means the owner stop was never triggered',async()=>{
  await isolated(async config=>{
    const state=await killSwitchStatus(config);
    assert.deepEqual(state,{active:false,ownerEmergencyStopActive:false,
      safetyHoldActive:false,reason:'MARKER_ABSENT'});
    assert.equal(await killSwitchActive(config),false);
    const health=await createSystemTools(config,{list:()=>[]}).health();
    assert.equal(health.killSwitchActive,false);
    assert.equal(health.ownerEmergencyStopActive,false);
    assert.equal(health.safetyHoldActive,false);
  });
});

test('valid local-Control-UI record alone is reported as owner stop',async()=>{
  await isolated(async config=>{
    const data={version:1,action:'stop_ai_and_automation',
      initiatedBy:'local_control_ui',confirmedOnDevice:true,
      createdAt:'2026-10-17T17:00:00Z'};
    const state=await stateWith(config,JSON.stringify(data));
    assert.equal(state.active,true);
    assert.equal(state.ownerEmergencyStopActive,true);
    assert.equal(state.safetyHoldActive,false);
    assert.equal(state.reason,'OWNER_UI_STOP_RECORDED');
    assert.equal(state.markerType,'regular_file');
    assert.match(state.modifiedAt,/^\d{4}-\d{2}-\d{2}T/);
    const health=await createSystemTools(config,{list:()=>[]}).health();
    assert.equal(health.ownerEmergencyStopActive,true);
    assert.equal(health.safetyHoldActive,false);
    await assert.rejects(
      ()=>authorize(config,{toolName:'filesystem.read',capability:'filesystem',sideEffect:false},{}),
      e=>e.code==='KILL_SWITCH_ACTIVE');
  });
});

test('orphaned QA marker is abnormal safety hold, NEVER a human activation',async()=>{
  await isolated(async config=>{
    const state=await stateWith(config,'live-validation');
    assert.equal(state.active,true);
    assert.equal(state.ownerEmergencyStopActive,false);
    assert.equal(state.safetyHoldActive,true);
    assert.equal(state.reason,'ORPHANED_LIVE_VALIDATION_MARKER');
    const health=await createSystemTools(config,{list:()=>[]}).health();
    assert.equal(health.killSwitchActive,true);
    assert.equal(health.ownerEmergencyStopActive,false);
    assert.equal(health.safetyHoldActive,true);
    assert.equal(JSON.stringify(health).includes('live-validation'),false);
    await assert.rejects(
      ()=>authorize(config,{toolName:'filesystem.read',capability:'filesystem',sideEffect:false},{}),
      e=>e.code==='KILL_SWITCH_ACTIVE');
  });
});

test('old empty shell marker remains a SAFETY HOLD rather than false owner stop',async()=>{
  await isolated(async config=>{
    const state=await stateWith(config,'');
    assert.equal(state.active,true);
    assert.equal(state.ownerEmergencyStopActive,false);
    assert.equal(state.safetyHoldActive,true);
    assert.equal(state.reason,'UNRECOGNIZED_STOP_MARKER');
  });
});

test('forged or malformed UI records do not establish a human stop',async()=>{
  await isolated(async config=>{
    const bad=[
      {version:1,action:'stop_ai_and_automation',initiatedBy:'remote_agent',
        confirmedOnDevice:true,createdAt:'2026-10-17T17:00:00Z'},
      {version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',
        confirmedOnDevice:false,createdAt:'2026-10-17T17:00:00Z'},
      {version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',
        confirmedOnDevice:true,createdAt:'not-a-date'},
      {version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',
        confirmedOnDevice:true,createdAt:'2026-10-17T17:00:00Z',extra:'unexpected'}
    ];
    for(const record of bad){
      await fs.writeFile(config.killSwitchFile,JSON.stringify(record),{mode:0o600});
      const state=await killSwitchStatus(config);
      assert.equal(state.ownerEmergencyStopActive,false);
      assert.equal(state.safetyHoldActive,true);
      assert.equal(state.active,true);
    }
  });
});

test('symlinks are abnormal markers on POSIX',{skip:process.platform==='win32'},async()=>{
  await isolated(async config=>{
    await fs.symlink('missing-marker',config.killSwitchFile);
    let state=await killSwitchStatus(config);
    assert.equal(state.active,true);
    assert.equal(state.ownerEmergencyStopActive,false);
    assert.equal(state.safetyHoldActive,true);
    assert.equal(state.markerType,'symlink');
    await fs.unlink(config.killSwitchFile);
  });
});

test('unexpectedly large markers and unreadable states fail closed',async()=>{
  await isolated(async config=>{
    let state=await stateWith(config,'x'.repeat(2049));
    assert.equal(state.safetyHoldActive,true);
    const parent=path.join(config.__root,'ordinary-file');
    await fs.writeFile(parent,'not a directory');
    state=await killSwitchStatus({...config,killSwitchFile:path.join(parent,'KILL_SWITCH')});
    assert.equal(state.active,true);
    assert.equal(state.reason,'MARKER_STATE_UNREADABLE');
    assert.equal(state.errorCode,'ENOTDIR');
  });
});

test('missing marker parents are normal but a file obstructing an ancestor is abnormal',async()=>{
 await isolated(async config=>{
  const missing=path.join(config.__root,'not-created','nested','KILL_SWITCH');
  assert.equal((await killSwitchStatus({...config,killSwitchFile:missing})).active,false);
  await assert.rejects(fs.stat(path.dirname(missing)),{code:'ENOENT'});
  const blocker=path.join(config.__root,'file-parent');await fs.writeFile(blocker,'owned obstruction');
  const result=await killSwitchStatus({...config,killSwitchFile:path.join(blocker,'missing','KILL_SWITCH')});
  assert.equal(result.active,true);assert.equal(result.ownerEmergencyStopActive,false);assert.equal(result.reason,'MARKER_STATE_UNREADABLE');
 });
});

test('automated live-validation and legacy CLI scripts cannot toggle owner marker',async()=>{
  const validation=await fs.readFile(path.join(root,'../scripts/live-validation.mjs'),'utf8');
  assert.doesNotMatch(validation,/fs\.writeFile\(switchFile/);
  assert.doesNotMatch(validation,/fs\.rm\(switchFile/);
  assert.doesNotMatch(validation,/\.komlan-agent\/KILL_SWITCH/);
  assert.match(validation,/LIVE_QA_ABORTED_OWNER_EMERGENCY_STOP_ACTIVE/);
  assert.ok(validation.indexOf("const initialization=await rpc('initialize'")<
    validation.indexOf("const initialHealth=await call('system.health'"));
  assert.ok(validation.indexOf("const initialHealth=await call('system.health'")<
    validation.indexOf("await fs.mkdir(root"));
  for(const f of ['kill-switch-on.sh','kill-switch-off.sh']){
    const sh=await fs.readFile(path.join(root,'../scripts',f),'utf8');
    assert.match(sh,/intentionally non-mutating/);
    assert.doesNotMatch(sh,/^touch /m);
    assert.doesNotMatch(sh,/^rm -f /m);
  }
});

test('first-party control UI is the only implemented normal stop trigger',async()=>{
  const ui=await fs.readFile(path.join(root,'../native/PersonalControlPanel.swift'),'utf8');
  assert.match(ui,/@objc private func stopToolsClicked/);
  assert.match(ui,/@objc private func resumeToolsClicked/);
  assert.match(ui,/O_WRONLY \| O_CREAT \| O_EXCL \| O_NOFOLLOW/);
  assert.match(ui,/initiatedBy":"local_control_ui/);
  assert.match(ui,/Review & clear QA hold/);
  assert.doesNotMatch(ui,/Confirm removal of the unverified stop marker/);
  assert.match(ui,/original.st_ino==latest.st_ino/);
  assert.match(ui,/configuredPath\("KILL_SWITCH_FILE"/);
  assert.match(ui,/localEmergencyState\(\) == \.normal/);
  const launch=ui.split('func applicationDidFinishLaunching')[1].split('func applicationShouldTerminateAfterLastWindowClosed')[0];
  assert.doesNotMatch(launch,/writeLocalStopRecord\(/);
  assert.doesNotMatch(launch,/stopToolsClicked\(/);
  assert.equal(targetsOwnerPermissionUI({expectedApp:'Personal Commands Control'}),true);
  assert.equal(isOwnerControlNavigation('ui.click_element',{sideEffect:true}),false);
});

// Runtime restarts must never manufacture a stop or erase a real human stop.
import {AgentRuntime} from '../src/runtime.mjs';
test('startup, restart, stop, managed cancellation and resume preserve independent Full selection',async()=>{
  await isolated(async config=>{
    let runtime=await new AgentRuntime(config).init();
    try {
      assert.equal((await runtime.call('system.health',{})).killSwitchActive,false);
      await runtime.close();runtime=await new AgentRuntime(config).init();
      assert.equal((await runtime.call('system.health',{})).killSwitchActive,false);
      const started=await runtime.call('process.start',{executable:'node',args:['-e','setInterval(()=>{},1000)'],cwd:config.__root});
      const record=JSON.stringify({version:1,action:'stop_ai_and_automation',initiatedBy:'local_control_ui',confirmedOnDevice:true,createdAt:'2026-10-17T17:00:00Z'});
      await fs.writeFile(config.killSwitchFile,record,{mode:0o600});
      await assert.rejects(runtime.call('filesystem.list',{path:config.__root}),e=>e.code==='KILL_SWITCH_ACTIVE');
      for(let i=0;i<30 && runtime.processManager.get(started.sessionId).status==='running';i++)await new Promise(r=>setTimeout(r,20));
      assert.notEqual(runtime.processManager.get(started.sessionId).status,'running');
      await runtime.close();runtime=await new AgentRuntime(config).init();
      assert.equal((await runtime.call('system.health',{})).ownerEmergencyStopActive,true);
      assert.equal(await fs.readFile(config.killSwitchFile,'utf8'),record);
      // Isolated human-action fixture only, never the installed owner marker.
      await fs.unlink(config.killSwitchFile);
      assert.equal((await runtime.call('policy.status',{})).killSwitchActive,false);
      await runtime.call('filesystem.list',{path:config.__root});
    } finally {await runtime.close();}
  });
});

test('live validator follows MCP text presentation and preserves Full target-verification denial',async()=>{
  const validation=await fs.readFile(new URL('../scripts/live-validation.mjs',import.meta.url),'utf8');
  assert.match(validation,/\.text\?\.includes\('live-validation-ok'\)/);
  assert.match(validation,/REMOTE_WRITE_DISABLED','AUTHORIZATION_REQUIRED/);
  assert.match(validation,/independent local Terminal/);
});

test('native stop diagnostics use bounded no-follow reads and optional audit cannot block on FIFO',async()=>{
  const ui=await fs.readFile(new URL('../native/PersonalControlPanel.swift',import.meta.url),'utf8');
  assert.match(ui,/O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK/);
  assert.match(ui,/O_APPEND \| O_CREAT \| O_NOFOLLOW \| O_NONBLOCK/);
  assert.match(ui,/count<=2048/);
  assert.doesNotMatch(ui,/Data\(contentsOf:emergencyMarker\)/);
});
