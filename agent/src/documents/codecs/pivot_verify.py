"""Independent source-to-native-pivot observation. Never imports pivot creation.
The frozen request supplies meaning; persisted workbook objects/cells supply facts.
"""
import math,io,posixpath,zipfile
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries,get_column_letter
from office_preservation import require
from xlsx_refresh import validate_caches,same,N,R
TOTAL=object()
def value(node):
 kind=node.tag.rsplit('}',1)[-1];v=node.get('v')
 if kind=='m':return None
 if kind=='n':return float(v)
 if kind=='b':return v=='1'
 if kind=='s':return v or ''
 raise ValueError('OFFICE_PIVOT_CACHE_TYPE_UNQUALIFIED')
def validate(c,file,*,selected_only=False,blank_formula_aliases=()):
 wanted=c['spec'].get('pivots',[]);w=load_workbook(file,data_only=False);cached=load_workbook(file,data_only=True)
 try:
  observed=[(sheet.title,p) for sheet in w for p in sheet._pivots];actual={(name,p.name):p for name,p in observed};wanted_keys={(s['target']['sheet'],s['name']) for s in wanted}
  require(len(observed)==len(actual) and len(wanted_keys)==len(wanted) and (wanted_keys<=set(actual) if selected_only else len(actual)==len(wanted) and set(actual)==wanted_keys),'OFFICE_PIVOT_SET_CHANGED')
  if not wanted:return []
  z=zipfile.ZipFile(file);book=E.fromstring(z.read('xl/workbook.xml'));rels={r.get('Id'):r.get('Target') for r in E.fromstring(z.read('xl/_rels/workbook.xml.rels'))};caches={p.get('cacheId'):rels[p.get('{'+R+'}id')] for p in book.findall('{'+N+'}pivotCaches/{'+N+'}pivotCache')};receipts=[];blank_aliases=set(blank_formula_aliases)
  require(set(caches)=={str(p.cacheId) for _,p in observed},'OFFICE_PIVOT_CACHE_SET_CHANGED');view_widths={};expected_ends={}
  for s in wanted:
   source=s['source'];a,b,x,y=range_boundaries(source['range']);view=(source['sheet'],source['range']);view_widths[view]=view_widths.get(view,0)+len(s['values'])-len({v['field'] for v in s['values']});expected_ends[(s['target']['sheet'],s['name'])]=x+view_widths[view]
  for s in wanted:
   p=actual[(s['target']['sheet'],s['name'])];src=s['source'];ws=p.cache.cacheSource.worksheetSource;require(ws.sheet==src['sheet'],'OFFICE_PIVOT_SOURCE_CHANGED');a,b,x,y=range_boundaries(src['range']);aa,bb,xx,yy=range_boundaries(ws.ref.replace('$',''));require((aa,bb,yy)==(a,b,y) and xx in (x,expected_ends[(s['target']['sheet'],s['name'])]),'OFFICE_PIVOT_SOURCE_CHANGED');sheet=cached[src['sheet']];headers=[sheet.cell(b,col).value for col in range(a,x+1)];records=[tuple(sheet.cell(row,col).value for col in range(a,x+1)) for row in range(b+1,y+1)]
   require([f.x for f in p.rowFields or []]==[headers.index(f) for f in s['rows']],'OFFICE_PIVOT_ROWS_CHANGED');require([f.x for f in p.colFields or []]==[headers.index(f) for f in s.get('columns',[])]+([-2] if len(s['values'])>1 else []),'OFFICE_PIVOT_COLUMNS_CHANGED');require(not p.dataOnRows,'OFFICE_PIVOT_LAYOUT_CHANGED');require(bool(p.rowGrandTotals) and bool(p.colGrandTotals),'OFFICE_PIVOT_TOTALS_MISSING')
   require(not p.filters and not any(f.fieldGroup is not None or getattr(f,'formula',None) for f in p.cache.cacheFields),'OFFICE_PIVOT_GROUPING_CHANGED')
   require(all(not item.h for name in s['rows']+s.get('columns',[]) for item in p.pivotFields[headers.index(name)].items or []),'OFFICE_PIVOT_MEMBER_FILTER_CHANGED')
   require(len(p.dataFields)==len(s['values']),'OFFICE_PIVOT_MEASURES_CHANGED')
   for f,expected in zip(p.dataFields,s['values']):
    require(f.name==expected['caption'] and f.subtotal==expected['function'] and f.showDataAs=='normal','OFFICE_PIVOT_MEASURES_CHANGED');original=headers.index(expected['field']);require(0<=f.fld<=xx-a,'OFFICE_PIVOT_MEASURE_SOURCE_CHANGED')
    if f.fld<=x-a:require(f.fld==original,'OFFICE_PIVOT_MEASURE_SOURCE_CHANGED')
    else:
     for row in range(b+1,y+1):
      source=get_column_letter(a+original)+str(row);formula=w[src['sheet']].cell(row,a+f.fld).value;require(isinstance(formula,str) and formula.replace('$','')=='=IF(ISBLANK('+source+'),"",'+source+')','OFFICE_PIVOT_ALIAS_LINEAGE_CHANGED');v=sheet.cell(row,a+f.fld).value;expected_value=sheet.cell(row,a+original).value;require(same(v,expected_value) or expected_value is None and v in (None,''),'OFFICE_PIVOT_ALIAS_VALUE_CHANGED')
      if expected_value is None:blank_aliases.add((src['sheet'],get_column_letter(a+f.fld)+str(row)))
   cache_path=caches[str(p.cacheId)];cache_path=cache_path.lstrip('/') if cache_path.startswith('/') else posixpath.normpath('xl/'+cache_path);cache=E.fromstring(z.read(cache_path));shared=[[value(n) for n in f.find('{'+N+'}sharedItems')] if f.find('{'+N+'}sharedItems') is not None else [] for f in cache.findall('{'+N+'}cacheFields/{'+N+'}cacheField')]
   page_fields={f.fld:f for f in p.pageFields or []};require(set(page_fields)=={headers.index(f['field']) for f in s.get('filters',[])},'OFFICE_PIVOT_FILTER_CHANGED')
   for f in s.get('filters',[]):
    col=headers.index(f['field']);items=p.pivotFields[col].items;page=page_fields[col];selected=[shared[col][i.x] for i in items if not i.h and i.x is not None]
    if page.item is not None:selected=[shared[col][items[page.item].x]]
    expected=[n for n in f['include'] if any(type(n)is type(v) and n==v for v in shared[col])];require(len(selected)==len(expected) and all(any(same(n,v) for v in expected) for n in selected),'OFFICE_PIVOT_FILTER_CHANGED')
   eligible=[r for r in records if all(any(same(r[headers.index(f['field'])],v) for v in f['include']) for f in s.get('filters',[]))]
   require(bool(eligible),'OFFICE_PIVOT_FILTER_EMPTY');loc=p.location;left,top,right,bottom=range_boundaries(loc.ref);requested=range_boundaries(s['target']['cell']+':'+s['target']['cell'])[:2];require((left,top)==requested,'OFFICE_PIVOT_TARGET_CHANGED');out=cached[s['target']['sheet']];data_row=top+loc.firstDataRow;data_col=left+loc.firstDataCol;header_row=top+loc.firstHeaderRow
   # Excel includes a field-caption row before member labels; Calc may not.
   # The persisted offset locates labels, while source-derived labels and all
   # result cells still have to agree. Contradictory offsets cannot self-certify.
   require(top<=data_row<=bottom and left<data_col<=right,'OFFICE_PIVOT_GRID_BINDING')
   if s.get('columns'):require(top<=header_row<data_row and header_row+len(s['columns'])<=data_row,'OFFICE_PIVOT_HEADER_BINDING')
   def decode(items,fields):
    previous=[];decoded=[]
    for item in items:
     if item.t in ('grand','default'):decoded.append(TOTAL);continue
     require(item.t=='data','OFFICE_PIVOT_SUBTOTAL_UNQUALIFIED');indexes=previous[:item.r]+[v.v for v in item.x];require(len(indexes)>=len(fields),'OFFICE_PIVOT_ITEM_BINDING');indexes=indexes[:len(fields)];previous=indexes;key=[]
     for field,index in zip(fields,indexes):
      options=p.pivotFields[field].items;require(index<len(options) and options[index].x is not None,'OFFICE_PIVOT_ITEM_BINDING');key.append(shared[field][options[index].x])
     decoded.append(tuple(key))
    return decoded
   row_fields=[headers.index(n) for n in s['rows']];col_fields=[headers.index(n) for n in s.get('columns',[])];row_keys=decode(p.rowItems,row_fields) if row_fields else [TOTAL];col_keys=decode(p.colItems,col_fields) if col_fields else [()] * len(s['values']);require(len(row_keys)==bottom-data_row+1 and len(col_keys)==right-data_col+1,'OFFICE_PIVOT_GRID_BINDING')
   expected_rows={tuple(r[i] for i in row_fields) for r in eligible};expected_cols={tuple(r[i] for i in col_fields) for r in eligible};require({k for k in row_keys if k is not TOTAL}==expected_rows if row_fields else len(row_keys)==1,'OFFICE_PIVOT_ROW_SET_CHANGED');require({k for k in col_keys if k is not TOTAL}==expected_cols,'OFFICE_PIVOT_COLUMN_SET_CHANGED')
   checks=0
   for ri,rk in enumerate(row_keys):
    if rk is not TOTAL:
     for dimension,expected_label in enumerate(rk):
      label=out.cell(data_row+ri,left+dimension).value;repeated=label is None and ri>0 and row_keys[ri-1] is not TOTAL and row_keys[ri-1][:dimension+1]==rk[:dimension+1]
      require(same(label,expected_label) or repeated or expected_label is None and (label is None or isinstance(label,str)),'OFFICE_PIVOT_ROW_LABEL_CHANGED')
    for ci,ck in enumerate(col_keys):
     if ck is not TOTAL:
      if len(s['values'])>1 or not col_fields:require(out.cell(data_row-1,data_col+ci).value==s['values'][ci%len(s['values'])]['caption'],'OFFICE_PIVOT_MEASURE_HEADER_CHANGED')
      for dimension,expected_label in enumerate(ck):
       label=out.cell(header_row+dimension,data_col+ci).value;repeated=label is None and ci>0 and col_keys[ci-1] is not TOTAL and col_keys[ci-1][:dimension+1]==ck[:dimension+1]
       require(same(label,expected_label) or repeated or expected_label is None and (label is None or isinstance(label,str)),'OFFICE_PIVOT_COLUMN_LABEL_CHANGED')
     measure=s['values'][ci%len(s['values'])];subset=[r for r in eligible if (rk is TOTAL or tuple(r[i] for i in row_fields)==rk) and (ck is TOTAL or tuple(r[i] for i in col_fields)==ck)];values=[r[headers.index(measure['field'])] for r in subset];numbers=[v for v in values if type(v)in(int,float) and math.isfinite(v)];function=measure['function'];expected=sum(v is not None and v!='' for v in values) if function=='count' else sum(numbers) if function=='sum' else sum(numbers)/len(numbers) if function=='average' and numbers else min(numbers) if function=='min' and numbers else max(numbers) if function=='max' and numbers else None
     observed=out.cell(data_row+ri,data_col+ci).value
     # Native COUNT/SUM render an empty aggregate as blank on some engines.
     empty_native=observed is None and (not subset or expected==0 and function in ('sum','count'))
     require(empty_native or same(observed,expected),'OFFICE_PIVOT_RESULT_CHANGED');checks+=1
   receipts.append({'name':s['name'],'sourceRows':len(records),'filteredRows':len(eligible),'actualResultCellsVerified':checks,'sourceBoundCacheVerified':True})
  validate_caches(file,blank_formula_aliases=blank_aliases)
  return receipts
 finally:w.close();cached.close()
