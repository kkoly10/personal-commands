import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import {preflightWindowsNative} from '../scripts/preflight-windows-native.mjs';
test('native release preflight requires component contracts, owned launch and a windowless Mesh host',async()=>{const seen=[];const value=await preflightWindowsNative(path.resolve('fixture-root'),{node:process.execPath,launch:async(exe,args,input)=>{seen.push(path.basename(exe));if(exe.endsWith('ProcessHost.exe')){assert.deepEqual(args.slice(0,1),['--request-file']);const request=JSON.parse(await fs.readFile(args[1],'utf8'));assert.equal(request.executable,process.execPath);assert.equal(request.args[0],'-e');return 'PC_PROCESS_PREFLIGHT_OK';}if(exe.endsWith('MeshKvmHost.exe')){assert.deepEqual(args,['--self-check']);return '';}assert.equal(JSON.parse(input).action,'contract');return JSON.stringify({protocolVersion:1,features:['menu','recover','credential','authorized-local-control-input-v1']});}});assert.equal(value.ok,true);assert.equal(value.nativeComponents,4);assert.deepEqual(seen,['DesktopAgent.exe','UtilityAgent.exe','ProcessHost.exe','MeshKvmHost.exe']);});
test('a blocked native component stops qualification before process activation',async()=>{const seen=[];await assert.rejects(preflightWindowsNative(path.resolve('fixture-root'),{launch:async(exe)=>{seen.push(path.basename(exe));throw Object.assign(Error('policy'),{code:'WINDOWS_NATIVE_LAUNCH_DENIED'});}}),{code:'WINDOWS_NATIVE_LAUNCH_DENIED'});assert.deepEqual(seen,['DesktopAgent.exe']);});
test('runtime-only preflight never attempts to execute an unqualified extended native component',async()=>{const seen=[];const result=await preflightWindowsNative(path.resolve('fixture-root'),{profile:'legacy',launch:async exe=>{seen.push(path.basename(exe));return exe.endsWith('ProcessHost.exe')?'PC_PROCESS_PREFLIGHT_OK':JSON.stringify({protocolVersion:1});}});assert.equal(result.nativeComponents,2);assert.deepEqual(seen,['DesktopAgent.exe','ProcessHost.exe']);});
test('extended preflight rejects the earlier owner-control input guard before launching a process',async()=>{
 for(const features of [
  ['menu','recover','credential','exact-window-v2','owner-control-ui-guard'],
  ['menu','recover','credential','exact-window-v2'],
  ['menu','recover','credential','authorized-local-control-input-v1','owner-control-ui-guard']
 ]){
  const seen=[];
  await assert.rejects(preflightWindowsNative(path.resolve('fixture-root'),{launch:async exe=>{
   seen.push(path.basename(exe));return JSON.stringify({protocolVersion:1,features});
  }}),{code:'WINDOWS_NATIVE_PROTOCOL_MISMATCH'});
  assert.deepEqual(seen,['DesktopAgent.exe']);
 }
});
