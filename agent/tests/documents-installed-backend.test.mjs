import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {AgentRuntime} from '../src/runtime.mjs';
import {tempConfig} from './helpers.mjs';
const python=process.env.PC_DOCUMENT_TEST_PYTHON,renderer=process.env.PC_DOCUMENT_TEST_RENDERER;
const enabled={skip:python&&renderer?false:'Requires explicit real installed document backend paths.'};
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const c=await tempConfig({mode:'full',allowedExecutables:new Set(['node','python3','python']),documentBackends:{python,soffice:renderer,rendererKind:process.env.PC_DOCUMENT_TEST_RENDERER_KIND??'libreoffice',node:process.execPath}});
 const r=await new AgentRuntime(c).init();const out=path.join(c.__root,'outputs');await fs.mkdir(out);
 t.after(async()=>{if(process.env.PC_PARITY_EVIDENCE){const retained=path.join(process.env.PC_PARITY_EVIDENCE,'installed-codec-'+randomUUID());await fs.cp(c.__root,retained,{recursive:true});await fs.writeFile(path.join(retained,'processes.json'),JSON.stringify(r.processManager.list().map(s=>r.processManager.read(s.sessionId,{offset:0,limit:200})),null,2));}await r.close();await fs.rm(c.__root,{recursive:true,force:true});});
 return {r,out,c};
}
function py(code,...args){return JSON.parse(execFileSync(python,['-c',code,...args],{encoding:'utf8',timeout:15000}));}
test('installed distributable Word backend exports, reopens and reconciles actual Unicode document/PDF',enabled,async t=>{
 const {r,out}=await fixture(t),title='Owned Québec and Cotonou à '+randomUUID().slice(0,8);
 const spec={version:1,kind:'word',title,sections:[{heading:'Delivery',paragraphs:['Collect the item and deliver to the customer.']}],table:[['Service','Slots'],['Collection','7'],['Delivery','9']]};
 const args={operationKey:'installed-word-'+randomUUID(),outputDirectory:out,spec},result=await r.call('documents.generate',args);
 const paths=result.files.map(f=>path.join(out,f.name)),doc=paths.find(p=>p.endsWith('.docx')),pdf=paths.find(p=>p.endsWith('.pdf'));
 const observed=py("from docx import Document;from pypdf import PdfReader;import sys,json;d=Document(sys.argv[1]);r=PdfReader(sys.argv[2]);print(json.dumps({'paragraphs':[p.text for p in d.paragraphs],'tables':[[[c.text for c in row.cells]for row in t.rows]for t in d.tables],'pages':len(r.pages),'text':' '.join(p.extract_text() or ''for p in r.pages)}))",doc,pdf);
 assert.equal(observed.paragraphs[0],title);assert.deepEqual(observed.tables,[spec.table]);assert.ok(observed.text.includes(title));assert.equal(observed.pages,1);
 const before=await fs.stat(pdf);assert.equal((await r.call('documents.generate',args)).sha256,result.sha256);assert.equal((await fs.stat(pdf)).mtimeMs,before.mtimeMs);
 assert.equal((await r.call('documents.verify',{operationKey:args.operationKey})).state,'published');
 await fs.writeFile(path.join(out,'independent.json'),JSON.stringify({args,result,observed}));
 // A self-consistent replacement still is not the immutable confirmed output.
 const manifest=JSON.parse(await fs.readFile(result.path,'utf8')),wordEntry=manifest.files.find(f=>f.name.endsWith('.docx'));
 execFileSync(python,['-c',"from zipfile import ZipFile;import io,sys;from pathlib import Path;p=Path(sys.argv[1]);z=ZipFile(io.BytesIO(p.read_bytes()));b=io.BytesIO()\nwith ZipFile(b,'w') as w:\n for i in z.infolist():w.writestr(i,z.read(i.filename))\n w.writestr('owned-extra.txt','consistent but changed')\np.write_bytes(b.getvalue())",doc]);
 const changed=await fs.readFile(doc);wordEntry.size=changed.length;wordEntry.sha256=sha(changed);await fs.writeFile(result.path,JSON.stringify(manifest));
 await assert.rejects(r.call('documents.verify',{operationKey:args.operationKey}),{code:'DOCUMENT_TARGET_CHANGED'});
 await assert.rejects(r.call('documents.generate',args),{code:'DOCUMENT_TARGET_CHANGED'});
});
test('installed distributable workbook backend calculates varied formulas and preserves editable charts/literals',enabled,async t=>{
 const {r,out}=await fixture(t),spec={version:1,kind:'workbook',sheets:[{name:'Données',preview:'A1:H20',widths:[24,12,18,18],cells:[{address:'A1',value:'Region'},{address:'B1',value:'Revenue'},{address:'C1',value:'Computed'},{address:'A2',value:'Cotonou'},{address:'A3',value:'Québec'},{address:'B2',value:12.5},{address:'B3',value:-2.25},{address:'C2',formula:'=SUM(B2:B3)'},{address:'C3',formula:'=IF(B3<0,ABS(B3),0)'},{address:'D2',value:'=literal text'},{address:'D3',value:false}],chart:{range:'A1:B3',position:['E2','H12'],title:'Owned revenue'}}]};
 const args={operationKey:'installed-xlsx-'+randomUUID(),outputDirectory:out,spec},result=await r.call('documents.generate',args),file=path.join(out,result.files.find(f=>f.name.endsWith('.xlsx')).name);
 const observed=py("from openpyxl import load_workbook;from pypdf import PdfReader;import sys,json;w=load_workbook(sys.argv[1],data_only=False);v=load_workbook(sys.argv[1],data_only=True);s=w['Données'];print(json.dumps({'formulas':[s['C2'].value,s['C3'].value],'values':[v['Données']['C2'].value,v['Données']['C3'].value],'literal':s['D2'].value,'literalType':s['D2'].data_type,'false':s['D3'].value,'charts':len(s._charts)}));w.close();v.close()",file);
 assert.deepEqual(observed.formulas,['=SUM(B2:B3)','=IF(B3<0,ABS(B3),0)']);assert.deepEqual(observed.values,[10.25,2.25]);assert.equal(observed.literal,'=literal text');assert.equal(observed.literalType,'s');assert.equal(observed.false,false);assert.equal(observed.charts,1);
 assert.equal((await r.call('documents.verify',{operationKey:args.operationKey})).state,'published');
 await fs.writeFile(path.join(out,'independent.json'),JSON.stringify({args,result,observed}));
 const pdf=path.join(out,result.files.find(f=>f.name.endsWith('.pdf')).name),raw=await fs.readFile(pdf),before=sha(raw);await fs.writeFile(pdf,raw.subarray(0,100));
 await assert.rejects(r.call('documents.verify',{operationKey:args.operationKey}),{code:'DOCUMENT_TARGET_CHANGED'});assert.notEqual(sha(await fs.readFile(pdf)),before);
});
test('actual native-origin pivot workbook refresh preserves source and independently calculated totals through the selected application',enabled,async t=>{
 const {r,out,c}=await fixture(t),source=path.join(c.__root,'native-pivot.xlsx');
 await fs.copyFile(fileURLToPath(new URL('./fixtures/native-excel-mc-pivot-owned.xlsx',import.meta.url)),source);
 const before=sha(await fs.readFile(source));
 const oracle=py("from openpyxl import load_workbook;from openpyxl.utils.cell import range_boundaries,get_column_letter;import json,sys;w=load_workbook(sys.argv[1],data_only=True);s=w['Data'];p=w['Summary']._pivots[0];a,b,x,y=range_boundaries(p.location.ref);assert p.colGrandTotals;print(json.dumps({'quantity':s['B2'].value,'range':p.location.ref,'totalCell':get_column_letter(x)+str(y),'expected':sum((8 if i==2 else s.cell(i,2).value)*s.cell(i,3).value for i in range(2,8))}));w.close()",source);
 const args={operationKey:'native-origin-pivot-'+randomUUID(),outputDirectory:out,spec:{version:1,kind:'workbook_refresh',template:source,edits:[{sheet:'Data',address:'B2',value:8}],pdfSheets:['Summary'],pdfDecimals:2}};
 const result=await r.call('documents.generate',args),file=path.join(out,result.files.find(f=>f.name.endsWith('.xlsx')).name);
 const observed=py("from openpyxl import load_workbook;import json,sys;w=load_workbook(sys.argv[1],data_only=True);s=w['Summary'];print(json.dumps({'quantity':w['Data']['B2'].value,'total':s[sys.argv[2]].value,'range':s._pivots[0].location.ref,'pivotCount':len(s._pivots),'amount':w['Data']['D2'].value}));w.close()",file,oracle.totalCell);
 assert.equal(observed.quantity,8);assert.equal(observed.total,oracle.expected);assert.equal(observed.range,oracle.range);assert.equal(observed.pivotCount,1);assert.equal(observed.amount,20);assert.equal(sha(await fs.readFile(source)),before);
 const pdf=path.join(out,result.files.find(f=>f.name.endsWith('.pdf')).name),pdfRead=py("from pypdf import PdfReader;import json,sys;r=PdfReader(sys.argv[1]);print(json.dumps({'pages':len(r.pages),'text':' '.join(p.extract_text() or '' for p in r.pages)}))",pdf);
 assert.equal(pdfRead.pages,1);assert.ok(pdfRead.text.includes('67.50'));assert.ok(pdfRead.text.replace(/\s/g,'').includes('Fullprecisionisretainedintheeditableworkbook.'));
 assert.equal((await r.call('documents.verify',{operationKey:args.operationKey})).state,'published');
 await fs.writeFile(path.join(out,'independent-pivot.json'),JSON.stringify({args,result,before,oracle,observed}));
});
