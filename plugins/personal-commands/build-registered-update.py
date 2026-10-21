#!/usr/bin/env python3
"""Build an in-place private update from a freshly downloaded registered ZIP.

The account-bound input and output belong outside tracked source. No endpoint or
credential is created. Preserve the existing app binding. Assets are preserved
unless an explicit branding update selects the repository's approved assets.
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


def build(baseline, output, new_version, *, apply_branding=False):
    with zipfile.ZipFile(baseline) as z:
        names = z.namelist()
        if len(names) != len(set(names)) or set(names) not in (BASE, BASE | SKILLS, BASE | SKILLS | {'plugin.json'}):
            raise ValueError('Unexpected baseline layout; review it before updating')
        if any(i.file_size > 5 * 1024 * 1024 for i in z.infolist()):
            raise ValueError('Unexpected baseline member size')
        data = {name: z.read(name) for name in names}
    manifest = json.loads(data['.codex-plugin/plugin.json'])
    if manifest.get('apps') != './.app.json' or not manifest.get('name'):
        raise ValueError('Missing registered identity or mapping')
    if 'plugin.json' in data:
        portable = json.loads(data['plugin.json'])
        if (portable.get('name') != manifest['name'] or portable.get('version') != manifest['version'] or
                portable.get('extensions', {}).get('com.openai', {}).get('apps') != manifest['apps']):
            raise ValueError('Contradictory portable identity or registered mapping')
    if version(new_version) <= version(manifest['version']):
        raise ValueError('Update version must increase')
    original_version = manifest['version']
    binding = data['.app.json']
    previous_assets = {name: data[name] for name in BASE - {'.app.json', '.codex-plugin/plugin.json'}}
    json.loads(binding)  # Require a well-formed mapping without logging its contents.
    manifest['version'] = new_version
    manifest['skills'] = './skills/'
    description = 'Control your connected Mac and Windows computers with Personal Commands. Existing local permissions and human emergency stops apply.'
    manifest['description'] = description
    manifest['interface']['shortDescription'] = 'Your connected Mac and Windows computers, with verified device routing.'
    manifest['interface']['longDescription'] = description
    if apply_branding:
        approved = json.loads((ROOT / 'plugin.json').read_text())['extensions']['com.openai']['interface']
        for key in ('displayName', 'shortDescription', 'developerName', 'category',
                    'brandColor', 'brandColorDark', 'logo', 'logoDark',
                    'composerIcon', 'composerIconDark'):
            manifest['interface'][key] = approved[key]
        for name in BASE - {'.app.json', '.codex-plugin/plugin.json'}:
            content = (ROOT / name).read_bytes()
            if content[:8] != b'\x89PNG\r\n\x1a\n' or not 64 <= len(content) <= 5 * 1024 * 1024:
                raise ValueError('Invalid approved PNG asset: ' + name)
            width, height = int.from_bytes(content[16:20], 'big'), int.from_bytes(content[20:24], 'big')
            if width != height or not 48 <= width <= 4096:
                raise ValueError('Invalid approved icon dimensions: ' + name)
            data[name] = content
    data['.codex-plugin/plugin.json'] = (json.dumps(manifest, indent=2, ensure_ascii=False) + '\n').encode()
    if apply_branding or 'plugin.json' in data:
        portable = {'$schema': 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
                    'name': manifest['name'], 'version': new_version,
                    'description': description, 'author': manifest.get('author', {'name': 'Personal Commands'}),
                    'extensions': {'com.openai': {'apps': manifest['apps'],
                        'interface': manifest['interface'], 'onboardingSkill': './skills/setup/SKILL.md'}}}
        data['plugin.json'] = (json.dumps(portable, indent=2, ensure_ascii=False) + '\n').encode()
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
        assert set(z.namelist()) == BASE | SKILLS | ({'plugin.json'} if 'plugin.json' in data else set())
        for name in BASE - {'.codex-plugin/plugin.json'}:
            assert z.read(name) == data[name]
    changed_assets = sum(data[name] != old for name, old in previous_assets.items())
    return {'fromVersion': original_version, 'version': new_version,
            'appBindingPreserved': True, 'assetsPreserved': 4 - changed_assets,
            'approvedAssetsSelected': 4 if apply_branding else 0,
            'assetsUpdated': changed_assets, 'skills': 2,
            'sha256': hashlib.sha256(Path(output).read_bytes()).hexdigest(),
            'bytes': Path(output).stat().st_size}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('version')
    parser.add_argument('--apply-branding', action='store_true', help='Use the approved repository logo, icons and display branding')
    args = parser.parse_args()
    print(json.dumps(build(args.baseline, args.output, args.version, apply_branding=args.apply_branding)))
