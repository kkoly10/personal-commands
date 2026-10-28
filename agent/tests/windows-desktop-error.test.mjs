import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {windowsDesktop} from '../src/platform/windows.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';

function nativeResponse(value,exitCode=1){
  return ()=>{
    const child=new EventEmitter();
    child.stdout=new EventEmitter();
    child.stderr=new EventEmitter();
    child.stdin=new EventEmitter();
    child.stdin.end=()=>queueMicrotask(()=>{
      child.stdout.emit('data',Buffer.from(JSON.stringify(value)));
      child.emit('close',exitCode);
    });
    child.kill=()=>{};
    return child;
  };
}

test('Windows desktop bridge retains a bounded native exception type without raw diagnostics',async()=>{
  await assert.rejects(windowsDesktop({action:'press'},{spawnImpl:nativeResponse({error:{code:'WINDOWS_NATIVE_FAILED',type:'COMException',message:'private native text'}})}),error=>
    error.code==='WINDOWS_NATIVE_FAILED'&&error.details?.nativeType==='COMException'&&!JSON.stringify(error).includes('private native text'));
  await assert.rejects(windowsDesktop({action:'press'},{spawnImpl:nativeResponse({error:{code:'WINDOWS_NATIVE_FAILED',type:'Secret<unsafe>'}})}),error=>
    error.code==='WINDOWS_NATIVE_FAILED'&&error.details===undefined);
  await assert.rejects(windowsDesktop({action:'press'},{spawnImpl:nativeResponse({error:{code:'ELEMENT_ACTION_UNAVAILABLE',type:'InvalidOperationException'}})}),error=>
    error.code==='ELEMENT_ACTION_UNAVAILABLE'&&error.details===undefined);
});

test('device worker returns only the safe Windows native type with its error receipt',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-win-native-error-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  let posted;
  const worker=new DeviceWorker({config:{deviceId:'owned-fixture'},stateDir:dir,runtime:{call:async()=>{
    throw Object.assign(Error('Windows action failed.'),{code:'WINDOWS_NATIVE_FAILED',details:{nativeType:'COMException',privatePath:'C:\\private'}});
  }},request:async(_config,route,options)=>{
    if(route.includes('/poll'))return {job:{id:'owned-request',tool:'ui.click_element',args:{},principal:'a'.repeat(64),deadline:Date.now()+10000}};
    posted=options.body;
    return {accepted:true};
  }});
  await worker.once();
  assert.equal(posted.result.error.code,'WINDOWS_NATIVE_FAILED');
  assert.equal(posted.result.error.nativeType,'COMException');
  assert(!JSON.stringify(posted).includes('C:\\private'));
});
