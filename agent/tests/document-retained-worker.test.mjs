import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const isolatedUrl=new URL('../src/documents/isolated-runtime.mjs',import.meta.url).href;
const nativeUrl=new URL('../src/updates/native-paths.mjs',import.meta.url).href;
const worker=fileURLToPath(new URL('../src/documents/codecs/office-worker.mjs',import.meta.url));
const names=['bin/komlan-ax','bin/native-build.json','native/Accessibility.swift','bin/komlan-dialogs','bin/system-dialog-build.json','native/SystemDialogs.swift','bin/pc-document-ocr','bin/document-ocr-build.json','native/DocumentOCR.swift'];
const pins=()=>({root:path.resolve('synthetic-retained-native-root'),files:names.map((name,index)=>({path:name,sha256:String(index).repeat(64),size:index+1}))});
const run=(code,args=[],env=process.env)=>spawnSync(process.execPath,['--input-type=module','-e',code,...args],{env,encoding:'utf8',timeout:15000,maxBuffer:1024*1024});
const importIsolated='import * as isolated from '+JSON.stringify(isolatedUrl)+';';

test('actual parent and codec Node processes retain explicit configured pins through a further environment boundary',()=>{
 const trusted=pins(),spoof={...pins(),root:path.resolve('hostile-env-root')};
 const codec=importIsolated+
  'import {spawnSync} from "node:child_process";'+
  'isolated.initializeDocumentWorkerNativePaths(process.argv[1]);'+
  'const env=isolated.documentEnvironment();'+
  'const leaf=spawnSync(process.execPath,["-e","process.stdout.write(process.env.PC_RETAINED_NATIVE_PINS??\\"null\\")"],{env,encoding:"utf8"});'+
  'console.log(JSON.stringify({inherited:JSON.parse(process.env.PC_RETAINED_NATIVE_PINS),forwarded:JSON.parse(leaf.stdout),exitCode:leaf.status}));';
 const parent=importIsolated+
  'import {configureRetainedNativePaths} from '+JSON.stringify(nativeUrl)+';'+
  'import {spawnSync} from "node:child_process";'+
  'configureRetainedNativePaths('+JSON.stringify(trusted)+');'+
  'const argument=isolated.documentWorkerNativeArgument({nativePins:'+JSON.stringify(spoof)+'});'+
  'const child=spawnSync(process.execPath,["--input-type=module","-e",'+JSON.stringify(codec)+',argument],{env:{...process.env,PC_RETAINED_NATIVE_PINS:'+JSON.stringify(JSON.stringify(spoof))+'},encoding:"utf8"});'+
  'process.stdout.write(child.stdout);process.stderr.write(child.stderr);process.exitCode=child.status;';
 const result=run(parent);assert.equal(result.status,0,result.stderr);
 const actual=JSON.parse(result.stdout);
 assert.deepEqual(actual.inherited,spoof);assert.deepEqual(actual.forwarded,trusted);assert.equal(actual.exitCode,0);
});

test('default nonfleet worker keeps no native pins and strips hostile inherited pin authority',()=>{
 const spoof=JSON.stringify(pins());
 const result=run(importIsolated+'const argument=isolated.documentWorkerNativeArgument();isolated.initializeDocumentWorkerNativePaths(argument);console.log(JSON.stringify({argument,pins:isolated.documentEnvironment().PC_RETAINED_NATIVE_PINS??null,override:isolated.documentEnvironmentOverrides().PC_RETAINED_NATIVE_PINS??null}));',[],{...process.env,PC_RETAINED_NATIVE_PINS:spoof});
 assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),{argument:'null',pins:null,override:null});
});

test('malformed explicit configuration refuses without falling back to inherited native pins',()=>{
 const initial=pins(),invalid=['', '{}', 'undefined', JSON.stringify({root:initial.root,files:initial.files,extra:true}),JSON.stringify({...initial,root:'relative'}),JSON.stringify({...initial,root:initial.root+path.sep+'nested'+path.sep+'..'}),JSON.stringify({...initial,files:initial.files.slice(1)}),JSON.stringify({...initial,files:[initial.files[1],...initial.files.slice(1)]}),JSON.stringify({...initial,files:initial.files.map((r,i)=>i===0?{...r,path:'bin/other'}:r)}),JSON.stringify({...initial,files:initial.files.map((r,i)=>i===0?{...r,sha256:'A'.repeat(64)}:r)}),JSON.stringify({...initial,files:initial.files.map((r,i)=>i===0?{...r,size:0}:r)}),JSON.stringify({...initial,files:initial.files.map((r,i)=>i===0?{...r,mode:448}:r)})];
 for(const argument of invalid){
  const result=run(importIsolated+'try{isolated.initializeDocumentWorkerNativePaths(process.argv[1]);process.exitCode=9;}catch(e){console.log(e.code);}',[argument],{...process.env,PC_RETAINED_NATIVE_PINS:JSON.stringify(initial)});
  assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'DOCUMENT_NATIVE_CONFIGURATION_INVALID',argument);
 }
});

test('worker native configuration cannot be reinitialized to another root or null',()=>{
 const result=run(importIsolated+'isolated.initializeDocumentWorkerNativePaths(process.argv[1]);try{isolated.initializeDocumentWorkerNativePaths("null");process.exitCode=9;}catch(e){console.log(e.code);}',[JSON.stringify(pins())]);
 assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'DOCUMENT_NATIVE_CONFIGURATION_INVALID');
});

test('production codec entry validates explicit pins before reading a command or executing Python',()=>{
 const result=spawnSync(process.execPath,[worker,path.resolve('nonexistent-owned-command.json'),'invalid-hash',JSON.stringify({python:process.execPath,nativePins:pins()}),'none','{}'],{env:{...process.env,PC_RETAINED_NATIVE_PINS:JSON.stringify(pins())},encoding:'utf8',timeout:10000});
 assert.notEqual(result.status,0);assert.match(result.stderr,/DOCUMENT_NATIVE_CONFIGURATION_INVALID/);assert.doesNotMatch(result.stderr,/ENOENT|OFFICE_CODEC_FAILED/);
});

const python=process.env.PC_DOCUMENT_TEST_PYTHON;
test('real parent and codec Node processes pass retained identity to isolated independent Python',{skip:python?false:'Supply PC_DOCUMENT_TEST_PYTHON for independent interpreter acceptance'},()=>{
 const trusted=pins(),spoof={...pins(),root:path.resolve('hostile-python-env-root')};
 const pythonCode='import os,json,sys;print(json.dumps({"pins":json.loads(os.environ["PC_RETAINED_NATIVE_PINS"]),"isolated":sys.flags.isolated,"foreign":os.environ.get("PYTHONPATH")}))';
 const codec=importIsolated+
  'import {spawnSync} from "node:child_process";'+
  'isolated.initializeDocumentWorkerNativePaths(process.argv[1]);'+
  'const leaf=spawnSync('+JSON.stringify(python)+',isolated.isolatedPythonArguments(["-c",'+JSON.stringify(pythonCode)+']),{env:isolated.documentEnvironment({...process.env,PYTHONPATH:"hostile-path"}),encoding:"utf8"});'+
  'process.stdout.write(leaf.stdout);process.stderr.write(leaf.stderr);process.exitCode=leaf.status;';
 const parent=importIsolated+
  'import {configureRetainedNativePaths} from '+JSON.stringify(nativeUrl)+';'+
  'import {spawnSync} from "node:child_process";'+
  'configureRetainedNativePaths('+JSON.stringify(trusted)+');'+
  'const child=spawnSync(process.execPath,["--input-type=module","-e",'+JSON.stringify(codec)+',isolated.documentWorkerNativeArgument()],{env:{...process.env,PC_RETAINED_NATIVE_PINS:'+JSON.stringify(JSON.stringify(spoof))+'},encoding:"utf8"});'+
  'process.stdout.write(child.stdout);process.stderr.write(child.stderr);process.exitCode=child.status;';
 const result=run(parent);assert.equal(result.status,0,result.stderr);
 assert.deepEqual(JSON.parse(result.stdout),{pins:trusted,isolated:1,foreign:null});
});
