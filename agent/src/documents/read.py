"""Format-aware reads on a captured input, using existing Office dependencies."""
import datetime, hashlib, json, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent/'codecs'))

def literal(v):
    if isinstance(v,(datetime.datetime,datetime.date,datetime.time)): return v.isoformat()
    if v is None or isinstance(v,(str,int,float,bool)): return v
    return str(v)

def read(request):
    p=Path(request['capturedPath']);raw=p.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=request['sha256']: raise ValueError('DOCUMENT_SOURCE_CHANGED')
    offset=request.get('offset',0);length=request.get('length',100);kind=request['format']
    if kind=='docx':
        from docx import Document
        d=Document(p);items=[]
        from docx.oxml.ns import qn
        from docx.text.paragraph import Paragraph
        from docx.table import Table
        for index,node in enumerate(d.element.body):
            if node.tag==qn('w:p'):
                paragraph=Paragraph(node,d);items.append(dict(index=index,type='paragraph',text=paragraph.text,style=paragraph.style.name))
            elif node.tag==qn('w:tbl'):
                table=Table(node,d);items.append(dict(index=index,type='table',rows=[[c.text for c in row.cells]for row in table.rows]))
        return dict(format=kind,totalItems=len(items),offset=offset,items=items[offset:offset+length],truncated=offset+length<len(items),headers=[[p.text for p in s.header.paragraphs]for s in d.sections],footers=[[p.text for p in s.footer.paragraphs]for s in d.sections],imageCount=len(d.inline_shapes))
    if kind=='xlsx':
        from openpyxl import load_workbook
        from openpyxl.utils.cell import range_boundaries
        w=load_workbook(p,data_only=False,read_only=True);values=load_workbook(p,data_only=True,read_only=True)
        try:
            name=request.get('sheet',w.sheetnames[0])
            if name not in w.sheetnames: raise ValueError('DOCUMENT_SHEET_NOT_FOUND')
            sheet=w[name];cached=values[name]
            bounds=range_boundaries(request['range']) if request.get('range') else (1,1,min(64,sheet.max_column or 1),max(1,sheet.max_row or 1))
            left,top,right,bottom=bounds
            if not all(type(n)is int for n in bounds) or not(1<=left<=right<=16384 and 1<=top<=bottom<=1048576): raise ValueError('DOCUMENT_RANGE_INVALID')
            if right-left+1>256: raise ValueError('DOCUMENT_RANGE_TOO_WIDE')
            start=top+offset;end=min(bottom,start+length-1);rows=[]
            if start<=end:
                for row,other in zip(sheet.iter_rows(min_row=start,max_row=end,min_col=left,max_col=right),cached.iter_rows(min_row=start,max_row=end,min_col=left,max_col=right)):
                    rows.append([dict(value=literal(c.value),cachedValue=literal(v.value),formula=c.value if c.data_type=='f' else None)for c,v in zip(row,other)])
            omitted_columns=not request.get('range') and (sheet.max_column or 1)>right
            return dict(format=kind,sheets=w.sheetnames,sheet=name,startRow=start,startColumn=left,endColumn=right,totalColumns=sheet.max_column or 1,totalRows=bottom-top+1,rows=rows,truncated=end<bottom or omitted_columns,moreRowsAvailable=end<bottom,truncatedColumns=omitted_columns,nextOffset=end-top+1 if end<bottom else None,continuation='Use an explicit range for omitted columns; cached formula values are not recalculated by a read.')
        finally: w.close();values.close()
    if kind=='pdf':
        from pypdf import PdfReader
        from pdf_fields import field_tree,inherited
        r=PdfReader(p)
        if r.is_encrypted: raise ValueError('DOCUMENT_ENCRYPTED_UNSUPPORTED')
        fields,widgets=field_tree(r)
        pages=[]
        for i in range(offset,min(offset+length,len(r.pages))):
            text=r.pages[i].extract_text() or ''
            pages.append(dict(index=i,text=text,extractionStatus='text_extracted' if text.strip() else 'no_extractable_text',ocrPerformed=False))
        return dict(format=kind,totalPages=len(r.pages),offset=offset,pages=pages,truncated=offset+length<len(r.pages),nextOffset=offset+length if offset+length<len(r.pages) else None,fields=[dict(name=n,type=str(inherited(f,'/FT','')),value=literal(inherited(f,'/V',None)),widgets=len(widgets[n]))for n,f in fields.items()])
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
