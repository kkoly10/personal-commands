import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {observeFrozenUnpublishedDocument,recheckFrozenUnpublishedDocuments} from '../src/updates/frozen-document-checkpoint.mjs';
import {inspectColdMacHistoricalReadiness,terminalAppAbsentFromProcessList} from '../src/updates/cold-mac-history.mjs';
import {terminalAppExecutionUnconfirmed} from '../src/updates/runtime-readiness.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const privateWrite=(file,value)=>fs.writeFile(file,Buffer.isBuffer(value)||typeof value==='string'?value:JSON.stringify(value),{mode:0o600});

async function fixture(t,{terminal=false}={}){
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pc-mac-history-'))),stateDir=path.join(root,'state'),output=path.join(root,'output');
 await fs.mkdir(stateDir,{mode:0o700});await fs.mkdir(output,{mode:0o700});
 for(const name of ['tasks','documents'])await fs.mkdir(path.join(stateDir,name),{mode:0o700});
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const idempotencyFile=path.join(stateDir,'idempotency.jsonl');
 const receipts=Array.from({length:5},(_,i)=>({operationId:'legacy-'+i,tool:terminal?'terminal.app_run':'filesystem.write',fingerprint:sha('operation-'+i),ts:'2026-10-17T11:00:00.000Z',status:i<2?'failed_or_uncertain':'completed',...(i>=2?{resultHash:sha('result-'+i)}:{})}));
 await privateWrite(idempotencyFile,receipts.map(r=>JSON.stringify(r)).join('\n')+'\n');
 const taskNames=[];
 for(const [i,tool,reasonCode,steps] of [[0,'ui.click_element','CONTROL_MISSING',7],[1,'mail.open','MAIL_WINDOW_UNAVAILABLE',4]]){
  const id=sha('task-'+i),record={version:1,id,fingerprint:sha('steps-'+i),status:'uncertain',steps,completedSteps:2,createdAt:'2026-11-04T11:00:00.000Z',updatedAt:'2026-11-10T03:00:00.000Z',reasonCode,inFlight:{index:2,tool,sideEffect:true},receipts:[]};
  const file=path.join(stateDir,'tasks',id+'.json');await privateWrite(file,record);taskNames.push({file,record});
 }
 const key=sha('legacy-mcp\0failed-document'),job=path.join(stateDir,'documents',key),stage=path.join(job,'stage'),work=path.join(stage,'work');
 await fs.mkdir(work,{recursive:true,mode:0o700});
 const request=JSON.stringify({outputDirectory:output,spec:{kind:'word'}}),runId=sha(job).slice(0,32);
 const command={version:1,runId,sourceRoot:job,outputRoot:output,stageRoot:stage,path:path.join(output,'office-'+runId+'.json'),spec:{kind:'word'},sources:[],inputSha256:sha(request)};
 await privateWrite(path.join(job,'request.json'),request);await privateWrite(path.join(job,'command.json'),command);
 const staged=path.join(work,'attempt-fixture');await fs.mkdir(staged,{mode:0o700});await privateWrite(path.join(staged,'report.docx'),'private draft');
 return {root,stateDir,idempotencyFile,receipts,taskNames,job,stage,work,output,runId,commandPath:path.join(job,'command.json'),staged};
}

test('historical Mac Terminal.app tombstones require actual GUI closure',()=>{
 for(const status of ['completed','failed_or_uncertain','reserved'])assert.equal(terminalAppExecutionUnconfirmed({tool:'terminal.app_run',status}),true);
 assert.equal(terminalAppAbsentFromProcessList('  1 /sbin/launchd\n  2 /bin/zsh\n'),true);
 assert.equal(terminalAppAbsentFromProcessList('  1 /sbin/launchd\n  622 /System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal\n'),false);
 assert.throws(()=>terminalAppAbsentFromProcessList('garbled'),{code:'COLD_MAC_HISTORY_TERMINAL_UNKNOWN'});
});

test('cold Mac history requires Terminal.app closure for old unresolved commands',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t,{terminal:true}),current=await inspectColdMacHistoricalReadiness(f);
 if(current.safe)assert.equal(current.counts.idempotency,5);
 else assert.deepEqual(current.reasonCodes,['COLD_MAC_HISTORY_TERMINAL_ACTIVE']);
});

test('unpublished document checkpoint preserves private draft and requires no publisher or output',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t),bytes=await fs.readFile(path.join(f.staged,'report.docx'));
 const proof=observeFrozenUnpublishedDocument({job:f.job,stateDir:f.stateDir,workerStopped:()=>true});
 assert.equal(proof?.basis,'frozen_unpublished_document');
 assert.equal(observeFrozenUnpublishedDocument({job:f.job,stateDir:f.stateDir,workerStopped:()=>false}),null);
 recheckFrozenUnpublishedDocuments([proof]);
 assert.deepEqual(await fs.readFile(path.join(f.staged,'report.docx')),bytes);
 await privateWrite(path.join(f.work,'ready.json'),{version:1});
 assert.equal(observeFrozenUnpublishedDocument({job:f.job,stateDir:f.stateDir,workerStopped:()=>true}),null);
 await fs.rm(path.join(f.work,'ready.json'));
 await privateWrite(path.join(f.output,'office-'+f.runId+'-report.docx'),'published');
 assert.equal(observeFrozenUnpublishedDocument({job:f.job,stateDir:f.stateDir,workerStopped:()=>true}),null);
 await fs.rm(path.join(f.output,'office-'+f.runId+'-report.docx'));
 await privateWrite(f.commandPath,{version:2});
 assert.throws(()=>observeFrozenUnpublishedDocument({job:f.job,stateDir:f.stateDir,workerStopped:()=>true}));
});

test('cold Mac history accepts exact frozen records and detects journal drift without erasing them',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t),idempotencyBefore=await fs.readFile(f.idempotencyFile),taskBefore=await Promise.all(f.taskNames.map(x=>fs.readFile(x.file)));
 const first=await inspectColdMacHistoricalReadiness(f);
 assert.equal(first.safe,true,JSON.stringify(first));
 assert.deepEqual(first.counts,{idempotency:5,tasks:2,frozenTasks:2,documents:1,frozenDocuments:1});
 assert.equal((await inspectColdMacHistoricalReadiness(f)).fingerprint,first.fingerprint);
 assert.deepEqual(await fs.readFile(f.idempotencyFile),idempotencyBefore);
 for(let i=0;i<f.taskNames.length;i++)assert.deepEqual(await fs.readFile(f.taskNames[i].file),taskBefore[i]);
 await fs.appendFile(f.idempotencyFile,JSON.stringify({operationId:'new-reservation',tool:'filesystem.write',fingerprint:sha('new'),status:'reserved',ts:new Date().toISOString()})+'\n');
 const blocked=await inspectColdMacHistoricalReadiness(f);assert.equal(blocked.safe,false);assert.equal(blocked.reasonCodes[0],'COLD_MAC_HISTORY_INVOCATION_PENDING');
});

test('cold history binds read scratch and confirmed outputs to real bytes',{skip:process.platform!=='darwin'},async t=>{
 const f=await fixture(t),scratchDir=path.join(f.stateDir,'documents','read-ABC123');
 await fs.mkdir(scratchDir,{mode:0o700});await privateWrite(path.join(scratchDir,'source.pdf'),'private captured source');
 const first=await inspectColdMacHistoricalReadiness(f);assert.equal(first.safe,true,JSON.stringify(first));
 await privateWrite(path.join(scratchDir,'source.pdf'),'changed private captured source');
 const changed=await inspectColdMacHistoricalReadiness(f);assert.equal(changed.safe,true,JSON.stringify(changed));assert.notEqual(changed.fingerprint,first.fingerprint);
 const c=JSON.parse(await fs.readFile(f.commandPath)),name='office-'+f.runId+'-report.docx',document=Buffer.from('published document'),files=[{name,sha256:sha(document),size:document.length}],manifest=Buffer.from(JSON.stringify({version:1,runId:f.runId,inputSha256:c.inputSha256,sources:[],files}));
 await privateWrite(path.join(f.output,name),document);await privateWrite(c.path,manifest);
 const confirmed={commandSha256:sha(await fs.readFile(f.commandPath)),artifact:{version:1,path:c.path,sha256:sha(manifest),inputSha256:c.inputSha256,files,reconciled:true}};
 await privateWrite(path.join(f.job,'confirmed.json'),confirmed);
 const published=await inspectColdMacHistoricalReadiness(f);assert.equal(published.safe,true,JSON.stringify(published));assert.equal(published.counts.frozenDocuments,0);
 await privateWrite(path.join(f.output,name),'changed published output');
 const corrupt=await inspectColdMacHistoricalReadiness(f);assert.equal(corrupt.safe,false);assert.equal(corrupt.reasonCodes[0],'COLD_MAC_HISTORY_DOCUMENT_INVALID');
 await fs.rm(f.output,{recursive:true});
 const removed=await inspectColdMacHistoricalReadiness(f);assert.equal(removed.safe,true,JSON.stringify(removed));assert.notEqual(removed.fingerprint,published.fingerprint);
 await fs.mkdir(f.output,{mode:0o700});
 const recreated=await inspectColdMacHistoricalReadiness(f);assert.equal(recreated.safe,true,JSON.stringify(recreated));assert.notEqual(recreated.fingerprint,removed.fingerprint);
});
