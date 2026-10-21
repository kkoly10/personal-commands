import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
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
test('altered capture bytes never become a complete original process transcript',async t=>{
 const c=await tempConfig(),p=new ProcessManager(c);t.after(async()=>{p.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});const r=await p.exec({executable:process.execPath,args:['-e',"process.stdout.write('original owned output')"],cwd:c.__root});const capture=p.get(r.sessionId).outputCapture.streams.stdout.file;await fs.writeFile(capture,'changed owned content');assert.throws(()=>p.read(r.sessionId,{stream:'stdout'}),{code:'PROCESS_OUTPUT_UNAVAILABLE'});
});
test('next start removes only expired named capture artifacts after a prior runtime exits',async t=>{
 const c=await tempConfig(),p=new ProcessManager(c);t.after(async()=>{p.stopAll();await fs.rm(c.__root,{recursive:true,force:true});});const dir=path.join(c.stateDir,'process-output');await fs.mkdir(dir);const old=path.join(dir,'12345678-1234-4234-8234-123456789abc.stdout'),other=path.join(dir,'unrelated-owned-note.txt');await fs.writeFile(old,'old captured output');await fs.writeFile(other,'retain');for(const file of [old,other])await fs.utimes(file,new Date(Date.now()-7200000),new Date(Date.now()-7200000));await p.exec({executable:process.execPath,args:['-e','process.stdout.write("fresh")'],cwd:c.__root});assert.equal(await fs.stat(old).catch(()=>null),null);assert.equal(await fs.readFile(other,'utf8'),'retain');
});
test('capture expiry never terminates the still-running managed process',async t=>{
 const c=await tempConfig(),p=new ProcessManager(c);let id;t.after(async()=>{p.stopAll('SIGKILL');if(id)await p.waitForExit(id);await fs.rm(c.__root,{recursive:true,force:true});});const started=p.start({executable:process.execPath,args:['-e','setTimeout(()=>{},30000)'],cwd:c.__root});id=started.sessionId;const session=p.get(id);session.startedAt=new Date(Date.now()-7200000).toISOString();p._pruneSessions();assert.equal(session.status,'running');assert.equal(session.outputCapture.expired,true);assert.throws(()=>p.read(id,{stream:'stdout'}),{code:'PROCESS_OUTPUT_UNAVAILABLE'});
});
