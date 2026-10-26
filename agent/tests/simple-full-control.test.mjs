import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {createHash} from 'node:crypto';
import {LocalConsentAuthority,readLocalControl,controlFile,CONTROL_NOTICE_VERSION} from '../src/authorization/local-consent.mjs';
import {loadConfig} from '../src/config.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import {authorize} from '../src/policy.mjs';

const mk=mode=>({version:1,mode,noticeVersion:CONTROL_NOTICE_VERSION,
  confirmedOnDevice:true,updatedAt:new Date().toISOString()});
async function fixture(t) {
  const state=await fs.mkdtemp(path.join(os.tmpdir(),'pc-simple-full-'));
  t.after(()=>fs.rm(state,{recursive:true,force:true}));
  await fs.chmod(state,0o700);
  return state;
}
async function userSelection(state,mode){
  const file=controlFile(state);
  await fs.writeFile(file,JSON.stringify(mk(mode)),{mode:0o600});
  await fs.chmod(file,0o600);
  return file;
}
async function configFromState(state,opts={}) {
  const keys=['AGENT_STATE_DIR','AGENT_MODE','POLICY_PROFILE','ENFORCE_AUTHORIZATION_PROFILE',
    'LOCAL_MCP_TOKEN','LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE','ACCESS_SCOPE',
    'KILL_SWITCH_FILE','AUDIT_LOG_FILE','IDEMPOTENCY_FILE','HUMAN_VERIFICATION_GUARD_FILE'];
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  try {
    process.env.AGENT_STATE_DIR=state;
    for(const [key,name] of Object.entries({KILL_SWITCH_FILE:'KILL_SWITCH',AUDIT_LOG_FILE:'audit.jsonl',
      IDEMPOTENCY_FILE:'idempotency.jsonl',HUMAN_VERIFICATION_GUARD_FILE:'HUMAN_VERIFICATION_REQUIRED.json'})) {
      process.env[key]=path.join(state,name);
    }
    process.env.AGENT_MODE=opts.agentMode??'developer';
    process.env.POLICY_PROFILE=opts.profile??'developer';
    process.env.ENFORCE_AUTHORIZATION_PROFILE=opts.enforce??'false';
    process.env.LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE='';
    process.env.LOCAL_MCP_TOKEN='';
    process.env.ACCESS_SCOPE='home';
    const config=await loadConfig();
    assert.equal(config.killSwitchFile,path.join(state,'KILL_SWITCH'));
    assert.equal(config.auditLogFile,path.join(state,'audit.jsonl'));
    // This is an isolated state fixture, not an installed owner service.
    // Exercise the existing kernel namespace rather than coupling this test
    // to an arbitrary legacy TCP port. Explicit owner-key interoperability
    // remains covered separately in authority-namespace.test.mjs.
    delete config.deviceAuthorityKey;
    return config;
  } finally {
    for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
  }
}

test('no consent yields Restricted by default with no Keychain or Secure Enclave dependency',async t=>{
  const state=await fixture(t),c=await configFromState(state);
  assert.equal(c.mode,'developer');
  assert.equal(c.policyProfile,'developer');
  assert.equal(c.authorizationPolicyEnforced,false);
  assert.equal((await new LocalConsentAuthority({stateDir:state}).status()).enabled,false);
});

test('one persistent on-device Full selection activates the existing profile automatically at startup',async t=>{
  const state=await fixture(t);await userSelection(state,'full');
  const config=await configFromState(state);
  assert.equal(config.mode,'developer','base config remains safe before trusted effective policy');
  assert.equal(config.policyProfile,'personal_trusted_owner');
  assert.equal(config.authorizationPolicyEnforced,true);
  const runtime=await new AgentRuntime(config).init();
  try {
    const info=await runtime.call('system.health',{});
    assert.equal(info.mode,'full');
    assert.equal(info.ownerTrustActive,true);
    assert.equal(info.authorizationBasis,'local_user_consent');
    const policy=await runtime.call('policy.status',{});
    assert.equal(policy.allowGitPush,true);
    assert.equal(policy.allowMailSend,true);
    assert.equal(policy.allowCatastrophic,false);
    assert.equal(policy.enableHostShell,true);
    assert.equal(policy.mode,'full');
  }finally{await runtime.close();}
});

test('Restricted is durable and wins over manually configured Full until user changes selection',async t=>{
  const state=await fixture(t);await userSelection(state,'restricted');
  const config=await configFromState(state,{agentMode:'full',profile:'personal_trusted_owner',enforce:'true'});
  assert.equal(config.mode,'developer');
  assert.equal(config.policyProfile,'developer');
  assert.equal(config.authorizationPolicyEnforced,false);
  assert.equal(await new LocalConsentAuthority({stateDir:state}).verifiedOwnerTrust(),false);
});

test('Observe remains an override even when a user has previously chosen Full',async t=>{
  const state=await fixture(t);await userSelection(state,'full');
  const c=await configFromState(state,{agentMode:'observe'});
  assert.equal(c.mode,'observe');
  const runtime=await new AgentRuntime(c).init();
  try {
    const policy=await runtime.call('system.health',{});
    assert.equal(policy.mode,'observe');
  } finally{await runtime.close();}
});

test('malformed, forged-flag, oversized, or group-writable preference fails closed',async t=>{
  const state=await fixture(t),file=controlFile(state);
  for(const invalid of [
    '{bad',JSON.stringify({enabled:true,mode:'full'}),
    JSON.stringify({...mk('full'),confirmedOnDevice:false}),
    JSON.stringify({...mk('full'),mode:'superuser'}),
    JSON.stringify({...mk('full'),noticeVersion:10000}),
    'x'.repeat(4000)
  ]){
    await fs.writeFile(file,invalid,{mode:0o600});
    await fs.chmod(file,0o600);
    assert.equal((await readLocalControl(state)).enabled,false,invalid.slice(0,35));
  }
});

test('POSIX group-writable Full preference fails closed',{skip:process.platform==='win32'},async t=>{
  const state=await fixture(t),file=controlFile(state);
  await userSelection(state,'full');
  await fs.chmod(file,0o666);
  assert.equal((await readLocalControl(state)).enabled,false);
});

test('symlinks to other locations never become an accepted Full preference',{skip:process.platform==='win32'},async t=>{
  const state=await fixture(t),outside=await fixture(t);
  const attacker=path.join(outside,'fake');await fs.writeFile(attacker,JSON.stringify(mk('full')),{mode:0o600});
  await fs.symlink(attacker,controlFile(state));
  assert.equal((await readLocalControl(state)).enabled,false);
});

test('revocation takes effect on the very next capability, before agent restart',async t=>{
  const state=await fixture(t);await userSelection(state,'full');
  const config=await configFromState(state);
  const runtime=await new AgentRuntime(config).init();
  try {
    assert.equal((await runtime.call('system.health',{})).mode,'full');
    assert.equal((await runtime.call('terminal.exec',{command:'pwd',cwd:os.homedir()})).exitCode,0);
    await userSelection(state,'restricted');
    const restricted=await runtime.call('system.health',{});
    assert.equal(restricted.mode,'developer');
    assert.equal(restricted.localConsentStatus,'LOCAL_USER_RESTRICTED');
    await assert.rejects(runtime.call('terminal.exec',{command:'pwd',cwd:state}),
      e=>['CAPABILITY_DISABLED','FULL_MODE_REQUIRED','AUTHORIZATION_REQUIRED'].includes(e.code));
  }finally{await runtime.close();}
});

test('private human and emergency stop override Full as before',async t=>{
  const state=await fixture(t);await userSelection(state,'full');
  const config=await configFromState(state);
  const runtime=await new AgentRuntime(config).init();
  try {
    await fs.writeFile(config.killSwitchFile,'STOP',{mode:0o600});
    await assert.rejects(runtime.call('filesystem.list',{path:state}),e=>e.code==='KILL_SWITCH_ACTIVE');
    await fs.rm(config.killSwitchFile);
    const pairing=runtime.remoteSessions.createPairing({mode:'PRIVATE_HUMAN'});
    await runtime.remoteSessions.redeemPairing({pairingToken:pairing.pairingToken});
    await assert.rejects(runtime.call('filesystem.list',{path:state}),e=>e.code==='PRIVATE_HUMAN_ACTIVE');
  }finally{await runtime.close();}
});

test('isolated Full fixtures do not depend on unrelated legacy TCP port occupancy',{skip:!['darwin','win32'].includes(process.platform)},async t=>{
  let state,server;
  for(let i=0;i<50;i++){
    state=await fixture(t);const key='simple-consent-fixture:'+state;
    const port=20000+createHash('sha256').update(key).digest().readUInt32BE(0)%40000;
    const candidate=net.createServer(s=>s.destroy());
    try{await new Promise((resolve,reject)=>{candidate.once('error',reject);candidate.listen({host:'127.0.0.1',port,exclusive:true},resolve);});server=candidate;break;}
    catch(e){if(!['EACCES','EADDRINUSE'].includes(e.code))throw e;}
  }
  assert(server,'one owned legacy-port fixture is required');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await userSelection(state,'full');const config=await configFromState(state);
  const runtime=await new AgentRuntime(config).init();
  try{assert.equal((await runtime.call('system.health',{})).mode,'full');runtime.authority.assertHeld();}
  finally{await runtime.close();}
});

test('existing Full policy permits authorized local settings input without a second consent gate',async t=>{
  const config=await tempConfig({mode:'full',enableUiAutomation:true});t.after(()=>fs.rm(config.__root,{recursive:true,force:true}));
  await assert.doesNotReject(authorize(config,{capability:'ui',sideEffect:true},{
    expectedApp:'Personal Commands Control',name:'Enable Full Control'
  }));
});

test('no timed expiration or developer-profile requirement in the active selector',async()=>{
  const text=await fs.readFile(new URL('../native/PersonalControlPanel.swift',import.meta.url),'utf8');
  assert.match(text,/Enable Full Control/);
  assert.match(text,/Restricted/);
  assert.match(text,/NSAlert/);
  for(const prohibited of ['LAContext','SecureEnclave','kSecAttrTokenIDSecureEnclave',
    'AuthorizationCopyRights','OWNER_SIGNING_PROFILE_REQUIRED','provisionprofile']){
    assert.ok(!text.includes(prohibited),prohibited);
  }
  assert.match(text,/launchctl/);
  assert.match(text,/full-control\.json/);
});
