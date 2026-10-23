import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {createFilesystemTools} from '../src/tools/filesystem.mjs';
import {DeviceWorker,cloudResult} from '../src/devices/worker.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
async function fixture(t){const c=await tempConfig({mode:'full'});t.after(()=>fs.rm(c.__root,{recursive:true,force:true}));return {c,tools:createFilesystemTools(c)};}
test('file text reads decode real BOM-marked UTF-16 LE/BE with Unicode, pagination and byte-bound hashes',async t=>{
 const f=await fixture(t),body='Owned Québec 🧪\r\nSecond line';
 for(const big of [false,true]){const bytes=Buffer.from(body,'utf16le');if(big)bytes.swap16();const original=Buffer.concat([Buffer.from(big?[254,255]:[255,254]),bytes]),file=path.join(f.c.__root,big?'big.log':'little.log');await fs.writeFile(file,original);
  const read=await f.tools.read({path:file,length:1});assert.equal(read.content,'Owned Québec 🧪');assert.equal(read.sourceEncoding,big?'utf-16be':'utf-16le');assert.equal(read.decodingLossy,false);assert.equal(read.sourceSha256,hash(original));assert.equal(read.truncated,true);
  const tail=await f.tools.read({path:file,offset:read.nextOffset,expectedSha256:read.sourceSha256});assert.equal(tail.content,'Second line');assert.equal(tail.truncated,false);assert.deepEqual(await fs.readFile(file),original);
 }
});
test('binary NUL text returns an explicit encoding error and existing base64 reads preserve every byte',async t=>{
 const f=await fixture(t),file=path.join(f.c.__root,'binary.dat'),raw=Buffer.from([65,0,66,255]);await fs.writeFile(file,raw);
 await assert.rejects(f.tools.read({path:file}),{code:'FILESYSTEM_BINARY_TEXT_UNSUPPORTED'});
 const actual=await f.tools.read({path:file,encoding:'base64'});assert.deepEqual(Buffer.from(actual.data,'base64'),raw);assert.equal(actual.sourceSha256,hash(raw));
});
test('cloud results reject actual NUL and malformed surrogate values or keys, preserving valid emoji, literal escapes and safe recovery identity',()=>{
 for(const result of [{text:'a\u0000b'},{'bad\u0000key':1},{text:'a\ud800b'},{text:'\udfff'},{sessionId:'bad\u0000id',text:'\u0000'}]){
  const actual=cloudResult(result);assert.equal(actual.error?.code,'DEVICE_RESULT_ENCODING_UNSUPPORTED');assert.equal(actual.retrySafe,false);assert.equal(actual.effectOutcome,'executed_result_unavailable');assert.equal(actual.resultSha256,hash(JSON.stringify(result)));assert(!JSON.stringify(actual).includes('\\u0000'));assert.equal(actual.sessionId,undefined);
 }
 for(const result of [{text:'Québec 🧪',value:null},{text:'literal \\u0000 and \\ud800'},{text:'tab\tline\n'}])assert.deepEqual(cloudResult(result),result);
 const recover=cloudResult({sessionId:'owned-session',sourceSha256:'b'.repeat(64),text:'\u0000'});assert.equal(recover.sessionId,'owned-session');assert.equal(recover.recoveryTool,'process.read');assert.equal(recover.sourceSha256,'b'.repeat(64));
});
test('a real executed process with an undeliverable NUL result receives an explicit receipt, never re-executes the effect',async t=>{
 const f=await fixture(t),runtime=await new AgentRuntime(f.c).init();t.after(()=>runtime.close());const marker=path.join(f.c.__root,'executed-once.txt');let executions=0,posted;
 const worker=new DeviceWorker({config:{deviceId:'owned'},stateDir:f.c.stateDir,runtime:{call:async(...args)=>{executions++;return runtime.call(...args);}},request:async(_c,_route,options)=>{
  const raw=JSON.stringify(options.body);assert(!raw.includes('\\u0000'),'PostgreSQL JSONB rejects the NUL escape');posted=options.body;return {accepted:true};
 }});
 await worker.execute({id:'owned-job',deadline:Date.now()+30000,principal:'c'.repeat(64),tool:'process.exec',args:{executable:process.execPath,cwd:f.c.__root,args:['-e','require("fs").writeFileSync(process.argv[1],"once",{flag:"wx"});process.stdout.write("before\\0after")',marker],timeoutMs:5000}});
 assert.equal(executions,1);assert.equal(await fs.readFile(marker,'utf8'),'once');assert.equal(posted.result.error.code,'DEVICE_RESULT_ENCODING_UNSUPPORTED');assert.equal(posted.result.retrySafe,false);assert.equal(posted.result.effectOutcome,'executed_result_unavailable');
});
