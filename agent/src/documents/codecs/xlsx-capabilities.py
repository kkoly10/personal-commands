"""Read-only feature inventory; package presence never proves Excel behavior."""
import hashlib, io, json, posixpath, sys, zipfile
from pathlib import Path
import xml.etree.ElementTree as E
N='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
def inventory(file):
    raw=Path(file).read_bytes();z=zipfile.ZipFile(io.BytesIO(raw));names=z.namelist()
    if len(names)!=len(set(names)) or sum(x.file_size for x in z.infolist())>128*1024*1024:raise ValueError('XLSX_PACKAGE_INVALID')
    R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    def rels(part):
        rp=posixpath.dirname(part)+'/_rels/'+posixpath.basename(part)+'.rels'
        return {r.get('Id'):r for r in E.fromstring(z.read(rp))} if rp in names else {}
    def target(part,r):
        if r.get('TargetMode')=='External':raise ValueError('XLSX_EXTERNAL_PIVOT_TARGET')
        t=r.get('Target');return t.lstrip('/') if t.startswith('/') else posixpath.normpath(posixpath.dirname(part)+'/'+t)
    book=E.fromstring(z.read('xl/workbook.xml'));br=rels('xl/workbook.xml');cache_parts={}
    for c in book.findall('{'+N+'}pivotCaches/{'+N+'}pivotCache'):
        key=c.get('cacheId')
        if key in cache_parts:raise ValueError('XLSX_DUPLICATE_PIVOT_CACHE')
        cache_parts[key]=target('xl/workbook.xml',br[c.get('{'+R+'}id')])
    pivots=[];linked=set()
    for sheet in book.findall('{'+N+'}sheets/{'+N+'}sheet'):
        sp=target('xl/workbook.xml',br[sheet.get('{'+R+'}id')]);sr=rels(sp)
        # PivotTable parts have implicit worksheet relationships. There is no
        # required pivotTableParts child in worksheet XML (Google and Calc both
        # omit one). Follow the typed relationship rather than inventing a tag.
        for relation in sr.values():
            if not relation.get('Type','').endswith('/pivotTable'):continue
            name=target(sp,relation);p=E.fromstring(z.read(name));linked.add(name)
            if p.get('cacheId') not in cache_parts:raise ValueError('XLSX_PIVOT_CACHE_UNBOUND')
            pivots.append({'name':p.get('name'),'sheet':sheet.get('name'),'part':name,'cacheId':p.get('cacheId'),'fields':[{k:v for k,v in f.attrib.items()} for f in p.findall('{'+N+'}dataFields/{'+N+'}dataField')]})
    caches=[]
    for name in sorted(set(cache_parts[p['cacheId']] for p in pivots)):
        if name in names:
            p=E.fromstring(z.read(name));source=p.find('{'+N+'}cacheSource/{'+N+'}worksheetSource');records=[]
            rel=posixpath.dirname(name)+'/_rels/'+posixpath.basename(name)+'.rels'
            if rel in names:
                for r in E.fromstring(z.read(rel)):
                    if r.get('Type','').endswith('/pivotCacheRecords'):
                        target=r.get('Target');target=target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.dirname(name)+'/'+target)
                        records=E.fromstring(z.read(target)).findall('{'+N+'}r')
            caches.append({'part':name,'source':source.attrib if source is not None else None,'invalid':p.get('invalid','0') in ('1','true'),'refreshOnLoad':p.get('refreshOnLoad','0') in ('1','true'),'declaredRecords':int(p.get('recordCount','0')),'actualRecords':len(records)})
    needs_refresh=any(c['invalid'] or c['refreshOnLoad'] or c['actualRecords']==0 or c['actualRecords']!=c['declaredRecords'] for c in caches)
    return {'version':1,'sha256':hashlib.sha256(raw).hexdigest(),'nativePivotObjects':pivots,'orphanPivotParts':sorted(n for n in names if n.startswith('xl/pivotTables/') and n.endswith('.xml') and n not in linked),'pivotCaches':caches,'needsNativeRefresh':bool(pivots) and (needs_refresh or not caches),'nativeExcelQualified':False,'charts':sum(name.startswith('xl/charts/chart') and name.endswith('.xml') for name in names),'macros':any('vbaProject' in n for n in names),'externalLinks':any('xl/externalLinks/' in n for n in names)}
if __name__=='__main__':print(json.dumps(inventory(sys.argv[1])))
