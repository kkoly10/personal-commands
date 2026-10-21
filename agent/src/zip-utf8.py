"""Set ZIP UTF-8 name flags on our own ditto output, without changing payloads.

The captured filesystem tree is the independent filename oracle. Never apply
this assumption to an arbitrary customer archive or guess its legacy encoding.
"""
import os, struct, sys, unicodedata, zipfile
from pathlib import Path

archive, source = Path(sys.argv[1]), Path(sys.argv[2])
normal = lambda s: unicodedata.normalize('NFC', s.rstrip('/'))
allowed = {normal(source.name)}
if source.is_dir():
    for parent, dirs, files in os.walk(source):
        relative = Path(parent).relative_to(source)
        for name in dirs + files:
            allowed.add(normal((Path(source.name) / relative / name).as_posix()))

def expected(name):
    n = normal(name)
    if n == '__MACOSX':
        return True
    if n.startswith('__MACOSX/'):
        n = n[len('__MACOSX/'):]
        parent, _, leaf = n.rpartition('/')
        if leaf.startswith('._'):
            n = (parent + '/' if parent else '') + leaf[2:]
    return n in allowed

with zipfile.ZipFile(archive) as z:
    entries, central = z.infolist(), z.start_dir
with archive.open('r+b') as f:
    for entry in entries:
        f.seek(entry.header_offset)
        local = f.read(30)
        if local[:4] != b'PK\x03\x04':
            raise ValueError('ARCHIVE_HEADER_INVALID')
        size = struct.unpack_from('<H', local, 26)[0]
        raw_name = f.read(size)
        name = raw_name.decode('utf-8', errors='strict')
        if not expected(name):
            raise ValueError('ARCHIVE_SOURCE_NAME_MISMATCH')
        f.seek(entry.header_offset + 6)
        f.write(struct.pack('<H', struct.unpack_from('<H', local, 6)[0] | 0x800))
        f.seek(central)
        header = f.read(46)
        if header[:4] != b'PK\x01\x02':
            raise ValueError('ARCHIVE_HEADER_INVALID')
        name_size, extra_size, comment_size = struct.unpack_from('<HHH', header, 28)
        if f.read(name_size) != raw_name:
            raise ValueError('ARCHIVE_NAME_CONTRADICTION')
        f.seek(central + 8)
        f.write(struct.pack('<H', struct.unpack_from('<H', header, 8)[0] | 0x800))
        central += 46 + name_size + extra_size + comment_size
    f.flush()
    os.fsync(f.fileno())
with zipfile.ZipFile(archive) as z:
    if any(not expected(i.filename) for i in z.infolist()) or z.testzip() is not None:
        raise ValueError('ARCHIVE_READBACK_FAILED')
