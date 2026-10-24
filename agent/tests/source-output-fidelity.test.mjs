import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {publicToolOutput,publicTransportOutput} from '../src/output-boundary.mjs';
import {resultContent} from '../src/mcp-server.mjs';
import {DeviceWorker} from '../src/devices/worker.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
const sha=x=>createHash('sha256').update(x).digest('hex');
const read=(content,path='owned-example.mjs')=>publicToolOutput('filesystem.read',{path,encoding:'utf8',content,sourceSha256:sha(content),decodingLossy:false,lineEndingNormalization:'NONE'});
test('source references survive output redaction byte for byte with a returned-content digest',()=>{
 const content="const token=(req.headers.cookie??''); const form={password:DEMO_PASSWORD,cookie:()=>cookie,authorization:process.env.AUTH};";
 const r=read(content);assert.equal(r.content,content);assert.equal(r.returnedTextSha256,sha(content));assert.equal(r.outputTransformed,false);
});
test('the original full-stack fixture source crosses every output boundary without corruption',async()=>{
 const content=await fs.readFile(new URL('../acceptance/release-board/server.mjs',import.meta.url),'utf8');let r=read(content,'server.mjs');for(let i=0;i<3;i++)r=publicTransportOutput('filesystem.read',r);assert.equal(r.content,content);assert.equal(r.returnedTextSha256,sha(content));assert.equal(r.outputTransformed,false);
});
test('a source extension never exempts literal credentials, comments, headers or recognized formats',()=>{
 const secrets=['canary-password-12345','sk_live_SYNTHETIC_CANARY_123456789','session=canary-cookie-12345'];
 const content=`const a={password:'${secrets[0]}',cookie:'${secrets[2]}'};\n// ${secrets[1]}\nconst token='canary-token-12345';`;
 const r=read(content);for(const s of [...secrets,'canary-token-12345'])assert(!r.content.includes(s));assert.equal(r.outputTransformed,true);assert.equal(r.returnedTextSha256,sha(r.content));assert.deepEqual(r.outputTransformations,['SECRET_REDACTION']);assert.equal(r.sourceSha256,sha(content));
});
test('partial, malformed and non-JavaScript source falls back to explicit redaction',()=>{
 for(const [content,path]of [["const form={password:DEMO_PASSWORD",'partial.mjs'],['password=canary-value-12345','data.txt'],['const token="canary-value-12345"; const x:number=1','source.ts']]){
  const r=read(content,path);assert.equal(r.outputTransformed,true);assert.equal(r.returnedTextSha256,sha(r.content));
 }
});
test('batch reads bind each returned text independently; input is never mutated',()=>{
 const input={files:[{path:'one.mjs',content:'const form={password:DEMO_PASSWORD};'},{path:'two.txt',content:'password=canary-value-12345'}]},before=structuredClone(input);
 const r=publicToolOutput('filesystem.read_multiple',input);assert.equal(r.files[0].outputTransformed,false);assert.equal(r.files[1].outputTransformed,true);for(const f of r.files)assert.equal(f.returnedTextSha256,sha(f.content));assert.deepEqual(input,before);assert.equal(r.outputTransformed,true);
});
test('only source text receives syntax handling; typed secret fields and process output stay masked',()=>{
 assert.equal(publicToolOutput('process.exec',{stdout:'password=canary-value-12345'}).outputTransformed,true);
 assert.equal(publicToolOutput('filesystem.read',{path:'safe.mjs',content:'const form={password:DEMO_PASSWORD};',token:'canary-value-12345'}).token,'[REDACTED]');
});
test('repeated transport filtering preserves source, returned hashes and prior redaction declarations',()=>{
 for(const content of ['const form={password:DEMO_PASSWORD,cookie:()=>cookie};','const token="canary-value-12345";']){
  let r=read(content),transformed=r.outputTransformed;for(let i=0;i<3;i++){r=publicTransportOutput('filesystem.read',r);assert.equal(r.outputTransformed,transformed);assert.equal(r.returnedTextSha256,sha(r.content));}if(!transformed)assert.equal(r.content,content);else assert(!r.content.includes('canary-value-12345'));
 }
 assert.deepEqual(publicTransportOutput('ui.snapshot',{elements:[{secureInput:true}]}),{elements:[{secureInput:true}]});
});
test('source aliases, computed keys, concatenated literals and nonempty fallbacks remain masked',()=>{
 for(const content of ["const form={['password']:'canary-value-12345'};","const form={password:'canary-value-12345'+suffix};","const token=env.TOKEN||'canary-value-12345';","const cookie='session=canary-value-12345'+suffix;","const token=String('canary-value-12345');","// Cookie: canary-value-12345\nconst form={password:DEMO_PASSWORD};"]){
  const r=read(content);assert(!r.content.includes('canary-value-12345'));assert.equal(r.outputTransformed,true);
 }
});
test('real runtime -> device worker -> MCP text presentation retains the exact synthetic source and digest',async t=>{
 const c=await tempConfig(),runtime=await new AgentRuntime(c).init();t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const content="const token=(req.headers.cookie??''); const form={password:DEMO_PASSWORD,cookie:()=>cookie};",file=path.join(c.__root,'source.mjs');await fs.writeFile(file,content);
 let posted;const worker=new DeviceWorker({config:{deviceId:'source-fixture'},runtime,stateDir:c.stateDir,request:async(_c,route,opts)=>route.includes('/poll')?{job:{id:'source-read',tool:'filesystem.read',args:{path:file},principal:'a'.repeat(64),deadline:Date.now()+10000}}:(posted=opts.body,{accepted:true})});
 await worker.once();const result=JSON.parse(resultContent('filesystem.read',posted.result)[0].text);assert.equal(result.text,content);assert.equal(result.outputTransformed,false);assert.equal(result.returnedTextSha256,sha(result.text));
});
test('batch text-integrity metadata fits the declared output budget without losing continuation',async t=>{
 const c=await tempConfig({maxToolOutputBytes:65536}),runtime=await new AgentRuntime(c).init();t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 const file=path.join(c.__root,'batch.mjs');await fs.writeFile(file,'// '+('synthetic source '.repeat(125)));
 const r=await runtime.call('filesystem.read_multiple',{paths:Array(50).fill(file)});assert(Buffer.byteLength(JSON.stringify(r))<=c.maxToolOutputBytes);assert.equal(r.moreFilesAvailable,true);assert(r.nextIndex>0);for(const f of r.files)assert.equal(f.returnedTextSha256,sha(f.content));
});
test('malformed cyclic provider output stays bounded without breaking the transport boundary',()=>{
 const value={label:'synthetic provider'};value.self=value;
 for(const filter of [publicToolOutput,publicTransportOutput]){const r=filter('process.read',value);assert.equal(r.outputTransformed,true);assert(r.outputTransformations.includes('OUTPUT_DEPTH_LIMIT'));assert(JSON.stringify(r).includes('[OUTPUT_DEPTH_LIMIT]'));}
});
