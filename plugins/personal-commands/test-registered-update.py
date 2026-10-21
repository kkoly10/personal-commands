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


if __name__ == '__main__':
    unittest.main()
