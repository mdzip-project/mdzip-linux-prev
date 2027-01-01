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
import time
import unittest
import unittest.mock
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


class FirstPage(unittest.TestCase):
    def test_blocks(self):
        markdown = ('---\ntitle: x\n---\n<!-- a\nnote -->\nFirst line\nsame paragraph.  \nAfter a break\\\nand another.\n\n'
                    'Setext\n------\n\n- one\n  still one\n- [x] two\n3. three\n\n> quoted\n> text\n\n```py\na < b\n\n  # c\n```\n'
                    '| A | B |\n|---|---|\n| 1 | 2 |\n\n***\n\n![only a picture](a.png)\n\n[ref]: https://example.com\n## End ##\n')
        self.assertEqual(thumbnailer.blocks(markdown), [
            ('text', 'First line same paragraph.\nAfter a break\nand another.'),
            ('heading', 'Setext'), ('item', '• one still one'), ('item', '• two'), ('item', '3. three'),
            ('quote', 'quoted text'), ('code', 'a < b\n\n  # c'), ('table', 'A   B'), ('table', '1   2'), ('heading', 'End')])

    def test_inline(self):
        for markdown, markup in [
            ('**Open `.mdz` files** now', '<b>Open <tt>.mdz</tt> files</b> now'),
            ('a *b* _c_ snake_case_name 2 * 3 * 4', 'a <i>b</i> <i>c</i> snake_case_name 2 * 3 * 4'),
            ('[text](http://x "t") and ![pic](p.png)more[^1]', 'text and more'),
            ('R&D &amp; <b>x</b> 1 < 2 \\*not\\* `<i>`', 'R&amp;D &amp; x 1 &lt; 2 *not* <tt>&lt;i&gt;</tt>'),
        ]:
            self.assertEqual(thumbnailer.inline(markdown), markup)

    def test_leaves_out_the_heading_that_is_the_title(self):
        path = archive({'manifest.json': {'title': 'R&D'}, 'index.md': '# R&D\n\nText.\n'})
        self.assertEqual(thumbnailer.first_page(path, 'R&D'), [('text', 'Text.')])
        self.assertEqual(thumbnailer.first_page(path, 'Other')[0], ('heading', 'R&amp;D'))
        self.assertEqual(thumbnailer.first_page(archive({'a.md': 'x', 'b.md': 'y'}), 'x'), [])

    def test_text_stays_on_the_page_and_changes_only_large_sizes(self):
        words = 'word ' * 4000
        for body in [[('text', words)], [('item', '• ' + words)], [('quote', words)], [('code', 'line\n' * 4000)],
                     [('text', '<b>one <i>two</b> three</i>')] * 90, [('heading', 'Heading')] * 90]:
            for pango in {thumbnailer.PANGO, False}:
                self.addCleanup(setattr, thumbnailer, 'PANGO', thumbnailer.PANGO)
                thumbnailer.PANGO = pango
                surface = thumbnailer.render(512, 'Title', 'Author', None, body)
                data, stride, width = surface.get_data(), surface.get_stride(), surface.get_width()
                row = lambda y: {bytes(data[y * stride + x * 4:y * stride + x * 4 + 3]) for x in range(8, width - 8)}
                self.assertTrue(any(len(row(y)) > 1 for y in range(440, 485)), body[0][0])
                self.assertEqual(set().union(*(row(y) for y in range(492, 508))), {b'\xff\xff\xff'}, body[0][0])

    def test_folder_icons_have_no_text(self):
        path = archive({'manifest.json': {'title': 'T'}, 'index.md': 'Some text.\n'})
        drawn = []
        self.addCleanup(setattr, thumbnailer, 'render', thumbnailer.render)
        thumbnailer.render = lambda *args: drawn.append(args[4]) or self.surface
        self.surface = unittest.mock.Mock()
        for size in (128, 256, 300, 1024):
            thumbnailer.main(['-s', str(size), path, 'unused.png'])
        text = [('text', 'Some text.')]
        self.assertEqual(drawn, [[], [], text, text])

    def test_awkward_text_is_quick(self):
        start = time.monotonic()
        for piece in ['*', '**a ', '`', '``a` ', '[', '![a', '<a ', '_a ', '\\', '[a](', '> ', '- ', '|', '<!--', '&', '\x01\x02']:
            thumbnailer.blocks((piece * thumbnailer.MAX_START)[:thumbnailer.MAX_START])
        self.assertLess(time.monotonic() - start, 5)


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
