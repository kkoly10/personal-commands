import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {ClientRegistry} from '../src/client-registry.mjs';
import {createDocumentTools} from '../src/documents/tools.mjs';
import {tempConfig} from './helpers.mjs';

// These controls need only the pinned Python codecs, not a renderer or Excel.
// They run against the same authenticated registry on either operating system.
const python=process.env.PC_DOCUMENT_TEST_PYTHON;
const enabled={skip:python?false:'Supply PC_DOCUMENT_TEST_PYTHON with the existing pinned document codecs.'};
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const config=await tempConfig({mode:'full',localMcpToken:'owned-documents-'+randomUUID(),allowedExecutables:new Set(['node','python','python3']),documentBackends:{python,node:process.execPath,soffice:'deliberately-unavailable-renderer'}});
 const clients=new ClientRegistry(config).init();
 const runtime=await new AgentRuntime(config,{authenticateClient:x=>clients.authenticate(x)}).init();
 t.after(async()=>{await evidence('portable-document-process',{test:t.name,platform:process.platform,sessions:runtime.processManager.list().map(x=>runtime.processManager.read(x.sessionId,{offset:0,limit:200}))});await runtime.close();await fs.rm(config.__root,{recursive:true,force:true});});
 return {config,runtime,client:await runtime.connectClient(config.localMcpToken)};
}
function py(code,...args){return execFileSync(python,['-c',code,...args],{encoding:'utf8',timeout:30000});}
async function evidence(label,value){
 if(process.env.PC_PARITY_EVIDENCE)await fs.writeFile(path.join(process.env.PC_PARITY_EVIDENCE,label+'-'+randomUUID()+'.json'),JSON.stringify(value,null,2));
}
test('portable authenticated DOCX/XLSX/PDF reads preserve Unicode, formula identity, dates and pagination',enabled,async t=>{
 const f=await fixture(t),root=f.config.__root;
 py("from pathlib import Path;from docx import Document;from openpyxl import Workbook;from reportlab.pdfgen import canvas;from datetime import datetime;import sys;r=Path(sys.argv[1]);d=Document();d.add_paragraph('Québec à Cotonou 🧪');d.sections[0].header.paragraphs[0].text='Owned header';t=d.add_table(rows=1,cols=2);t.cell(0,0).text='Collection';t.cell(0,1).text='7';d.save(r/'owned.docx');w=Workbook();s=w.active;s.title='Données';s.append([0,False,datetime(2026,10,21),'=ROUND(7*2.5,2)']);[s.append([i]) for i in range(1,241)];w.save(r/'owned.xlsx');c=canvas.Canvas(str(r/'owned.pdf'));[(c.drawString(40,740,'Owned page '+str(i)),c.showPage()) for i in range(1,4)];c.save()",root);
 const docx=path.join(root,'owned.docx'),xlsx=path.join(root,'owned.xlsx'),pdf=path.join(root,'owned.pdf');
 const before=Object.fromEntries(await Promise.all([docx,xlsx,pdf].map(async p=>[p,hash(await fs.readFile(p))])));
 const d=await f.client.call('documents.read',{path:docx});assert.equal(d.items[0].text,'Québec à Cotonou 🧪');assert.deepEqual(d.items[1].rows,[['Collection','7']]);assert.equal(d.headers[0][0],'Owned header');
 const s=await f.client.call('documents.read',{path:xlsx,sheet:'Données',range:'A1:D241',length:1});
 assert.deepEqual(s.rows[0].map(c=>c.value),[0,false,'2026-10-21T00:00:00','=ROUND(7*2.5,2)']);assert.equal(s.rows[0][3].formula,'=ROUND(7*2.5,2)');assert.equal(s.rows[0][3].cachedValue,null,'uncomputed formulas must not be reported as calculated');assert.equal(s.truncated,true);
 const tail=await f.client.call('documents.read',{path:xlsx,sheet:'Données',range:'A1:D241',offset:240,length:1});assert.equal(tail.rows[0][0].value,240);assert.equal(tail.truncated,false);
 const p=await f.client.call('documents.read',{path:pdf,offset:1,length:1});assert.equal(p.totalPages,3);assert.equal(p.pages.length,1);assert.match(p.pages[0].text,/Owned page 2/);assert.equal(p.truncated,true);
 for(const [name,sha]of Object.entries(before))assert.equal(hash(await fs.readFile(name)),sha);
 await evidence('portable-document-read',{platform:process.platform,before,docx:d,xlsx:s,tail,pdf:p});
});
test('portable PDF fill/flatten publishes real outputs once and independently rejects damaged output',enabled,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'form.pdf'),output=path.join(f.config.__root,'output');await fs.mkdir(output);
 py("from reportlab.pdfgen import canvas;import sys;c=canvas.Canvas(sys.argv[1]);c.drawString(40,740,'Owned delivery request');c.acroForm.textfield(name='recipient',x=50,y=650,width=300,height=30);c.showPage();c.save()",source);
 const sourceHash=hash(await fs.readFile(source)),observed=[];
 for(const flatten of [false,true]){
  const request={outputDirectory:output,operationKey:'portable-pdf-'+randomUUID(),spec:{version:1,kind:'pdf_form',template:source,values:{recipient:'Owned Cotonou delivery'},flatten}};
  const published=await f.client.call('documents.generate',request),file=path.join(output,published.files[0].name),read=await f.client.call('documents.read',{path:file}),stat=await fs.stat(file);
  const independent=JSON.parse(py("from pypdf import PdfReader;import json,sys;r=PdfReader(sys.argv[1]);print(json.dumps({'pages':len(r.pages),'text':r.pages[0].extract_text(),'fields':{n:str(v.get('/V','')) for n,v in (r.get_fields() or {}).items()}}))",file));
  assert.equal(independent.pages,1);assert.match(independent.text,/Owned delivery request/);
  if(flatten){assert.deepEqual(independent.fields,{});assert.match(independent.text,/Owned Cotonou delivery/);assert.equal(read.fields.length,0);}else assert.equal(independent.fields.recipient,'Owned Cotonou delivery');
  assert.equal((await f.client.call('documents.verify',{operationKey:request.operationKey})).state,'published');
  assert.equal((await f.client.call('documents.generate',request)).reconciled,true);assert.equal((await fs.stat(file)).mtimeMs,stat.mtimeMs);
  const raw=await fs.readFile(file);await fs.writeFile(file,'corrupt owned output');await assert.rejects(f.client.call('documents.verify',{operationKey:request.operationKey}),{code:'DOCUMENT_TARGET_CHANGED'});await fs.writeFile(file,raw);
  observed.push({request,published,read,independent});
 }
 assert.equal(hash(await fs.readFile(source)),sourceHash);await evidence('portable-pdf-outcomes',{platform:process.platform,sourceHash,observed});
});
test('portable document validation rejects wrong ranges and sheets without altering the source',enabled,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'source.xlsx');py("from openpyxl import Workbook;import sys;w=Workbook();w.save(sys.argv[1])",source);const before=hash(await fs.readFile(source));
 for(const [args,code]of [[{sheet:'missing'},'DOCUMENT_SHEET_NOT_FOUND'],[{range:'A1:XFE1'},'DOCUMENT_RANGE_INVALID'],[{range:'A1:ZZ1'},'DOCUMENT_RANGE_TOO_WIDE']])await assert.rejects(f.client.call('documents.read',{path:source,...args}),{code});
 assert.equal(hash(await fs.readFile(source)),before);assert.equal((await fs.readdir(f.config.stateDir+'/documents')).filter(n=>n.startsWith('read-')).length,0);
});

test('portable publication reconciles a crash after the actual output but before its manifest',enabled,async t=>{
 const f=await fixture(t),source=path.join(f.config.__root,'source.pdf'),output=path.join(f.config.__root,'output');await fs.mkdir(output);
 py("from reportlab.pdfgen import canvas;import sys;c=canvas.Canvas(sys.argv[1]);c.drawString(40,740,'Owned partial publication');c.acroForm.textfield(name='recipient',x=50,y=650,width=300,height=30);c.showPage();c.save()",source);
 const request={outputDirectory:output,operationKey:'partial-'+randomUUID(),spec:{version:1,kind:'pdf_form',template:source,values:{recipient:'One approved payload'},flatten:false}};
 f.runtime.registry.get('documents.generate').handler=createDocumentTools(f.config,f.runtime.processManager,{workerFault:'partial-publish'}).generate;
 await assert.rejects(f.client.call('documents.generate',request),{code:'DOCUMENT_BACKEND_FAILED'});
 const names=await fs.readdir(output);assert.equal(names.length,1);assert(names[0].endsWith('.pdf'));
 const target=path.join(output,names[0]),before={sha256:hash(await fs.readFile(target)),modifiedAt:(await fs.stat(target)).mtimeMs};
 assert.equal((await f.client.call('documents.verify',{operationKey:request.operationKey})).state,'absent','a file alone is not a complete outcome');
 // Exercise compatibility with the original longer stage name as well.
 const jobs=await fs.readdir(path.join(f.config.stateDir,'documents'));const job=jobs.find(x=>/^[a-f0-9]{64}$/.test(x));
 const command=path.join(f.config.stateDir,'documents',job,'command.json'),commandHash=hash(await fs.readFile(command)),stage=path.join(f.config.stateDir,'documents',job,'stage');
 await fs.rename(path.join(stage,'work'),path.join(stage,'office-'+commandHash));
 f.runtime.registry.get('documents.generate').handler=createDocumentTools(f.config,f.runtime.processManager).generate;
 const published=await f.client.call('documents.generate',request);assert.equal(published.reconciled,true);
 assert.equal(hash(await fs.readFile(target)),before.sha256);assert.equal((await fs.stat(target)).mtimeMs,before.modifiedAt);
 assert.equal((await f.client.call('documents.verify',{operationKey:request.operationKey})).state,'published');
 assert.equal((await fs.readdir(output)).some(n=>n.endsWith('.tmp')),false);assert.equal((await fs.readdir(output)).filter(n=>n.endsWith('.pdf')).length,1);
 await evidence('portable-partial-publication',{platform:process.platform,request,before,published});
});
