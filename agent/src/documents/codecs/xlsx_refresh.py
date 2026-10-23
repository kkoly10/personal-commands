"""Existing XLSX input edits and preservation checks around a real engine save.

OOXML numeric patching is used because the bundled artifact codec does not
preserve native pivot caches. openpyxl is read-only here, never the writer.
"""
import io,math,posixpath,zipfile,copy,warnings,json
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries,get_column_letter
from office_preservation import package,source_bytes,require,xml
N='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
def write_parts(z,target,changed,removed=()):
    with zipfile.ZipFile(target,'w') as out:
        for info in z.infolist():
            if info.filename not in removed:out.writestr(info,changed.get(info.filename,z.read(info.filename)))
def insert_before(parent,node,following):
    index=next((i for i,c in enumerate(parent) if c.tag in {'{'+N+'}'+n for n in following}),len(parent))
    parent.insert(index,node)
def sheet_parts(z):
    book=xml(z.read('xl/workbook.xml'));rels={r.get('Id'):r.get('Target') for r in xml(z.read('xl/_rels/workbook.xml.rels'))}
    return {s.get('name'):t.lstrip('/') if (t:=rels[s.get('{'+R+'}id')]).startswith('/') else posixpath.normpath('xl/'+t) for s in book.findall('{'+N+'}sheets/{'+N+'}sheet')}
def canonical(e):return None if e is None else (e.tag,sorted(e.attrib.items()),(e.text or '').strip(),[canonical(c) for c in e])
def same(a,b):
    if type(a) is bool or type(b) is bool:return type(a) is type(b) and a==b
    if isinstance(a,(float,int)) and isinstance(b,(float,int)):return math.isclose(a,b,rel_tol=1e-12,abs_tol=1e-10)
    return type(a) is type(b) and a==b
def within(address,ref):
    a,b,c,d=range_boundaries(ref);x,y=range_boundaries(address)[:2];return a<=x<=c and b<=y<=d
def pivots(book):
    result=[]
    for sheet in book:
        for p in sheet._pivots:
            ws=p.cache.cacheSource.worksheetSource;require(ws is not None and ws.sheet and ws.ref,'XLSX_PIVOT_SOURCE_UNQUALIFIED')
            result.append({'name':p.name,'sheet':sheet.title,'source':(ws.sheet,ws.ref),'range':p.location.ref,'rows':[f.x for f in p.rowFields or []],'cols':[f.x for f in p.colFields or []],'data':[(f.fld,f.subtotal,f.showDataAs) for f in p.dataFields or []],'grand':(p.rowGrandTotals,p.colGrandTotals)})
    return result
def font(cell,book):
    base=book._fonts[0];f=cell.font
    return (f.name or base.name,f.sz if f.sz is not None else base.sz,bool(f.b),bool(f.i),f.u or None)
def read_source(raw):
    # Google's empty cache has an unusable records relationship. It is the
    # reason for refreshing, not a reason to reject a correctly read source.
    with warnings.catch_warnings(record=True) as observed:
        warnings.simplefilter('always');book=load_workbook(io.BytesIO(raw),data_only=False)
    diagnostics=[]
    for warning in observed:
        message=str(warning.message)
        if 'pivotCache' in message and 'contains invalid dependency definitions' in message:diagnostics.append(message)
        else:warnings.warn_explicit(warning.message,warning.category,warning.filename,warning.lineno)
    return book,diagnostics
def guard_source(raw):
    z=package(raw);names=z.namelist()
    require(not any('vbaProject' in n or n.startswith('xl/externalLinks/') or n.startswith('xl/slicer') or n.startswith('_xmlsignatures/') for n in names),'XLSX_REFRESH_FEATURE_UNQUALIFIED')
    # Prefixes used only inside compatibility attributes still need their
    # declarations. ElementTree discarded those declarations during writes;
    # lxml retains their namespace context without stripping future extensions.
    mc='{http://schemas.openxmlformats.org/markup-compatibility/2006}'
    for name in names:
        if not name.endswith('.xml'):continue
        for node in xml(z.read(name)).iter():
            for key in ['Ignorable','MustUnderstand']:
                require(all(p=='xml' or p in node.nsmap for p in node.get(mc+key,'').split()),'OFFICE_NAMESPACE_BINDING')
    return z
def validate_caches(file,blank_formula_aliases=()):
    z=package(file.read_bytes());data=load_workbook(file,data_only=True,read_only=True)
    def rels(part):
        p=posixpath.dirname(part)+'/_rels/'+posixpath.basename(part)+'.rels'
        return {r.get('Id'):r for r in xml(z.read(p))} if p in z.namelist() else {}
    def target(part,r):
        require(r.get('TargetMode')!='External','XLSX_CACHE_EXTERNAL');p=r.get('Target');return p.lstrip('/') if p.startswith('/') else posixpath.normpath(posixpath.dirname(part)+'/'+p)
    book=xml(z.read('xl/workbook.xml'));relations=rels('xl/workbook.xml')
    for cache in book.findall('{'+N+'}pivotCaches/{'+N+'}pivotCache'):
        name=target('xl/workbook.xml',relations[cache.get('{'+R+'}id')]);definition=xml(z.read(name));source=definition.find('{'+N+'}cacheSource/{'+N+'}worksheetSource')
        require(source is not None and source.get('sheet') in data.sheetnames and source.get('ref'),'XLSX_CACHE_SOURCE')
        require(definition.get('invalid','0') not in ['1','true'] and definition.get('refreshOnLoad','0') not in ['1','true'],'XLSX_CACHE_NOT_REFRESHED')
        fields=definition.findall('{'+N+'}cacheFields/{'+N+'}cacheField');bounds=range_boundaries(source.get('ref'));rows=list(data[source.get('sheet')].iter_rows(min_row=bounds[1],max_row=bounds[3],min_col=bounds[0],max_col=bounds[2],values_only=True))
        require([f.get('name') for f in fields]==list(rows[0]),'XLSX_CACHE_HEADERS');expected=rows[1:];shared=[list(f.find('{'+N+'}sharedItems')) if f.find('{'+N+'}sharedItems') is not None else [] for f in fields]
        records=[target(name,r) for r in rels(name).values() if r.get('Type','').endswith('/pivotCacheRecords')];require(len(records)==1,'XLSX_CACHE_RECORD_BINDING');records=xml(z.read(records[0])).findall('{'+N+'}r')
        require(len(records)==len(expected)==int(definition.get('recordCount','-1')),'XLSX_CACHE_RECORD_COUNT')
        def value(node,col):
            kind=node.tag.rsplit('}',1)[-1];v=node.get('v')
            if kind=='x':return value(shared[col][int(v)],col)
            if kind=='m':return None
            if kind=='s':return v
            if kind=='n':return float(v)
            if kind=='b':return v=='1'
            if kind=='d':
                from datetime import datetime
                return datetime.fromisoformat(v)
            raise ValueError('XLSX_CACHE_TYPE_UNQUALIFIED')
        for row_index,(record,row) in enumerate(zip(records,expected),bounds[1]+1):
            require(len(record)==len(row),'XLSX_CACHE_RECORD_WIDTH')
            require(all(same(value(cell,i),v) or v is None and value(cell,i)=='' and (source.get('sheet'),get_column_letter(bounds[0]+i)+str(row_index)) in blank_formula_aliases for i,(cell,v) in enumerate(zip(record,row))),'XLSX_CACHE_SOURCE_VALUE')
    data.close()
def validate_pivot_totals(file):
    # Independently compare saved displayed grand totals to saved source cells.
    # A refreshed cache is not proof that the visible pivot was refreshed. This
    # check covers unfiltered, ungrouped, normal single-measure flat pivots;
    # preserve explicit coverage diagnostics for other layouts, never infer a
    # total from its localized caption or an application success acknowledgement.
    book=load_workbook(file,data_only=True);checked=[];unqualified=[]
    functions={'sum':sum,'count':len,'countNums':len,'min':min,'max':max,'average':lambda v:sum(v)/len(v)}
    for sheet in book:
        for pivot in sheet._pivots:
            fields=pivot.dataFields or [];source=pivot.cache.cacheSource.worksheetSource
            eligible=(source is not None and source.sheet in book.sheetnames and source.ref and len(fields)==1 and fields[0].showDataAs=='normal' and fields[0].subtotal in functions and pivot.colGrandTotals and not pivot.colFields and not pivot.pageFields and not pivot.filters and not any(f.fieldGroup is not None for f in pivot.cache.cacheFields) and not any(i.h for f in pivot.pivotFields for i in f.items or []))
            if not eligible:unqualified.append({'sheet':sheet.title,'name':pivot.name,'reason':'layout-or-filter-not-covered'});continue
            left,top,right,bottom=range_boundaries(source.ref);field=fields[0];require(0<=field.fld<=right-left,'XLSX_PIVOT_FIELD_BINDING')
            values=[row[0] for row in book[source.sheet].iter_rows(min_row=top+1,max_row=bottom,min_col=left+field.fld,max_col=left+field.fld,values_only=True)]
            if any(isinstance(v,str) and v.startswith(('#REF!','#VALUE!','#DIV/0!','#N/A','#NUM!','#NAME?','#NULL!')) for v in values):
                unqualified.append({'sheet':sheet.title,'name':pivot.name,'reason':'source-error-value'});continue
            values=[v for v in values if v is not None] if field.subtotal=='count' else [v for v in values if type(v) in (int,float) and math.isfinite(v)]
            expected=functions[field.subtotal](values) if values or field.subtotal in ['sum','count','countNums'] else 0
            a,b,x,y=range_boundaries(pivot.location.ref);address=get_column_letter(x)+str(y);actual=sheet[address].value
            require(type(actual) in (int,float) and same(actual,expected),'XLSX_PIVOT_DISPLAY_STALE')
            checked.append({'sheet':sheet.title,'name':pivot.name,'address':address,'aggregation':field.subtotal,'expected':expected,'actual':actual})
    book.close();return {'checked':checked,'unqualified':unqualified}
def prepare(c,root):
    raw=source_bytes(c);z=guard_source(raw);parts=sheet_parts(z);trees={};seen=set();book,diagnostics=read_source(raw);protected=pivots(book);book.close()
    for edit in c['spec']['edits']:
        key=(edit['sheet'],edit['address']);require(key not in seen,'XLSX_EDIT_AMBIGUOUS');seen.add(key);require(edit['sheet'] in parts,'XLSX_EDIT_SHEET')
        require(not any(p['sheet']==edit['sheet'] and within(edit['address'],p['range']) for p in protected),'XLSX_EDIT_PIVOT_RESULT')
        name=parts[edit['sheet']]
        if name not in trees:trees[name]=xml(z.read(name))
        cell=next((x for x in trees[name].findall('.//{'+N+'}sheetData/{'+N+'}row/{'+N+'}c') if x.get('r')==edit['address']),None)
        require(cell is not None and cell.find('{'+N+'}f') is None,'XLSX_EDIT_REQUIRES_EXISTING_INPUT')
        require(cell.get('t') in (None,'n') and type(edit['value']) in (int,float) and math.isfinite(edit['value']),'XLSX_EDIT_NUMERIC_INPUT')
        v=cell.find('{'+N+'}v');require(v is not None,'XLSX_EDIT_VALUE_MISSING');v.text=str(edit['value'])
    changed={n:E.tostring(t) for n,t in trees.items()}
    # Calc otherwise substitutes 11 pt when a Google font inherits the source
    # Normal font's 10 pt size. Resolve that inheritance in the working copy;
    # the original source and the expected effective font remain unchanged.
    styles=xml(z.read('xl/styles.xml'));fonts=styles.find('{'+N+'}fonts')
    if fonts is not None and len(fonts):
        default=fonts[0].find('{'+N+'}sz')
        if default is not None:
            for f in fonts:
                if f.find('{'+N+'}sz') is None:f.append(copy.deepcopy(default))
            changed['xl/styles.xml']=E.tostring(styles)
    write_parts(z,root/'workbook.xlsx',changed)

def validate(c,root):
    raw=source_bytes(c);guard_source(raw);a,diagnostics=read_source(raw);b=load_workbook(root/'workbook.xlsx',data_only=False)
    require(a.sheetnames==b.sheetnames,'XLSX_REFRESH_SHEETS_CHANGED');before=pivots(a);after=pivots(b)
    require([{k:v for k,v in p.items() if k!='range'} for p in before]==[{k:v for k,v in p.items() if k!='range'} for p in after],'XLSX_REFRESH_PIVOT_CHANGED')
    edits={(e['sheet'],e['address']):e['value'] for e in c['spec']['edits']}
    require(all(name in b.sheetnames for name in c['spec']['pdfSheets']),'XLSX_PDF_SHEET')
    require([(n,d.attr_text.replace('$','')) for n,d in a.defined_names.items()]==[(n,d.attr_text.replace('$','')) for n,d in b.defined_names.items()],'XLSX_DEFINED_NAMES_CHANGED')
    for old,new in zip(a,b):
        oldranges=[p['range'] for p in before if p['sheet']==old.title];newranges=[p['range'] for p in after if p['sheet']==new.title]
        require(old.sheet_state==new.sheet_state and str(old.freeze_panes)==str(new.freeze_panes) and str(old.merged_cells)==str(new.merged_cells),'XLSX_SHEET_CONTROLS_CHANGED')
        require(len(old._charts)==len(new._charts) and len(old._images)==len(new._images),'XLSX_VISUAL_OBJECT_LOSS')
        require([canonical(t.to_tree()) for t in old.tables.values()]==[canonical(t.to_tree()) for t in new.tables.values()],'XLSX_TABLE_CHANGED')
        require(canonical(old.data_validations.to_tree())==canonical(new.data_validations.to_tree()),'XLSX_VALIDATION_CHANGED')
        require([(str(k),[canonical(r.to_tree()) for r in rules]) for k,rules in old.conditional_formatting._cf_rules.items()]==[(str(k),[canonical(r.to_tree()) for r in rules]) for k,rules in new.conditional_formatting._cf_rules.items()],'XLSX_CONDITIONAL_FORMAT_CHANGED')
        addresses={cell.coordinate for sheet in [old,new] for row in sheet for cell in row if cell.value is not None}
        for address in addresses:
            original=old[address];actual=new[address]
            if any(within(address,ref) for ref in oldranges):continue
            if any(within(address,ref) for ref in newranges):require(original.value is None,'XLSX_PIVOT_EXPANDED_OVER_CONTENT');continue
            expected=edits.get((old.title,address),original.value);require(same(actual.value,expected),'XLSX_REFRESH_CELL_CHANGED')
            require((str(original.hyperlink.target) if original.hyperlink else None)==(str(actual.hyperlink.target) if actual.hyperlink else None),'XLSX_HYPERLINK_CHANGED')
            require((original.comment.text if original.comment else None)==(actual.comment.text if actual.comment else None),'XLSX_COMMENT_CHANGED')
            require(font(original,a)==font(actual,b),'XLSX_FONT_CHANGED')
            require(original.number_format==actual.number_format,'XLSX_NUMBER_FORMAT_CHANGED')
        for key,d in old.row_dimensions.items():require(d.hidden==new.row_dimensions[key].hidden and d.outlineLevel==new.row_dimensions[key].outlineLevel,'XLSX_ROW_STATE_CHANGED')
        for key,d in old.column_dimensions.items():require(d.hidden==new.column_dimensions[key].hidden and d.outlineLevel==new.column_dimensions[key].outlineLevel,'XLSX_COLUMN_STATE_CHANGED')
    require(all(s in a.sheetnames for s in c['spec']['pdfSheets']),'XLSX_PDF_SCOPE')
    a.close();b.close()
    from pivot_refresh_verify import validate as verify_refreshed_pivots
    totals=verify_refreshed_pivots(raw,root/'workbook.xlsx')
    if not totals['checked']:
        # Preserve historical ordinary-pivot coverage for original packages
        # outside the broader flat layout grammar. Never upgrade an explicit
        # unqualified profile to a complete outcome.
        validate_caches(root/'workbook.xlsx');totals=validate_pivot_totals(root/'workbook.xlsx')
    totals['allPivotResultsVerified']=not totals['unqualified']
    (root/'preservation.json').write_text(json.dumps({'sourceDiagnostics':diagnostics,'actualCacheReadback':True,'pivotOutputChecks':totals,'nativeExcelQualified':False}))

def static_row(data,number):
    # Excel persists styled, empty rows beyond openpyxl's value-based max_row.
    # Reuse an existing footer row, or insert it in order, instead of appending
    # a duplicate/lower row number at the end of the native sheetData.
    rows=list(data);numbers=[int(row.get('r')) for row in rows]
    require(numbers==sorted(set(numbers)),'XLSX_RENDER_ROW_ORDER')
    if number in numbers:return rows[numbers.index(number)]
    row=E.Element('{'+N+'}row',{'r':str(number)})
    data.insert(next((i for i,n in enumerate(numbers) if n>number),len(rows)),row)
    return row

def strip_static_pivots(z,changed,removed):
    # A static PDF input has no pivot objects. Leaving native orphan pivot
    # tables/cache parts after removing the workbook's pivotCaches retains
    # contradictory, unused provenance. Do this only to the
    # disposable render copy; preserve the editable workbook and its caches.
    removed.update(n for n in z.namelist() if n.lower().startswith(('xl/pivottables/','xl/pivotcache/')))
    for name in z.namelist():
        if name in removed:continue
        if name.endswith('.rels'):
            tree=xml(changed.get(name,z.read(name)));altered=False
            for item in list(tree):
                if item.get('Type','').lower().endswith(('/pivottable','/pivotcachedefinition','/pivotcacherecords')):tree.remove(item);altered=True
            if altered:changed[name]=E.tostring(tree)
        elif name.startswith('xl/worksheets/') and name.endswith('.xml'):
            tree=xml(changed.get(name,z.read(name)));nodes=tree.findall('{'+N+'}pivotTableParts')
            for node in nodes:tree.remove(node)
            if nodes:changed[name]=E.tostring(tree)
    types=xml(changed.get('[Content_Types].xml',z.read('[Content_Types].xml')))
    for node in list(types):
        if node.get('PartName','').lstrip('/') in removed:types.remove(node)
    changed['[Content_Types].xml']=E.tostring(types)

def render_copy(c,root):
    # A PDF is static. Render just the requested sheets from actual saved
    # values; stripping formulas/pivots is confined to this disposable copy.
    # Hiding nonreport sheets alone does not reliably exclude them in Calc.
    z=package((root/'workbook.xlsx').read_bytes());book=xml(z.read('xl/workbook.xml'));selected=c['spec']['pdfSheets'];wb=load_workbook(io.BytesIO((root/'workbook.xlsx').read_bytes()),data_only=False);parts=sheet_parts(z);changed={};styles=xml(z.read('xl/styles.xml'));xfs=styles.find('{'+N+'}cellXfs');numfmts=styles.find('{'+N+'}numFmts');created={}
    if numfmts is None:numfmts=E.Element('{'+N+'}numFmts');styles.insert(0,numfmts)
    decimals=c['spec'].get('pdfDecimals');fmt=None
    if decimals is not None:
        fmt=max([163]+[int(n.get('numFmtId')) for n in numfmts])+1;E.SubElement(numfmts,'{'+N+'}numFmt',{'numFmtId':str(fmt),'formatCode':'#,##0'+('.'+'0'*decimals if decimals else '')});numfmts.set('count',str(len(numfmts)))
    def style(base,header=False,number=None):
        key=(base,header,number)
        if key not in created:
            xf=copy.deepcopy(xfs[base]);created[key]=len(xfs)
            if number is not None:xf.set('numFmtId',str(number));xf.set('applyNumberFormat','1')
            if header:
                alignment=xf.find('{'+N+'}alignment')
                if alignment is None:alignment=E.SubElement(xf,'{'+N+'}alignment')
                alignment.attrib.update({'wrapText':'1','vertical':'center'});xf.set('applyAlignment','1')
            xfs.append(xf)
        return created[key]
    for n in list(book):
        if n.tag in ['{'+N+'}pivotCaches','{'+N+'}definedNames']:book.remove(n)
    defs=E.Element('{'+N+'}definedNames');insert_before(book,defs,['calcPr','oleSize','customWorkbookViews','pivotCaches','smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst']);sheets=book.find('{'+N+'}sheets');removed=set();kept=[]
    for s in list(sheets):
        if s.get('name') not in selected:removed.add(s.get('{'+R+'}id'));sheets.remove(s)
        else:s.set('state','visible');kept.append(s)
    for view in book.findall('{'+N+'}bookViews/{'+N+'}workbookView'):view.set('activeTab','0');view.set('firstSheet','0')
    relations=xml(z.read('xl/_rels/workbook.xml.rels'));removed_parts=set()
    for relation in list(relations):
        if relation.get('Type','').endswith('/calcChain'):
            target=relation.get('Target');removed_parts.add(target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target));relations.remove(relation)
        elif relation.get('Id') in removed or relation.get('Type','').endswith('/pivotCacheDefinition'):relations.remove(relation)
    changed['xl/_rels/workbook.xml.rels']=E.tostring(relations)
    types=xml(z.read('[Content_Types].xml'))
    for node in list(types):
        if node.get('PartName','').lstrip('/') in removed_parts:types.remove(node)
    changed['[Content_Types].xml']=E.tostring(types)
    for index,s in enumerate(kept):
        name=s.get('name');sheet=wb[name];n=E.SubElement(defs,'{'+N+'}definedName',{'name':'_xlnm.Print_Area','localSheetId':str(index)});n.text="'"+name.replace("'","''")+"'!$A$1:$"+get_column_letter(sheet.max_column)+'$'+str(sheet.max_row+(2 if decimals is not None else 0))
        part=parts[name];tree=xml(z.read(part))
        for pivot_parts in tree.findall('{'+N+'}pivotTableParts'):tree.remove(pivot_parts)
        data=tree.find('{'+N+'}sheetData');oldcols=tree.find('{'+N+'}cols')
        if oldcols is not None:tree.remove(oldcols)
        cols=E.Element('{'+N+'}cols');tree.insert(list(tree).index(data),cols)
        for column in range(1,sheet.max_column+1):E.SubElement(cols,'{'+N+'}col',{'min':str(column),'max':str(column),'width':'21' if column==1 else '18','customWidth':'1'})
        metadata=sheet._pivots
        for row in data:
            rownum=int(row.get('r'));header=any(range_boundaries(p.location.ref)[1]<=rownum<range_boundaries(p.location.ref)[1]+p.location.firstDataRow for p in metadata);row.set('ht','38' if header else '22');row.set('customHeight','1')
        for cell in tree.findall('.//{'+N+'}sheetData/{'+N+'}row/{'+N+'}c'):
            for formula in cell.findall('{'+N+'}f'):cell.remove(formula)
            col,row=range_boundaries(cell.get('r'))[:2];header=False;number=None
            for p in metadata:
                left,top,right,bottom=range_boundaries(p.location.ref)
                if left<=col<=right and top<=row<=bottom:
                    header=row<top+p.location.firstDataRow
                    if not header and col>=left+p.location.firstDataCol and p.dataFields and not p.dataOnRows:
                        field=p.dataFields[(col-left-p.location.firstDataCol)%len(p.dataFields)];number=3 if field.subtotal in ['count','countNums'] else fmt
            cell.set('s',str(style(int(cell.get('s','0')),header,number)))
        if decimals is not None:
            row=static_row(data,sheet.max_row+2);require(not any(cell.find('{'+N+'}'+tag) is not None for cell in row for tag in ['v','f','is']),'XLSX_RENDER_NOTE_COLLISION');row.attrib.update({'ht':'72','customHeight':'1'});cell=E.SubElement(row,'{'+N+'}c',{'r':'A'+str(sheet.max_row+2),'t':'inlineStr','s':str(style(0,True))});text=E.SubElement(E.SubElement(cell,'{'+N+'}is'),'{'+N+'}t');text.text='Displayed amounts use '+str(decimals)+' decimal places. Full precision is retained in the editable workbook.'
            merges=tree.find('{'+N+'}mergeCells')
            if merges is None:
                merges=E.Element('{'+N+'}mergeCells');insert_before(tree,merges,['phoneticPr','conditionalFormatting','dataValidations','hyperlinks','printOptions','pageMargins','pageSetup','headerFooter','rowBreaks','colBreaks','customProperties','cellWatches','ignoredErrors','smartTags','drawing','legacyDrawing','legacyDrawingHF','drawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst'])
            E.SubElement(merges,'{'+N+'}mergeCell',{'ref':'A'+str(sheet.max_row+2)+':'+get_column_letter(sheet.max_column)+str(sheet.max_row+2)});merges.set('count',str(len(merges)))
        props=tree.find('{'+N+'}sheetPr')
        if props is None:props=E.Element('{'+N+'}sheetPr');tree.insert(0,props)
        fit=props.find('{'+N+'}pageSetUpPr')
        if fit is None:fit=E.SubElement(props,'{'+N+'}pageSetUpPr')
        fit.set('fitToPage','1');setup=tree.find('{'+N+'}pageSetup')
        if setup is None:
            setup=E.Element('{'+N+'}pageSetup');insert_before(tree,setup,['headerFooter','rowBreaks','colBreaks','customProperties','cellWatches','ignoredErrors','smartTags','drawing','legacyDrawing','legacyDrawingHF','drawingHF','picture','oleObjects','controls','webPublishItems','tableParts','extLst'])
        setup.attrib.update({'orientation':'landscape','paperSize':'1','fitToWidth':'1','fitToHeight':'0'})
        changed[part]=E.tostring(tree);rp=posixpath.dirname(part)+'/_rels/'+posixpath.basename(part)+'.rels'
        if rp in z.namelist():
            rels=xml(z.read(rp))
            for relation in list(rels):
                if relation.get('Type','').endswith('/pivotTable'):rels.remove(relation)
            changed[rp]=E.tostring(rels)
    xfs.set('count',str(len(xfs)));changed['xl/styles.xml']=E.tostring(styles);changed['xl/workbook.xml']=E.tostring(book);strip_static_pivots(z,changed,removed_parts);target=root/'pdf-input';target.mkdir();write_parts(z,target/'workbook.xlsx',changed,removed_parts);wb.close()
