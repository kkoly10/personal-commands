"""Narrow, reusable Office codecs and actual-target readback, not an oracle.
Integrated through the authenticated runtime; native Microsoft fidelity is separate.
"""
import hashlib, io, json, os, re, stat, sys, zipfile
from pathlib import Path
import xml.etree.ElementTree as E
import pdfplumber
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from openpyxl import load_workbook
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, NameObject
from office_preservation import make_word_edit,validate_word_edit
import xlsx_refresh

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
                else:require(actual.value==cell['value'] or (cell['value']=='' and actual.value is None),'XLSX_VALUE_CHANGED')
        w.close();v.close()
    elif s['kind']=='workbook_refresh':xlsx_refresh.validate(c,root)
    elif s['kind']=='word_edit':validate_word_edit(c,root)
    elif s['kind']=='word':
        d=Document(io.BytesIO(regular(root/'report.docx')));expected=[s['title']]+[t for section in s['sections'] for t in ([section['heading']] if section['heading'] else [])+section['paragraphs']]
        from docx.oxml.ns import qn
        require(not list(d.styles['Title'].element.iter(qn('w:pBdr'))) and not list(d.paragraphs[0]._p.iter(qn('w:pBdr'))),'WORD_TITLE_BORDER')
        require([p.text for p in d.paragraphs]==expected,'DOCX_TEXT_CHANGED')
        require([[[cell.text for cell in row.cells] for row in t.rows] for t in d.tables]==([s['table']] if s.get('table') else []),'DOCX_TABLE_CHANGED')
    else:verify_form(root/'form.pdf',s,form_source(c));return
    with pdfplumber.open(io.BytesIO(regular(root/('workbook.pdf' if s['kind'].startswith('workbook') else 'report.pdf')))) as pdf:
        require(len(pdf.pages)>0,'PDF_EMPTY')
        for page in pdf.pages:
            require(all(ch['x0']>=-0.5 and ch['x1']<=page.width+.5 and ch['top']>=-.5 and ch['bottom']<=page.height+.5 for ch in page.chars),'PDF_PAGE_OVERFLOW')
        text=norm(' '.join(p.extract_text() or '' for p in pdf.pages))
        if s['kind']=='word':
            for item in expected+[x for row in s.get('table',[]) for x in row]+([s['footer']] if s.get('footer') else []):require(norm(item) in text,'PDF_CONTENT_MISSING')
        elif s['kind']=='word_edit':
            for edit in s['edits']:
                if edit['replace'].strip():require(norm(edit['replace']) in text,'WORD_EDIT_PDF_CONTENT_MISSING')
        elif s['kind']=='workbook_refresh':require(bool(text),'XLSX_REFRESH_PDF_EMPTY')

def observe(c):
    out=Path(c['outputRoot']);target=Path(c['path']);require(out.resolve()==out and target.parent==out and target.name=='office-'+c['runId']+'.json','OFFICE_TARGET_SCOPE')
    names={'workbook':['workbook.xlsx','workbook.pdf'],'workbook_refresh':['workbook.xlsx','workbook.pdf'],'word':['report.docx','report.pdf'],'word_edit':['report.docx','report.pdf'],'pdf_form':['form.pdf']}[c['spec']['kind']]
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
        with tempfile.TemporaryDirectory(prefix='pc-office-readback-',dir=c['stageRoot']) as temp:
            for f,n in zip(m['files'],names):
                b=regular(out/f['name']);require(sha(b)==f['sha256'] and len(b)==f['size'],'OFFICE_FILE_CHANGED');(Path(temp)/n).write_bytes(b)
            validate(c,Path(temp))
        return dict(version=1,state='published',artifact=dict(version=1,path=str(target),sha256=sha(raw),inputSha256=c['inputSha256'],files=m['files'],reconciled=True))
    except Exception:return dict(version=1,state='conflicting',artifact=None)

if __name__=='__main__':
    mode=sys.argv[1];c=command(sys.argv[2],sys.argv[3])
    if mode=='observe':print(json.dumps(observe(c)));sys.exit(0)
    root=Path(sys.argv[4]);require(root.resolve().is_relative_to(Path(c['stageRoot'])),'OFFICE_STAGE_SCOPE')
    if mode=='word':make_word(c,root)
    elif mode=='word_edit':make_word_edit(c,root)
    elif mode=='workbook_refresh':xlsx_refresh.prepare(c,root)
    elif mode=='validate-refresh':xlsx_refresh.validate(c,root)
    elif mode=='refresh-render':xlsx_refresh.render_copy(c,root)
    elif mode=='pdf_form':make_form(c,root)
    elif mode=='prepare-xlsx':prepare_xlsx(c,root)
    elif mode=='validate':validate(c,root)
    else:raise ValueError('OFFICE_CODEC_MODE')
    print(json.dumps({'version':1,'valid':True}))
