"""Searchable copies using native OCR and the existing immutable document worker.

Visible source pages are retained. The audit is recognition evidence, not a
claim that native OCR transcribed arbitrary source text correctly.
"""
import base64,hashlib,io,json,os,sys,tempfile,uuid
from pathlib import Path
from pypdf import PdfReader,PdfWriter,Transformation
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import reportlab
sys.path.insert(0,str(Path(__file__).parents[1]))
from read import read as read_document
from ocr import normalized_image,render_pdf_page,validate_native,MAX_PIXELS

MAX_PAGES=20
def require(ok,code):
    if not ok:raise ValueError(code)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def norm(text):return ' '.join(text.split())
def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False)
def frozen(c):
    p=Path(c['stageRoot'])/'ocr-native-capture.json'
    require(p.is_file() and not p.is_symlink(),'DOCUMENT_OCR_CAPTURE_MISSING')
    record=json.loads(p.read_bytes());require(record.get('inputSha256')==c['inputSha256'],'DOCUMENT_OCR_CAPTURE_BINDING')
    return record['audit']
def freeze(c,audit):
    capture=Path(c['stageRoot'])/'ocr-native-capture.json';tmp=capture.with_name(capture.name+'.'+uuid.uuid4().hex+'.tmp')
    data=canonical({'inputSha256':c['inputSha256'],'audit':audit}).encode('ascii')
    try:
        with tmp.open('xb') as f:f.write(data);f.flush();os.fsync(f.fileno())
        try:os.link(tmp,capture)
        except FileExistsError:require(canonical(frozen(c))==canonical(audit),'DOCUMENT_OCR_CAPTURE_CHANGED')
    finally:tmp.unlink(missing_ok=True)
def source(c,root):
    s=next(s for s in c['sources'] if s['fileId']==c['spec']['template'])
    raw=base64.b64decode(s['bytes'],validate=True)
    require(sha(raw)==s['sha256'] and len(raw)==s['size'],'DOCUMENT_OCR_SOURCE_BINDING')
    kind=Path(s['fileId']).suffix.lower()[1:]
    require(kind in ('pdf','png','jpg','jpeg','tif','tiff'),'DOCUMENT_OCR_EXPORT_FORMAT')
    p=root/('source.'+kind);p.write_bytes(raw)
    return p,raw,kind,s

def original(c,p,raw,kind,root):
    """Prepare a baseline without any recognized text or OCR report input."""
    if kind=='pdf':
        r=PdfReader(io.BytesIO(raw));require(not r.is_encrypted,'DOCUMENT_ENCRYPTED_UNSUPPORTED')
        require(0<len(r.pages)<=MAX_PAGES,'DOCUMENT_OCR_EXPORT_PAGE_LIMIT')
        require(not any(f.get('/FT')=='/Sig' for f in (r.get_fields() or {}).values()),'DOCUMENT_OCR_SIGNED_PDF_UNQUALIFIED')
        require(all(float(page.get('/UserUnit',1))==1 for page in r.pages),'DOCUMENT_OCR_PAGE_UNITS_UNQUALIFIED')
        w=PdfWriter();w.clone_document_from_reader(r)
        for page in w.pages:page.transfer_rotation_to_content()
        return w,p,len(w.pages)
    from PIL import Image
    from reportlab.lib.utils import ImageReader
    with Image.open(p) as im:count=getattr(im,'n_frames',1)
    require(0<count<=MAX_PAGES,'DOCUMENT_OCR_EXPORT_PAGE_LIMIT')
    baseline=root/'raster-source.pdf';canvas=Canvas(str(baseline))
    for i in range(count):
        normalized,(width,height)=normalized_image(p,root,i)
        width=width*72/c['spec']['dpi'];height=height*72/c['spec']['dpi']
        canvas.setPageSize((width,height));canvas.drawImage(ImageReader(str(normalized)),0,0,width,height);canvas.showPage()
    canvas.save();w=PdfWriter();w.clone_document_from_reader(PdfReader(baseline))
    return w,baseline,count

def font_for(text):
    # ReportLab ships this freely redistributable TrueType font. Check every
    # codepoint; never turn unsupported scripts into replacement characters.
    name='PCOCRVera'
    if name not in pdfmetrics.getRegisteredFontNames():pdfmetrics.registerFont(TTFont(name,str(Path(reportlab.__file__).parent/'fonts/Vera.ttf')))
    font=pdfmetrics.getFont(name)
    require(all(ord(ch) in font.face.charToGlyph for ch in text if not ch.isspace()),'DOCUMENT_OCR_EXPORT_GLYPH_UNAVAILABLE')
    return name

def source_quad(evidence,line):
    rotation=evidence.get('appliedRotation',0)
    require(rotation in (0,90,180,270),'DOCUMENT_OCR_PAGE_ROTATION_INVALID')
    transforms={0:lambda x,y:(x,y),90:lambda x,y:(y,1-x),180:lambda x,y:(1-x,1-y),270:lambda x,y:(1-y,x)}
    return [transforms[rotation](x,y) for x,y in line['quadrilateral']]

def overlay(page,evidence):
    if not evidence.get('ocrPerformed'):return
    require(evidence.get('ocrComplete') is True,'DOCUMENT_OCR_EXPORT_INCOMPLETE')
    if not any(line['text'].strip() for line in evidence['lines']):return
    width=float(page.cropbox.width);height=float(page.cropbox.height)
    out=io.BytesIO();canvas=Canvas(out,pagesize=(width,height));font=font_for(evidence['rawText'])
    for line in evidence['lines']:
        text=line['text']
        if not text:continue
        x,y,w,h=line['bounds'];require(w>0 and h>0 and not line.get('geometryClipped'),'DOCUMENT_OCR_EXPORT_GEOMETRY')
        quad=source_quad(evidence,line);tl,tr,br,bl=[(a*width,(1-b)*height) for a,b in quad]
        ux,uy=br[0]-bl[0],br[1]-bl[1];vx,vy=tl[0]-bl[0],tl[1]-bl[1]
        advance=pdfmetrics.stringWidth(text,font,.8)
        require(advance>0,'DOCUMENT_OCR_EXPORT_GEOMETRY')
        canvas.saveState();canvas.transform(ux,uy,vx,vy,bl[0],bl[1])
        obj=canvas.beginText(0,.2);obj.setTextRenderMode(3);obj.setFont(font,.8)
        obj.setHorizScale(100/advance);obj.textLine(text);canvas.drawText(obj);canvas.restoreState()
    canvas.save();layer=PdfReader(out).pages[0]
    page.merge_transformed_page(layer,Transformation().translate(float(page.cropbox.left),float(page.cropbox.bottom)),expand=False)

def create(c,root):
    with tempfile.TemporaryDirectory(prefix='ocr-work-',dir=root) as tmp:
        work=Path(tmp);p,raw,kind,s=source(c,work);w,baseline,count=original(c,p,raw,kind,work)
        rotations=c['spec'].get('pageRotations',[])
        require(len({r['page'] for r in rotations})==len(rotations) and all(r['page']<count for r in rotations),'DOCUMENT_OCR_PAGE_ROTATION_INVALID')
        capture=Path(c['stageRoot'])/'ocr-native-capture.json'
        if capture.exists():audit=frozen(c)
        else:
            data=read_document({'capturedPath':str(p),'sha256':s['sha256'],'format':kind,'offset':0,'length':count,'ocr':'auto','ocrLanguage':c['spec']['language'],'ocrDpi':c['spec']['dpi'],'pageRotations':{r['page']:r['clockwise'] for r in rotations}})
            require(data.get('completeTextExtraction') is True and len(data['pages'])==count,'DOCUMENT_OCR_EXPORT_INCOMPLETE')
            audit={'version':1,'profile':'native-ocr-original-visuals-invisible-text','sourceSha256':s['sha256'],'sourceSize':s['size'],
                   'sourceFormat':kind,'language':c['spec']['language'],'dpi':c['spec']['dpi'],'pageRotations':rotations,'totalPages':count,
                   'accuracyVerified':False,'reviewRecommended':True,'pages':data['pages']}
            # Freeze the observed native payload BEFORE any destination effect.
            # Retry and readback never choose a different transcription.
            freeze(c,audit)
        for page,evidence in zip(w.pages,audit['pages']):overlay(page,evidence)
        with (root/'searchable.pdf').open('xb') as f:w.write(f)
        with (root/'ocr.json').open('x',encoding='utf-8') as f:json.dump(audit,f,ensure_ascii=True,allow_nan=False)
    verify(c,root)

def visual_hashes(file):
    import pypdfium2 as pdfium
    pdf=pdfium.PdfDocument(file);result=[]
    try:
        for i in range(len(pdf)):
            page=pdf[i]
            try:
                width,height=page.get_size();require(width>0 and height>0 and width*height<=MAX_PIXELS,'DOCUMENT_OCR_PIXEL_LIMIT')
                bitmap=page.render(scale=1)
                try:
                    image=bitmap.to_pil().convert('RGB');result.append((image.size,sha(image.tobytes())))
                finally:bitmap.close()
            finally:page.close()
    finally:pdf.close()
    return result

def verify_geometry(baseline,result,audit):
    import pdfplumber
    raw=io.BytesIO();baseline.write(raw);raw.seek(0)
    with pdfplumber.open(raw) as original,pdfplumber.open(result) as actual:
        for i,(before,after,evidence) in enumerate(zip(original.pages,actual.pages,audit['pages'])):
            old=before.chars;new=after.chars
            require(len(new)>=len(old),'DOCUMENT_OCR_ORIGINAL_TEXT_CHANGED')
            for a,b in zip(old,new):
                require(a['text']==b['text'] and all(abs(a[k]-b[k])<.05 for k in ('x0','x1','y0','y1')),'DOCUMENT_OCR_ORIGINAL_TEXT_CHANGED')
            chars=new[len(old):];cursor=0
            if evidence.get('ocrPerformed'):
                page=baseline.pages[i];width=float(page.cropbox.width);height=float(page.cropbox.height)
                for line in evidence['lines']:
                    if not line['text'].strip():continue
                    segment=chars[cursor:cursor+len(line['text'])];cursor+=len(line['text'])
                    require(''.join(ch['text'] for ch in segment)==line['text'],'DOCUMENT_OCR_TEXT_GEOMETRY_CHANGED')
                    quad=source_quad(evidence,line);x=min(a for a,b in quad);y=min(b for a,b in quad);w=max(a for a,b in quad)-x;h=max(b for a,b in quad)-y
                    left=float(page.cropbox.left)+x*width;right=left+w*width;bottom=float(page.cropbox.bottom)+(1-y-h)*height;top=bottom+h*height
                    tolerance=max(.5,h*height*.25)
                    require(segment and all(ch['x0']>=left-.5 and ch['x1']<=right+.5 and ch['y0']>=bottom-tolerance and ch['y1']<=top+tolerance for ch in segment),'DOCUMENT_OCR_TEXT_GEOMETRY_CHANGED')
                    tl,tr,br,bl=[(float(page.cropbox.left)+a*width,float(page.cropbox.bottom)+(1-b)*height) for a,b in quad]
                    expected=(bl[0]+.2*(tl[0]-bl[0]),bl[1]+.2*(tl[1]-bl[1]));matrix=segment[0]['matrix']
                    require(abs(matrix[4]-expected[0])<=.5 and abs(matrix[5]-expected[1])<=.5,'DOCUMENT_OCR_TEXT_GEOMETRY_CHANGED')
                    ux,uy=br[0]-bl[0],br[1]-bl[1];denom=(ux*ux+uy*uy)**.5;actual_denom=(matrix[0]**2+matrix[1]**2)**.5
                    require(denom>0 and actual_denom>0 and abs(matrix[0]/actual_denom-ux/denom)<.001 and abs(matrix[1]/actual_denom-uy/denom)<.001,'DOCUMENT_OCR_TEXT_GEOMETRY_CHANGED')
            require(cursor==len(chars),'DOCUMENT_OCR_UNEXPECTED_TEXT_LAYER')

def verify(c,root):
    """Actual-source + actual-target readback. No recognition rerun on retries."""
    audit=json.loads((root/'ocr.json').read_bytes());result=PdfReader(root/'searchable.pdf')
    require(canonical(audit)==canonical(frozen(c)),'DOCUMENT_OCR_CAPTURE_CHANGED')
    with tempfile.TemporaryDirectory(prefix='ocr-check-',dir=root) as tmp:
        work=Path(tmp);p,raw,kind,s=source(c,work);baseline,visible,count=original(c,p,raw,kind,work)
        require(type(audit.get('version')) is int and audit['version']==1 and audit.get('profile')=='native-ocr-original-visuals-invisible-text','DOCUMENT_OCR_AUDIT_INVALID')
        require(audit.get('sourceSha256')==s['sha256'] and type(audit.get('sourceSize')) is int and audit['sourceSize']==len(raw) and audit.get('sourceFormat')==kind,'DOCUMENT_OCR_SOURCE_BINDING')
        require(audit.get('language')==c['spec']['language'] and type(audit.get('dpi')) is int and audit['dpi']==c['spec']['dpi'],'DOCUMENT_OCR_AUDIT_INVALID')
        require(audit.get('pageRotations')==c['spec'].get('pageRotations',[]),'DOCUMENT_OCR_PAGE_ROTATION_INVALID')
        require(audit.get('accuracyVerified') is False and audit.get('reviewRecommended') is True,'DOCUMENT_OCR_ACCURACY_CLAIM')
        require(type(audit.get('totalPages')) is int and audit['totalPages']==count==len(result.pages) and type(audit.get('pages')) is list and len(audit['pages'])==count,'DOCUMENT_OCR_PAGE_OMITTED')
        truth=read_document({'capturedPath':str(p),'sha256':s['sha256'],'format':kind,'length':count,'ocr':'never'})
        for i,(page,evidence,original_page) in enumerate(zip(result.pages,audit['pages'],truth['pages'])):
            require(type(evidence.get('index')) is int and evidence['index']==i,'DOCUMENT_OCR_PAGE_OMITTED')
            digital=original_page['text']
            if evidence.get('ocrPerformed'):
                require(type(evidence.get('width')) is int and type(evidence.get('height')) is int,'DOCUMENT_OCR_AUDIT_INVALID')
                validate_native(evidence,evidence['width'],evidence['height'],c['spec']['language'])
                image=render_pdf_page(str(p),i,work,c['spec']['dpi']) if kind=='pdf' else p
                rotation=next((r['clockwise'] for r in c['spec'].get('pageRotations',[]) if r['page']==i),0)
                require(evidence.get('appliedRotation')==rotation,'DOCUMENT_OCR_PAGE_ROTATION_INVALID')
                normalized,(width,height)=normalized_image(image,work,0 if kind=='pdf' else i,rotation)
                require((width,height)==(evidence['width'],evidence['height']) and sha(normalized.read_bytes())==evidence.get('normalizedImageSha256'),'DOCUMENT_OCR_PAGE_SOURCE_CHANGED')
                require(evidence.get('rawText')=='\n'.join(l['text'] for l in evidence['lines']) and evidence.get('ocrComplete') is True and evidence.get('accuracyVerified') is False,'DOCUMENT_OCR_AUDIT_INVALID')
                expected=digital+'\n'+evidence['rawText']
            else:
                require(kind=='pdf' and bool(digital.strip()) and not original_page.get('imageContentPresent'),'DOCUMENT_OCR_EXPORT_INCOMPLETE')
                expected=digital
            require(norm(page.extract_text() or '')==norm(expected),'DOCUMENT_OCR_TEXT_LAYER_CHANGED')
        require(visual_hashes(visible)==visual_hashes(root/'searchable.pdf'),'DOCUMENT_OCR_VISIBLE_SOURCE_CHANGED')
        verify_geometry(baseline,root/'searchable.pdf',audit)
