import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';
import {documentEnvironment,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';
const python=process.env.PC_DOCUMENT_TEST_PYTHON;
test('static pivot render copy drops orphan cache parts and relationships while preserving unrelated data',{skip:!python},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-static-pivot-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const code=`from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from openpyxl import Workbook,load_workbook
import sys,hashlib,io,json
sys.path.insert(0,sys.argv[1]);from xlsx_refresh import strip_static_pivots,write_parts
r=Path(sys.argv[2]);source=r/'source.xlsx';output=r/'static.xlsx';w=Workbook();w.active['A1']='Owned summary';w.active['B2']=21.5;w.save(source);w.close()
z=ZipFile(io.BytesIO(source.read_bytes()));parts={n:z.read(n) for n in z.namelist()};rel='http://schemas.openxmlformats.org/package/2006/relationships';office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
parts['xl/pivotTables/pivotTable1.xml']=b'<pivotTableDefinition xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="Owned" cacheId="12"/>'
parts['xl/pivotCache/pivotCacheDefinition1.xml']=b'<owned-cache/>'
parts['xl/pivotTables/_rels/pivotTable1.xml.rels']=E.tostring(E.Element('{'+rel+'}Relationships'))
relations=E.Element('{'+rel+'}Relationships');E.SubElement(relations,'{'+rel+'}Relationship',Id='rId1',Type=office+'/pivotTable',Target='../pivotTables/pivotTable1.xml');E.SubElement(relations,'{'+rel+'}Relationship',Id='rId2',Type=office+'/hyperlink',Target='https://example.invalid/owned',TargetMode='External');parts['xl/worksheets/_rels/sheet1.xml.rels']=E.tostring(relations)
sheet=E.fromstring(parts['xl/worksheets/sheet1.xml']);group=E.SubElement(sheet,'{'+ns+'}pivotTableParts',count='1');E.SubElement(group,'{'+ns+'}pivotTablePart',{'{'+office+'}id':'rId1'});parts['xl/worksheets/sheet1.xml']=E.tostring(sheet)
types=E.fromstring(parts['[Content_Types].xml']);ct='http://schemas.openxmlformats.org/package/2006/content-types'
for n in ['xl/pivotTables/pivotTable1.xml','xl/pivotCache/pivotCacheDefinition1.xml']:E.SubElement(types,'{'+ct+'}Override',PartName='/'+n,ContentType='owned pivot fixture')
parts['[Content_Types].xml']=E.tostring(types);parts['customXml/owned.xml']=b'<owned>preserve</owned>'
with ZipFile(source,'w') as out:
 for n,b in parts.items():out.writestr(n,b)
before=hashlib.sha256(source.read_bytes()).hexdigest();z=ZipFile(io.BytesIO(source.read_bytes()));changed={};removed=set();strip_static_pivots(z,changed,removed);write_parts(z,output,changed,removed)
after=ZipFile(output);assert not any(n.lower().startswith(('xl/pivottables/','xl/pivotcache/')) for n in after.namelist());assert after.read('customXml/owned.xml')==b'<owned>preserve</owned>'
assert not E.fromstring(after.read('xl/worksheets/sheet1.xml')).findall('{'+ns+'}pivotTableParts')
for n in after.namelist():
 if n.endswith('.rels'):assert not any(i.get('Type','').lower().endswith(('/pivottable','/pivotcachedefinition','/pivotcacherecords')) for i in E.fromstring(after.read(n)))
assert [i.get('Target') for i in E.fromstring(after.read('xl/worksheets/_rels/sheet1.xml.rels'))]==['https://example.invalid/owned']
assert not any(i.get('PartName','').lstrip('/') in removed for i in E.fromstring(after.read('[Content_Types].xml')))
w=load_workbook(output,data_only=True);assert w.active['A1'].value=='Owned summary' and w.active['B2'].value==21.5;w.close();assert hashlib.sha256(source.read_bytes()).hexdigest()==before
print(json.dumps({'orphanPartsRemoved':len(removed),'sourceUnchanged':True,'valuesPreserved':True,'unrelatedRelationshipPreserved':True}))
`;
 const result=spawnSync(python,isolatedPythonArguments(['-c',code,path.dirname(fileURLToPath(new URL('../src/documents/codecs/xlsx_refresh.py',import.meta.url))),root]),{env:documentEnvironment(),encoding:'utf8',timeout:15000});assert.equal(result.status,0,result.stderr);const actual=JSON.parse(result.stdout);assert.equal(actual.orphanPartsRemoved,3);assert.equal(actual.sourceUnchanged,true);assert.equal(actual.valuesPreserved,true);assert.equal(actual.unrelatedRelationshipPreserved,true);
});

for(const blankRows of [false,true])test('static footer has unique ordered rows with '+(blankRows?'native retained blank rows':'no pre-existing footer row'),{skip:!python},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pc-static-footer-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const code=`from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from openpyxl import Workbook,load_workbook
import sys,io,hashlib,json
sys.path.insert(0,sys.argv[1]);from xlsx_refresh import render_copy
r=Path(sys.argv[2]);source=r/'workbook.xlsx';w=Workbook();w.active.title='Résumé';w.active['A1']='Owned report';w.active['B8']=29.5;w.create_sheet('Unselected');w.save(source);w.close()
if sys.argv[3]=='true':
 z=ZipFile(io.BytesIO(source.read_bytes()));parts={n:z.read(n) for n in z.namelist()};n='http://schemas.openxmlformats.org/spreadsheetml/2006/main';tree=E.fromstring(parts['xl/worksheets/sheet1.xml']);data=tree.find('{'+n+'}sheetData')
 for i in range(9,25):E.SubElement(data,'{'+n+'}row',r=str(i))
 parts['xl/worksheets/sheet1.xml']=E.tostring(tree)
 with ZipFile(source,'w') as out:
  for name,b in parts.items():out.writestr(name,b)
before=hashlib.sha256(source.read_bytes()).hexdigest();render_copy({'spec':{'pdfSheets':['Résumé'],'pdfDecimals':2}},r)
output=r/'pdf-input'/'workbook.xlsx';z=ZipFile(output);ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';tree=E.fromstring(z.read('xl/worksheets/sheet1.xml'));rows=[int(row.get('r')) for row in tree.find('{'+ns+'}sheetData')]
assert rows==sorted(set(rows)),rows
w=load_workbook(output,data_only=True);assert w.sheetnames==['Résumé'];assert w.active['B8'].value==29.5;assert '2 decimal places' in w.active['A10'].value;assert 'A10:B10' in str(w.active.merged_cells);w.close();assert hashlib.sha256(source.read_bytes()).hexdigest()==before
print(json.dumps({'rowsUniqueAndOrdered':True,'sourceUnchanged':True,'noteReadback':True}))
`;
 const result=spawnSync(python,isolatedPythonArguments(['-c',code,path.dirname(fileURLToPath(new URL('../src/documents/codecs/xlsx_refresh.py',import.meta.url))),root,String(blankRows)]),{env:documentEnvironment(),encoding:'utf8',timeout:15000});assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).rowsUniqueAndOrdered,true);
});

test('static row insertion rejects contradictory input and preserves ordered gaps',{skip:!python},()=>{
 const code=`import sys
from lxml import etree as E
sys.path.insert(0,sys.argv[1]);from xlsx_refresh import static_row,N
data=E.Element('{'+N+'}sheetData')
for i in [1,8,24]:E.SubElement(data,'{'+N+'}row',r=str(i))
row=static_row(data,10);assert [int(r.get('r')) for r in data]==[1,8,10,24];assert static_row(data,10) is row
E.SubElement(data,'{'+N+'}row',r='10')
try:static_row(data,12)
except Exception as e:assert 'XLSX_RENDER_ROW_ORDER' in str(e)
else:raise AssertionError('duplicate row accepted')
print('verified')
`;
 const result=spawnSync(python,isolatedPythonArguments(['-c',code,path.dirname(fileURLToPath(new URL('../src/documents/codecs/xlsx_refresh.py',import.meta.url)))]),{env:documentEnvironment(),encoding:'utf8',timeout:15000});assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/verified/);
});
