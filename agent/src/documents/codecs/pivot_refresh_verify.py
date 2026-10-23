"""Derive refresh intent only from the immutable original workbook.

Never infer intended dimensions, filters or captions from refreshed output.
Creation is not imported. The existing source-cell preservation check verifies
inputs/edits first; the independent pivot observer then checks every result.
"""
import io, posixpath, re, zipfile
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries, get_column_letter
from office_preservation import require
from xlsx_refresh import N, R

FUNCTIONS={'sum','count','average','min','max'}

def frozen_layout(raw):
    from pivot_verify import value
    z=zipfile.ZipFile(io.BytesIO(raw));w=load_workbook(io.BytesIO(raw),data_only=False)
    try:
        book=E.fromstring(z.read('xl/workbook.xml'))
        rels={r.get('Id'):r.get('Target') for r in E.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
        caches={p.get('cacheId'):rels[p.get('{'+R+'}id')] for p in book.findall('{'+N+'}pivotCaches/{'+N+'}pivotCache')}
        specs=[];unqualified=[];blank_aliases=set()
        for sheet in w:
            for p in sheet._pivots:
                src=p.cache.cacheSource.worksheetSource;fields=p.dataFields or []
                row_fields=[f.x for f in p.rowFields or []];col_fields=[f.x for f in p.colFields or []]
                eligible=(src is not None and src.sheet in w.sheetnames and src.ref and fields and
                    not p.dataOnRows and p.rowGrandTotals and p.colGrandTotals and not p.filters and
                    not any(f.fieldGroup is not None or getattr(f,'formula',None) for f in p.cache.cacheFields) and
                    all(f.subtotal in FUNCTIONS and f.showDataAs=='normal' for f in fields) and
                    all(item.t in ('data','grand','default') for items in [p.rowItems or [],p.colItems or []] for item in items) and
                    all(not item.h for index in row_fields+[n for n in col_fields if n>=0] for item in p.pivotFields[index].items or []))
                if not eligible:
                    unqualified.append({'sheet':sheet.title,'name':p.name,'reason':'layout-grouping-subtotal-or-filter-profile-not-covered'});continue
                a,b,x,y=range_boundaries(src.ref);source=w[src.sheet]
                headers=[source.cell(b,i).value for i in range(a,x+1)]
                require(all(isinstance(h,str) and h for h in headers) and len(set(headers))==len(headers),'XLSX_PIVOT_SOURCE_HEADERS')
                dimensions=row_fields+[n for n in col_fields if n>=0]+[f.fld for f in p.pageFields or []]
                require(all(type(n) is int and 0<=n<len(headers) for n in dimensions+[f.fld for f in fields]),'XLSX_PIVOT_FIELD_BINDING')
                if col_fields!=[n for n in col_fields if n>=0]+([-2] if len(fields)>1 else []):
                    unqualified.append({'sheet':sheet.title,'name':p.name,'reason':'data-axis-layout-not-covered'});continue
                cache_path=caches[str(p.cacheId)];cache_path=cache_path.lstrip('/') if cache_path.startswith('/') else posixpath.normpath('xl/'+cache_path)
                cache=E.fromstring(z.read(cache_path));shared=[]
                for f in cache.findall('{'+N+'}cacheFields/{'+N+'}cacheField'):
                    items=f.find('{'+N+'}sharedItems');shared.append([value(item) for item in items] if items is not None else [])
                filters=[]
                for page in p.pageFields or []:
                    items=p.pivotFields[page.fld].items or []
                    # Excel appends a non-member default/subtotal item to the
                    # page field. It has no shared-item index and is not a
                    # selected source value. Calc commonly omits it.
                    require(all(i.x is not None or i.t in ('default','grand') for i in items),'XLSX_PIVOT_FILTER_BINDING')
                    chosen=[items[page.item]] if page.item is not None and 0<=page.item<len(items) else [i for i in items if not i.h and i.x is not None] if page.item is None else None
                    require(chosen is not None and all(i.x is not None and 0<=i.x<len(shared[page.fld]) for i in chosen),'XLSX_PIVOT_FILTER_BINDING')
                    include=[shared[page.fld][i.x] for i in chosen];require(bool(include),'XLSX_PIVOT_FILTER_BINDING')
                    filters.append({'field':headers[page.fld],'include':include})
                left,top,_,_=range_boundaries(p.location.ref)
                specs.append({'name':p.name,'source':{'sheet':src.sheet,'range':src.ref.replace('$','')},'target':{'sheet':sheet.title,'cell':get_column_letter(left)+str(top)},'rows':[headers[i] for i in row_fields],'columns':[headers[i] for i in col_fields if i>=0],'values':[{'field':headers[f.fld],'function':f.subtotal,'caption':f.name} for f in fields],'filters':filters})
                # Calc's previously source-bound aliases can cache blank as "".
                # Accept only an exact, local, unchanged alias formula whose
                # original referenced cell really is absent, never arbitrary
                # formulas or an exception derived from the output itself.
                for row in source.iter_rows(min_row=b+1,max_row=y,min_col=a,max_col=x):
                    for cell in row:
                        if cell.data_type!='f':continue
                        match=re.fullmatch(r'=IF\(ISBLANK\(([A-Z]+[1-9][0-9]*)\),"",\1\)',cell.value.replace('$',''))
                        if match and source[match[1]].value is None:blank_aliases.add((src.sheet,cell.coordinate))
        return specs,unqualified,blank_aliases
    finally:w.close()

def validate(raw,file):
    specs,unqualified,blank_aliases=frozen_layout(raw)
    if not specs:return {'checked':[],'unqualified':unqualified}
    from pivot_verify import validate as verify
    # Selection is internal and source-derived. Overall exact pivot-set and
    # input preservation are checked by xlsx_refresh before this call.
    checked=verify({'spec':{'pivots':specs}},file,selected_only=True,blank_formula_aliases=blank_aliases)
    return {'checked':checked,'unqualified':unqualified,'expectationSource':'immutable_original_workbook'}
