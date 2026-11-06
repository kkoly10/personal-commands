import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveWindowsProtectedUpgradeReader,validateWindowsProtectedReadbackConfig} from '../src/updates/windows-protected-upgrade-live.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const config={schemaVersion:1,deviceId,stateDirectory:'C:\\Users\\Komlan\\.personal-commands-device',
 protectedRoot:'C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-111-222-333-1001',
 nonce:'d830354b-d8db-4e77-beb7-c976e068100a',scriptSha256:'a'.repeat(64),
 powerShellPath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'};
const complete=text=>({exitCode:0,timedOut:false,outputComplete:true,truncated:false,sourceTruncated:false,moreAvailable:false,
 lines:[{kind:'stdout',text,lineTruncated:false}]});

test('live readback runs the pinned protected script on the exact device and stamps receipt time after the call',async()=>{
 let observed;
 const read=createLiveWindowsProtectedUpgradeReader({config,now:()=>123456789,call:async row=>{
  observed=row;
  return complete(JSON.stringify({schemaVersion:1,kind:'windows-protected-installed-readback-v1',deviceId,files:[]}));
 }});
 const result=await read({deviceId});
 assert.equal(result.observedAt,123456789);
 assert.equal(observed.deviceId,deviceId);
 assert.equal(observed.tool,'process.exec');
 assert.equal(observed.args.executable,config.powerShellPath);
 assert.equal(observed.args.cwd,config.stateDirectory);
 assert.match(observed.args.operationId,/^protected-readback-[a-f0-9-]{36}$/);
 const command=Buffer.from(observed.args.args.at(-1),'base64').toString('utf16le');
 assert.match(command,/Get-FileHash -LiteralPath \$p -Algorithm SHA256/);
 assert.match(command,/operator-handoffs\\d830354b-d8db-4e77-beb7-c976e068100a\\payload\\scripts\\read-windows-protected-upgrade\.ps1/);
 assert.match(command,/& \$p -StateDirectory/);
});

test('readback rejects another device and incomplete or forged process output',async()=>{
 let calls=0;
 const read=createLiveWindowsProtectedUpgradeReader({config,call:async()=>{calls++;return complete('{}');}});
 await assert.rejects(read({deviceId:'cdd440c8-12f0-4ef0-9dfe-f021f012c8cf'}),{code:'WINDOWS_PROTECTED_READBACK_DEVICE_MISMATCH'});
 assert.equal(calls,0);
 for(const result of [
  {...complete('{}'),truncated:true},
  {...complete('{}'),outputComplete:false},
  {...complete('{}'),exitCode:1},
  {...complete('{}'),lines:[{kind:'stderr',text:'{}'}]},
  complete('{'),
  complete(JSON.stringify({observedAt:1}))
 ]){
  const probe=createLiveWindowsProtectedUpgradeReader({config,call:async()=>result});
  await assert.rejects(probe({deviceId}),/WINDOWS_PROTECTED_READBACK_(?:INCOMPLETE|INVALID)/);
 }
});

test('readback configuration rejects ambiguous paths and unknown fields',()=>{
 assert.deepEqual(validateWindowsProtectedReadbackConfig(config),config);
 for(const bad of [{...config,protectedRoot:'C:\\Users\\Komlan\\Downloads'},
  {...config,protectedRoot:'C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-111-222-333-1001\\..'},
  {...config,scriptSha256:'A'.repeat(64)},
  {...config,extra:true}])assert.throws(()=>validateWindowsProtectedReadbackConfig(bad),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
});
