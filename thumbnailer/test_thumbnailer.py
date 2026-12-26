# SPDX-License-Identifier: Apache-2.0
# Tests for mdzip-thumbnailer. Run on Linux with python3-gi and python3-cairo:
#     python3 thumbnailer/test_thumbnailer.py
import importlib.machinery
import importlib.util
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, 'mdzip-thumbnailer')
loader = importlib.machinery.SourceFileLoader('mdzip_thumbnailer', SCRIPT)
spec = importlib.util.spec_from_loader('mdzip_thumbnailer', loader)
thumbnailer = importlib.util.module_from_spec(spec)
loader.exec_module(thumbnailer)

# A 2x1 red PNG, for a cover.
PNG = bytes.fromhex(
    '89504e470d0a1a0a0000000d4948445200000002000000010802000000'
    '7b40e8dd0000000f4944415478da63f8cfc0f01f000502027fe1b5'
    '0fb50000000049454e44ae426082')


def archive(files):
    handle, path = tempfile.mkstemp(suffix='.mdz')
    os.close(handle)
    with zipfile.ZipFile(path, 'w') as z:
        for name, data in files.items():
            z.writestr(name, json.dumps(data) if isinstance(data, dict) else data)
    return path


class Describe(unittest.TestCase):
    def test_manifest_title_and_author(self):
        path = archive({'manifest.json': {'title': 'Lake trip plan', 'author': {'name': 'Sam'}}, 'index.md': '# Other'})
        self.assertEqual(thumbnailer.describe(path), ('Lake trip plan', 'Sam', None))

    def test_heading_when_the_manifest_has_no_title(self):
        path = archive({'manifest.json': {'entryPoint': 'doc.md'}, 'doc.md': '```\n# not this\n```\n## Sub\n# Real *title* #\n'})
        self.assertEqual(thumbnailer.describe(path)[0], 'Real title')

    def test_entry_point_discovery_without_a_manifest(self):
        path = archive({'README.md': '# Support file', 'notes.md': '# The notes'})
        self.assertEqual(thumbnailer.describe(path)[0], 'The notes')

    def test_file_name_last(self):
        path = archive({'a.md': 'no heading', 'b.md': 'none here'})
        self.assertEqual(thumbnailer.describe(path)[0], os.path.splitext(os.path.basename(path))[0])

    def test_project_mode_counts_pages_but_not_support_files(self):
        path = archive({'manifest.json': {'title': 'Help', 'mode': 'project', 'author': 'Docs team'},
                        'index.md': '', 'guide/a.md': '', 'guide/b.markdown': '', 'README.md': '', 'AGENTS.md': ''})
        self.assertEqual(thumbnailer.describe(path)[1], 'Docs team · 3 pages')

    def test_cover(self):
        path = archive({'manifest.json': {'title': 'T', 'cover': 'images/c.png'}, 'index.md': '', 'images/c.png': PNG})
        self.assertEqual(thumbnailer.describe(path)[2], PNG)
        missing = archive({'manifest.json': {'title': 'T', 'cover': 'images/none.png'}, 'index.md': ''})
        self.assertIsNone(thumbnailer.describe(missing)[2])

    def test_broken_manifest_is_ignored(self):
        path = archive({'manifest.json': '{not json', 'index.md': '# From the heading'})
        self.assertEqual(thumbnailer.describe(path)[0], 'From the heading')


class Command(unittest.TestCase):
    def run_it(self, path, size):
        out = tempfile.mktemp(suffix='.png')
        result = subprocess.run([sys.executable, SCRIPT, '-s', str(size), path, out], capture_output=True, text=True)
        return result, out

    def test_writes_a_png_of_the_page_shape(self):
        for size, cover in [(256, False), (128, True), (32, False)]:
            files = {'manifest.json': {'title': 'A long title that has to wrap over several lines', 'author': 'A',
                                       **({'cover': 'c.png'} if cover else {})}, 'index.md': ''}
            if cover:
                files['c.png'] = PNG
            result, out = self.run_it(archive(files), size)
            self.assertEqual(result.returncode, 0, result.stderr)
            with open(out, 'rb') as png:
                header = png.read(24)
            self.assertEqual(header[:8], b'\x89PNG\r\n\x1a\n')
            self.assertEqual(struct.unpack('>II', header[16:24]), (round(size * 0.78), size))

    def test_not_a_zip(self):
        handle, path = tempfile.mkstemp(suffix='.mdz')
        os.write(handle, b'not a zip')
        os.close(handle)
        result, _ = self.run_it(path, 128)
        self.assertEqual(result.returncode, 1)


if __name__ == '__main__':
    unittest.main()
