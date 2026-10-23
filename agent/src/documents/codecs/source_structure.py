"""Bounded observations of actual captured package metadata; no application saves."""
import math,posixpath
from xml.etree import ElementTree as E
from openpyxl.utils.cell import range_boundaries,coordinate_to_tuple

N='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
def checked_xml(source,name):
    if source.getinfo(name).file_size>32*1024*1024:raise ValueError('DOCUMENT_STRUCTURE_XML_LIMIT')
    return E.fromstring(source.read(name))

def word_styles(source):
    rels='word/_rels/document.xml.rels';matches=[]
    if rels not in source.namelist():return []
    for rel in checked_xml(source,rels):
        if not rel.get('Type','').endswith('/styles'):continue
        if rel.get('TargetMode')=='External':raise ValueError('DOCUMENT_STRUCTURE_EXTERNAL_STYLES_UNSUPPORTED')
        target=rel.get('Target','');name=target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join('word',target))
        if not name or name.startswith('../') or '\\' in name or ':' in name:raise ValueError('DOCUMENT_STRUCTURE_STYLE_TARGET_INVALID')
        matches.append(name)
    if len(matches)>1:raise ValueError('DOCUMENT_STRUCTURE_STYLES_AMBIGUOUS')
    if not matches:return []
    result=[]
    for node in checked_xml(source,matches[0]).findall(W+'style'):
        label=node.find(W+'name');following=node.find(W+'next')
        result.append({'id':node.get(W+'styleId'),'name':label.get(W+'val') if label is not None else None,'type':node.get(W+'type'),'default':node.get(W+'default') in ('1','true'),'next':following.get(W+'val') if following is not None else None})
    return result

def spreadsheet(source,sheet_path,left,right,start,end):
    sheet_path=sheet_path.lstrip('/')
    if source.getinfo(sheet_path).file_size>32*1024*1024:raise ValueError('DOCUMENT_STRUCTURE_XML_LIMIT')
    result={'freezePanes':None,'pane':None,'views':[],'viewSelectionBasis':'WORKBOOK_VIEW_ID_0_OR_FIRST','columnDimensions':[],'mergedRanges':[],'sheetFormat':{},'commentCoverage':'CLASSIC_OOXML_SELECTED_CELLS','threadedCommentsPresent':False}
    with source.open(sheet_path) as stream:
        stack=[];view=None
        for event,node in E.iterparse(stream,events=('start','end')):
            if event=='start':
                stack.append(node.tag)
                if stack[-2:]==[N+'sheetViews',N+'sheetView']:
                    view={'workbookViewId':node.get('workbookViewId'),'pane':None};result['views'].append(view)
                continue
            if stack[-2:]==[N+'cols',N+'col']:
                a,b=int(node.get('min')),int(node.get('max'))
                if not 1<=a<=b<=16384:raise ValueError('DOCUMENT_STRUCTURE_COLUMN_INVALID')
                if a<=right and b>=left:
                    width=float(node.get('width')) if node.get('width') is not None else None
                    if width is not None and not math.isfinite(width):raise ValueError('DOCUMENT_STRUCTURE_COLUMN_INVALID')
                    result['columnDimensions'].append({'min':a,'max':b,'width':width,'hidden':node.get('hidden','0') in ('1','true'),'styleId':int(node.get('style','0'))})
            elif stack[-2:]==[N+'sheetView',N+'pane']:
                pane={k:node.get(k) for k in ('state','topLeftCell','activePane','xSplit','ySplit') if node.get(k) is not None}
                if view is None or view['pane'] is not None:raise ValueError('DOCUMENT_STRUCTURE_PANE_AMBIGUOUS')
                view['pane']=pane
            elif stack[-2:]==[N+'worksheet',N+'sheetFormatPr']:
                result['sheetFormat']=dict(node.attrib)
            elif stack[-2:]==[N+'mergeCells',N+'mergeCell']:
                ref=node.get('ref');a,b,x,y=range_boundaries(ref)
                if a<=right and x>=left and b<=end and y>=start:result['mergedRanges'].append(ref)
            if stack[-2:]==[N+'sheetViews',N+'sheetView']:view=None
            node.clear();stack.pop()
    primary=next((v for v in result['views'] if v['workbookViewId']=='0'),result['views'][0] if result['views'] else None)
    if primary:
        result['pane']=primary['pane']
        if primary['pane'] and primary['pane'].get('state') in ('frozen','frozenSplit'):result['freezePanes']=primary['pane'].get('topLeftCell')
    result['viewCount']=len(result['views']);result['viewsTruncated']=len(result['views'])>32;result['views']=result['views'][:32]
    comments={};rels=posixpath.join(posixpath.dirname(sheet_path),'_rels',posixpath.basename(sheet_path)+'.rels')
    if rels in source.namelist():
        matches=[]
        for rel in checked_xml(source,rels):
            kind=rel.get('Type','')
            if kind.endswith('/threadedComment') or kind.endswith('/threadedComments'):result['threadedCommentsPresent']=True
            if not kind.endswith('/comments'):continue
            if rel.get('TargetMode')=='External':raise ValueError('DOCUMENT_STRUCTURE_EXTERNAL_COMMENTS_UNSUPPORTED')
            target=rel.get('Target','');name=target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join(posixpath.dirname(sheet_path),target))
            if not name or name.startswith('../') or '\\' in name or ':' in name:raise ValueError('DOCUMENT_STRUCTURE_COMMENT_TARGET_INVALID')
            matches.append(name)
        if len(matches)>1:raise ValueError('DOCUMENT_STRUCTURE_COMMENTS_AMBIGUOUS')
        for name in matches:
            tree=checked_xml(source,name);authors=[a.text or '' for a in tree.findall(N+'authors/'+N+'author')]
            for c in tree.findall(N+'commentList/'+N+'comment'):
                ref=c.get('ref');row,column=coordinate_to_tuple(ref)
                if not(left<=column<=right and start<=row<=end):continue
                author=int(c.get('authorId','0'))
                if not 0<=author<len(authors) or ref in comments:raise ValueError('DOCUMENT_STRUCTURE_COMMENT_INVALID')
                comments[ref]={'text':''.join(n.text or '' for n in c.findall('.//'+N+'t')),'author':authors[author]}
    return result,comments

def pdf_geometry(page):
    result={'mediaBox':[float(v) for v in page.mediabox],'cropBox':[float(v) for v in page.cropbox],'rotation':page.rotation}
    if any(not math.isfinite(v) for key in ('mediaBox','cropBox') for v in result[key]):raise ValueError('DOCUMENT_PDF_GEOMETRY_INVALID')
    return result
