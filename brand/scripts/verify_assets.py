#!/usr/bin/env python3
"""Verify Personal Commands brand from canonical geometry and theme tokens."""
import hashlib, json, pathlib, re, struct, xml.etree.ElementTree as ET
from PIL import Image

ROOT=pathlib.Path(__file__).resolve().parents[1]
tokens=json.loads((ROOT/'tokens/brand.tokens.json').read_text())
geometry=json.loads((ROOT/'src/mark.paths.json').read_text())
manifest=json.loads((ROOT/'generated-manifest.json').read_text())
assert tokens.get('brand')=='Personal Commands'
assert set(geometry['shapes'])=={'p','cUpper','cLower','prompt'}
assert manifest['brand']=='Personal Commands'
files=manifest['files']
assert len(files)>=35
assert len({record['path'] for record in files})==len(files)
def luminance(s):
    assert re.fullmatch(r'#[0-9A-Fa-f]{6}',s),s
    channels=[int(s[i:i+2],16)/255 for i in (1,3,5)]
    linear=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in channels]
    return sum(a*b for a,b in zip(linear,[.2126,.7152,.0722]))
def contrast(a,b):
    high,low=sorted([luminance(a),luminance(b)],reverse=True)
    return (high+.05)/(low+.05)
for value in tokens['palette'].values():luminance(value)
ratios={}
for mode in ('light','dark'):
    semantic=tokens[mode]
    for value in semantic.values():luminance(value)
    for fg,bg in [('text','canvas'),('textMuted','surface'),
                  ('link','canvas'),('primaryText','primary'),('accentText','accent')]:
        ratio=contrast(semantic[fg],semantic[bg])
        assert ratio>=4.5,f'{mode} {fg} / {bg} has low contrast {ratio:.2f}'
        ratios[f'{mode}-{fg}-{bg}']=round(ratio,2)
for item in files:
    f=ROOT/item['path']
    assert f.is_file(),item['path']
    content=f.read_bytes()
    assert len(content)==item['bytes'],item['path']+' length mismatch'
    assert hashlib.sha256(content).hexdigest()==item['sha256'],item['path']+' hash mismatch'
    if f.suffix=='.svg':
        xml=ET.fromstring(content)
        assert xml.tag.endswith('svg')
        assert len(xml.attrib.get('viewBox','').split())==4
    if f.suffix=='.png':
        with Image.open(f) as png:
            png.verify()
for mode in ('light','dark'):
    for size in (16,32,64,128,256,512,1024):
        with Image.open(ROOT/f'assets/png/pc-icon-{mode}-{size}.png') as img:
            assert img.size==(size,size)
icns=(ROOT/'assets/mac/PersonalCommands.icns').read_bytes()
assert icns[:4]==b'icns'
assert struct.unpack('>I',icns[4:8])[0]==len(icns)
offset=8;chunks=0
while offset<len(icns):
    chunklen=struct.unpack('>I',icns[offset+4:offset+8])[0]
    assert chunklen>=8 and offset+chunklen<=len(icns)
    assert icns[offset+8:offset+16]==b'\x89PNG\r\n\x1a\n'
    chunks+=1;offset+=chunklen
assert offset==len(icns) and chunks>=8
css=(ROOT/'tokens/theme.css').read_text()
assert '--pc-link: #087B93' in css
assert '--pc-palette-navy: #0F2D46' in css
assert '--pc-radius-lg:' in css
print(json.dumps({'ok':True,'trackedFiles':len(files),'svg':len(list((ROOT/'assets/svg').glob('*.svg'))),
  'png':len(list((ROOT/'assets/png').glob('*.png'))),'icns':True,
  'iconChunks':chunks,'lightLinkContrast':ratios['light-link-canvas'],
  'darkLinkContrast':ratios['dark-link-canvas']}))
