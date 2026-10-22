import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID,randomInt,createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {ClientRegistry} from '../src/client-registry.mjs';
import {buildRegistry} from '../src/registry.mjs';
import {createDocumentTools} from '../src/documents/tools.mjs';
import {tempConfig} from './helpers.mjs';
import {assertDocumentPython,documentEnvironment,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';

const deps=process.env.PC_DOCUMENT_TEST_DEPENDENCIES;
const fixturePython=process.env.PC_DOCUMENT_TEST_PYTHON??(deps?deps+'/python/bin/python3':null);
const fixtureRenderer=process.env.PC_DOCUMENT_TEST_RENDERER??(deps?deps+'/bin/override/soffice':null);
const configured=Boolean(fixturePython&&fixtureRenderer);
if(fixturePython)await assertDocumentPython(fixturePython);
const native={skip:configured?false:'Requires explicitly configured independent Python and document renderer.'};
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{fault='none',...overrides}={}){
 const config=await tempConfig({mode:'full',localMcpToken:'documents-fixture-'+randomUUID(),documentBackends:configured?{python:fixturePython,node:process.execPath,soffice:fixtureRenderer,rendererKind:process.env.PC_DOCUMENT_TEST_RENDERER_KIND??'libreoffice',...(deps?{workspace:deps+'/node'}:{})}:{python:path.join(process.cwd(),'deliberately-missing-python')},allowedExecutables:new Set(['node','python','python3']),...overrides});
 const output=path.join(config.__root,'delivered');await fs.mkdir(output);
 const clients=new ClientRegistry(config).init();
 const runtime=await new AgentRuntime(config,{authenticateClient:token=>clients.authenticate(token),registryFactory:(c,p)=>{
  const registry=buildRegistry(c,p),tools=createDocumentTools(c,p,{workerFault:fault});
  for(const name of ['status','read','generate','verify'])registry.get('documents.'+name).handler=tools[name];return registry;
 }}).init();
 t.after(async()=>{if(process.env.PC_PARITY_EVIDENCE){const name='document-process-'+randomUUID()+'.json';await fs.writeFile(path.join(process.env.PC_PARITY_EVIDENCE,name),JSON.stringify({test:t.name,sessions:runtime.processManager.list().map(x=>runtime.processManager.read(x.sessionId,{offset:0,limit:100}))},null,2));}await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 const client=await runtime.connectClient(config.localMcpToken);
 return {runtime,client,clients,config,output};
}
function python(args){return execFileSync(fixturePython,isolatedPythonArguments(args),{env:documentEnvironment(),encoding:'utf8',timeout:30000});}
const word=()=>({version:1,kind:'word',title:'Delivery plan à Cotonou '+randomUUID().slice(0,8),sections:[{heading:'Operations',paragraphs:['The customer receives a confirmed pickup and delivery record.','Québec and Cotonou remain intact.']}],table:[['Service','Count'],['Local collection','7']],footer:'Owned fixture'});
async function retained(label,f,request,result){
 if(!process.env.PC_PARITY_EVIDENCE)return;
 const root=path.join(process.env.PC_PARITY_EVIDENCE,label+'-'+randomUUID().slice(0,8));await fs.mkdir(root,{recursive:true});await fs.cp(f.output,path.join(root,'delivered'),{recursive:true});
 const files=[];for(const name of await fs.readdir(f.output)){const b=await fs.readFile(path.join(f.output,name));files.push({name,size:b.length,sha256:hash(b)});}
 await fs.writeFile(path.join(root,'frozen-request-and-readback.json'),JSON.stringify({request,result,files},null,2)+'\n');
}
test('document tools are registered on Mac and Windows; missing dependencies are explicit and permissions remain enforced',async t=>{
 for(const platform of ['darwin','win32']){
  const f=await fixture(t,{platform,documentBackends:{python:path.join(process.cwd(),'deliberately-missing-python')}});
  assert.equal(f.runtime.listTools().filter(x=>x.name.startsWith('documents.')&&x.availability.supported).length,4);
  const status=await f.client.call('documents.status',{});assert.equal(status.available,false);assert.equal(status.nativeMicrosoftQualified,false);
 }
 const blocked=await fixture(t,{enableProcessExecution:false});await assert.rejects(blocked.client.call('documents.status',{}),{code:'CAPABILITY_DISABLED'});
 const observe=await fixture(t,{mode:'observe'});await assert.rejects(observe.client.call('documents.generate',{outputDirectory:observe.output,operationKey:'observe-control',spec:word()}),{code:'MODE_READ_ONLY'});
});
test('real Word/PDF generation, format-aware reads, independent content readback and tamper reconciliation',native,async t=>{
 const f=await fixture(t),spec=word(),request={outputDirectory:f.output,operationKey:'word-'+randomUUID(),spec};
 const status=await f.client.call('documents.status',{});assert.equal(status.available,true,JSON.stringify(status));
 const generated=await f.client.call('documents.generate',request);assert.equal(generated.reconciled,true);
 const docx=path.join(f.output,generated.files.find(x=>x.name.endsWith('.docx')).name),pdf=path.join(f.output,generated.files.find(x=>x.name.endsWith('.pdf')).name);
 const read=await f.client.call('documents.read',{path:docx});assert.equal(read.sourceSha256,hash(await fs.readFile(docx)));assert.equal(read.items[0].text,spec.title);assert.equal(read.items.find(x=>x.type==='table').rows[1][1],'7');
 const actual=JSON.parse(python(['-c',"from pypdf import PdfReader;import json,sys; r=PdfReader(sys.argv[1]);print(json.dumps({'pages':len(r.pages),'text':' '.join(p.extract_text() or '' for p in r.pages)}))",pdf]));assert.ok(actual.text.includes(spec.title));assert.ok(actual.text.includes('Québec'));assert.ok(actual.pages>0);
 const before=await fs.stat(pdf),replay=await f.client.call('documents.generate',request);assert.equal(replay.sha256,generated.sha256);assert.equal((await fs.stat(pdf)).mtimeMs,before.mtimeMs);
 const verified=await f.client.call('documents.verify',{operationKey:request.operationKey});assert.equal(verified.state,'published');
 await retained('word',f,request,{generated,read,verified,independentPdf:actual});
 const old=await fs.readFile(docx);await fs.writeFile(docx,'wrong payload');await assert.rejects(f.client.call('documents.verify',{operationKey:request.operationKey}),{code:'DOCUMENT_TARGET_CHANGED'});
 await fs.writeFile(docx,old);await fs.unlink(pdf);await assert.rejects(f.client.call('documents.generate',request),{code:'DOCUMENT_TARGET_CHANGED'});await assert.rejects(fs.stat(pdf),{code:'ENOENT'});
 const audit=await fs.readFile(f.config.auditLogFile,'utf8');assert.ok(!audit.includes(spec.title),'Document content must not be copied into the audit log');
});
test('real workbook formulas recalculate and range pagination handles more than one process-output line',native,async t=>{
 const f=await fixture(t),a=randomInt(5,35),b=randomInt(40,80),spec={version:1,kind:'workbook',sheets:[{name:'Données',preview:'A1:D10',widths:[23,16,18,20],cells:[{address:'A1',value:'Quantity'},{address:'B1',value:'Rate'},{address:'C1',value:'Total'},{address:'A2',value:a},{address:'B2',value:b},{address:'C2',formula:'=ROUND(A2*B2,2)'},{address:'A3',value:'=literal text'}]}]},request={outputDirectory:f.output,operationKey:'workbook-'+randomUUID(),spec};
 const generated=await f.client.call('documents.generate',request),file=path.join(f.output,generated.files.find(x=>x.name.endsWith('.xlsx')).name);
 const r=await f.client.call('documents.read',{path:file,sheet:'Données',range:'A1:C3'});assert.equal(r.rows[1][2].formula,'=ROUND(A2*B2,2)');assert.equal(r.rows[1][2].cachedValue,a*b);assert.equal(r.rows[2][0].formula,null);assert.equal(r.rows[2][0].value,'=literal text');
 const actual=JSON.parse(python(['-c',"from openpyxl import load_workbook;import json,sys;w=load_workbook(sys.argv[1],data_only=True);print(json.dumps({'total':w['Données']['C2'].value}));w.close()",file]));assert.equal(actual.total,a*b);
 const large=path.join(f.config.__root,'wide.xlsx');python(['-c',"from openpyxl import Workbook;import sys;w=Workbook();s=w.active\nfor r in range(1,101): s.append(['row-'+str(r)+'-'+str(c) for c in range(10)])\nw.save(sys.argv[1])",large]);
 const paged=await f.client.call('documents.read',{path:large,range:'A1:J100',offset:10,length:80});assert.equal(paged.rows.length,80);assert.equal(paged.rows[0][0].value,'row-11-0');assert.equal(paged.truncated,true);
 await assert.rejects(f.client.call('documents.read',{path:large,sheet:'not a sheet'}),{code:'DOCUMENT_SHEET_NOT_FOUND'});
 await retained('workbook',f,request,{generated,read:r,independent:actual});
});
test('existing Word edits preserve source bytes and historical outputs remain verifiable after source edits',native,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'source template à.docx');python(['-c',"from docx import Document;import sys;d=Document();p=d.add_paragraph();p.add_run('Client: ').bold=True;p.add_run('Placeholder');d.sections[0].header.paragraphs[0].text='Keep header';d.save(sys.argv[1])",source]);
 const original=await fs.readFile(source),spec={version:1,kind:'word_edit',template:source,edits:[{part:'word/document.xml',find:'Placeholder',replace:'Couranr à Cotonou',occurrences:1}]},request={outputDirectory:f.output,operationKey:'edit-'+randomUUID(),spec};
 const generated=await f.client.call('documents.generate',request);assert.deepEqual(await fs.readFile(source),original);
 const file=path.join(f.output,generated.files.find(x=>x.name.endsWith('.docx')).name);const read=await f.client.call('documents.read',{path:file});assert.equal(read.items[0].text,'Client: Couranr à Cotonou');assert.equal(read.headers[0][0],'Keep header');
 await fs.writeFile(source,'source subsequently edited');assert.equal((await f.client.call('documents.verify',{operationKey:request.operationKey})).state,'published');
 assert.equal((await f.client.call('documents.generate',request)).sha256,generated.sha256);
 await assert.rejects(f.client.call('documents.generate',{...request,operationKey:'fresh-'+randomUUID()}),{code:'DOCUMENT_BACKEND_FAILED'});
 await retained('existing-word',f,request,{generated,read,historicalVerification:true});
});
test('committed output survives a real worker ACK-loss exit and is reconciled without rewriting',native,async t=>{
 const f=await fixture(t,{fault:'after-publish'}),request={outputDirectory:f.output,operationKey:'ack-loss-'+randomUUID(),spec:word()};
 await assert.rejects(f.client.call('documents.generate',request),{code:'DOCUMENT_BACKEND_FAILED'});
 const before=Object.fromEntries(await Promise.all((await fs.readdir(f.output)).map(async n=>[n,{mtime:(await fs.stat(path.join(f.output,n))).mtimeMs,sha256:hash(await fs.readFile(path.join(f.output,n)))}])));
 assert.equal((await f.client.call('documents.verify',{operationKey:request.operationKey})).state,'published');
 const recovered=await f.client.call('documents.generate',request);assert.equal(recovered.reconciled,true);
 for(const[n,expected]of Object.entries(before)){assert.equal((await fs.stat(path.join(f.output,n))).mtimeMs,expected.mtime);assert.equal(hash(await fs.readFile(path.join(f.output,n))),expected.sha256);}
 await retained('ack-loss',f,request,{recovered,before});
 const lost=path.join(f.output,recovered.files[0].name);await fs.unlink(lost);await assert.rejects(f.client.call('documents.generate',request),{code:'DOCUMENT_TARGET_CHANGED'});await assert.rejects(fs.stat(lost),{code:'ENOENT'});
});
test('real PDF form fill and flatten preserve source bytes and expose actual page/field readback',native,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'form.pdf');
 python(['-c',"from reportlab.pdfgen import canvas;import sys;c=canvas.Canvas(sys.argv[1]);c.drawString(40,740,'Owned delivery application');c.acroForm.textfield(name='applicant',x=60,y=650,width=300,height=30);c.showPage();c.save()",source]);
 const original=await fs.readFile(source),values={applicant:'Cotonou collection'};
 for(const flatten of [false,true]){
  const request={outputDirectory:f.output,operationKey:'form-'+randomUUID(),spec:{version:1,kind:'pdf_form',template:source,values,flatten}},generated=await f.client.call('documents.generate',request),file=path.join(f.output,generated.files[0].name);
  const read=await f.client.call('documents.read',{path:file});assert.ok(read.pages[0].text.includes('Owned delivery application'));
  if(flatten){assert.equal(read.fields.length,0);assert.ok(read.pages[0].text.includes(values.applicant));}
  else assert.equal(read.fields.find(x=>x.name==='applicant').value,values.applicant);
  assert.deepEqual(await fs.readFile(source),original);await retained(flatten?'flattened-form':'interactive-form',f,request,{generated,read});
 }
});
test('native XLSX pivot refresh uses actual cache/source readback through the registered runtime tool',native,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'existing-pivot.xlsx');
 // The preserved owned fixture lives on the separate research branch; accept
 // its explicit path for integration QA without shipping business data.
 const fixturePath=process.env.PC_DOCUMENT_PIVOT_FIXTURE;
 if(!fixturePath){t.skip('Requires the existing owned native-pivot fixture.');return;}
 await fs.copyFile(fixturePath,source);const before=await fs.readFile(source);
 const summary=JSON.parse(python(['-c',"from openpyxl import load_workbook;import sys,json;w=load_workbook(sys.argv[1],data_only=False);print(json.dumps({'sheets':w.sheetnames,'rows':[[c.value for c in row]for row in w.worksheets[0].iter_rows(min_row=1,max_row=2)]}));w.close()",source]));
 const dataSheet=summary.sheets[0],header=summary.rows[0],quantity=header.findIndex(x=>/quantity|units/i.test(String(x)));assert.ok(quantity>=0,JSON.stringify(summary));
 const address=String.fromCharCode(65+quantity)+'2',old=summary.rows[1][quantity],newValue=old+3;
 const spec={version:1,kind:'workbook_refresh',template:source,edits:[{sheet:dataSheet,address,value:newValue}],pdfSheets:[summary.sheets[1]],pdfDecimals:2},request={outputDirectory:f.output,operationKey:'pivot-'+randomUUID(),spec};
 const generated=await f.client.call('documents.generate',request),file=path.join(f.output,generated.files.find(x=>x.name.endsWith('.xlsx')).name);
 const actual=JSON.parse(python(['-c',"from openpyxl import load_workbook;import zipfile,sys,json;w=load_workbook(sys.argv[1],data_only=True);z=zipfile.ZipFile(sys.argv[1]);print(json.dumps({'quantity':w[sys.argv[2]][sys.argv[3]].value,'pivots':len([n for n in z.namelist() if n.startswith('xl/pivotTables/pivotTable') and n.endswith('.xml')]),'records':len([n for n in z.namelist() if 'pivotCacheRecords' in n and n.endswith('.xml')])}));w.close()",file,dataSheet,address]));
 assert.equal(actual.quantity,newValue);assert.ok(actual.pivots>0);assert.ok(actual.records>0);assert.deepEqual(await fs.readFile(source),before);await retained('native-pivot',f,request,{generated,actual});
});
test('document sources and targets respect existing path boundaries and client-owned operation records',native,async t=>{
 const f=await fixture(t),request={outputDirectory:f.output,operationKey:'owner-'+randomUUID(),spec:word()};
 await f.client.call('documents.generate',request);
 const otherToken='other-document-owner-'+randomUUID();f.clients.enroll({clientId:'other-doc-owner',kind:'ai',digest:hash(Buffer.from(otherToken))});const other=await f.runtime.connectClient(otherToken);
 await assert.rejects(other.call('documents.verify',{operationKey:request.operationKey}),{code:'DOCUMENT_OPERATION_NOT_FOUND'});
 await assert.rejects(f.client.call('documents.read',{path:path.join(f.config.stateDir,'idempotency.jsonl')}));
 assert.deepEqual(await fs.readdir(path.join(f.config.stateDir,'documents')).then(x=>x.filter(n=>n.startsWith('read-'))),[]);
});
