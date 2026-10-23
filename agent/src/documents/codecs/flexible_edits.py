"""Copy-producing edits on frozen sources. No application-private runtimes."""
import io,base64,copy,re,zipfile,math,json,hashlib
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries,get_column_letter
from pypdf import PdfReader,PdfWriter
from pypdf.generic import RectangleObject,NameObject
from office_preservation import package,source_bytes,require,xml,W,NS,SPACE
import xlsx_refresh as X
from source_structure import word_styles

def text(node):
    return ''.join((n.text or '') if n.tag=='{'+W+'}t' else '\t' if n.tag=='{'+W+'}tab' else '\n' if n.tag in ['{'+W+'}br','{'+W+'}cr'] else '' for n in node.iter())

def plain_paragraph(node):
    # Removing a field, bookmark, revision or section break is not a text edit.
    allowed={'p','pPr','r','rPr','t','tab','br','cr'}
    for n in node.iter():
        if any(a.tag in ['{'+W+'}pPr','{'+W+'}rPr'] for a in n.iterancestors()):
            require(n.tag!='{'+W+'}sectPr','WORD_PATCH_SECTION_PROTECTED');continue
        require(n.tag.rsplit('}',1)[-1] in allowed,'WORD_PATCH_COMPLEX_CONTENT')

def set_text(node,value):
    plain_paragraph(node);style=next(iter(node.findall('w:r/w:rPr',NS)),None)
    for child in list(node):
        if child.tag!='{'+W+'}pPr':node.remove(child)
    run=E.SubElement(node,'{'+W+'}r')
    if style is not None:run.append(copy.deepcopy(style))
    for i,line in enumerate(value.split('\n')):
        if i:E.SubElement(run,'{'+W+'}br')
        pieces=line.split('\t')
        for j,piece in enumerate(pieces):
            if j:E.SubElement(run,'{'+W+'}tab')
            t=E.SubElement(run,'{'+W+'}t');t.text=piece;t.set(SPACE,'preserve')

def word_plan(c):
    z=package(source_bytes(c));trees={};pending=[];seen=set()
    require(not any(n.startswith('_xmlsignatures/') for n in z.namelist()),'WORD_PATCH_SIGNED_UNQUALIFIED')
    styles=word_styles(z) if any('styleId' in op or op['action'] in ('insert_before','insert_after') and not op.get('inheritStyle') for op in c['spec']['operations']) else []
    for op in c['spec']['operations']:
        require(not ('styleId' in op and op.get('inheritStyle')),'WORD_PATCH_STYLE_AMBIGUOUS')
        if 'styleId' in op:
            found=[n for n in styles if n['id']==op['styleId']]
            require(len(found)==1 and found[0]['type']=='paragraph','WORD_PATCH_STYLE_UNKNOWN')
        part=op['part'];require(part in z.namelist(),'WORD_PATCH_PART')
        if part not in trees:trees[part]=xml(z.read(part))
        tree=trees[part];container=tree.find('w:body',NS) if part=='word/document.xml' else tree
        require(container is not None,'WORD_PATCH_CONTAINER')
        if op['action']=='set_table_cell':
            tables=container.findall('w:tbl',NS);require(op['table']<len(tables),'WORD_PATCH_TABLE')
            rows=tables[op['table']].findall('w:tr',NS);require(op['row']<len(rows),'WORD_PATCH_ROW')
            cells=rows[op['row']].findall('w:tc',NS);require(op['column']<len(cells),'WORD_PATCH_COLUMN');cell=cells[op['column']]
            require(cell.find('w:tcPr/w:gridSpan',NS) is None and cell.find('w:tcPr/w:vMerge',NS) is None,'WORD_PATCH_MERGED_CELL')
            paragraphs=cell.findall('w:p',NS);require(len(paragraphs)==1 and cell.find('w:tbl',NS) is None,'WORD_PATCH_COMPLEX_CELL')
            node=paragraphs[0];key=(part,'cell',op['table'],op['row'],op['column'])
        else:
            require(op['index']<len(container),'WORD_PATCH_INDEX');node=container[op['index']]
            require(node.tag=='{'+W+'}p','WORD_PATCH_TARGET_TYPE');key=(part,'paragraph',op['index'])
        require(key not in seen,'WORD_PATCH_OVERLAP');seen.add(key)
        require(text(node)==op['expectedText'],'WORD_PATCH_PRECONDITION');plain_paragraph(node)
        chosen=op.get('styleId')
        if chosen is None and op['action'] in ('insert_before','insert_after') and not op.get('inheritStyle'):
            declared=node.find('w:pPr/w:pStyle',NS);base_id=declared.get('{'+W+'}val') if declared is not None else next((s['id'] for s in styles if s['type']=='paragraph' and s['default']),None)
            base=[s for s in styles if s['id']==base_id and s['type']=='paragraph']
            following=base[0]['next'] if len(base)==1 else None
            if following!=base_id and len([s for s in styles if s['id']==following and s['type']=='paragraph'])==1:chosen=following
        pending.append((op,node,chosen))
    # Every target is selected against the same original tree, before insertions.
    for op,node,chosen in pending:
        action=op['action']
        if action in ['replace_paragraph','set_table_cell']:set_text(node,op['text'])
        elif action=='delete_paragraph':node.getparent().remove(node)
        else:
            new=E.Element('{'+W+'}p');props=node.find('w:pPr',NS)
            if chosen is not None:
                # Explicit style selects a fresh paragraph, not the anchor's
                # direct paragraph properties that could override that style.
                props=E.SubElement(new,'{'+W+'}pPr');E.SubElement(props,'{'+W+'}pStyle').set('{'+W+'}val',chosen)
            elif props is not None:new.append(copy.deepcopy(props))
            set_text(new,op['text']);node.addprevious(new) if action=='insert_before' else node.addnext(new)
    return z,{name:E.tostring(tree,xml_declaration=True,encoding='UTF-8',standalone=True) for name,tree in trees.items()}

def xlsx_plan(c):
    raw=source_bytes(c);z=X.guard_source(raw);parts=X.sheet_parts(z);trees={};targets={};book=load_workbook(io.BytesIO(raw),data_only=False)
    try:
        require(not any(s._pivots for s in book),'XLSX_RANGE_PIVOT_REQUIRES_REFRESH_PROFILE')
        for spec in c['spec']['ranges']:
            name=spec['sheet'];require(name in parts,'XLSX_EDIT_SHEET')
            a,b,x,y=range_boundaries(spec['range']);require(1<=a<=x<=16384 and 1<=b<=y<=1048576,'XLSX_EDIT_RANGE')
            require(len(spec['cells'])==y-b+1 and all(len(row)==x-a+1 for row in spec['cells']),'XLSX_EDIT_SHAPE')
            for row,cells in enumerate(spec['cells'],b):
                for col,value in enumerate(cells,a):
                    address=get_column_letter(col)+str(row);key=(name,address)
                    require(key not in targets,'XLSX_EDIT_OVERLAP');require(len(targets)<4000,'XLSX_EDIT_CELL_LIMIT')
                    for merged in book[name].merged_cells.ranges:
                        if address in merged:require(address==merged.start_cell.coordinate,'XLSX_EDIT_MERGED_CELL')
                    if 'formula' in value:require(not re.search(r'\b(?:WEBSERVICE|RTD|DDE)\s*\(|\[[^\]]+\]',value['formula'],re.I),'XLSX_EDIT_EXTERNAL_FORMULA')
                    targets[key]=value
        for name,part in parts.items():
            tree=xml(z.read(part));trees[part]=tree
            # Normal formulas can carry calculation flags (Calc itself writes
            # aca="false"). Attributes alone do not imply an array/shared
            # formula. Preserve ordinary metadata while refusing range/shared
            # structures that this cell patcher cannot safely rewrite.
            require(all(f.get('t','normal')=='normal' and 'ref' not in f.attrib and 'si' not in f.attrib for f in tree.findall('.//{'+X.N+'}f')),'XLSX_EDIT_ARRAY_SHARED_UNQUALIFIED')
        for (name,address),value in targets.items():
            tree=trees[parts[name]];data=tree.find('{'+X.N+'}sheetData');require(data is not None,'XLSX_EDIT_SHEET_DATA')
            col,row=range_boundaries(address)[:2];r=next((r for r in data if int(r.get('r'))==row),None)
            if r is None:
                r=E.Element('{'+X.N+'}row',r=str(row));pos=next((i for i,n in enumerate(data) if int(n.get('r'))>row),len(data));data.insert(pos,r)
            cell=next((n for n in r if n.get('r')==address),None)
            if cell is None:
                cell=E.Element('{'+X.N+'}c',r=address);pos=next((i for i,n in enumerate(r) if range_boundaries(n.get('r'))[0]>col),len(r));r.insert(pos,cell)
            for child in list(cell):
                if child.tag in ['{'+X.N+'}f','{'+X.N+'}v','{'+X.N+'}is']:cell.remove(child)
            cell.attrib.pop('t',None)
            if 'formula' in value:E.SubElement(cell,'{'+X.N+'}f').text=value['formula'][1:]
            else:
                v=value['value']
                if isinstance(v,str):cell.set('t','inlineStr');E.SubElement(E.SubElement(cell,'{'+X.N+'}is'),'{'+X.N+'}t',{SPACE:'preserve'}).text=v
                elif type(v) is bool:cell.set('t','b');E.SubElement(cell,'{'+X.N+'}v').text='1' if v else '0'
                elif v is not None:E.SubElement(cell,'{'+X.N+'}v').text=str(v)
            dimension=tree.find('{'+X.N+'}dimension')
            if dimension is not None:tree.remove(dimension) # Readers calculate actual bounds; never leave a stale dimension.
        changed={n:E.tostring(t) for n,t in trees.items()}
        # A stale calcChain can reference removed/new formulas. Remove its exact
        # package relationships; request normal recalculation on open.
        removed=[];rels=xml(z.read('xl/_rels/workbook.xml.rels'))
        for rel in list(rels):
            if rel.get('Type','').endswith('/calcChain'):
                import posixpath
                target=rel.get('Target');removed.append(target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/'+target));rels.remove(rel)
        if removed:
            changed['xl/_rels/workbook.xml.rels']=E.tostring(rels);types=xml(z.read('[Content_Types].xml'))
            for node in list(types):
                if node.get('PartName','').lstrip('/') in removed:types.remove(node)
            changed['[Content_Types].xml']=E.tostring(types)
        tree=xml(z.read('xl/workbook.xml'));calc=tree.find('{'+X.N+'}calcPr')
        if calc is None:calc=E.SubElement(tree,'{'+X.N+'}calcPr')
        calc.attrib.update({'calcMode':'auto','fullCalcOnLoad':'1','forceFullCalc':'1'});changed['xl/workbook.xml']=E.tostring(tree)
        return z,changed,removed,targets
    finally:book.close()

def finalize_xlsx(c,root):
    z,changed,removed,targets=xlsx_plan(c);recalculated=(root/'workbook.xlsx').read_bytes();actual=package(recalculated);parts=X.sheet_parts(z);nativeparts=X.sheet_parts(actual)
    require(list(parts)==list(nativeparts),'XLSX_EDIT_SHEETS_CHANGED')
    formulas=load_workbook(io.BytesIO(recalculated),data_only=False);values=load_workbook(io.BytesIO(recalculated),data_only=True)
    try:
        for (sheet,address),wanted in targets.items():
            cell=formulas[sheet][address];cached=values[sheet][address]
            if 'formula' in wanted:require(cell.value==wanted['formula'] and cached.value is not None and cached.data_type!='e','XLSX_EDIT_FORMULA_UNCALCULATED')
            else:require(X.same(cached.value,wanted['value']) or wanted['value']=='' and cached.value is None,'XLSX_EDIT_VALUE_CHANGED')
        for name,part in parts.items():
            tree=xml(changed.get(part,z.read(part)));native=xml(actual.read(nativeparts[name]));nativecells={n.get('r'):n for n in native.findall('.//{'+X.N+'}sheetData/{'+X.N+'}row/{'+X.N+'}c')}
            for cell in tree.findall('.//{'+X.N+'}sheetData/{'+X.N+'}row/{'+X.N+'}c'):
                formula=cell.find('{'+X.N+'}f')
                if formula is None:continue
                address=cell.get('r');observed=nativecells.get(address);require(observed is not None,'XLSX_EDIT_FORMULA_MISSING');f=observed.find('{'+X.N+'}f');v=observed.find('{'+X.N+'}v')
                require(f is not None and f.text==formula.text and v is not None and observed.get('t')!='e','XLSX_EDIT_FORMULA_UNCALCULATED')
                old=cell.find('{'+X.N+'}v')
                if old is not None:cell.remove(old)
                cell.append(copy.deepcopy(v))
                if observed.get('t'):cell.set('t',observed.get('t'))
                else:cell.attrib.pop('t',None)
            changed[part]=E.tostring(tree)
        # Freeze the actual renderer-produced workbook before publication. A
        # hash-valid final package with invented formula caches is not enough.
        with (root/'calculated.xlsx').open('xb') as output:output.write(recalculated)
        with (root/'calculation.json').open('x') as output:json.dump({'version':1,'inputSha256':c['inputSha256'],'sha256':hashlib.sha256(recalculated).hexdigest()},output)
        X.write_parts(z,root/'workbook.xlsx',changed,removed)
    finally:formulas.close();values.close()

def validate(c,root):
    if c['spec']['kind']=='word_patch':
        z,changed=word_plan(c);actual=package((root/'report.docx').read_bytes());require(z.namelist()==actual.namelist(),'WORD_PATCH_PART_SET')
        for name in z.namelist():require(actual.read(name)==changed.get(name,z.read(name)),'WORD_PATCH_PRESERVATION')
        return
    z,changed,removed,targets=xlsx_plan(c);actual=package((root/'workbook.xlsx').read_bytes())
    oracle=root
    if not (oracle/'calculation.json').exists():
        from pathlib import Path
        state=Path(c['stageRoot'])/'work';ready=json.loads((state/'ready.json').read_bytes());directory=ready['directory']
        require(Path(directory).name==directory,'XLSX_CALCULATION_SCOPE');oracle=state/directory
    require(not (oracle/'calculation.json').is_symlink() and not (oracle/'calculated.xlsx').is_symlink(),'XLSX_CALCULATION_SCOPE')
    record=json.loads((oracle/'calculation.json').read_bytes());backend=(oracle/'calculated.xlsx').read_bytes()
    require(record=={'version':1,'inputSha256':c['inputSha256'],'sha256':hashlib.sha256(backend).hexdigest()},'XLSX_CALCULATION_BINDING')
    observed_values=load_workbook(io.BytesIO((root/'workbook.xlsx').read_bytes()),data_only=True)
    backend_values=load_workbook(io.BytesIO(backend),data_only=True)
    try:
        for sheet,part in X.sheet_parts(z).items():
            planned=xml(changed.get(part,z.read(part)))
            for cell in planned.findall('.//{'+X.N+'}sheetData/{'+X.N+'}row/{'+X.N+'}c'):
                if cell.find('{'+X.N+'}f') is not None:
                    address=cell.get('r');require(X.same(observed_values[sheet][address].value,backend_values[sheet][address].value),'XLSX_EDIT_CACHE_CONTRADICTS_ENGINE')
    finally:observed_values.close();backend_values.close()
    require([n for n in z.namelist() if n not in removed]==actual.namelist(),'XLSX_EDIT_PART_SET')
    for name in actual.namelist():
        wanted=changed.get(name,z.read(name));observed=actual.read(name)
        if name in X.sheet_parts(z).values():
            a,b=xml(wanted),xml(observed)
            for tree in [a,b]:
                for cell in tree.findall('.//{'+X.N+'}sheetData/{'+X.N+'}row/{'+X.N+'}c'):
                    if cell.find('{'+X.N+'}f') is not None:
                        v=cell.find('{'+X.N+'}v')
                        if tree is b:require(v is not None and cell.get('t')!='e','XLSX_EDIT_FORMULA_UNCALCULATED')
                        if v is not None:cell.remove(v)
                        cell.attrib.pop('t',None)
            require(E.tostring(a)==E.tostring(b),'XLSX_EDIT_CELL_PRESERVATION')
        else:require(wanted==observed,'XLSX_EDIT_PACKAGE_PRESERVATION')

def render_xlsx(c,root):
    """A static, wrapped PDF view; the editable source layout stays intact."""
    book=load_workbook(root/'workbook.xlsx',data_only=True)
    try:
        selected=c['spec'].get('pdfSheets',[s.title for s in book if s.sheet_state=='visible'])
        require(selected and len(set(selected))==len(selected) and all(n in book.sheetnames for n in selected),'XLSX_EDIT_PDF_SHEETS')
        report=copy.deepcopy(c);report['spec']['pdfSheets']=selected;X.render_copy(report,root)
        file=root/'pdf-input'/'workbook.xlsx';z=package(file.read_bytes());parts=X.sheet_parts(z);styles=xml(z.read('xl/styles.xml'));xfs=styles.find('{'+X.N+'}cellXfs');new_styles={};changed={}
        for name in selected:
            part=parts[name];tree=xml(z.read(part))
            for row in tree.findall('{'+X.N+'}sheetData/{'+X.N+'}row'):
                lines=1
                for cell in row:
                    address=cell.get('r');value=book[name][address].value
                    if not isinstance(value,str):continue
                    base=int(cell.get('s','0'))
                    if base not in new_styles:
                        style=copy.deepcopy(xfs[base]);alignment=style.find('{'+X.N+'}alignment')
                        if alignment is None:alignment=E.SubElement(style,'{'+X.N+'}alignment')
                        alignment.set('wrapText','1');style.set('applyAlignment','1');new_styles[base]=len(xfs);xfs.append(style)
                    cell.set('s',str(new_styles[base]));lines=max(lines,sum(max(1,math.ceil(len(line)/14)) for line in value.split('\n')))
                row.set('ht',str(min(409,22*lines)));row.set('customHeight','1')
            changed[part]=E.tostring(tree)
        xfs.set('count',str(len(xfs)));changed['xl/styles.xml']=E.tostring(styles);X.write_parts(z,file,changed)
    finally:book.close()

def pdf_sources(c):
    names=[c['spec']['template']]+c['spec']['additionalTemplates'];result=[]
    for name in names:
        source=next(s for s in c['sources'] if s['fileId']==name);r=PdfReader(io.BytesIO(base64.b64decode(source['bytes'],validate=True)))
        require(not r.is_encrypted,'PDF_PAGES_ENCRYPTED_UNQUALIFIED')
        require(not r.trailer['/Root'].get('/AcroForm'),'PDF_PAGES_FORM_UNQUALIFIED')
        require(not r.trailer['/Root'].get('/Perms'),'PDF_PAGES_SIGNATURE_UNQUALIFIED')
        for page in r.pages:
            require(not any(a.get_object().get('/Subtype')=='/Widget' for a in page.get('/Annots',[])),'PDF_PAGES_FORM_UNQUALIFIED')
        result.append(r)
    return result

def source_page(sources,op):
    require(op['source']<len(sources),'PDF_PAGES_SOURCE');r=sources[op['source']];require(op['page']<len(r.pages),'PDF_PAGES_INDEX');return r.pages[op['page']]

def geometry(page,op):
    box=list(map(float,page.cropbox));crop=op.get('crop',box);media=list(map(float,page.mediabox))
    require(media[0]<=crop[0]<crop[2]<=media[2] and media[1]<=crop[1]<crop[3]<=media[3],'PDF_PAGES_CROP')
    return crop,(page.rotation+op['clockwise'])%360

def create_pdf(c,root):
    sources=pdf_sources(c);writer=PdfWriter()
    for op in c['spec']['pages']:
        original=source_page(sources,op);crop,rotation=geometry(original,op);page=writer.add_page(original)
        page.cropbox=RectangleObject(crop);page.rotation=rotation
    writer.write(root/'pages.pdf');verify_pdf(c,root)

def verify_pdf(c,root):
    sources=pdf_sources(c);actual=PdfReader(root/'pages.pdf');require(len(actual.pages)==len(c['spec']['pages']),'PDF_PAGES_COUNT')
    for op,page in zip(c['spec']['pages'],actual.pages):
        original=source_page(sources,op);crop,rotation=geometry(original,op)
        require(list(map(float,page.mediabox))==list(map(float,original.mediabox)) and list(map(float,page.cropbox))==crop and page.rotation%360==rotation,'PDF_PAGES_GEOMETRY')
        a,b=original.get_contents(),page.get_contents()
        require((a.get_data() if a is not None else b'')==(b.get_data() if b is not None else b''),'PDF_PAGES_CONTENT')
        require(page.extract_text()==original.extract_text(),'PDF_PAGES_TEXT')
    # Independent PDFium transforms/rendering check resources as well as page
    # streams: unchanged text cannot conceal a swapped image/font resource.
    import pypdfium2 as pdfium
    doc=pdfium.PdfDocument(str(root/'pages.pdf'))
    try:
        for i,op in enumerate(c['spec']['pages']):
            page=doc[i];name=([c['spec']['template']]+c['spec']['additionalTemplates'])[op['source']]
            raw=base64.b64decode(next(s['bytes'] for s in c['sources'] if s['fileId']==name),validate=True)
            source=pdfium.PdfDocument(raw);expected=source[op['page']]
            try:
                crop,rotation=geometry(source_page(sources,op),op);expected.set_cropbox(*crop);expected.set_rotation(rotation)
                w,h=page.get_size();require(w*h<=16000000,'PDF_PAGES_PIXEL_LIMIT')
                a=page.render(scale=1);b=expected.render(scale=1)
                try:
                    x,y=a.to_pil(),b.to_pil();require(x.size==y.size and x.tobytes()==y.tobytes(),'PDF_PAGES_VISUAL_CHANGED')
                finally:a.close();b.close()
            finally:page.close();expected.close();source.close()
    finally:doc.close()

def create(c,root):
    kind=c['spec']['kind']
    if kind=='pdf_pages':create_pdf(c,root)
    elif kind=='word_patch':z,changed=word_plan(c);X.write_parts(z,root/'report.docx',changed)
    elif kind=='workbook_edit':z,changed,removed,_=xlsx_plan(c);X.write_parts(z,root/'workbook.xlsx',changed,removed)
