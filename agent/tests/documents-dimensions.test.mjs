import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {tempConfig} from './helpers.mjs';
import {AgentRuntime} from '../src/runtime.mjs';
import {ClientRegistry} from '../src/client-registry.mjs';
import {documentEnvironment,isolatedPythonArguments} from '../src/documents/isolated-runtime.mjs';
const python=process.env.PC_DOCUMENT_TEST_PYTHON;
const enabled={skip:python?false:'Requires the configured independent document Python.'};
const hash=x=>createHash('sha256').update(x).digest('hex');
const py=(code,...args)=>execFileSync(python,isolatedPythonArguments(['-c',code,...args]),{env:documentEnvironment(),encoding:'utf8',timeout:30000});
async function fixture(t){
 const c=await tempConfig({mode:'full',localMcpToken:'dimensions-'+randomUUID(),allowedExecutables:new Set(['node','python','python3']),documentBackends:{python,node:process.execPath,soffice:'unavailable-renderer'}});
 const clients=new ClientRegistry(c).init(),runtime=await new AgentRuntime(c,{authenticateClient:x=>clients.authenticate(x)}).init();
 t.after(async()=>{await runtime.close();await fs.rm(c.__root,{recursive:true,force:true});});
 return {root:c.__root,client:await runtime.connectClient(c.localMcpToken)};
}
const make=`from openpyxl import Workbook
from lxml import etree as E
import sys,zipfile
p,mode=sys.argv[1:];w=Workbook();s=w.active
if mode!='empty':s['A1']='Owned';s['D3']='Québec'
if mode=='wide':s['ZZ1']='Last column'
w.save(p);w.close();z=zipfile.ZipFile(p);items=[(i,z.read(i.filename)) for i in z.infolist()];z.close();n='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
with zipfile.ZipFile(p,'w') as out:
 for info,raw in items:
  if info.filename=='xl/worksheets/sheet1.xml':
   tree=E.fromstring(raw);dimension=tree.find('{'+n+'}dimension')
   if mode=='undersized':dimension.set('ref','A1:A1')
   elif mode=='oversized':dimension.set('ref','A1:XFD1048576')
   else:tree.remove(dimension)
   raw=E.tostring(tree)
  out.writestr(info,raw)
`;
test('worksheet reads derive real bounds when dimensions are missing, undersized or oversized, including an empty sheet',enabled,async t=>{
 const f=await fixture(t);
 for(const mode of ['missing','undersized','oversized','empty']){
  const file=path.join(f.root,mode+'.xlsx');py(make,file,mode);const before=hash(await fs.readFile(file));
  const actual=await f.client.call('documents.read',{path:file});assert.equal(actual.totalColumns,mode==='empty'?1:4,mode);assert.equal(actual.totalRows,mode==='empty'?1:3,mode);assert.equal(actual.truncated,false,mode);
  if(mode!=='empty')assert.equal(actual.rows[2][3].value,'Québec',mode);
  assert.equal(hash(await fs.readFile(file)),before);
 }
});
test('real wide worksheet bounds preserve default truncation and explicit range continuation without trusting dimension hints',enabled,async t=>{
 const f=await fixture(t),file=path.join(f.root,'wide.xlsx');py(make,file,'wide');
 const actual=await f.client.call('documents.read',{path:file});assert.equal(actual.totalColumns,702);assert.equal(actual.endColumn,64);assert.equal(actual.truncatedColumns,true);assert.equal(actual.truncated,true);
 const tail=await f.client.call('documents.read',{path:file,range:'ZZ1:ZZ1'});assert.equal(tail.rows[0][0].value,'Last column');assert.equal(tail.truncated,false);assert.equal(tail.totalColumns,702);
});
test('worksheet bounds handle implicit coordinates and sparse rows, while invalid physical addresses fail without modifying the source',enabled,async t=>{
 const f=await fixture(t),file=path.join(f.root,'physical.xlsx');
 py(make,file,'missing');
 const rewrite=`import sys,zipfile
from lxml import etree as E
p,mode=sys.argv[1:];z=zipfile.ZipFile(p);items=[(i,z.read(i.filename)) for i in z.infolist()];z.close();n='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
with zipfile.ZipFile(p,'w') as out:
 for info,raw in items:
  if info.filename=='xl/worksheets/sheet1.xml':
   t=E.fromstring(raw);rows=t.findall('.//{'+n+'}sheetData/{'+n+'}row');cells=t.findall('.//{'+n+'}sheetData/{'+n+'}row/{'+n+'}c')
   if mode=='implicit':
    for node in rows+cells:node.attrib.pop('r',None)
   else:rows[-1].set('r','1000');cells[-1].set('r','XFE1000' if mode=='invalid' else 'Y1000')
   raw=E.tostring(t)
  out.writestr(info,raw)
`;
 py(rewrite,file,'implicit');let r=await f.client.call('documents.read',{path:file});assert.equal(r.totalColumns,1);assert.equal(r.totalRows,2);assert.equal(r.rows[1][0].value,'Québec');
 py(make,file,'missing');py(rewrite,file,'sparse');r=await f.client.call('documents.read',{path:file,offset:999,length:1});assert.equal(r.totalColumns,25);assert.equal(r.totalRows,1000);assert.equal(r.rows[0][24].value,'Québec');assert.equal(r.truncated,false);
 py(rewrite,file,'invalid');const before=hash(await fs.readFile(file));await assert.rejects(f.client.call('documents.read',{path:file}),{code:'DOCUMENT_WORKSHEET_CELL_ADDRESS_INVALID'});assert.equal(hash(await fs.readFile(file)),before);
});
