"""Narrow, reusable Office codecs and actual-target readback, not an oracle.
Integrated through the authenticated runtime; native Microsoft fidelity is separate.
"""
import hashlib, io, json, os, re, stat, sys, zipfile
from pathlib import Path
import xml.etree.ElementTree as E
import pdfplumber
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from openpyxl import load_workbook, Workbook
from openpyxl.utils.cell import range_boundaries
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, NameObject
from office_preservation import make_word_edit,validate_word_edit
import xlsx_refresh
import flexible_edits

def require(value, code):
    if not value: raise ValueError(code)
def sha(b): return hashlib.sha256(b).hexdigest()
def regular(p):
    s=p.lstat();require(stat.S_ISREG(s.st_mode) and not p.is_symlink(),'OFFICE_FILE_TYPE')
    return p.read_bytes()
def norm(s): return ' '.join(s.split())
def command(file, expected):
    b=regular(Path(file));require(sha(b)==expected,'OFFICE_INPUT_CHANGED');return json.loads(b)

from pdf_fields import field_tree as form_widgets, inherited, validate_values, verify_interactive, verify_flattened,flatten_fields

def form_source(c):
    import base64
    return base64.b64decode(next(s['bytes'] for s in c['sources'] if s['fileId']==c['spec']['template']),validate=True)

def verify_form(p,spec,source):
    r=PdfReader(io.BytesIO(regular(p)));require(not r.is_encrypted,'PDF_ENCRYPTED_UNSUPPORTED')
    if spec['flatten']:verify_flattened(r,source,spec['values'])
    else:verify_interactive(r,spec['values'],source)

def make_form(c,root):
    from pypdf.generic import TextStringObject
    spec=c['spec'];source=form_source(c);r=PdfReader(io.BytesIO(source))
    require(not r.is_encrypted,'PDF_ENCRYPTED_UNSUPPORTED');acro=r.trailer['/Root'].get('/AcroForm',{});acro=acro.get_object() if hasattr(acro,'get_object') else acro
    require('/XFA' not in acro,'PDF_XFA_UNQUALIFIED');fields,widgets=form_widgets(r)
    require(not any(inherited(f,'/FT')=='/Sig' for f in fields.values()),'PDF_SIGNATURE_UNQUALIFIED')
    validate_values(fields,widgets,spec['values'])
    w=PdfWriter();w.clone_document_from_reader(r);values=dict(spec['values'])
    if spec['flatten']:values={n:str(inherited(f,'/V','/Off' if inherited(f,'/FT')=='/Btn' else '')) for n,f in fields.items()}|values
    writable={n:NameObject(v) if inherited(fields[n],'/FT')=='/Btn' else v for n,v in values.items()}
    w.update_page_form_field_values(None,writable,auto_regenerate=False,flatten=False)
    actual,actual_widgets=form_widgets(w)
    for n,v in values.items():
        if inherited(actual[n],'/FT')=='/Btn':actual[n][NameObject('/V')]=NameObject(v)
        elif not actual_widgets[n]:actual[n][NameObject('/V')]=TextStringObject(v)
    verify_interactive(w,values,source)
    if spec['flatten']:flatten_fields(w)
    w.write(root/'form.pdf');verify_form(root/'form.pdf',spec,source)

def make_word(c,root):
    s=c['spec'];d=Document();sec=d.sections[0];sec.page_width=Inches(8.5);sec.page_height=Inches(11)
    sec.top_margin=sec.bottom_margin=Inches(.75);sec.left_margin=sec.right_margin=Inches(.8)
    for name in ['Normal','Title','Heading 1']:
        style=d.styles[name];style.font.name='Helvetica Neue';style.font.color.rgb=RGBColor(0,0,0)
    from docx.oxml.ns import qn
    title_props=d.styles['Title'].element.pPr
    if title_props is not None:
        for border in list(title_props.findall(qn('w:pBdr'))):title_props.remove(border)
    d.styles['Normal'].font.size=Pt(11);d.styles['Normal'].paragraph_format.space_after=Pt(7)
    d.styles['Title'].font.size=Pt(20);d.styles['Heading 1'].font.size=Pt(13)
    d.add_paragraph(s['title'],'Title')
    for section in s['sections']:
        if section['heading']:d.add_heading(section['heading'],level=1)
        for text in section['paragraphs']:d.add_paragraph(text)
    if s.get('table'):
        from docx.oxml import OxmlElement
        t=d.add_table(rows=0,cols=len(s['table'][0]));t.style='Light Shading Accent 1'
        for row in s['table']:
            for cell,text in zip(t.add_row().cells,row):cell.text=text
        repeat=OxmlElement('w:tblHeader');t.rows[0]._tr.get_or_add_trPr().append(repeat)
    if s.get('footer'):sec.footer.paragraphs[0].text=s['footer']
    d.save(root/'report.docx')

def prepare_xlsx(c,root):
    p=root/'workbook.xlsx';src=zipfile.ZipFile(io.BytesIO(regular(p)));out=io.BytesIO();ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for name in src.namelist():
            data=src.read(name)
            if name=='xl/workbook.xml':
                tree=E.fromstring(data);defs=tree.find('{'+ns+'}definedNames')
                if defs is None:
                    defs=E.Element('{'+ns+'}definedNames');before=tree.find('{'+ns+'}calcPr');tree.insert(list(tree).index(before) if before is not None else len(tree),defs)
                for i,s in enumerate(c['spec']['sheets']):
                    node=E.SubElement(defs,'{'+ns+'}definedName',{'name':'_xlnm.Print_Area','localSheetId':str(i)});node.text="'"+s['name'].replace("'","''")+"'!"+s['preview']
                data=E.tostring(tree)
            match=re.fullmatch(r'xl/worksheets/sheet(\d+)\.xml',name)
            if match:
                tree=E.fromstring(data)
                setup=tree.find('{'+ns+'}pageSetup')
                if setup is None:setup=E.SubElement(tree,'{'+ns+'}pageSetup')
                setup.attrib.update({'paperSize':'1','orientation':'landscape','fitToWidth':'1','fitToHeight':'0'})
                props=tree.find('{'+ns+'}sheetPr')
                if props is None:props=E.Element('{'+ns+'}sheetPr');tree.insert(0,props)
                fit=props.find('{'+ns+'}pageSetUpPr')
                if fit is None:fit=E.SubElement(props,'{'+ns+'}pageSetUpPr')
                fit.set('fitToPage','1');data=E.tostring(tree)
            z.writestr(name,data)
    p.write_bytes(out.getvalue())

def make_workbook(c,root):
    # Write OOXML with a distributable codec. A real spreadsheet application
    # calculates formulas afterwards; openpyxl does not evaluate formulas.
    from openpyxl.styles import Font, Alignment
    from openpyxl.utils.cell import get_column_letter,range_boundaries
    from openpyxl.chart import BarChart,Reference
    from openpyxl.drawing.spreadsheet_drawing import TwoCellAnchor,AnchorMarker
    w=Workbook();w.remove(w.active)
    for spec in c['spec']['sheets']:
        s=w.create_sheet(spec['name']);s.sheet_view.showGridLines=False
        for entry in spec['cells']:
            cell=s[entry['address']]
            if 'formula' in entry:cell.value=entry['formula']
            else:
                cell.value=entry['value']
                if isinstance(entry['value'],str):cell.data_type='s'
            cell.font=Font(name='Arial',size=11,color='172B4D')
            cell.alignment=Alignment(vertical='center')
            if entry.get('format'):cell.number_format=entry['format']
        for i,width in enumerate(spec['widths'],1):s.column_dimensions[get_column_letter(i)].width=width
        a,b,x,y=range_boundaries(spec['preview'])
        require((x-a+1)*(y-b+1)<=100000,'XLSX_PREVIEW_TOO_LARGE')
        for row in range(b,y+1):s.row_dimensions[row].height=24
        s.print_area=spec['preview'];s.page_setup.orientation='landscape';s.page_setup.paperSize='1'
        s.page_setup.fitToWidth=1;s.page_setup.fitToHeight=0;s.sheet_properties.pageSetUpPr.fitToPage=True
        if spec.get('chart'):
            chart_spec=spec['chart'];ca,cb,cx,cy=range_boundaries(chart_spec['range'])
            require(cx>ca and cy>cb,'XLSX_CHART_RANGE')
            chart=BarChart();chart.title=chart_spec['title']
            chart.add_data(Reference(s,min_col=ca+1,max_col=cx,min_row=cb,max_row=cy),titles_from_data=True)
            chart.set_categories(Reference(s,min_col=ca,min_row=cb+1,max_row=cy))
            start,end=[range_boundaries(p+':'+p)[:2] for p in chart_spec['position']]
            require(end[0]>start[0] and end[1]>start[1],'XLSX_CHART_POSITION')
            chart.anchor=TwoCellAnchor(_from=AnchorMarker(col=start[0]-1,row=start[1]-1),to=AnchorMarker(col=end[0]-1,row=end[1]-1))
            s.add_chart(chart)
    w.save(root/'workbook.xlsx');w.close()

def normalize_literals(c,root):
    # Calc serializes literal boolean cells as =FALSE()/=TRUE(). Restore their
    # literal OOXML type only after checking the actual recalculated value.
    # Patch the package directly so formula caches/charts are not lost by save.
    p=root/'workbook.xlsx';raw=regular(p);z=zipfile.ZipFile(io.BytesIO(raw));parts=xlsx_refresh.sheet_parts(z);changed={}
    formulas=load_workbook(io.BytesIO(raw),data_only=False);values=load_workbook(io.BytesIO(raw),data_only=True)
    for spec in c['spec']['sheets']:
        for cell in spec['cells']:
            if type(cell.get('value')) is not bool:continue
            name=spec['name'];a=formulas[name][cell['address']];v=values[name][cell['address']]
            require(type(v.value) is bool and v.value is cell['value'],'XLSX_BOOLEAN_VALUE_CHANGED')
            if a.data_type=='f':
                require(a.value==('=TRUE()' if cell['value'] else '=FALSE()'),'XLSX_BOOLEAN_FORMULA_CHANGED')
                part=parts[name];tree=changed.setdefault(part,E.fromstring(z.read(part)))
                node=next(n for n in tree.findall('.//{'+xlsx_refresh.N+'}c') if n.get('r')==cell['address'])
                node.remove(node.find('{'+xlsx_refresh.N+'}f'));node.set('t','b')
    formulas.close();values.close()
    if changed:xlsx_refresh.write_parts(z,p,{n:E.tostring(t) for n,t in changed.items()})

def validate(c,root):
    s=c['spec']
    if s['kind']=='workbook':
        w=load_workbook(io.BytesIO(regular(root/'workbook.xlsx')),data_only=False);v=load_workbook(io.BytesIO(regular(root/'workbook.xlsx')),data_only=True)
        require(w.sheetnames==[x['name'] for x in s['sheets']],'XLSX_SHEETS_CHANGED')
        for sheet in s['sheets']:
            for cell in sheet['cells']:
                actual=w[sheet['name']][cell['address']];cached=v[sheet['name']][cell['address']]
                if 'formula' in cell:
                    require(actual.value==cell['formula'],'XLSX_FORMULA_CHANGED');require(cached.value is not None and cached.data_type!='e','XLSX_FORMULA_UNCALCULATED')
                else:require(xlsx_refresh.same(actual.value,cell['value']) or (cell['value']=='' and actual.value is None),'XLSX_VALUE_CHANGED')
        w.close();v.close()
        from pivot_verify import validate as validate_created_pivots
        validate_created_pivots(c,root/'workbook.xlsx')
    elif s['kind']=='workbook_refresh':xlsx_refresh.validate(c,root)
    elif s['kind']=='word_edit':validate_word_edit(c,root)
    elif s['kind'] in ['word_patch','workbook_edit']:flexible_edits.validate(c,root)
    elif s['kind']=='pdf_pages':flexible_edits.verify_pdf(c,root);return
    elif s['kind']=='word':
        d=Document(io.BytesIO(regular(root/'report.docx')));expected=[s['title']]+[t for section in s['sections'] for t in ([section['heading']] if section['heading'] else [])+section['paragraphs']]
        from docx.oxml.ns import qn
        require(not list(d.styles['Title'].element.iter(qn('w:pBdr'))) and not list(d.paragraphs[0]._p.iter(qn('w:pBdr'))),'WORD_TITLE_BORDER')
        require([p.text for p in d.paragraphs]==expected,'DOCX_TEXT_CHANGED')
        require([[[cell.text for cell in row.cells] for row in t.rows] for t in d.tables]==([s['table']] if s.get('table') else []),'DOCX_TABLE_CHANGED')
    elif s['kind']=='pdf_ocr':
        from pdf_ocr import verify
        verify(c,root);return
    else:verify_form(root/'form.pdf',s,form_source(c));return
    with pdfplumber.open(io.BytesIO(regular(root/('workbook.pdf' if s['kind'].startswith('workbook') else 'report.pdf')))) as pdf:
        require(len(pdf.pages)>0,'PDF_EMPTY')
        for page in pdf.pages:
            require(all(ch['x0']>=-0.5 and ch['x1']<=page.width+.5 and ch['top']>=-.5 and ch['bottom']<=page.height+.5 for ch in page.chars),'PDF_PAGE_OVERFLOW')
        text=norm(' '.join(p.extract_text() or '' for p in pdf.pages))
        if s['kind']=='word':
            for item in expected+[x for row in s.get('table',[]) for x in row]+([s['footer']] if s.get('footer') else []):require(norm(item) in text,'PDF_CONTENT_MISSING')
        elif s['kind']=='word_patch':
            for op in s['operations']:
                if op.get('text','').strip():require(norm(op['text']) in text,'WORD_PATCH_PDF_CONTENT_MISSING')
        elif s['kind']=='workbook_edit':
            require(bool(text),'XLSX_EDIT_PDF_EMPTY')
            book=load_workbook(root/'workbook.xlsx',data_only=True)
            try:
                selected=s.get('pdfSheets',[sheet.title for sheet in book if sheet.sheet_state=='visible'])
                for patch in s['ranges']:
                    if patch['sheet'] not in selected:continue
                    for row in patch['cells']:
                        for cell in row:
                            value=cell.get('value')
                            if isinstance(value,str) and value.strip():require(norm(value) in text,'XLSX_EDIT_PDF_TEXT_MISSING')
            finally:book.close()
        elif s['kind']=='word_edit':
            for edit in s['edits']:
                if edit['replace'].strip():require(norm(edit['replace']) in text,'WORD_EDIT_PDF_CONTENT_MISSING')
        elif s['kind']=='workbook_refresh':
            require(bool(text),'XLSX_REFRESH_PDF_EMPTY')
            if s.get('pdfDecimals') is not None:
                note='Displayed amounts use '+str(s['pdfDecimals'])+' decimal places. Full precision is retained in the editable workbook.'
                require(''.join(note.split()) in ''.join(text.split()),'XLSX_REFRESH_PDF_NOTE_CLIPPED')
        elif s['kind']=='workbook' and s.get('pivots'):
            book=load_workbook(root/'workbook.xlsx',data_only=True)
            try:
                for wanted in s['pivots']:
                    sheet=book[wanted['target']['sheet']];pivot=next(p for p in sheet._pivots if p.name==wanted['name'])
                    a,b,x,y=range_boundaries(pivot.location.ref)
                    # Include every nonblank native text header/label, including
                    # generated grand-total captions outside the old preview.
                    compact=''.join(text.split())
                    for row in sheet.iter_rows(min_row=b,max_row=y,min_col=a,max_col=x):
                        for cell in row:
                            if isinstance(cell.value,str) and cell.value.strip():require(''.join(norm(cell.value).split()) in compact,'OFFICE_PIVOT_PDF_CONTENT_MISSING')
            finally:book.close()

def observe(c):
    out=Path(c['outputRoot']);target=Path(c['path']);require(out.resolve()==out and target.parent==out and target.name=='office-'+c['runId']+'.json','OFFICE_TARGET_SCOPE')
    names={'workbook':['workbook.xlsx','workbook.pdf'],'workbook_refresh':['workbook.xlsx','workbook.pdf'],'word':['report.docx','report.pdf'],'word_edit':['report.docx','report.pdf'],'word_patch':['report.docx','report.pdf'],'workbook_edit':['workbook.xlsx','workbook.pdf'],'pdf_pages':['pages.pdf'],'pdf_form':['form.pdf'],'pdf_ocr':['searchable.pdf','ocr.json']}[c['spec']['kind']]
    try:
        if not target.exists():
            existing=[out/('office-'+c['runId']+'-'+n) for n in names if (out/('office-'+c['runId']+'-'+n)).exists()]
            if existing:
                legacy=Path(c['stageRoot'])/('office-'+sys.argv[3])/'ready.json'
                ready=json.loads(regular(legacy if legacy.exists() else Path(c['stageRoot'])/'work'/'ready.json'))
                for p in existing:
                    f=next(f for f in ready['files'] if f['name']==p.name);require(sha(regular(p))==f['sha256'],'OFFICE_PARTIAL_CONFLICT')
            return dict(version=1,state='absent',artifact=None)
        raw=regular(target);m=json.loads(raw)
        require(type(m['version']) is int and m['version']==1 and m['runId']==c['runId'] and m['inputSha256']==c['inputSha256'] and m['sources']==[{k:s[k] for k in ['fileId','sha256','size']} for s in c['sources']],'OFFICE_MANIFEST_BINDING')
        require([f['name'] for f in m['files']]==['office-'+c['runId']+'-'+n for n in names],'OFFICE_MANIFEST_FILES')
        import tempfile
        coverage=None
        with tempfile.TemporaryDirectory(prefix='pc-office-readback-',dir=c['stageRoot']) as temp:
            for f,n in zip(m['files'],names):
                b=regular(out/f['name']);require(sha(b)==f['sha256'] and len(b)==f['size'],'OFFICE_FILE_CHANGED');(Path(temp)/n).write_bytes(b)
            validate(c,Path(temp))
            if c['spec']['kind']=='workbook_refresh':coverage=json.loads(regular(Path(temp)/'preservation.json'))['pivotOutputChecks']
        return dict(version=1,state='published',artifact=dict(version=1,path=str(target),sha256=sha(raw),inputSha256=c['inputSha256'],files=m['files'],reconciled=True),**({'verificationCoverage':coverage} if coverage is not None else {}))
    except Exception:return dict(version=1,state='conflicting',artifact=None)

if __name__=='__main__':
    mode=sys.argv[1];c=command(sys.argv[2],sys.argv[3])
    if mode=='observe':print(json.dumps(observe(c)));sys.exit(0)
    root=Path(sys.argv[4]);require(root.resolve().is_relative_to(Path(c['stageRoot'])),'OFFICE_STAGE_SCOPE')
    if mode=='word':make_word(c,root)
    elif mode=='word_edit':make_word_edit(c,root)
    elif mode in ['word_patch','workbook_edit','pdf_pages']:flexible_edits.create(c,root)
    elif mode=='finalize-range-edit':flexible_edits.finalize_xlsx(c,root)
    elif mode=='render-range-edit':flexible_edits.render_xlsx(c,root)
    elif mode=='workbook':make_workbook(c,root)
    elif mode=='normalize-literals':normalize_literals(c,root)
    elif mode=='workbook_refresh':xlsx_refresh.prepare(c,root)
    elif mode=='validate-refresh':xlsx_refresh.validate(c,root)
    elif mode=='refresh-render':xlsx_refresh.render_copy(c,root)
    elif mode=='pdf_form':make_form(c,root)
    elif mode=='pdf_ocr':
        from pdf_ocr import create
        create(c,root)
    elif mode=='prepare-xlsx':prepare_xlsx(c,root)
    elif mode=='create-pivots':
        from pivot_create import create
        create(c,root)
    elif mode=='validate-pivot-input':
        from pivot_create import create
        create(c,root,commit=False,direct_fields=True)
    elif mode=='finalize-pivots':
        from pivot_layout import finalize
        finalize(c,root)
    elif mode=='validate':validate(c,root)
    else:raise ValueError('OFFICE_CODEC_MODE')
    print(json.dumps({'version':1,'valid':True}))
