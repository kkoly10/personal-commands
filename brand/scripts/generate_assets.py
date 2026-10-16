#!/usr/bin/env python3
"""Generate crisp SVG, PNG, macOS ICNS and CSS/TS brand assets offline."""
from __future__ import annotations
import hashlib, json, math, pathlib, re, subprocess, sys, tempfile, xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageOps

ROOT=pathlib.Path(__file__).resolve().parents[1]
TOKENS=json.loads((ROOT/'tokens/brand.tokens.json').read_text())
MARK=json.loads((ROOT/'src/mark.paths.json').read_text())
P=TOKENS['palette']; SHAPE=MARK['shapes']
SVG=ROOT/'assets/svg'; PNG=ROOT/'assets/png'; MAC=ROOT/'assets/mac'
for folder in (SVG,PNG,MAC):folder.mkdir(parents=True,exist_ok=True)
FONT="-apple-system,BlinkMacSystemFont,'SF Pro Display',Inter,'Helvetica Neue',Arial,sans-serif"
DEFS='<defs><linearGradient id="pc-teal" x1="0%" y1="0%" x2="100%" y2="100%"><stop stop-color="#16A8C0"/><stop offset="1" stop-color="#087F9E"/></linearGradient></defs>'
def open_svg(w,h,viewbox):
    return f'<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Personal Commands logo" width="{w}" height="{h}" viewBox="{viewbox}" fill="none">'
def color(name,mode):
    if mode=='mono':return P['charcoal']
    if mode=='white':return P['white']
    if name in ('cLower','prompt'):return 'url(#pc-teal)'
    return P['white'] if mode=='inverse' else P['charcoal']
def mark(mode='standard'):
    return '<g data-pc-mark="true">'+''.join(f'<path d="{SHAPE[k]}" fill="{color(k,mode)}"/>' for k in ('p','cUpper','cLower','prompt'))+'</g>'
def svgfile(name,body,w,h,vb):
    content=open_svg(w,h,vb)+DEFS+body+'</svg>\n'
    ET.fromstring(content)
    (SVG/name).write_text(content)
for name,mode in [('pc-mark.svg','standard'),('pc-mark-inverse.svg','inverse'),('pc-mark-monochrome.svg','mono'),('pc-mark-white.svg','white')]:
    svgfile(name,mark(mode),602,470,'65 55 602 470')
def icon_content(mode):
    background=P['navy'] if mode=='inverse' else P['snow']
    return f'<rect width="1024" height="1024" rx="225" fill="{background}"/><g transform="translate(55 141) scale(1.28)">'+mark(mode)+'</g>'
svgfile('pc-app-icon-light.svg',icon_content('standard'),1024,1024,'0 0 1024 1024')
svgfile('pc-app-icon-dark.svg',icon_content('inverse'),1024,1024,'0 0 1024 1024')
def wordmark(x,y,size,mode,center=False):
    ink=P['snow'] if mode=='inverse' else P['charcoal']
    cyan=P['tealBright'] if mode=='inverse' else P['tealDeep']
    anchor=' text-anchor="middle"' if center else ''
    return f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="700" letter-spacing="-2.5"{anchor}><tspan fill="{ink}">Personal </tspan><tspan fill="{cyan}">Commands</tspan></text>'
for mode,suffix in [('standard',''),('inverse','-inverse')]:
    svgfile('pc-horizontal'+suffix+'.svg','<g transform="translate(0 20) scale(.5)">'+mark(mode)+'</g>'+wordmark(340,175,78,mode),1280,300,'0 0 1280 300')
    tagline=P['slate'] if mode=='standard' else '#BBCDD6'
    stacked='<g transform="translate(160 0) scale(1.28)">'+mark(mode)+'</g>'+wordmark(550,709,82,mode,True)
    stacked+=f'<text x="550" y="767" text-anchor="middle" font-size="22" fill="{tagline}" font-family="{FONT}" letter-spacing="6">YOUR COMMANDS. A MORE CAPABLE YOU.</text>'
    svgfile('pc-stacked'+suffix+'.svg',stacked,1100,850,'0 0 1100 850')
svgfile('pc-favicon.svg',f'<rect width="256" height="256" rx="54" fill="{P["navy"]}"/><path d="M89 75 L157 128 L89 181" stroke="{P["tealBright"]}" stroke-width="34" stroke-linejoin="round" stroke-linecap="round"/>',256,256,'0 0 256 256')
def key(v):return re.sub(r'(?<!^)(?=[A-Z])','-',v).lower()
css=['/* Generated brand variables from brand.tokens.json */',':root {','  color-scheme: light;']
for k,v in P.items():css.append(f'  --pc-palette-{key(k)}: {v};')
for k,v in TOKENS['light'].items():css.append(f'  --pc-{key(k)}: {v};')
for k,v in TOKENS['typography']['sizes'].items():css.append(f'  --pc-text-{k}: {v};')
for k,v in [('font-sans',TOKENS['typography']['family']),('font-display',TOKENS['typography']['displayFamily']),('font-mono',TOKENS['typography']['monoFamily'])]:css.append(f'  --pc-{k}: {v};')
for prefix,data in [('space',TOKENS['spacing']),('radius',TOKENS['radii']),('shadow',TOKENS['shadow']),('motion',TOKENS['motion'])]:
    for k,v in data.items():css.append(f'  --pc-{prefix}-{k}: {v};')
css+=['}',':root[data-theme="dark"], .pc-theme-dark {','  color-scheme: dark;']
for k,v in TOKENS['dark'].items():css.append(f'  --pc-{key(k)}: {v};')
css+=['}','@media (prefers-reduced-motion: reduce) {','  :root { --pc-motion-fast: 0ms; --pc-motion-normal: 0ms; --pc-motion-slow: 0ms; }','}']
(ROOT/'tokens/theme.css').write_text('\n'.join(css)+'\n')
(ROOT/'tokens/brand.ts').write_text('/** Generated from brand.tokens.json; do not edit. */\nexport const personalCommandsTokens = '+json.dumps(TOKENS,indent=2)+" as const;\nexport type PersonalCommandsTheme = 'light' | 'dark';\n")
(ROOT/'tokens/README.md').write_text('Personal Commands canonical tokens: brand.tokens.json. Outputs: theme.css and brand.ts.\nImport theme.css in the website/PWA. Use semantic --pc-canvas, --pc-text, --pc-primary, --pc-accent, --pc-link, --pc-radius-lg. Set data-theme="dark" to switch themes. Decorative bright cyan is not accessible small-body text on white. No bundled fonts.\n')
RE_CMD=re.compile(r'[MLHVCZ]|-?\d+(?:\.\d+)?')
def polygonize(d):
    parts=RE_CMD.findall(d);i=0;pos=(0.,0.);begin=pos;points=[]
    while i<len(parts):
        cmd=parts[i];i+=1
        if cmd=='M':pos=(float(parts[i]),float(parts[i+1]));begin=pos;i+=2;points.append(pos)
        elif cmd=='L':pos=(float(parts[i]),float(parts[i+1]));i+=2;points.append(pos)
        elif cmd=='H':pos=(float(parts[i]),pos[1]);i+=1;points.append(pos)
        elif cmd=='V':pos=(pos[0],float(parts[i]));i+=1;points.append(pos)
        elif cmd=='C':
            a=(float(parts[i]),float(parts[i+1]));b=(float(parts[i+2]),float(parts[i+3]));c=(float(parts[i+4]),float(parts[i+5]));i+=6
            q=pos;steps=max(18,int(math.dist(pos,c)/4))
            for k in range(1,steps+1):
                t=k/steps;u=1-t;points.append((u**3*q[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t**3*c[0],u**3*q[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t**3*c[1]))
            pos=c
        elif cmd=='Z':points.append(begin)
        else:raise ValueError('Unsupported SVG path command '+cmd)
    return points
POLYS={k:polygonize(v) for k,v in SHAPE.items()}
def rgb(h):return tuple(int(h[i:i+2],16) for i in (1,3,5))
def gradient(size):
    return ImageOps.colorize(Image.linear_gradient('L').resize((size,size)),rgb('#16A8C0'),rgb('#087F9E')).convert('RGBA')
def mark_to_rgba(canvas,size,mode):
    scale=1.28*size/1024;ox=55*size/1024;oy=141*size/1024
    clear=Image.new('RGBA',canvas.size,(0,0,0,0));grad=gradient(size)
    for name in ('p','cUpper','cLower','prompt'):
        pts=[(round(x*scale+ox),round(y*scale+oy)) for x,y in POLYS[name]]
        m=Image.new('L',canvas.size,0);ImageDraw.Draw(m).polygon(pts,fill=255)
        fg=grad if name in ('cLower','prompt') else Image.new('RGBA',canvas.size,rgb(P['white'] if mode=='dark' else P['charcoal'])+(255,))
        canvas.alpha_composite(Image.composite(fg,clear,m))
    return canvas
def icon(size,mode):
    factor=2 if size>=64 else 5;n=size*factor
    im=Image.new('RGBA',(n,n),(0,0,0,0))
    ImageDraw.Draw(im).rounded_rectangle((0,0,n-1,n-1),radius=round(225*n/1024),fill=rgb(P['navy'] if mode=='dark' else P['snow'])+(255,))
    mark_to_rgba(im,n,mode)
    return im.resize((size,size),Image.Resampling.LANCZOS)
def compact(size):
    factor=6 if size<=32 else 3;n=size*factor
    im=Image.new('RGBA',(n,n),(0,0,0,0));d=ImageDraw.Draw(im)
    d.rounded_rectangle((0,0,n-1,n-1),radius=round(.21*n),fill=rgb(P['navy'])+(255,))
    pts=[(int(n*.35),int(n*.29)),(int(n*.64),int(n*.5)),(int(n*.35),int(n*.71))];w=round(n*.125)
    d.line(pts,fill=rgb(P['tealBright'])+(255,),width=w,joint='curve')
    for x,y in pts:d.ellipse((x-w//2,y-w//2,x+w//2,y+w//2),fill=rgb(P['tealBright'])+(255,))
    return im.resize((size,size),Image.Resampling.LANCZOS)
for variant in ('light','dark'):
    for size in (16,32,64,128,256,512,1024):icon(size,variant).save(PNG/f'pc-icon-{variant}-{size}.png',optimize=True)
for size in (16,32,48,64,128,256):compact(size).save(PNG/f'pc-compact-{size}.png',optimize=True)
for src,dst in [('pc-icon-light-512.png','logo.png'),('pc-icon-dark-512.png','logo-dark.png'),('pc-icon-light-256.png','composer-icon.png'),('pc-icon-dark-256.png','composer-icon-dark.png')]:
    (PNG/dst).write_bytes((PNG/src).read_bytes())
with tempfile.TemporaryDirectory(prefix='pc-iconset-') as temp:
    iconset=pathlib.Path(temp)/'PersonalCommands.iconset';iconset.mkdir()
    for size in (16,32,128,256,512):
        for scale in (1,2):
            suffix=f'icon_{size}x{size}'+('@2x' if scale==2 else '')
            icon(size*scale,'light').save(iconset/(suffix+'.png'))
    # Make a self-contained modern .icns container from verified PNGs.
    # No shell commands, Xcode, developer signing or external converters.
    # Retains a consistent icon without depending on iconutil availability.
    import struct
    resources=[
        ('icp4','icon_16x16.png'),
        ('ic11','icon_16x16@2x.png'),
        ('icp5','icon_32x32.png'),
        ('ic12','icon_32x32@2x.png'),
        ('ic07','icon_128x128.png'),
        ('ic13','icon_128x128@2x.png'),
        ('ic08','icon_256x256.png'),
        ('ic14','icon_256x256@2x.png'),
        ('ic09','icon_512x512.png'),
        ('ic10','icon_512x512@2x.png')
    ]
    payload=b''.join(
        kind.encode('ascii')+struct.pack('>I',len((iconset/file).read_bytes())+8)+(iconset/file).read_bytes()
        for kind,file in resources
    )
    (MAC/'PersonalCommands.icns').write_bytes(b'icns'+struct.pack('>I',len(payload)+8)+payload)
files=[]
for folder in ('assets/svg','assets/png','assets/mac','tokens'):
    for f in sorted((ROOT/folder).rglob('*')):
        if f.is_file():files.append({'path':f.relative_to(ROOT).as_posix(),'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()})
(ROOT/'generated-manifest.json').write_text(json.dumps({'version':1,'brand':'Personal Commands','source':'approved PC mark #2','files':files},indent=2)+'\n')
print(json.dumps({'svg':len(list(SVG.glob('*.svg'))),'png':len(list(PNG.glob('*.png'))),'icns':(MAC/'PersonalCommands.icns').exists(),'files':len(files)}))
