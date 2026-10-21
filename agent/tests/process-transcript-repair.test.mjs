import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ProcessManager} from '../src/process-manager.mjs';
import {tempConfig} from './helpers.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('long single-line output is recoverable exactly from its original session without rerunning the command',async t=>{
 const c=await tempConfig({processSessionMaxLines:2,maxToolOutputBytes:8192}),p=new ProcessManager(c);t.after(async()=>{p.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});
 const expected='Cotonou 🧪 Québec '.repeat(8000),result=await p.exec({executable:process.execPath,args:['-e',"process.stdout.write('Cotonou 🧪 Québec '.repeat(8000))"],cwd:c.__root,timeoutMs:20000});assert.equal(result.exitCode,0);assert.equal(result.sourceTruncated,true);
 let offset=0,body='',source;for(let n=0;n<1000;n++){const page=p.read(result.sessionId,{stream:'stdout',byteOffset:offset,byteLength:4096,...(source?{expectedSha256:source}:{})});assert.equal(page.captureTruncated,false);assert(Buffer.byteLength(JSON.stringify(page))<=c.maxToolOutputBytes);body+=page.content;source=page.sourceSha256;if(page.nextByteOffset===null)break;assert(page.nextByteOffset>offset);offset=page.nextByteOffset;}
 assert.equal(body,expected);assert.equal(source,hash(expected));
 await assert.rejects(async()=>p.read(result.sessionId,{stream:'stdout',expectedSha256:'0'.repeat(64)}),{code:'PROCESS_OUTPUT_CHANGED'});
});
test('capture limits remain explicit and session pruning removes only owned transcripts',async t=>{
 const c=await tempConfig({processTranscriptMaxBytes:1024}),p=new ProcessManager(c);t.after(async()=>{p.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});const result=await p.exec({executable:process.execPath,args:['-e',"process.stdout.write('x'.repeat(3000))"],cwd:c.__root});const page=p.read(result.sessionId,{stream:'stdout'});assert.equal(page.captureTruncated,true);assert.equal(page.totalCapturedBytes,1024);assert.equal(page.totalObservedBytes,3000);assert.equal(page.outputComplete,false);const session=p.get(result.sessionId);session.endedAt=new Date(Date.now()-7200000).toISOString();p._pruneSessions();assert.equal(p.sessions.has(result.sessionId),false);assert.equal((await fs.readdir(c.stateDir+'/process-output')).length,0);
});
