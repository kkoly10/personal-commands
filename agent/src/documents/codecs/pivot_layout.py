"""Retain real native pivot output and include its expanded cells in printing."""
import copy,io,zipfile
from lxml import etree as E
from openpyxl import load_workbook
from openpyxl.utils.cell import range_boundaries,get_column_letter,quote_sheetname
from xlsx_refresh import N,sheet_parts
def finalize(c,root):
 file=root/'workbook.xlsx';raw=file.read_bytes();z=zipfile.ZipFile(io.BytesIO(raw));parts=sheet_parts(z);w=load_workbook(io.BytesIO(raw),data_only=False);book=E.fromstring(z.read('xl/workbook.xml'));styles=E.fromstring(z.read('xl/styles.xml'));xfs=styles.find('{'+N+'}cellXfs');changed={};wrapped={};defs=book.find('{'+N+'}definedNames')
 if defs is None:defs=E.SubElement(book,'{'+N+'}definedNames')
 for spec in c['spec'].get('pivots',[]):
  name=spec['target']['sheet'];sheet=w[name];pivot=next(p for p in sheet._pivots if p.name==spec['name']);a,b,x,y=range_boundaries(pivot.location.ref);original=next(s for s in c['spec']['sheets'] if s['name']==name);pa,pb,px,py=range_boundaries(original['preview']);print_ref=get_column_letter(min(pa,a))+str(min(pb,b-len(spec['filters'])-1))+':'+get_column_letter(max(px,x))+str(max(py,y));index=w.sheetnames.index(name)
  for node in list(defs):
   if node.get('name')=='_xlnm.Print_Area' and node.get('localSheetId')==str(index):defs.remove(node)
  E.SubElement(defs,'{'+N+'}definedName',name='_xlnm.Print_Area',localSheetId=str(index)).text=quote_sheetname(name)+'!'+print_ref
  tree=E.fromstring(changed.get(parts[name],z.read(parts[name])))
  cols=tree.find('{'+N+'}cols')
  if cols is None:
   cols=E.Element('{'+N+'}cols');before=tree.find('{'+N+'}sheetData');tree.insert(list(tree).index(before),cols)
  # The result can extend beyond the originally configured empty columns.
  # Split existing column spans rather than adding overlapping declarations.
  for col in list(cols):
   left,right=int(col.get('min')),int(col.get('max'))
   if left>x or right<a:continue
   cols.remove(col)
   for low,high in [(left,a-1),(x+1,right)]:
    if low<=high:
     part=copy.deepcopy(col);part.set('min',str(low));part.set('max',str(high));cols.append(part)
  for index_col in range(a,x+1):
   configured=original['widths'][index_col-1] if index_col<=len(original['widths']) else 0
   E.SubElement(cols,'{'+N+'}col',min=str(index_col),max=str(index_col),width=str(max(24,configured)),customWidth='1')
  cols[:]=sorted(cols,key=lambda col:int(col.get('min')))
  setup=tree.find('{'+N+'}pageSetup')
  if setup is not None and x-a+1>8:setup.set('paperSize','8') # A3 landscape for wider editable pivots.
  for row in tree.findall('{'+N+'}sheetData/{'+N+'}row'):
   number=int(row.get('r'))
   if not b<=number<b+pivot.location.firstDataRow:continue
   row.set('ht','40');row.set('customHeight','1')
   for cell in row:
    if cell.tag!='{'+N+'}c':continue
    style=int(cell.get('s','0'))
    if style not in wrapped:
     xf=copy.deepcopy(xfs[style]);alignment=xf.find('{'+N+'}alignment')
     if alignment is None:alignment=E.SubElement(xf,'{'+N+'}alignment')
     alignment.set('wrapText','1');alignment.set('shrinkToFit','0');alignment.set('vertical','center');xf.set('applyAlignment','1');wrapped[style]=len(xfs);xfs.append(xf)
    cell.set('s',str(wrapped[style]))
  changed[parts[name]]=E.tostring(tree)
 xfs.set('count',str(len(xfs)));changed['xl/styles.xml']=E.tostring(styles);changed['xl/workbook.xml']=E.tostring(book);w.close()
 with zipfile.ZipFile(file,'w',zipfile.ZIP_DEFLATED) as out:
  for name in z.namelist():out.writestr(name,changed.get(name,z.read(name)))
