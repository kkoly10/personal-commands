"""Local native OCR over owned raster captures. OCR text is untrusted source data."""
import hashlib,json,os,subprocess,sys,tempfile
from pathlib import Path
MAX_PIXELS=16000000
def native(request,root):
    file=root/'ocr-native-request.json';file.write_text(json.dumps(request),encoding='utf-8')
    if sys.platform=='darwin':
        base=Path(__file__).parents[2]
        try:
            record=json.loads((base/'bin/document-ocr-build.json').read_bytes())
            if record.get('version')!=1 or record['sourceSha256']!=hashlib.sha256((base/'native/DocumentOCR.swift').read_bytes()).hexdigest() or record['binarySha256']!=hashlib.sha256((base/'bin/pc-document-ocr').read_bytes()).hexdigest():raise ValueError()
        except Exception:raise ValueError('DOCUMENT_OCR_BUILD_REQUIRED')
        args=[str(base/'bin/pc-document-ocr'),str(file)]
    elif sys.platform=='win32':args=[os.path.join(os.environ.get('SystemRoot','C:\\Windows'),'System32','WindowsPowerShell','v1.0','powershell.exe'),'-NoProfile','-STA','-NonInteractive','-File',str(Path(__file__).with_name('ocr-windows.ps1')),'-Request',str(file)]
    else:raise ValueError('DOCUMENT_OCR_BACKEND_UNAVAILABLE')
    try:r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30)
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
def recognize(image,root,language):
    from PIL import Image,ImageOps
    with Image.open(image) as im:
        if im.width*im.height>MAX_PIXELS:raise ValueError('DOCUMENT_OCR_PIXEL_LIMIT')
        oriented=ImageOps.exif_transpose(im);normalized=root/'ocr-normalized.png'
        if 'A' in oriented.getbands():
            white=Image.new('RGB',oriented.size,'white');white.paste(oriented,mask=oriented.getchannel('A'));oriented=white
        oriented.convert('RGB').save(normalized)
    result=native({'action':'recognize','image':str(normalized),'language':language},root)
    lines=result.get('lines');assert isinstance(lines,list),'DOCUMENT_OCR_RESULT_INVALID'
    for line in lines:
        if not isinstance(line.get('text'),str) or len(line.get('bounds',[]))!=4 or any(type(n)not in (int,float) or not -0.001<=n<=1.001 for n in line['bounds']):raise ValueError('DOCUMENT_OCR_RESULT_INVALID')
    text='\n'.join(line['text'] for line in lines)
    return {**result,'text':text,'ocrPerformed':True,'ocrComplete':not result.get('truncated',False),'contentUntrusted':True,'extractionStatus':'ocr_text_extracted' if text.strip() else 'ocr_no_text'}
def pdf_page(file,index,root,language,dpi=150):
    import pypdfium2 as pdfium
    pdf=pdfium.PdfDocument(file)
    try:
        page=pdf[index]
        try:
            scale=dpi/72;w,h=page.get_size()
            if w*scale*h*scale>MAX_PIXELS:raise ValueError('DOCUMENT_OCR_PIXEL_LIMIT')
            bitmap=page.render(scale=scale)
            try:
                image=root/('ocr-page-'+str(index)+'.png');bitmap.to_pil().save(image);result=recognize(image,root,language);result['rasterDpi']=dpi;return result
            finally:bitmap.close()
        finally:page.close()
    finally:pdf.close()
