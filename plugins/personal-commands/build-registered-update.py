#!/usr/bin/env python3
"""Build an in-place private update from a freshly downloaded registered ZIP.

The account-bound input and output belong outside tracked source. No endpoint or
credential is created. Preserve the existing app binding and asset bytes.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parent
BASE = {'.app.json', '.codex-plugin/plugin.json',
        'assets/logo.png', 'assets/logo-dark.png',
        'assets/composer-icon.png', 'assets/composer-icon-dark.png'}
SKILLS = {f'skills/{name}/SKILL.md' for name in ('desktop', 'setup')}


def version(value):
    if not re.fullmatch(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)', value):
        raise ValueError('Expected a plain semantic version')
    return tuple(map(int, value.split('.')))


def build(baseline, output, new_version):
    with zipfile.ZipFile(baseline) as z:
        names = z.namelist()
        if len(names) != len(set(names)) or set(names) not in (BASE, BASE | SKILLS):
            raise ValueError('Unexpected baseline layout; review it before updating')
        if any(i.file_size > 5 * 1024 * 1024 for i in z.infolist()):
            raise ValueError('Unexpected baseline member size')
        data = {name: z.read(name) for name in names}
    manifest = json.loads(data['.codex-plugin/plugin.json'])
    if manifest.get('apps') != './.app.json' or not manifest.get('name'):
        raise ValueError('Missing registered identity or mapping')
    if version(new_version) <= version(manifest['version']):
        raise ValueError('Update version must increase')
    original_version = manifest['version']
    binding = data['.app.json']
    json.loads(binding)  # Require a well-formed mapping without logging its contents.
    manifest['version'] = new_version
    manifest['skills'] = './skills/'
    description = 'Control your connected Mac and Windows computers with Personal Commands. Existing local permissions and human emergency stops apply.'
    manifest['description'] = description
    manifest['interface']['shortDescription'] = 'Your connected Mac and Windows computers, with verified device routing.'
    manifest['interface']['longDescription'] = description
    data['.codex-plugin/plugin.json'] = (json.dumps(manifest, indent=2, ensure_ascii=False) + '\n').encode()
    for name in SKILLS:
        data[name] = (ROOT / name).read_bytes()
    # Exclusive creation prevents an update command overwriting retained evidence.
    with Path(output).open('xb') as file:
        with zipfile.ZipFile(file, 'w', compression=zipfile.ZIP_DEFLATED) as z:
            for name, content in sorted(data.items()):
                info = zipfile.ZipInfo(name, date_time=(2026, 10, 20, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                z.writestr(info, content)
    with zipfile.ZipFile(output) as z:
        assert z.testzip() is None
        assert z.read('.app.json') == binding
        assert set(z.namelist()) == BASE | SKILLS
        for name in BASE - {'.codex-plugin/plugin.json'}:
            assert z.read(name) == data[name]
    return {'fromVersion': original_version, 'version': new_version,
            'appBindingPreserved': True, 'assetsPreserved': 4, 'skills': 2,
            'sha256': hashlib.sha256(Path(output).read_bytes()).hexdigest(),
            'bytes': Path(output).stat().st_size}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('version')
    args = parser.parse_args()
    print(json.dumps(build(args.baseline, args.output, args.version)))
