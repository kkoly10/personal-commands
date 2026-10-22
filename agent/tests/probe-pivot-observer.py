"""Adversarial retained-clone probes. Reads frozen input, never creator logic."""
import hashlib,importlib.util,json,shutil,sys,zipfile
from pathlib import Path
from lxml import etree as E
code=Path(__file__).parents[1]/'src/documents/codecs';sys.path.insert(0,str(code));loader=importlib.util.spec_from_file_location('observed_office',code/'office-codec.py');codec=importlib.util.module_from_spec(loader);loader.loader.exec_module(codec)
from xlsx_refresh import sheet_parts
from openpyxl import load_workbook
source,pdf,frozen,destination=map(Path,sys.argv[1:5]);destination.mkdir();c=json.loads(frozen.read_text());spec=c['spec']['pivots'][0];w=load_workbook(source,data_only=False);pivot=w[spec['target']['sheet']]._pivots[0];location=pivot.location;from openpyxl.utils.cell import range_boundaries,get_column_letter
a,b,x,y=range_boundaries(location.ref);has_aliases=range_boundaries(pivot.cache.cacheSource.worksheetSource.ref)[2]>range_boundaries(spec['source']['range'])[2];result_address=get_column_letter(a+location.firstDataCol)+str(b+location.firstDataRow);label_address=get_column_letter(a)+str(b+location.firstDataRow);header_address=get_column_letter(a+location.firstDataCol)+str(b+location.firstDataRow-1);w.close();N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
z=zipfile.ZipFile(source);original={n:z.read(n) for n in z.namelist()};parts=sheet_parts(z);table_part=next(n for n in original if n.startswith('xl/pivotTables/') and n.endswith('.xml'));cache_part=next(n for n in original if n.startswith('xl/pivotCache/pivotCacheDefinition') and n.endswith('.xml'))
def cell_patch(part,address,text,number=False):
 tree=E.fromstring(part);data=tree.find(N+'sheetData');row_number=range_boundaries(address+':'+address)[1];row=next((r for r in data if int(r.get('r'))==row_number),None)
 if row is None:row=E.SubElement(data,N+'row',r=str(row_number))
 cell=next((r for r in row if r.get('r')==address),None)
 if cell is None:cell=E.SubElement(row,N+'c',r=address)
 for n in list(cell):cell.remove(n)
 if number:cell.attrib.pop('t',None);E.SubElement(cell,N+'v').text=str(text)
 else:cell.set('t','inlineStr');E.SubElement(E.SubElement(cell,N+'is'),N+'t').text=text
 return E.tostring(tree)
def table_patch(fn):
 t=E.fromstring(original[table_part]);fn(t);return E.tostring(t)
cases=[]
cases.append(('incorrect_result',parts[spec['target']['sheet']],cell_patch(original[parts[spec['target']['sheet']]],result_address,99999,True)))
cases.append(('contradictory_row_label',parts[spec['target']['sheet']],cell_patch(original[parts[spec['target']['sheet']]],label_address,'WRONG OWNED LABEL')))
cases.append(('contradictory_measure_header',parts[spec['target']['sheet']],cell_patch(original[parts[spec['target']['sheet']]],header_address,'WRONG OWNED MEASURE')))
if spec.get('columns'):
 cases.append(('contradictory_column_label',parts[spec['target']['sheet']],cell_patch(original[parts[spec['target']['sheet']]],get_column_letter(a+location.firstDataCol)+str(b+location.firstHeaderRow),'WRONG COLUMN LABEL')))
 cases.append(('contradictory_header_offset',table_part,table_patch(lambda t:t.find(N+'location').set('firstHeaderRow',str(location.firstHeaderRow+1)))))
 cases.append(('negative_header_offset',table_part,table_patch(lambda t:t.find(N+'location').set('firstHeaderRow','-1'))))
cases.append(('wrong_function',table_part,table_patch(lambda t:t.find(N+'dataFields')[0].set('subtotal','min'))))
cases.append(('wrong_target',table_part,table_patch(lambda t:t.find(N+'location').set('ref','B3:C6'))))
cases.append(('missing_pivot',table_part,table_patch(lambda t:t.set('name','UnexpectedOwnedPivot'))))
if spec.get('filters'):cases.append(('changed_filter',table_part,table_patch(lambda t:[i.attrib.pop('h',None) for f in t.find(N+'pivotFields') for i in f.findall(N+'items/'+N+'item')])))
cache=E.fromstring(original[cache_part]);cache.find(N+'cacheSource/'+N+'worksheetSource').set('sheet','Summary');cases.append(('wrong_cache_source',cache_part,E.tostring(cache)))
cases.append(('changed_original_source',parts[spec['source']['sheet']],cell_patch(original[parts[spec['source']['sheet']]],'D2',777,True)))
if has_aliases:
 from openpyxl.utils.cell import range_boundaries
 source_right=range_boundaries(spec['source']['range'])[2]
 cases.append(('contradictory_alias_lineage',parts[spec['source']['sheet']],cell_patch(original[parts[spec['source']['sheet']]],get_column_letter(source_right+1)+'2',12345,True)))
records=[]
for name,part,changed in cases:
 folder=destination/name;folder.mkdir();shutil.copyfile(pdf,folder/'workbook.pdf')
 with zipfile.ZipFile(folder/'workbook.xlsx','w',zipfile.ZIP_DEFLATED) as out:
  for n,data in original.items():out.writestr(n,changed if n==part else data)
 try:codec.validate(c,folder);records.append({'name':name,'rejected':False})
 except Exception as e:records.append({'name':name,'rejected':True,'reason':str(e)})
positive=destination/'harmless-unrelated-cell';positive.mkdir();shutil.copyfile(pdf,positive/'workbook.pdf')
with zipfile.ZipFile(positive/'workbook.xlsx','w',zipfile.ZIP_DEFLATED) as out:
 for n in reversed(list(original)):out.writestr(n,cell_patch(original[n],'Z30','Unrelated owned note') if n==parts['Data'] else original[n])
codec.validate(c,positive)
missing=destination/'missing-pivot-pdf';missing.mkdir();shutil.copyfile(source,missing/'workbook.xlsx');from reportlab.pdfgen import canvas
page=canvas.Canvas(str(missing/'workbook.pdf'));page.drawString(50,700,'Unrelated owned counterfeit export');page.showPage();page.save()
try:codec.validate(c,missing);records.append({'name':'missing-pivot-pdf','rejected':False})
except Exception as e:records.append({'name':'missing-pivot-pdf','rejected':True,'reason':str(e)})
result={'ok':all(r['rejected'] for r in records),'cases':records,'harmlessUnrelatedCellAndZipOrderAccepted':True,'frozenInputSha256':hashlib.sha256(frozen.read_bytes()).hexdigest(),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest()};(destination/'result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result));sys.exit(0 if result['ok'] else 1)
