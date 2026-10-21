"""Canonical AcroForm lineage, choice/radio values, and painted flatten checks."""
import hashlib
import io
from pypdf import PdfReader
from pypdf.generic import ContentStream

def require(v,code):
    if not v:raise ValueError(code)
def norm(s):return ' '.join(str(s).split())
def ident(node):
    r=getattr(node,'indirect_reference',None)
    return (r.idnum,r.generation) if r is not None else ('direct',id(node))
def inherited(node,key,default=None):
    seen=set()
    while node is not None:
        require(ident(node) not in seen,'PDF_PARENT_CYCLE');seen.add(ident(node))
        if key in node:return node[key]
        node=node.get('/Parent');node=node.get_object() if node is not None else None
    return default

def semantic(obj,trail=frozenset()):
    obj=obj.get_object() if hasattr(obj,'get_object') else obj
    if isinstance(obj,(dict,list,tuple)):
        identity=id(obj)
        if identity in trail:return ['cycle']
        trail=trail|{identity}
    if hasattr(obj,'get_data'):
        return ['stream',hashlib.sha256(obj.get_data()).hexdigest(),semantic({k:v for k,v in obj.items() if k not in ['/Length','/Filter','/DecodeParms']},trail)]
    if isinstance(obj,dict):return ['map',[(str(k),semantic(v,trail)) for k,v in sorted(obj.items()) if k not in ['/Length']]]
    if isinstance(obj,(list,tuple)):return ['array',[semantic(v,trail) for v in obj]]
    if isinstance(obj,(int,float)):return ['number',float(obj)]
    if isinstance(obj,bytes):return ['bytes',hashlib.sha256(obj).hexdigest()]
    return [type(obj).__name__,str(obj)]

def verify_source_pages(reader,source,flatten):
    original=PdfReader(io.BytesIO(source));require(len(reader.pages)==len(original.pages),'PDF_PAGE_LOSS')
    for old,new in zip(original.pages,reader.pages):
        for name in ['/MediaBox','/CropBox','/Rotate']:
            default=inherited(old,'/MediaBox') if name=='/CropBox' else 0
            require(semantic(inherited(old,name,default))==semantic(inherited(new,name,default)),'PDF_PAGE_GEOMETRY_CHANGED')
        before=ContentStream(old.get_contents(),original).operations if old.get_contents() is not None else []
        after=ContentStream(new.get_contents(),reader).operations if new.get_contents() is not None else []
        require(len(after)>=len(before) and semantic(after[:len(before)])==semantic(before) and (flatten or len(after)==len(before)),'PDF_PAGE_BODY_CHANGED')
        if flatten:
            visible=sum(a.get_object().get('/Subtype')=='/Widget' and not int(a.get_object().get('/F',0))&35 for a in old.get('/Annots',[]));extra=after[len(before):]
            require(len(extra)==4*visible and all([op for args,op in extra[i:i+4]]==[b'q',b'cm',b'Do',b'Q'] for i in range(0,len(extra),4)),'PDF_FLATTEN_UNEXPECTED_PAINT')
        resources=inherited(old,'/Resources',{});actual=inherited(new,'/Resources',{})
        for name,value in resources.items():
            require(name in actual,'PDF_PAGE_RESOURCE_MISSING');other=actual[name];value=value.get_object() if hasattr(value,'get_object') else value
            if isinstance(value,dict):
                for key,item in value.items():require(key in other and semantic(item)==semantic(other[key]),'PDF_PAGE_RESOURCE_CHANGED')
            else:require(semantic(value)==semantic(other),'PDF_PAGE_RESOURCE_CHANGED')

def field_tree(reader):
    fields={};binding={};seen=set();canonical_widgets=set()
    def visit(ref,path,parent=None):
        n=ref.get_object();key=ident(n);require(key not in seen,'PDF_DUPLICATE_OR_CYCLIC_FIELD');seen.add(key)
        if parent is not None:require('/Parent' in n and ident(n['/Parent'].get_object())==ident(parent),'PDF_FIELD_PARENT_BINDING')
        if '/T' in n:path=path+[str(n['/T'])]
        kids=[x.get_object() for x in n.get('/Kids',[])];named=[x for x in kids if '/T' in x]
        if named:
            require(len(named)==len(kids),'PDF_MIXED_FIELD_KIDS')
            for child in kids:visit(child,path,n)
            return
        name='.'.join(path);require(name and name not in fields and inherited(n,'/FT') is not None,'PDF_FIELD_IDENTITY')
        fields[name]=n;widgets=kids if kids else ([n] if n.get('/Subtype')=='/Widget' else [])
        for w in widgets:
            require(w.get('/Subtype')=='/Widget','PDF_NON_WIDGET_KID')
            if w is not n:require('/Parent' in w and ident(w['/Parent'].get_object())==key,'PDF_WIDGET_PARENT_BINDING')
            require(ident(w) not in binding,'PDF_DUPLICATE_WIDGET');binding[ident(w)]=name;canonical_widgets.add(ident(w))
    acro=reader.trailer['/Root'].get('/AcroForm',{}) if hasattr(reader,'trailer') else reader.root_object.get('/AcroForm',{})
    acro=acro.get_object() if hasattr(acro,'get_object') else acro
    for ref in acro.get('/Fields',[]):visit(ref,[])
    widgets={name:[] for name in fields};found=set()
    for page in reader.pages:
        for ref in page.get('/Annots',[]):
            w=ref.get_object()
            if w.get('/Subtype')!='/Widget':continue
            key=ident(w);require(key in binding and key not in found,'PDF_ORPHAN_OR_DUPLICATE_WIDGET');found.add(key)
            widgets[binding[key]].append((w,inherited(w,'/V'),inherited(w,'/FT')))
    require(found==canonical_widgets,'PDF_MISSING_PAGE_WIDGET')
    return fields,widgets

def option_label(field,value):
    for option in inherited(field,'/Opt',[]):
        if isinstance(option,(list,tuple)) and str(option[0])==str(value):return str(option[-1])
        if str(option)==str(value):return str(option)
    return str(value)
def shown_text(stream,reader):
    text=[];mode=0;font=0.;fill=stroke=1.;stack=[];resources=stream.get_object().get('/Resources',{});resources=resources.get_object() if hasattr(resources,'get_object') else resources
    for args,op in ContentStream(stream,reader).operations:
        if op==b'q':stack.append((mode,font,fill,stroke))
        elif op==b'Q':
            require(stack,'PDF_APPEARANCE_STACK');mode,font,fill,stroke=stack.pop()
        elif op==b'Tr':mode=int(args[0])
        elif op==b'Tf':font=float(args[1])
        elif op==b'gs':
            state=resources.get('/ExtGState',{}).get(args[0],{});state=state.get_object() if hasattr(state,'get_object') else state;fill=float(state.get('/ca',fill));stroke=float(state.get('/CA',stroke))
        visible=font!=0 and ((mode in (0,2,4,6) and fill>0) or (mode in (1,2,5,6) and stroke>0))
        if visible and op in (b'Tj',b"'",b'"'):text.append(str(args[-1]))
        elif visible and op==b'TJ':text.extend(str(x) for x in args[0] if isinstance(x,str))
    return norm(''.join(text))

def validate_values(fields,widgets,values):
    require(set(values)<=set(fields),'PDF_FIELD_UNKNOWN')
    for name,value in values.items():
        field=fields[name];kind=inherited(field,'/FT');flags=int(inherited(field,'/Ff',0))
        require(kind in ('/Tx','/Ch','/Btn'),'PDF_FIELD_KIND_UNQUALIFIED');require(not flags&1,'PDF_READ_ONLY_FIELD')
        if kind=='/Tx':require(len(value)<=int(inherited(field,'/MaxLen',len(value))),'PDF_FIELD_TOO_LONG')
        elif kind=='/Btn':
            require(not flags&(1<<16),'PDF_PUSHBUTTON_UNQUALIFIED')
            states=set().union(*(set(w['/AP']['/N']) for w,_,_ in widgets[name]));require(value in states,'PDF_BUTTON_STATE_UNKNOWN')
            if flags&(1<<15) and value!='/Off':require(sum(value in w['/AP']['/N'] for w,_,_ in widgets[name])==1,'PDF_RADIO_SELECTION_AMBIGUOUS')
        else:
            options={str(x[0]) if isinstance(x,(list,tuple)) else str(x) for x in inherited(field,'/Opt',[])}
            editable=bool(flags&(1<<17) and flags&(1<<18));require(value in options or editable,'PDF_CHOICE_UNKNOWN')

def verify_interactive(reader,values,source=None):
    fields,widgets=field_tree(reader)
    if source is not None:
        verify_source_pages(reader,source,False)
        old,oldwidgets=field_tree(PdfReader(io.BytesIO(source)));require(set(old)==set(fields),'PDF_FIELD_SET_CHANGED')
        for name in fields:
            require(inherited(old[name],'/FT')==inherited(fields[name],'/FT') and int(inherited(old[name],'/Ff',0))==int(inherited(fields[name],'/Ff',0)),'PDF_FIELD_CONTROLS_CHANGED')
            signature=lambda items:[(tuple(w['/Rect']),int(w.get('/F',0))) for w,_,_ in items]
            require(signature(oldwidgets[name])==signature(widgets[name]),'PDF_WIDGET_SCOPE_CHANGED')
    require(set(values)<=set(fields),'PDF_FIELD_UNKNOWN')
    for name,value in values.items():
        field=fields[name];kind=inherited(field,'/FT');require(str(inherited(field,'/V',''))==value,'PDF_CANONICAL_VALUE')
        for w,v,_ in widgets[name]:
            ap=w.get('/AP',{}).get('/N');require(ap is not None,'PDF_APPEARANCE_MISSING')
            expected=value if kind!='/Btn' or value in ap else '/Off'
            require(str(v or '') in ([value,expected] if kind=='/Btn' and int(inherited(field,'/Ff',0))&(1<<15) else [value]),'PDF_WIDGET_VALUE')
            if kind in ('/Tx','/Ch'):require(shown_text(ap.get_object(),reader)==norm(option_label(field,value) if kind=='/Ch' else value),'PDF_APPEARANCE_VALUE')
            elif kind=='/Btn':
                expected=value if value in ap else '/Off';require(str(w.get('/AS',''))==expected,'PDF_BUTTON_APPEARANCE')
    return fields,widgets

def multiply(a,b):
    return (a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5])
def painted_forms(reader,page):
    found=[]
    def scan(stream,resources,matrix,ancestors):
        resources=resources.get_object() if hasattr(resources,'get_object') else resources
        stack=[]
        for args,op in ContentStream(stream,reader).operations:
            if op==b'q':stack.append(matrix)
            elif op==b'Q':require(stack,'PDF_PAINT_STATE');matrix=stack.pop()
            elif op==b'cm':matrix=multiply(matrix,tuple(float(x) for x in args))
            elif op==b'Do':
                obj=resources.get('/XObject',{}).get(args[0]);require(obj is not None,'PDF_PAINT_RESOURCE');obj=obj.get_object()
                if obj.get('/Subtype')!='/Form':continue
                require(ident(obj) not in ancestors,'PDF_PAINT_CYCLE');m=multiply(matrix,tuple(float(x) for x in obj.get('/Matrix',[1,0,0,1,0,0])))
                box=obj.get('/BBox',[0,0,0,0]);points=[(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]) for x in [float(box[0]),float(box[2])] for y in [float(box[1]),float(box[3])]]
                rect=(min(x for x,y in points),min(y for x,y in points),max(x for x,y in points),max(y for x,y in points))
                found.append((obj,rect));scan(obj,obj.get('/Resources',resources),m,ancestors|{ident(obj)})
    if page.get_contents() is not None:scan(page.get_contents(),page.get('/Resources',{}),(1,0,0,1,0,0),set())
    return found

def verify_flattened(reader,source,values):
    verify_source_pages(reader,source,True)
    original=PdfReader(io.BytesIO(source));fields,widgets=field_tree(original)
    require('/AcroForm' not in reader.trailer['/Root'],'PDF_FLATTEN_INCOMPLETE');require(len(reader.pages)==len(original.pages),'PDF_PAGE_LOSS')
    require(not any(a.get_object().get('/Subtype')=='/Widget' for pg in reader.pages for a in pg.get('/Annots',[])),'PDF_FLATTEN_INCOMPLETE')
    originals={ident(w):(name,w) for name,items in widgets.items() for w,_,_ in items}
    for before,after in zip(original.pages,reader.pages):
        paints=painted_forms(reader,after)
        for ref in before.get('/Annots',[]):
            w=ref.get_object()
            if ident(w) not in originals:continue
            if int(w.get('/F',0))&35:continue
            name,_=originals[ident(w)];field=fields[name];value=values.get(name,str(inherited(field,'/V','')));kind=inherited(field,'/FT');rect=tuple(float(x) for x in w['/Rect'])
            candidates=[obj for obj,box in paints if all(abs(a-b)<.15 for a,b in zip(rect,box))]
            require(candidates,'PDF_FLATTEN_PAINT_MISSING')
            if kind in ('/Tx','/Ch'):
                expected=norm(option_label(field,value) if kind=='/Ch' else value);require(any(shown_text(obj,reader)==expected for obj in candidates),'PDF_FLATTEN_TEXT_VALUE')
            elif kind=='/Btn':
                state=value if value in w['/AP']['/N'] else '/Off';expected=w['/AP']['/N'][state].get_object().get_data();require(any(obj.get_data()==expected for obj in candidates),'PDF_FLATTEN_BUTTON_VALUE')

def flatten_fields(writer):
    """Paint each widget under its own resource name, avoiding radio collisions.

    pypdf 6.10's field-name-only flattening reuses one XObject for multiple radio
    widgets. Fill through its existing API, then paint actual widget appearances.
    """
    from pypdf.generic import NameObject,DictionaryObject,DecodedStreamObject
    for index,page in enumerate(writer.pages):
        resources=page.get('/Resources',DictionaryObject());resources=resources.get_object();page[NameObject('/Resources')]=resources
        xobjects=resources.get('/XObject',DictionaryObject());xobjects=xobjects.get_object();resources[NameObject('/XObject')]=xobjects
        data=page.get_contents().get_data() if page.get_contents() is not None else b'';commands=[]
        for number,ref in enumerate(page.get('/Annots',[])):
            widget=ref.get_object()
            if widget.get('/Subtype')!='/Widget' or int(widget.get('/F',0))&35:continue
            ap=widget['/AP']['/N'].get_object()
            if inherited(widget,'/FT')=='/Btn':ap=ap[widget['/AS']].get_object()
            require(ap.get('/Subtype')=='/Form','PDF_APPEARANCE_FORM_REQUIRED')
            rect=[float(x) for x in widget['/Rect']];box=ap['/BBox'];m=[float(x) for x in ap.get('/Matrix',[1,0,0,1,0,0])]
            points=[(m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]) for x in [float(box[0]),float(box[2])] for y in [float(box[1]),float(box[3])]]
            lowx=min(x for x,y in points);lowy=min(y for x,y in points);width=max(x for x,y in points)-lowx;height=max(y for x,y in points)-lowy
            require(width>0 and height>0,'PDF_APPEARANCE_BOUNDS');sx=(rect[2]-rect[0])/width;sy=(rect[3]-rect[1])/height
            name=NameObject('/PCForm_'+str(index)+'_'+str(number));require(name not in xobjects,'PDF_FLATTEN_RESOURCE_CONFLICT')
            xobjects[name]=ap.indirect_reference
            commands.append(('\nq\n%.10g 0 0 %.10g %.10g %.10g cm\n%s Do\nQ\n'%(sx,sy,rect[0]-sx*lowx,rect[1]-sy*lowy,name)).encode('ascii'))
        stream=DecodedStreamObject();stream.set_data(data+b''.join(commands));page.replace_contents(stream)
    writer.remove_annotations(subtypes='/Widget');writer.root_object.pop(NameObject('/AcroForm'),None)
