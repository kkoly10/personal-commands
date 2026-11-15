import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPublisherInput} from '../src/updates/release-publisher.mjs';
import {createLiveWindowsProtectedUpgradeReader,validateWindowsProtectedReadbackConfig,windowsProtectedReadbackScriptMaxBytes} from '../src/updates/windows-protected-upgrade-live.mjs';

const deviceId='168acccf-016e-492c-8543-26b8b33c7049';
const config={schemaVersion:1,deviceId,stateDirectory:'C:\\Users\\Komlan\\.personal-commands-device\\runtime',
 protectedRoot:'C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-111-222-333-1001',
 nonce:'d830354b-d8db-4e77-beb7-c976e068100a',scriptSha256:'a'.repeat(64),
 powerShellPath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'};
const complete=text=>({exitCode:0,timedOut:false,outputComplete:true,truncated:false,sourceTruncated:false,moreAvailable:false,
 lines:[{kind:'stdout',text,lineTruncated:false}]});

test('publisher bound accepts the shipped protected readback script',async()=>{
 const file=fileURLToPath(new URL('../scripts/read-windows-protected-upgrade.ps1',import.meta.url));
 const bytes=await readPublisherInput(path.resolve(file),windowsProtectedReadbackScriptMaxBytes);
 assert.ok(bytes.length>1000&&bytes.length<windowsProtectedReadbackScriptMaxBytes);
});

test('live readback runs the pinned protected script on the exact device and stamps receipt time after the call',async()=>{
 let observed;
 const read=createLiveWindowsProtectedUpgradeReader({config,now:()=>123456789,receipt:async()=>{throw Error('unexpected receipt');},call:async row=>{
  observed=row;
  return complete(JSON.stringify({schemaVersion:1,kind:'windows-protected-installed-readback-v1',deviceId,files:[]}));
 }});
 const result=await read({deviceId});
 assert.equal(result.observedAt,123456789);
 assert.equal(observed.deviceId,deviceId);
 assert.match(observed.requestId,/^[a-f0-9]{8}-[a-f0-9-]{27}$/);
 assert.equal(observed.tool,'process.exec');
 assert.equal(observed.args.executable,config.powerShellPath);
 assert.equal(observed.args.cwd,'C:\\Users\\Komlan');
 assert.deepEqual(observed.args.args.slice(0,-1),['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand']);
 assert.match(observed.args.operationId,/^protected-readback-[a-f0-9-]{36}$/);
 const command=Buffer.from(observed.args.args.at(-1),'base64').toString('utf16le');
 assert.match(command,/^\$ProgressPreference='SilentlyContinue';\$ErrorActionPreference='Stop';/);
 assert.match(command,/Get-FileHash -LiteralPath \$p -Algorithm SHA256/);
 assert.match(command,/operator-handoffs\\d830354b-d8db-4e77-beb7-c976e068100a\\payload\\scripts\\read-windows-protected-upgrade\.ps1/);
 assert.match(command,/& \$p -StateDirectory/);
});

test('readback rejects another device and incomplete or forged process output',async()=>{
 let calls=0;
 const read=createLiveWindowsProtectedUpgradeReader({config,receipt:async()=>{throw Error('unexpected receipt');},call:async()=>{calls++;return complete('{}');}});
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
  const probe=createLiveWindowsProtectedUpgradeReader({config,receipt:async()=>{throw Error('unexpected receipt');},call:async()=>result});
  await assert.rejects(probe({deviceId}),/WINDOWS_PROTECTED_READBACK_(?:INCOMPLETE|INVALID)/);
 }
});

test('pending hub readback reconciles one exact request without replaying the process',async()=>{
 let calls=0,receipts=0,expected;
 const read=createLiveWindowsProtectedUpgradeReader({config,wait:async()=>{},receipt:async({deviceId:target,requestId})=>{
  receipts++;assert.equal(target,deviceId);assert.equal(requestId,expected);
  return receipts===1?{requestId,state:'dispatched'}:{requestId,state:'completed',result:complete(JSON.stringify({schemaVersion:1,deviceId}))};
 },call:async row=>{calls++;expected=row.requestId;return {requestId:expected,requestState:'dispatched',pending:true};}});
 assert.equal((await read({deviceId})).deviceId,deviceId);
 assert.equal(calls,1);assert.equal(receipts,2);
});

test('lost acknowledgement with no exact receipt remains unconfirmed',async()=>{
 const read=createLiveWindowsProtectedUpgradeReader({config,call:async()=>{throw Error('network lost');},receipt:async()=>{throw Error('receipt unavailable');}});
 await assert.rejects(read({deviceId}),{code:'WINDOWS_PROTECTED_READBACK_UNCONFIRMED'});
});

test('readback configuration rejects ambiguous paths and unknown fields',()=>{
 assert.deepEqual(validateWindowsProtectedReadbackConfig(config),config);
 for(const bad of [{...config,protectedRoot:'C:\\Users\\Komlan\\Downloads'},
  {...config,stateDirectory:'C:\\Users\\Komlan\\.personal-commands-device'},
  {...config,stateDirectory:'C:\\Users\\Komlan\\.personal-commands-device\\runtime\\..'},
  {...config,protectedRoot:'C:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-111-222-333-1001\\..'},
  {...config,powerShellPath:'C:\\Users\\Komlan\\Tools\\WindowsPowerShell\\v1.0\\powershell.exe'},
  {...config,scriptSha256:'A'.repeat(64)},
  {...config,extra:true}])assert.throws(()=>validateWindowsProtectedReadbackConfig(bad),{code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
});

test('local release publisher cannot use an alternate-drive executable to forge readback',()=>{
 let calls=0;
 const call=async()=>{calls++;return complete('{}');};
 for(const bad of [
  {...config,powerShellPath:'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'},
  {...config,protectedRoot:'D:\\Program Files\\PersonalCommandsMaintenance\\S-1-5-21-111-222-333-1001'},
  {...config,stateDirectory:'D:\\Users\\Komlan\\.personal-commands-device\\runtime'},
  {...config,powerShellPath:'C:\\Windows\\SysWOW64\\WindowsPowerShell\\v1.0\\powershell.exe'}
 ]){
  assert.throws(()=>createLiveWindowsProtectedUpgradeReader({config:bad,call,receipt:async()=>{}}),
   {code:'WINDOWS_PROTECTED_READBACK_CONFIG_INVALID'});
 }
 assert.equal(calls,0);
});
