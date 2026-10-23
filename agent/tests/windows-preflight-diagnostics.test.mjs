import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import {PassThrough} from 'node:stream';
import {launchCheck} from '../scripts/preflight-windows-native.mjs';
test('native startup diagnostics preserve exact component and OS code without raw message or secret path',async()=>{
 const source=Object.assign(Error('PRIVATE_SECRET'),{code:'UNKNOWN',errno:-4551});
 await assert.rejects(launchCheck('/PRIVATE_SECRET/UtilityAgent.exe',[],'',()=>{throw source;}),e=>{
  assert.equal(e.code,'WINDOWS_NATIVE_POLICY_BLOCK');assert.equal(e.component,'UtilityAgent.exe');assert.equal(e.osError,-4551);assert(!JSON.stringify(e).includes('PRIVATE_SECRET'));assert(!e.message.includes('PRIVATE_SECRET'));return true;
 });
});
test('asynchronous native launch failures preserve typed missing/denied distinction and never retry',async()=>{
 let calls=0;const spawn=()=>{calls++;const c=new EventEmitter();c.stdin=new PassThrough();c.stdout=new PassThrough();c.stderr=new PassThrough();c.kill=()=>{};setImmediate(()=>c.emit('error',Object.assign(Error('PRIVATE_SECRET'),{code:'ENOENT',errno:-2})));return c;};
 await assert.rejects(launchCheck('/private/ProcessHost.exe',[],'',spawn),e=>e.osCode==='ENOENT'&&e.code==='WINDOWS_NATIVE_LAUNCH_DENIED'&&e.component==='ProcessHost.exe');assert.equal(calls,1);
});
