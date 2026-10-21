import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location('builder', Path(__file__).with_name('build-registered-update.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class RegisteredUpdate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='pc-plugin-update-test-')
        self.addCleanup(self.tmp.cleanup)
        self.baseline = Path(self.tmp.name) / 'original.zip'
        self.output = Path(self.tmp.name) / 'updated.zip'
        self.binding = b'{"apps":{"synthetic":"fixture-only"}}\n'
        self.manifest = {'name': 'synthetic-fixture', 'version': '1.0.1',
                         'apps': './.app.json', 'interface': {'displayName': 'Fixture'}}

    def fixture(self, extra=None):
        with zipfile.ZipFile(self.baseline, 'w') as z:
            for name in builder.BASE:
                content = (self.binding if name == '.app.json' else
                           json.dumps(self.manifest).encode() if name.endswith('plugin.json') else
                           ('fixture-bytes:' + name).encode())
                z.writestr(name, content)
            if extra:
                z.writestr(*extra)

    def test_preserves_identity_binding_and_assets_and_adds_skills(self):
        self.fixture()
        receipt = builder.build(self.baseline, self.output, '1.0.2')
        with zipfile.ZipFile(self.baseline) as old, zipfile.ZipFile(self.output) as new:
            for name in builder.BASE - {'.codex-plugin/plugin.json'}:
                self.assertEqual(new.read(name), old.read(name))
            meta = json.loads(new.read('.codex-plugin/plugin.json'))
            self.assertEqual(meta['name'], self.manifest['name'])
            self.assertEqual(meta['interface']['displayName'], 'Fixture')
            self.assertEqual(meta['version'], '1.0.2')
            self.assertEqual(meta['apps'], './.app.json')
            for name in builder.SKILLS:
                self.assertEqual(new.read(name), (builder.ROOT / name).read_bytes())
        self.assertTrue(receipt['appBindingPreserved'])

    def test_rejects_nonincreasing_or_invalid_versions(self):
        self.fixture()
        for value in ('1.0.1', '0.9.9', 'garbage', '01.0.2'):
            with self.assertRaises(ValueError):
                builder.build(self.baseline, self.output, value)
        self.assertFalse(self.output.exists())

    def test_rejects_unexpected_file(self):
        self.fixture(('../unexpected', b'fixture'))
        with self.assertRaises(ValueError):
            builder.build(self.baseline, self.output, '1.0.2')
        self.assertFalse(self.output.exists())

    def test_rejects_missing_mapping(self):
        self.manifest.pop('apps')
        self.fixture()
        with self.assertRaises(ValueError):
            builder.build(self.baseline, self.output, '1.0.2')

    def test_never_overwrites_existing_output(self):
        self.fixture()
        self.output.write_bytes(b'preserve-existing-evidence')
        with self.assertRaises(FileExistsError):
            builder.build(self.baseline, self.output, '1.0.2')
        self.assertEqual(self.output.read_bytes(), b'preserve-existing-evidence')

    def test_explicit_branding_replaces_placeholder_icons_and_name_without_changing_binding(self):
        self.fixture()
        receipt = builder.build(self.baseline, self.output, '1.0.3', apply_branding=True)
        with zipfile.ZipFile(self.output) as z:
            self.assertEqual(z.read('.app.json'), self.binding)
            meta = json.loads(z.read('.codex-plugin/plugin.json'))
            self.assertEqual(meta['name'], self.manifest['name'])
            self.assertEqual(meta['apps'], './.app.json')
            self.assertEqual(meta['interface']['displayName'], 'Personal Commands')
            portable = json.loads(z.read('plugin.json'))
            self.assertEqual(portable['name'], meta['name'])
            self.assertEqual(portable['version'], meta['version'])
            self.assertEqual(portable['extensions']['com.openai']['apps'], './.app.json')
            self.assertEqual(portable['extensions']['com.openai']['interface'], meta['interface'])
            for name in builder.BASE - {'.codex-plugin/plugin.json', '.app.json'}:
                self.assertEqual(z.read(name), (builder.ROOT / name).read_bytes())
                self.assertNotEqual(z.read(name), ('fixture-bytes:' + name).encode())
            self.assertNotIn('mcpServers', meta)
        self.assertEqual(receipt['assetsUpdated'], 4)
        self.assertEqual(receipt['assetsPreserved'], 0)

    def test_branding_an_existing_skills_package_keeps_skill_bytes_and_increases_version(self):
        self.fixture()
        first = Path(self.tmp.name) / 'first.zip'
        builder.build(self.baseline, first, '1.0.2')
        builder.build(first, self.output, '1.0.3', apply_branding=True)
        with zipfile.ZipFile(first) as old, zipfile.ZipFile(self.output) as new:
            for name in builder.SKILLS:
                self.assertEqual(new.read(name), old.read(name))
            self.assertEqual(json.loads(new.read('.codex-plugin/plugin.json'))['version'], '1.0.3')

    def test_already_correct_icons_are_not_reported_as_changed(self):
        self.fixture()
        first = Path(self.tmp.name) / 'first.zip'
        builder.build(self.baseline, first, '1.0.2', apply_branding=True)
        receipt = builder.build(first, self.output, '1.0.3', apply_branding=True)
        self.assertEqual(receipt['assetsUpdated'], 0)
        self.assertEqual(receipt['assetsPreserved'], 4)
        self.assertEqual(receipt['approvedAssetsSelected'], 4)

    def test_conflicting_portable_mapping_is_rejected_before_output(self):
        self.fixture()
        first = Path(self.tmp.name) / 'first.zip'
        builder.build(self.baseline, first, '1.0.2', apply_branding=True)
        corrupt = Path(self.tmp.name) / 'corrupt.zip'
        with zipfile.ZipFile(first) as source, zipfile.ZipFile(corrupt, 'w') as z:
            for name in source.namelist():
                content = source.read(name)
                if name == 'plugin.json':
                    meta = json.loads(content)
                    meta['extensions']['com.openai']['apps'] = './another-mapping.json'
                    content = json.dumps(meta).encode()
                z.writestr(name, content)
        with self.assertRaises(ValueError):
            builder.build(corrupt, self.output, '1.0.3', apply_branding=True)
        self.assertFalse(self.output.exists())


if __name__ == '__main__':
    unittest.main()
