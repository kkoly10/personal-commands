import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {AgentRuntime} from '../src/runtime.mjs';
import {createDocumentTools} from '../src/documents/tools.mjs';
import {tempConfig} from './helpers.mjs';
import {documentEnvironment,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';

const python=process.env.PC_DOCUMENT_TEST_PYTHON,renderer=process.env.PC_DOCUMENT_TEST_RENDERER;
const enabled={skip:python&&renderer?false:'Requires explicit independent Python and actual spreadsheet application.',timeout:180000};
const codec=path.dirname(fileURLToPath(new URL('../src/documents/codecs/xlsx_refresh.py',import.meta.url)));
const hash=b=>createHash('sha256').update(b).digest('hex');
function py(code,...args){return spawnSync(python,isolatedPythonArguments(['-c',code,...args]),{encoding:'utf8',timeout:20000,env:documentEnvironment()});}
const rows=[['Region','Channel','Status','Revenue','Units'],['Cotonou','Retail','Paid',10,2],['Cotonou','Retail','Paid',-4,0],['Québec','Online','Pending',50,3],['Québec','Online','Paid',8,4],['Cotonou','Online','Paid',0,null]];
function spec(){return {version:1,kind:'workbook',sheets:[{name:'Summary',preview:'A1:Q24',cells:[],widths:Array(17).fill(18)},{name:'Data',preview:'A1:E8',widths:[20,20,20,20,20],cells:rows.flatMap((r,i)=>r.map((value,j)=>({address:String.fromCharCode(65+j)+(i+1),value})))}],pivots:[{name:'Sales',source:{sheet:'Data',range:'A1:E6'},target:{sheet:'Summary',cell:'A3'},rows:['Region'],columns:['Channel'],values:[{field:'Revenue',function:'sum',caption:'Revenue total'},{field:'Units',function:'count',caption:'Units count'},{field:'Revenue',function:'average',caption:'Revenue average'}],filters:[{field:'Status',include:['Paid']}]}]};}

test('source-bound filtered multi-measure pivot refresh rejects self-consistent stale results and labels',enabled,async t=>{
 const c=await tempConfig({mode:'full',allowedExecutables:new Set(['node','python','python3']),documentBackends:{python,soffice:renderer,rendererKind:process.env.PC_DOCUMENT_TEST_RENDERER_KIND??'libreoffice',node:process.execPath}}),r=await new AgentRuntime(c).init();
 const out=path.join(c.__root,'outputs');await fs.mkdir(out);
 t.after(async()=>{await r.close();if(process.env.PC_PARITY_EVIDENCE)await fs.cp(c.__root,path.join(process.env.PC_PARITY_EVIDENCE,'broad-refresh-'+randomUUID()),{recursive:true});await fs.rm(c.__root,{recursive:true,force:true});});
 const created=await r.call('documents.generate',{operationKey:'source-pivot-'+randomUUID(),outputDirectory:out,spec:spec()});
 const source=path.join(out,created.files.find(f=>f.name.endsWith('.xlsx')).name),raw=await fs.readFile(source),originalHash=hash(raw);
 const command={spec:{version:1,kind:'workbook_refresh',template:'original.xlsx',edits:[],pdfSheets:['Summary']},sources:[{fileId:'original.xlsx',bytes:raw.toString('base64'),sha256:originalHash,size:raw.length}]};
 const frozen=path.join(c.__root,'frozen-command.json');await fs.writeFile(frozen,JSON.stringify(command),{flag:'wx'});
 const observe=(dir)=>py("import sys,json;from pathlib import Path;sys.path.insert(0,sys.argv[1]);import xlsx_refresh;xlsx_refresh.validate(json.loads(Path(sys.argv[2]).read_text()),Path(sys.argv[3]));print('verified')",codec,frozen,dir);
 const intact=path.join(c.__root,'intact');await fs.mkdir(intact);await fs.writeFile(path.join(intact,'workbook.xlsx'),raw);
 let positive=observe(intact);assert.equal(positive.status,0,positive.stderr);
 for(const mutation of ['numeric-result','row-label','filter-selection','hidden-row-member','measure-caption'])await t.test('reject '+mutation,async()=>{
  const dir=path.join(c.__root,mutation);await fs.mkdir(dir);const file=path.join(dir,'workbook.xlsx');await fs.writeFile(file,raw);
  const changed=py("from pathlib import Path;from zipfile import ZipFile;from lxml import etree as E;from openpyxl import load_workbook;import io,sys;f=Path(sys.argv[1]);z=ZipFile(io.BytesIO(f.read_bytes()));n='http://schemas.openxmlformats.org/spreadsheetml/2006/main';w=load_workbook(f);p=w['Summary']._pivots[0];from openpyxl.utils.cell import range_boundaries,get_column_letter;a,b,x,y=range_boundaries(p.location.ref);mode=sys.argv[2];changed={}\nif mode in ['filter-selection','hidden-row-member','measure-caption']:\n name=next(n for n in z.namelist() if n.startswith('xl/pivotTables/') and n.endswith('.xml'));tree=E.fromstring(z.read(name))\n if mode=='filter-selection':\n  node=tree.find('{'+n+'}pageFields/{'+n+'}pageField');node.set('item','1' if node.get('item')!='1' else '0')\n elif mode=='measure-caption':tree.find('{'+n+'}dataFields/{'+n+'}dataField').set('name','INCORRECT CAPTION')\n else:tree.find('{'+n+'}pivotFields')[p.rowFields[0].x].find('{'+n+'}items/{'+n+'}item').set('h','1')\n changed[name]=E.tostring(tree)\nelse:\n name='xl/worksheets/sheet1.xml';tree=E.fromstring(z.read(name));address=get_column_letter(a+p.location.firstDataCol)+str(b+p.location.firstDataRow) if mode=='numeric-result' else get_column_letter(a)+str(b+p.location.firstDataRow);node=next(c for c in tree.findall('.//{'+n+'}c') if c.get('r')==address)\n for child in list(node):node.remove(child)\n node.set('t','n' if mode=='numeric-result' else 'inlineStr');value=E.SubElement(node,'{'+n+'}v') if mode=='numeric-result' else E.SubElement(E.SubElement(node,'{'+n+'}is'),'{'+n+'}t');value.text='917' if mode=='numeric-result' else 'WRONG OWNED REGION';changed[name]=E.tostring(tree)\nw.close()\nwith ZipFile(f,'w') as out:\n for name in z.namelist():out.writestr(name,changed.get(name,z.read(name)))",file,mutation);
  assert.equal(changed.status,0,changed.stderr);const result=observe(dir);
  await fs.writeFile(path.join(dir,'observation.json'),JSON.stringify(result));
  assert.notEqual(result.status,0,'corrupted native pivot was accepted: '+mutation);
  assert.match(result.stderr,/OFFICE_PIVOT_(RESULT|ROW_LABEL|FILTER|MEMBER_FILTER|MEASURES)_CHANGED/);
 });
 await t.test('harmless ZIP ordering remains valid',async()=>{
  const dir=path.join(c.__root,'reordered');await fs.mkdir(dir);const file=path.join(dir,'workbook.xlsx');await fs.writeFile(file,raw);
  const rewritten=py("from zipfile import ZipFile;from pathlib import Path;import io,sys;p=Path(sys.argv[1]);z=ZipFile(io.BytesIO(p.read_bytes()))\nwith ZipFile(p,'w') as out:\n for n in reversed(z.namelist()):out.writestr(n,z.read(n))",file);assert.equal(rewritten.status,0,rewritten.stderr);positive=observe(dir);assert.equal(positive.status,0,positive.stderr);
 });
 assert.equal(hash(await fs.readFile(source)),originalHash);
});

for(const profile of ['filtered-column-measures','two-row-dimensions'])test('actual existing pivot refresh, independent totals, replay and partial publication: '+profile,enabled,async t=>{
 const c=await tempConfig({mode:'full',allowedExecutables:new Set(['node','python','python3']),documentBackends:{python,soffice:renderer,rendererKind:process.env.PC_DOCUMENT_TEST_RENDERER_KIND??'libreoffice',node:process.execPath}}),r=await new AgentRuntime(c).init(),out=path.join(c.__root,'outputs');await fs.mkdir(out);
 t.after(async()=>{await r.close();if(process.env.PC_PARITY_EVIDENCE)await fs.cp(c.__root,path.join(process.env.PC_PARITY_EVIDENCE,'refresh-outcome-'+randomUUID()),{recursive:true});await fs.rm(c.__root,{recursive:true,force:true});});
 const input=spec();if(profile==='two-row-dimensions'){input.pivots[0].rows=['Region','Channel'];input.pivots[0].columns=[];input.pivots[0].values=[{field:'Revenue',function:'sum',caption:'Revenue total'}];}
 const first=await r.call('documents.generate',{operationKey:'original-pivot-'+randomUUID(),outputDirectory:out,spec:input});const source=path.join(out,first.files.find(f=>f.name.endsWith('.xlsx')).name),before=hash(await fs.readFile(source));
 const args={operationKey:'refresh-pivot-'+randomUUID(),outputDirectory:out,spec:{version:1,kind:'workbook_refresh',template:source,edits:[{sheet:'Data',address:'D2',value:25.5}],pdfSheets:['Summary'],pdfDecimals:2}};
 r.registry.get('documents.generate').handler=createDocumentTools(c,r.processManager,{workerFault:'partial-publish'}).generate;
 await assert.rejects(r.call('documents.generate',args));const partial={};for(const name of await fs.readdir(out)){const file=path.join(out,name);partial[name]={sha256:hash(await fs.readFile(file)),mtimeMs:(await fs.stat(file)).mtimeMs};}
 r.registry.get('documents.generate').handler=createDocumentTools(c,r.processManager).generate;
 const result=await r.call('documents.generate',args),verified=await r.call('documents.verify',{operationKey:args.operationKey});assert.equal(verified.state,'published');assert.equal(verified.verificationCoverage.expectationSource,'immutable_original_workbook');assert.equal(verified.verificationCoverage.allPivotResultsVerified,true);assert.equal(verified.verificationCoverage.unqualified.length,0);assert(verified.verificationCoverage.checked[0].actualResultCellsVerified>0);
 for(const [name,receipt]of Object.entries(partial)){assert.equal(hash(await fs.readFile(path.join(out,name))),receipt.sha256);assert.equal((await fs.stat(path.join(out,name))).mtimeMs,receipt.mtimeMs);}
 const file=path.join(out,result.files.find(f=>f.name.endsWith('.xlsx')).name),pdf=path.join(out,result.files.find(f=>f.name.endsWith('.pdf')).name);
 const observed=py("from openpyxl import load_workbook;from pypdf import PdfReader;import sys,json;w=load_workbook(sys.argv[1],data_only=True);s=w['Summary'];p=s._pivots[0];print(json.dumps({'rows':list(s.values),'nativePivots':len(s._pivots),'dataInput':w['Data']['D2'].value,'measures':[(d.name,d.subtotal) for d in p.dataFields],'source':p.cache.cacheSource.worksheetSource.ref,'pdfPages':len(PdfReader(sys.argv[2]).pages),'pdfText':' '.join(page.extract_text() or '' for page in PdfReader(sys.argv[2]).pages)}));w.close()",file,pdf);
 assert.equal(observed.status,0,observed.stderr);const actual=JSON.parse(observed.stdout);assert.equal(actual.dataInput,25.5);assert.equal(actual.nativePivots,1);assert.equal(actual.pdfPages,1);assert(actual.pdfText.includes('Cotonou'));assert(actual.pdfText.includes('Québec'));assert(actual.pdfText.includes('21.50'));assert(actual.rows.flat().includes(29.5));
 if(profile==='filtered-column-measures'){assert(actual.rows.flat().includes(10.75));assert(actual.rows.flat().includes(2));}
 // Expected totals above are calculated from the frozen owned source rows:
 // Paid Cotonou 25.5 - 4 + 0 = 21.5; Paid Québec = 8; total = 29.5.
 assert.equal(hash(await fs.readFile(source)),before);const replay=await r.call('documents.generate',args);assert.equal(replay.sha256,result.sha256);
 await fs.writeFile(path.join(c.__root,'independent-outcome.json'),JSON.stringify({profile,args,result,sourceSha256:before,actual,partial}));
});
