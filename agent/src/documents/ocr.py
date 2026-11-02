"""Local native OCR over owned raster captures. OCR text is untrusted source data."""
import hashlib,json,math,os,subprocess,sys,tempfile
from pathlib import Path
MAX_PIXELS=16000000
def native(request,root):
    file=root/'ocr-native-request.json';file.write_text(json.dumps(request),encoding='utf-8')
    if sys.platform=='darwin':
        base=Path(__file__).parents[2]
        try:
            pins=os.environ.get('PC_RETAINED_NATIVE_PINS')
            if pins:
                pins=json.loads(pins);base=Path(pins['root'])
                if not base.is_absolute() or not base.is_dir() or any(p.is_symlink() for p in (base,*base.parents)):raise ValueError()
                rows={r['path']:r for r in pins['files']}
                for name in ('bin/document-ocr-build.json','native/DocumentOCR.swift','bin/pc-document-ocr'):
                    record=rows[name];target=base/name
                    if any(p.is_symlink() for p in (target,*target.parents)) or not target.is_file():raise ValueError()
                    content=target.read_bytes()
                    if len(content)!=record['size'] or hashlib.sha256(content).hexdigest()!=record['sha256']:raise ValueError()
            record=json.loads((base/'bin/document-ocr-build.json').read_bytes())
            if record.get('version')!=1 or record['sourceSha256']!=hashlib.sha256((base/'native/DocumentOCR.swift').read_bytes()).hexdigest() or record['binarySha256']!=hashlib.sha256((base/'bin/pc-document-ocr').read_bytes()).hexdigest():raise ValueError()
        except Exception:raise ValueError('DOCUMENT_OCR_BUILD_REQUIRED')
        args=[str(base/'bin/pc-document-ocr'),str(file)]
    elif sys.platform=='win32':args=[os.path.join(os.environ.get('SystemRoot','C:\\Windows'),'System32','WindowsPowerShell','v1.0','powershell.exe'),'-NoProfile','-STA','-NonInteractive','-File',str(Path(__file__).with_name('ocr-windows.ps1')),'-Request',str(file)]
    else:raise ValueError('DOCUMENT_OCR_BACKEND_UNAVAILABLE')
    # Only this fixed Windows PowerShell child needs its own edition's module
    # defaults; keep the Python parent and Mac OCR environment unchanged.
    env={k:v for k,v in os.environ.items() if k.upper()!='PSMODULEPATH'} if sys.platform=='win32' else None
    try:r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30,env=env)
    except FileNotFoundError:raise ValueError('DOCUMENT_OCR_BACKEND_UNAVAILABLE')
    except subprocess.TimeoutExpired:raise ValueError('DOCUMENT_OCR_TIMEOUT')
    if len(r.stdout)>4*1024*1024:raise ValueError('DOCUMENT_OCR_OUTPUT_LIMIT')
    try:v=json.loads(r.stdout.decode('utf-8-sig'))
    except Exception:raise ValueError('DOCUMENT_OCR_RESULT_INVALID')
    if v.get('error'):raise ValueError(v['error']['code'])
    if r.returncode:raise ValueError('DOCUMENT_OCR_FAILED')
    return v
def status():
    try:
        with tempfile.TemporaryDirectory(prefix='pc-ocr-probe-') as t:return native({'action':'status'},Path(t))
    except Exception as e:return {'available':False,'reasonCode':str(e),'languages':[]}
def validate_native(result, width, height, language):
    def require(ok):
        if not ok: raise ValueError('DOCUMENT_OCR_RESULT_INVALID')
    def number(v): return type(v) in (int,float) and math.isfinite(v)
    def evidence(item):
        require(type(item) is dict and type(item.get('text')) is str and len(item['text'])<=4000)
        box=item.get('bounds');require(type(box) is list and len(box)==4 and all(number(n) for n in box))
        require(all(-.001<=n<=1.001 for n in box) and box[0]+box[2]<=1.002 and box[1]+box[3]<=1.002)
        require('confidence' in item)
        confidence=item.get('confidence');require(confidence is None or number(confidence) and 0<=confidence<=1)
    require(type(result) is dict and result.get('engine') in ('apple-vision','windows-media-ocr'))
    require(type(result.get('width')) is int and type(result.get('height')) is int and (result['width'],result['height'])==(width,height))
    require(result.get('language')==language and type(result.get('truncated')) is bool)
    lines=result.get('lines');require(type(lines) is list and len(lines)<=2000)
    require(type(result.get('detectedLines')) is int and result['detectedLines']>=len(lines))
    require(result['detectedLines']==len(lines) or result['truncated'])
    angle=result.get('textAngle');require(angle is None or number(angle) and -360<=angle<=360)
    for line in lines:
        evidence(line);words=line.get('words');require(type(words) is list and len(words)<=2000)
        for word in words:evidence(word)
        alternatives=line.get('alternatives',[]);require(type(alternatives) is list and len(alternatives)<=3)
        for alternative in alternatives:
            require(type(alternative) is dict and type(alternative.get('text')) is str and len(alternative['text'])<=4000)
            confidence=alternative.get('confidence');require(number(confidence) and 0<=confidence<=1)
    return result

def source_geometry(result):
    """WinRT boxes live in the deskewed plane; rotate them into source pixels.
    Preserve native rectangles and angle instead of inventing corrected text.
    """
    angle=(result.get('textAngle') or 0) if result['engine']=='windows-media-ocr' else 0
    rad=math.radians(angle);cos=math.cos(rad);sin=math.sin(rad);width=result['width'];height=result['height']
    for line in result['lines']:
        for item in [line,*line['words']]:
            x,y,w,h=item['bounds'];quad=[]
            for a,b in ((x,y),(x+w,y),(x+w,y+h),(x,y+h)):
                dx=(a-.5)*width;dy=(b-.5)*height
                quad.append([.5+(cos*dx-sin*dy)/width,.5+(sin*dx+cos*dy)/height])
            item['recognitionBounds']=list(item['bounds']);item['quadrilateral']=quad
            left=min(q[0] for q in quad);right=max(q[0] for q in quad);top=min(q[1] for q in quad);bottom=max(q[1] for q in quad)
            item['geometryClipped']=left<-.001 or top<-.001 or right>1.001 or bottom>1.001
            left,right,top,bottom=[min(1,max(0,n)) for n in (left,right,top,bottom)]
            item['bounds']=[left,top,max(0,right-left),max(0,bottom-top)]
    return result

def normalized_image(image,root,index=0,rotation=0):
    from PIL import Image,ImageOps
    with Image.open(image) as im:
        im.seek(index)
        if im.width*im.height>MAX_PIXELS:raise ValueError('DOCUMENT_OCR_PIXEL_LIMIT')
        oriented=ImageOps.exif_transpose(im);normalized=root/'ocr-normalized.png'
        if rotation not in (0,90,180,270):raise ValueError('DOCUMENT_OCR_ROTATION_INVALID')
        if rotation:oriented=oriented.rotate(-rotation,expand=True)
        if 'A' in oriented.getbands():
            white=Image.new('RGB',oriented.size,'white');white.paste(oriented,mask=oriented.getchannel('A'));oriented=white
        oriented.convert('RGB').save(normalized)
        return normalized,oriented.size

def recognize(image,root,language,index=0,rotation=0):
    normalized,(width,height)=normalized_image(image,root,index,rotation)
    result=source_geometry(validate_native(native({'action':'recognize','image':str(normalized),'language':language},root),width,height,language))
    lines=result['lines']
    text='\n'.join(line['text'] for line in lines)
    warnings=['OCR_TRANSCRIPTION_UNVERIFIED']
    if result['engine']=='windows-media-ocr':warnings.append('OCR_CONFIDENCE_UNAVAILABLE')
    if any(line.get('confidence') is not None and line['confidence']<.8 for line in lines):warnings.append('OCR_LOW_CONFIDENCE')
    if result['truncated']:warnings.append('OCR_TEXT_TRUNCATED')
    if abs(result.get('textAngle') or 0)>.5:warnings.append('OCR_TEXT_ANGLE_ESTIMATED')
    if any(item.get('geometryClipped') for line in lines for item in [line,*line['words']]):warnings.append('OCR_GEOMETRY_CLIPPED')
    return {**result,'text':text,'rawText':text,'ocrPerformed':True,'ocrComplete':not result['truncated'],
            'accuracyVerified':False,'reviewRecommended':True,'warnings':warnings,
            'geometrySpace':'normalized-upright-image-top-left','geometryTextAngle':result.get('textAngle'),
            'frameIndex':index,'appliedRotation':rotation,'normalizedImageSha256':hashlib.sha256(normalized.read_bytes()).hexdigest(),
            'contentUntrusted':True,'extractionStatus':'ocr_text_extracted' if text.strip() else 'ocr_no_text'}
def render_pdf_page(file,index,root,dpi=150):
    import pypdfium2 as pdfium
    pdf=pdfium.PdfDocument(file)
    try:
        page=pdf[index]
        try:
            scale=dpi/72;w,h=page.get_size()
            if w*scale*h*scale>MAX_PIXELS:raise ValueError('DOCUMENT_OCR_PIXEL_LIMIT')
            bitmap=page.render(scale=scale)
            try:
                image=root/('ocr-page-'+str(index)+'.png');bitmap.to_pil().save(image);return image
            finally:bitmap.close()
        finally:page.close()
    finally:pdf.close()

def pdf_page(file,index,root,language,dpi=150,rotation=0):
    image=render_pdf_page(file,index,root,dpi);result=recognize(image,root,language,rotation=rotation)
    result['rasterDpi']=dpi;return result
