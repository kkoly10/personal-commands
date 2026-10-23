"""Construct ordinary worksheet-backed OOXML pivots; a native engine must refresh.
No calculated summary cells or completion claims are written here.
"""
import io,json,posixpath,zipfile
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries,get_column_letter
from office_preservation import require
from xlsx_refresh import sheet_parts,write_parts,N,R,insert_before
REL='http://schemas.openxmlformats.org/package/2006/relationships';CT='http://schemas.openxmlformats.org/package/2006/content-types'
def node(tag,attrs=None):return E.Element('{'+N+'}'+tag,{k:str(v) for k,v in (attrs or {}).items()},nsmap={None:N})
def child(parent,tag,attrs=None):return E.SubElement(parent,'{'+N+'}'+tag,{k:str(v) for k,v in (attrs or {}).items()})
def key(v):return (type(v).__name__,v)
def create(c,root,*,commit=True,direct_fields=False):
 p=root/'workbook.xlsx';raw=p.read_bytes();z=zipfile.ZipFile(io.BytesIO(raw));parts=sheet_parts(z);w=load_workbook(io.BytesIO(raw),data_only=True);changed={};added={};views={};book=E.fromstring(z.read('xl/workbook.xml'));br=E.fromstring(z.read('xl/_rels/workbook.xml.rels'));types=E.fromstring(z.read('[Content_Types].xml'));caches=node('pivotCaches');names=set();targets=set()
 require(not book.findall('{'+N+'}pivotCaches'),'OFFICE_PIVOT_ALREADY_PRESENT')
 def relation(tree,kind,target):
  ids={r.get('Id') for r in tree};i=1
  while 'rId'+str(i) in ids:i+=1
  rid='rId'+str(i);E.SubElement(tree,'{'+REL+'}Relationship',{'Id':rid,'Type':R+'/'+kind,'Target':target});return rid
 def override(part,kind):E.SubElement(types,'{'+CT+'}Override',{'PartName':'/'+part,'ContentType':'application/vnd.openxmlformats-officedocument.spreadsheetml.'+kind+'+xml'})
 for number,s in enumerate(c['spec'].get('pivots',[]),1):
  require(s['name'].casefold() not in names,'OFFICE_PIVOT_NAME_AMBIGUOUS');names.add(s['name'].casefold());src=s['source'];dst=s['target'];require(src['sheet'] in w.sheetnames and dst['sheet'] in w.sheetnames,'OFFICE_PIVOT_SHEET');require(src['sheet']!=dst['sheet'],'OFFICE_PIVOT_SOURCE_TARGET_OVERLAP')
  bounds=range_boundaries(src['range']);a,b,x,y=bounds;require(all(type(n)is int for n in bounds) and 1<=a<=x<=16384 and 1<=b<y<=1048576 and (x-a+1)*(y-b+1)<=100000,'OFFICE_PIVOT_SOURCE_RANGE')
  rows=[list(row) for row in w[src['sheet']].iter_rows(min_row=b,max_row=y,min_col=a,max_col=x,values_only=True)];headers=list(rows[0]);records=rows[1:]
  require(all(isinstance(h,str) and h and len(h)<=100 for h in headers) and len(set(h.casefold() for h in headers))==len(headers),'OFFICE_PIVOT_HEADERS')
  dimensions=s['rows']+s['columns']+[f['field'] for f in s['filters']];require(len(set(dimensions))==len(dimensions),'OFFICE_PIVOT_DIMENSION_AMBIGUOUS');require(all(f in headers for f in dimensions+[v['field'] for v in s['values']]),'OFFICE_PIVOT_FIELD')
  require(len({v['caption'].casefold() for v in s['values']})==len(s['values']),'OFFICE_PIVOT_CAPTION_AMBIGUOUS');require(all(v['field'] not in dimensions for v in s['values']),'OFFICE_PIVOT_VALUE_DIMENSION_AMBIGUOUS')
  # Calc's XLSX import collapses repeated data fields. Use linked helper columns
  # for later measures of that same field. Original inputs remain untouched;
  # native recalculation keeps these aliases current before cache refresh.
  view=views.setdefault((src['sheet'],src['range']),{'headers':headers,'records':records});headers=view['headers'];records=view['records'];measure_fields=[]
  # Native COUNTA includes a formula returning "". Bind COUNT to the original
  # field so an originally blank cell stays absent; numeric aggregates safely
  # ignore the linked alias' empty string. Preserve requested measure order.
  canonical={}
  for index,v in enumerate(s['values']):
   if v['field'] not in canonical or v['function']=='count':canonical[v['field']]=index
  for index,v in enumerate(s['values']):
   if direct_fields or index==canonical[v['field']]:measure_fields.append(headers.index(v['field']));continue
   col=a+len(headers);require(col<=16384 and not any(w[src['sheet']].cell(row,col).value is not None for row in range(b,y+1)),'OFFICE_PIVOT_HELPER_SPACE_OCCUPIED');alias='PC '+str(number)+' '+str(len(headers))+' '+v['caption'];require(alias.casefold() not in [h.casefold() for h in headers],'OFFICE_PIVOT_HEADERS');original=headers.index(v['field']);headers.append(alias);measure_fields.append(len(headers)-1)
   sp=parts[src['sheet']];tree=E.fromstring(changed.get(sp,z.read(sp)));data=tree.find('{'+N+'}sheetData')
   for row_index in range(b,y+1):
    row=next((r for r in data if int(r.get('r'))==row_index),None)
    if row is None:row=child(data,'row',{'r':row_index})
    cell=child(row,'c',{'r':get_column_letter(col)+str(row_index)})
    if row_index==b:
     cell.set('t','inlineStr');child(child(cell,'is'),'t').text=alias;w[src['sheet']].cell(row_index,col,alias)
    else:
     ref=get_column_letter(a+original)+str(row_index);child(cell,'f').text='IF(ISBLANK('+ref+'),"",'+ref+')';value=records[row_index-b-1][original];records[row_index-b-1].append(value);w[src['sheet']].cell(row_index,col,value)
     if type(value)in(int,float):child(cell,'v').text=str(value)
     elif value is not None:cell.set('t','str');child(cell,'v').text=str(value)
   dimension=tree.find('{'+N+'}dimension')
   if dimension is not None:
    da,db,dx,dy=range_boundaries(dimension.get('ref'));dimension.set('ref',get_column_letter(min(a,da))+str(min(b,db))+':'+get_column_letter(max(col,dx))+str(max(y,dy)))
   changed[sp]=E.tostring(tree)
  source_ref=get_column_letter(a)+str(b)+':'+get_column_letter(a+len(headers)-1)+str(y)
  target_col,target_row=range_boundaries(dst['cell']+':'+dst['cell'])[:2];require(target_row>len(s['filters'])+1,'OFFICE_PIVOT_FILTER_SPACE');require(dst['sheet'] not in targets,'OFFICE_PIVOT_TARGET_AMBIGUOUS');targets.add(dst['sheet'])
  require(not any(cell.value is not None for row in w[dst['sheet']] for cell in row),'OFFICE_PIVOT_TARGET_NOT_EMPTY')
  shared=[]
  for col in range(len(headers)):
   values=[];seen=set()
   for row in records:
    value=row[col];require(value is None or type(value)in(str,int,float,bool),'OFFICE_PIVOT_VALUE_TYPE');k=key(value)
    if k not in seen:seen.add(k);values.append(value)
   shared.append(values)
  cache=node('pivotCacheDefinition',{'recordCount':len(records),'refreshOnLoad':'1','invalid':'1','saveData':'1','createdVersion':'6','refreshedVersion':'6','minRefreshableVersion':'3'});cache.set('{'+R+'}id','rId1');cs=child(cache,'cacheSource',{'type':'worksheet'});child(cs,'worksheetSource',{'sheet':src['sheet'],'ref':source_ref});cf=child(cache,'cacheFields',{'count':len(headers)})
  for header,values in zip(headers,shared):
   f=child(cf,'cacheField',{'name':header,'numFmtId':'0'});items=child(f,'sharedItems',{'count':len(values),'containsBlank':'1' if None in values else '0','containsString':'1' if any(type(v)is str for v in values) else '0','containsNumber':'1' if any(type(v)in(int,float) for v in values) else '0','containsNonDate':'1'})
   for v in values:child(items,'m' if v is None else 'b' if type(v)is bool else 'n' if type(v)in(int,float) else 's',{} if v is None else {'v':int(v) if type(v)is bool else v})
  cr=node('pivotCacheRecords',{'count':len(records)})
  for row in records:
   record=child(cr,'r')
   for col,value in enumerate(row):child(record,'x',{'v':next(i for i,v in enumerate(shared[col]) if key(v)==key(value))})
  table=node('pivotTableDefinition',{'name':s['name'],'cacheId':number,'dataCaption':'Values','rowGrandTotals':'1','colGrandTotals':'1','compact':'0','compactData':'0','outline':'0','outlineData':'0','gridDropZones':'1','multipleFieldFilters':'1','updatedVersion':'6','minRefreshableVersion':'3'});end=get_column_letter(target_col+max(1,len(s['rows']))+len(s['values'])-1)+str(target_row+2);child(table,'location',{'ref':dst['cell']+':'+end,'firstHeaderRow':0,'firstDataRow':1,'firstDataCol':max(1,len(s['rows']))})
  fields=child(table,'pivotFields',{'count':len(headers)});filters={f['field']:f['include'] for f in s['filters']}
  for field_index,(h,values) in enumerate(zip(headers,shared)):
   attr={'axis':'axisRow'} if h in s['rows'] else {'axis':'axisCol'} if h in s['columns'] else {'axis':'axisPage'} if h in filters else {'dataField':'1'} if field_index in measure_fields else {}
   f=child(fields,'pivotField',{**attr,'defaultSubtotal':'0','showAll':'0','compact':'0','outline':'0'})
   if h in dimensions:
    items=child(f,'items',{'count':len(values)})
    for i,v in enumerate(values):child(items,'item',{'x':i,**({'h':'1'} if h in filters and key(v) not in [key(n) for n in filters[h]] else {})})
  for label,values in [('rowFields',s['rows']),('colFields',s['columns'])]:
   indexes=[headers.index(h) for h in values]
   if label=='colFields' and len(s['values'])>1:indexes.append(-2)
   if indexes:
    group=child(table,label,{'count':len(indexes)})
    for i in indexes:child(group,'field',{'x':i})
  if s['filters']:
   pg=child(table,'pageFields',{'count':len(s['filters'])})
   for f in s['filters']:
    col=headers.index(f['field']);selected=[i for i,v in enumerate(shared[col]) if key(v) in [key(n) for n in f['include']]];require(len(selected)>0,'OFFICE_PIVOT_FILTER_EMPTY');child(pg,'pageField',{'fld':col,'hier':-1,**({'item':selected[0]} if len(selected)==1 else {})});fields[col].set('multipleItemSelectionAllowed','1' if len(selected)>1 else '0')
  data=child(table,'dataFields',{'count':len(s['values'])})
  for v,field in zip(s['values'],measure_fields):child(data,'dataField',{'name':v['caption'],'fld':field,'subtotal':v['function']})
  cache_part='xl/pivotCache/pivotCacheDefinition'+str(number)+'.xml';record_part='xl/pivotCache/pivotCacheRecords'+str(number)+'.xml';table_part='xl/pivotTables/pivotTable'+str(number)+'.xml'
  child(caches,'pivotCache',{'cacheId':number}).set('{'+R+'}id',relation(br,'pivotCacheDefinition',cache_part.removeprefix('xl/')))
  for part,kind,value in [(cache_part,'pivotCacheDefinition',cache),(record_part,'pivotCacheRecords',cr),(table_part,'pivotTable',table)]:added[part]=E.tostring(value);override(part,kind)
  for part,kind,target in [(cache_part,'pivotCacheRecords',posixpath.basename(record_part)),(table_part,'pivotCacheDefinition','../pivotCache/'+posixpath.basename(cache_part))]:
   rel=E.Element('{'+REL+'}Relationships',nsmap={None:REL});relation(rel,kind,target);added[posixpath.dirname(part)+'/_rels/'+posixpath.basename(part)+'.rels']=E.tostring(rel)
  sp=parts[dst['sheet']];rp=posixpath.dirname(sp)+'/_rels/'+posixpath.basename(sp)+'.rels';rel=E.fromstring(changed.get(rp,z.read(rp))) if rp in z.namelist() else E.Element('{'+REL+'}Relationships',nsmap={None:REL});relation(rel,'pivotTable','../pivotTables/'+posixpath.basename(table_part));changed[rp]=E.tostring(rel)
 insert_before(book,caches,['smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst']);changed.update({'xl/workbook.xml':E.tostring(book),'xl/_rels/workbook.xml.rels':E.tostring(br),'[Content_Types].xml':E.tostring(types)});w.close()
 output=io.BytesIO()
 with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as out:
  for name in z.namelist():out.writestr(name,changed.pop(name,z.read(name)))
  for name,data in changed.items():out.writestr(name,data)
  for name,data in added.items():out.writestr(name,data)
 if commit:p.write_bytes(output.getvalue())
