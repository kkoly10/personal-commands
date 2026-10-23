"""Format-aware reads on a captured input, using existing Office dependencies."""
import datetime, hashlib, io, json, re, sys, zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent/'codecs'))

def literal(v):
    if isinstance(v,(datetime.datetime,datetime.date,datetime.time)): return v.isoformat()
    if v is None or isinstance(v,(str,int,float,bool)): return v
    return str(v)

def read(request):
    p=Path(request['capturedPath']);raw=p.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=request['sha256']: raise ValueError('DOCUMENT_SOURCE_CHANGED')
    offset=request.get('offset',0);length=request.get('length',100);kind=request['format'];structure=request.get('includeStructure',False)
    mode=request.get('ocr','auto');language=request.get('ocrLanguage','en-US')
    if kind not in ('pdf','png','jpg','jpeg','tif','tiff') and request.get('ocrRotation',0):raise ValueError('DOCUMENT_OCR_ROTATION_FORMAT')
    def raster_page(index):
        if mode=='never':return dict(index=index,text='',extractionStatus='no_extractable_text',ocrPerformed=False,ocrComplete=False)
        try:
            from ocr import recognize,pdf_page
            rotation=request.get('pageRotations',{}).get(index,request.get('ocrRotation',0))
            result=pdf_page(str(p),index,p.parent,language,request.get('ocrDpi',150),rotation) if kind=='pdf' else recognize(p,p.parent,language,index,rotation)
            return dict(index=index,**result)
        except Exception as e:
            if mode=='always':raise
            return dict(index=index,text='',extractionStatus='ocr_failed',ocrPerformed=False,ocrComplete=False,error={'code':str(e) if str(e).startswith('DOCUMENT_') else 'DOCUMENT_OCR_FAILED'})
    if kind in ('png','jpg','jpeg','tif','tiff'):
        from PIL import Image
        with Image.open(p) as im:count=getattr(im,'n_frames',1)
        pages=[raster_page(i) for i in range(offset,min(offset+length,count))]
        return dict(format=kind,totalPages=count,offset=offset,pages=pages,truncated=offset+length<count,nextOffset=offset+length if offset+length<count else None,completeTextExtraction=offset==0 and len(pages)==count and all(page.get('ocrComplete',False) for page in pages))
    if kind=='docx':
        from docx import Document
        d=Document(p);items=[]
        from docx.oxml.ns import qn
        from docx.text.paragraph import Paragraph
        from docx.table import Table
        from source_structure import word_styles
        with zipfile.ZipFile(io.BytesIO(raw)) as source:source_styles=word_styles(source) if structure else []
        defined_style_ids={s['id'] for s in source_styles if s['type']=='paragraph'}
        default_style=next((s['id'] for s in source_styles if s['type']=='paragraph' and s['default']),None)
        def style_info(paragraph):
            style=paragraph.style;node=paragraph._p.find(qn('w:pPr')+'/'+qn('w:pStyle'));declared=node.get(qn('w:val')) if node is not None else None
            chosen=declared or default_style
            return {'styleId':chosen,'effectiveStyleId':style.style_id,'styleDefinitionFound':chosen in defined_style_ids}
        table_index=0
        for index,node in enumerate(d.element.body):
            if node.tag==qn('w:p'):
                paragraph=Paragraph(node,d);items.append(dict(index=index,part='word/document.xml',type='paragraph',text=paragraph.text,style=paragraph.style.name,**(style_info(paragraph) if structure else {})))
            elif node.tag==qn('w:tbl'):
                table=Table(node,d);items.append(dict(index=index,part='word/document.xml',tableIndex=table_index,type='table',rows=[[c.text for c in row.cells]for row in table.rows]));table_index+=1
        def part_blocks(kind):
            # python-docx lazily creates an absent header/footer definition
            # when .part/.paragraphs is accessed. Report source ZIP parts,
            # never IDs of objects manufactured by a read-only observation.
            from docx.oxml import parse_xml
            result=[]
            with zipfile.ZipFile(io.BytesIO(raw)) as source:
                for part in sorted(n for n in source.namelist() if re.fullmatch(r'word/'+kind+r'\d+\.xml',n)):
                    blocks=[];table_index=0
                    for i,node in enumerate(parse_xml(source.read(part))):
                        if node.tag==qn('w:p'):
                            p=Paragraph(node,d);blocks.append(dict(index=i,type='paragraph',text=p.text,**({'style':p.style.name,**style_info(p)} if structure else {})))
                        elif node.tag==qn('w:tbl'):
                            table=Table(node,d);blocks.append(dict(index=i,type='table',tableIndex=table_index,rows=[[c.text for c in row.cells]for row in table.rows]));table_index+=1
                    result.append(dict(part=part,items=blocks))
            return result
        styles=[{'id':s['id'],'name':s['name'],'nextStyleId':s['next']} for s in source_styles if s['type']=='paragraph'];style_offset=request.get('styleOffset',0)
        return dict(format=kind,totalItems=len(items),offset=offset,items=items[offset:offset+length],truncated=offset+length<len(items),headers=[[p.text for p in s.header.paragraphs]for s in d.sections],footers=[[p.text for p in s.footer.paragraphs]for s in d.sections],headerParts=part_blocks('header'),footerParts=part_blocks('footer'),imageCount=len(d.inline_shapes),**({'paragraphStyles':styles[style_offset:style_offset+length],'paragraphStylesTotal':len(styles),'paragraphStylesOffset':style_offset,'paragraphStylesTruncated':style_offset+length<len(styles),'paragraphStylesNextOffset':style_offset+length if style_offset+length<len(styles) else None} if structure else {}))
    if kind=='xlsx':
        from openpyxl import load_workbook
        from openpyxl.utils.cell import range_boundaries, coordinate_to_tuple
        w=load_workbook(p,data_only=False,read_only=True);values=load_workbook(p,data_only=True,read_only=True)
        try:
            name=request.get('sheet',w.sheetnames[0])
            if name not in w.sheetnames: raise ValueError('DOCUMENT_SHEET_NOT_FOUND')
            sheet=w[name];cached=values[name]
            # OOXML dimensions are optional hints, and some producers leave
            # stale ones. Inspect physical cell references without expanding
            # sparse rows/columns or trusting a claimed XFD1048576 rectangle.
            # _worksheet_path is the selected sheet mapping in pinned openpyxl.
            from xml.etree.ElementTree import iterparse
            n='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
            max_column=max_row=1;row_index=column_index=0;stack=[]
            with zipfile.ZipFile(io.BytesIO(raw)) as source, source.open(sheet._worksheet_path) as stream:
                for event,node in iterparse(stream,events=('start','end')):
                    if event=='start':
                        stack.append(node.tag)
                        if stack[-2:]==[n+'sheetData',n+'row']:
                            row_index=int(node.get('r',row_index+1));column_index=0
                            if not 1<=row_index<=1048576:raise ValueError('DOCUMENT_WORKSHEET_CELL_ADDRESS_INVALID')
                        elif stack[-3:]==[n+'sheetData',n+'row',n+'c']:
                            address=node.get('r')
                            if address is not None:
                                if not re.fullmatch(r'[A-Z]{1,3}[1-9][0-9]{0,6}',address):raise ValueError('DOCUMENT_WORKSHEET_CELL_ADDRESS_INVALID')
                                cell_row,column_index=coordinate_to_tuple(address)
                            else:cell_row=row_index;column_index+=1
                            if not(1<=cell_row<=1048576 and 1<=column_index<=16384):raise ValueError('DOCUMENT_WORKSHEET_CELL_ADDRESS_INVALID')
                            max_row=max(max_row,cell_row);max_column=max(max_column,column_index)
                    else:node.clear();stack.pop()
            bounds=range_boundaries(request['range']) if request.get('range') else (1,1,min(64,max_column),max_row)
            left,top,right,bottom=bounds
            if not all(type(n)is int for n in bounds) or not(1<=left<=right<=16384 and 1<=top<=bottom<=1048576): raise ValueError('DOCUMENT_RANGE_INVALID')
            if right-left+1>256: raise ValueError('DOCUMENT_RANGE_TOO_WIDE')
            start=top+offset;end=min(bottom,start+length-1);rows=[];metadata={};comments={}
            if structure:
                from source_structure import spreadsheet
                with zipfile.ZipFile(io.BytesIO(raw)) as source:metadata,comments=spreadsheet(source,sheet._worksheet_path,left,right,start,end)
            if start<=end:
                for row,other in zip(sheet.iter_rows(min_row=start,max_row=end,min_col=left,max_col=right),cached.iter_rows(min_row=start,max_row=end,min_col=left,max_col=right)):
                    from openpyxl.utils.cell import get_column_letter
                    number=start+len(rows)
                    rows.append([dict(value=literal(c.value),cachedValue=literal(v.value),formula=c.value if c.data_type=='f' else None,**({'address':get_column_letter(left+i)+str(number),'numberFormat':getattr(c,'number_format',None) or 'General','styleId':getattr(c,'_style_id',0),'comment':comments.get(get_column_letter(left+i)+str(number))} if structure else {}))for i,(c,v) in enumerate(zip(row,other))])
            omitted_columns=not request.get('range') and max_column>right
            return dict(format=kind,sheets=w.sheetnames,sheet=name,startRow=start,startColumn=left,endColumn=right,totalColumns=max_column,totalRows=bottom-top+1,dimensionBasis='PHYSICAL_CELL_REFERENCES',rows=rows,truncated=end<bottom or omitted_columns,moreRowsAvailable=end<bottom,truncatedColumns=omitted_columns,nextOffset=end-top+1 if end<bottom else None,continuation='Use an explicit range for omitted columns; cached formula values are not recalculated by a read.',**({'structure':metadata} if structure else {}))
        finally: w.close();values.close()
    if kind=='pdf':
        from pypdf import PdfReader
        from pypdf.generic import ContentStream
        from pdf_fields import field_tree,inherited
        r=PdfReader(p)
        if r.is_encrypted: raise ValueError('DOCUMENT_ENCRYPTED_UNSUPPORTED')
        fields,widgets=field_tree(r)
        def raster_content(page):
            # Inspect resource/operation metadata, never decode image pixels to
            # discover an image. Native rendering retains the pixel budget.
            pending=[page];seen=set()
            while pending:
                node=pending.pop();identity=id(node)
                if identity in seen:continue
                seen.add(identity)
                if len(seen)>1024:raise ValueError('DOCUMENT_PDF_GRAPH_LIMIT')
                stream=node.get_contents() if hasattr(node,'get_contents') else ContentStream(node,r)
                if stream is not None and any(operator==b'INLINE IMAGE' for _,operator in stream.operations):return True
                resources=node.get('/Resources',{}).get_object() if hasattr(node.get('/Resources',{}),'get_object') else node.get('/Resources',{})
                objects=resources.get('/XObject',{})
                if hasattr(objects,'get_object'):objects=objects.get_object()
                for ref in objects.values():
                    obj=ref.get_object()
                    if obj.get('/Subtype')=='/Image':return True
                    if obj.get('/Subtype')=='/Form':pending.append(obj)
            return False
        pages=[]
        for i in range(offset,min(offset+length,len(r.pages))):
            text=r.pages[i].extract_text() or '';image=raster_content(r.pages[i])
            if mode=='always' or mode=='auto' and (not text.strip() or image):
                page=raster_page(i);page['imageContentPresent']=image
                if text.strip():
                    page['digitalText']=text;page['ocrText']=page['text'];page['text']=text.rstrip()+'\n'+page['text'];page['textMayContainDuplicateLines']=bool(page.get('ocrPerformed'))
                    if page.get('ocrPerformed'):page['extractionStatus']='digital_and_ocr_text_extracted'
                pages.append(page)
            else:pages.append(dict(index=i,text=text,imageContentPresent=image,extractionStatus='digital_text_only_raster_unread' if image and text.strip() else 'text_extracted' if text.strip() else 'no_extractable_text',ocrPerformed=False))
        if structure:
            from source_structure import pdf_geometry
            for page in pages:page['geometry']=pdf_geometry(r.pages[page['index']])
        complete=offset==0 and offset+length>=len(r.pages) and all(p['extractionStatus'] in ('text_extracted','digital_and_ocr_text_extracted','ocr_text_extracted','ocr_no_text') and (not p['ocrPerformed'] or p.get('ocrComplete',False)) for p in pages)
        return dict(format=kind,totalPages=len(r.pages),offset=offset,pages=pages,truncated=offset+length<len(r.pages),nextOffset=offset+length if offset+length<len(r.pages) else None,completeTextExtraction=complete,fields=[dict(name=n,type=str(inherited(f,'/FT','')),value=literal(inherited(f,'/V',None)),widgets=len(widgets[n]))for n,f in fields.items()])
    raise ValueError('DOCUMENT_FORMAT_UNSUPPORTED')

if __name__=='__main__':
    try:
        request=json.loads(Path(sys.argv[1]).read_bytes())
        data=json.dumps(read(request),ensure_ascii=True,allow_nan=False).encode()
        destination=Path(request['resultPath'])
        with destination.open('xb') as f: f.write(data)
        print('PC_DOCUMENT_RESULT:'+json.dumps(dict(sha256=hashlib.sha256(data).hexdigest(),size=len(data))))
    except Exception as e:
        print('PC_DOCUMENT_RESULT:'+json.dumps({'error':{'code':str(e) if str(e).startswith('DOCUMENT_') else 'DOCUMENT_READ_FAILED','type':type(e).__name__}}))
        sys.exit(1)
