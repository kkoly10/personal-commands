"""Surgical template editing. Unrelated OOXML parts are copied byte-for-byte.

Replacement text inherits its first matched run's style. Existing surrounding
text, relationships, revision marks and run properties remain in place.
"""
import base64
import io
import re
import zipfile
from lxml import etree as X

W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NS={'w':W}
SPACE='{http://www.w3.org/XML/1998/namespace}space'

def require(value,code):
    if not value:raise ValueError(code)

def package(raw):
    z=zipfile.ZipFile(io.BytesIO(raw))
    require(len(z.namelist())==len(set(z.namelist())),'OFFICE_DUPLICATE_PART')
    require(sum(i.file_size for i in z.infolist())<=128*1024*1024,'OFFICE_PACKAGE_SIZE')
    return z

def source_bytes(c):
    return base64.b64decode(next(s['bytes'] for s in c['sources'] if s['fileId']==c['spec']['template']),validate=True)

def xml(raw):
    return X.fromstring(raw,X.XMLParser(resolve_entities=False,no_network=True,remove_blank_text=False))

def paragraph_text_nodes(p,computed):
    result=[]
    for node in p.iter():
        if node.tag!='{'+W+'}t':continue
        ancestors=list(node.iterancestors())
        if next((a for a in ancestors if a.tag=='{'+W+'}p'),None) is not p:continue
        protected=node in computed or any(a.tag in {'{'+W+'}'+n for n in ['ins','del','moveFrom','moveTo','fldSimple']} for a in ancestors)
        protected=protected or any(a.tag=='{'+W+'}sdt' and (a.find('w:sdtPr/w:dataBinding',NS) is not None or a.find('w:sdtPr/w:lock',NS) is not None) for a in ancestors)
        result.append((node,protected))
    return result

def edited_parts(raw,edits):
    z=package(raw);planned={};trees={};paragraphs={}
    for edit in edits:
        part=edit['part'];require(re.fullmatch(r'word/(document|header\d+|footer\d+|footnotes|endnotes)\.xml',part) and part in z.namelist(),'WORD_EDIT_PART')
        require(edit['find'] and not any(c in edit['find']+edit['replace'] for c in '\r\n\t'),'WORD_EDIT_CONTROL_CHARACTER')
        if part not in trees:
            trees[part]=xml(z.read(part));depth=0;computed=set()
            for n in trees[part].iter():
                if n.tag=='{'+W+'}fldChar':
                    if n.get('{'+W+'}fldCharType')=='begin':depth+=1
                    elif n.get('{'+W+'}fldCharType')=='end':depth=max(0,depth-1)
                if n.tag=='{'+W+'}t' and depth:computed.add(n)
            paragraphs[part]=[(p,paragraph_text_nodes(p,computed)) for p in trees[part].findall('.//w:p',NS)]
        matches=[]
        for index,(p,nodes) in enumerate(paragraphs[part]):
            text=''.join(n.text or '' for n,_ in nodes);cursor=0
            while (start:=text.find(edit['find'],cursor))>=0:
                end=start+len(edit['find']);offset=0
                for node,protected in nodes:
                    length=len(node.text or '')
                    if max(offset,start)<min(offset+length,end):require(not protected,'WORD_EDIT_PROTECTED_TEXT')
                    offset+=length
                matches.append((index,start,end,edit['replace']));cursor=end
        require(len(matches)==edit['occurrences'],'WORD_EDIT_MATCH_COUNT')
        for match in matches:
            key=(part,match[0]);old=planned.setdefault(key,[])
            require(not any(max(a,match[1])<min(b,match[2]) for a,b,_ in old),'WORD_EDIT_OVERLAP')
            old.append(match[1:])
    changed={}
    for (part,index),matches in planned.items():
        nodes=paragraphs[part][index][1]
        for start,end,replacement in sorted(matches,reverse=True):
            offset=0;touched=[]
            for node,_ in nodes:
                length=len(node.text or '')
                if max(offset,start)<min(offset+length,end):touched.append((node,offset,length))
                offset+=length
            require(touched,'WORD_EDIT_EMPTY_MATCH')
            for i,(node,offset,length) in enumerate(touched):
                text=node.text or '';left=text[:max(0,start-offset)] if i==0 else '';right=text[min(length,end-offset):] if i==len(touched)-1 else ''
                node.text=left+(replacement if i==0 else '')+right
                if node.text[:1].isspace() or node.text[-1:].isspace():node.set(SPACE,'preserve')
        changed[part]=X.tostring(trees[part],xml_declaration=True,encoding='UTF-8',standalone=True)
    return z,changed

def make_word_edit(c,root):
    z,changed=edited_parts(source_bytes(c),c['spec']['edits'])
    with zipfile.ZipFile(root/'report.docx','w') as out:
        for info in z.infolist():out.writestr(info,changed.get(info.filename,z.read(info.filename)))

def validate_word_edit(c,root):
    original,changed=edited_parts(source_bytes(c),c['spec']['edits']);actual=package((root/'report.docx').read_bytes())
    require(original.namelist()==actual.namelist(),'WORD_PACKAGE_PART_SET')
    for name in original.namelist():require(actual.read(name)==changed.get(name,original.read(name)),'WORD_TEMPLATE_PRESERVATION')
