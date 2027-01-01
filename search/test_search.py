# SPDX-License-Identifier: Apache-2.0
# Tests for mdzip-text and the LocalSearch module, which must give the same words. Run on Linux with
# a C compiler and GLib's runtime library: python3 search/test_search.py
import ctypes.util
import glob
import json
import os
import shutil
import subprocess
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = tempfile.TemporaryDirectory()
READER = os.path.join(WORK.name, 'reader')


def library(name):
    """The runtime library itself: the .so that linkers look for comes with GLib's headers."""
    found = ctypes.util.find_library(name)
    paths = [p for folder in ('/usr/lib64', '/usr/lib/*-linux-gnu', '/usr/lib') for p in glob.glob(f'{folder}/{found}')]
    return paths[0]


def setUpModule():
    gnome = os.path.join(HERE, 'gnome')
    subprocess.run(['sh', os.path.join(gnome, 'build.sh'), os.path.join(WORK.name, 'module.so')], check=True)
    sources = [os.path.join(gnome, f) for f in ('test.c', 'mdz.c', 'inflate.c')]
    subprocess.run(['cc', '-std=c11', '-g', '-O1', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined',
                    '-fno-sanitize-recover=all', '-o', READER, *sources, library('gio-2.0'), library('gobject-2.0')], check=True)


def archive(files, manifest=None, name='a.mdz'):
    path = os.path.join(WORK.name, name)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for file, data in files.items():
            z.writestr(file, data)
        if manifest is not None:
            z.writestr('manifest.json', manifest if isinstance(manifest, str) else json.dumps(manifest))
    return path


def run(*command):
    return subprocess.run(command, capture_output=True, timeout=60)


class Search(unittest.TestCase):
    def words(self, path):
        """What both give, as words; the module's first line is the title."""
        script = run('/usr/bin/python3', '-I', os.path.join(HERE, 'mdzip-text'), path)
        module = run(READER, path)
        self.assertEqual((script.returncode, module.returncode), (0, 0), module.stderr)
        self.title, text = module.stdout.decode().split('\n', 1)
        self.assertEqual(script.stdout.decode().split(), text.split())
        return text.split()

    def test_every_document_is_read(self):
        path = archive({'index.md': 'One', 'deep/er/two.markdown': 'Two', 'UPPER.MD': 'Three', 'a.txt': 'no'})
        self.assertEqual(self.words(path), ['One', 'Two', 'Three'])

    def test_support_files_are_left_out_at_the_root_only(self):
        path = archive({'index.md': 'x', 'README.md': 'root', 'AGENTS.md': 'root', 'docs/README.md': 'inner'})
        self.assertEqual(self.words(path), ['x', 'inner'])

    def test_the_manifest(self):
        path = archive({'index.md': 'x'}, {
            'title': 'Harbor "q" \U0001f6a2 é', 'description': 'About boats', 'author': {'name': 'Sam', 'email': 'no'},
            'authors': ['Kim', {'name': 'Lee'}, 4, None], 'keywords': ['tide', 'rope'], 'spec': {'title': 'no'}, 'cover': 'no'})
        self.assertEqual(' '.join(self.words(path)), 'Harbor "q" \U0001f6a2 é About boats Sam Kim Lee tide rope x')
        self.assertEqual(self.title, 'Harbor "q" \U0001f6a2 é')

    def test_a_bad_manifest_does_not_hide_the_documents(self):
        for manifest in ('{', '[]', '"x"', '[' * 5000, ' ' * (1 << 20) + '{}'):
            self.assertEqual(self.words(archive({'index.md': 'here'}, manifest)), ['here'])

    def test_markdown_as_words(self):
        for markdown, words in [
            ('a _lighthouse_ and __more__', 'a lighthouse and more'),
            ('snake_case stays', 'snake_case stays'),
            ('naïve _été_ 灯台', 'naïve été 灯台'),
            ('![x](data:image/png;base64,iVBORw0KGgo=) end', '![x]( ) end'),
            ('data: not one; base64, really', 'data: not one; base64, really'),
            ('metadata:image/png;base64,abc', 'metadata:image/png;base64,abc'),
            ('null\0byte', 'null byte'),
        ]:
            self.assertEqual(self.words(archive({'index.md': markdown})), words.split())

    def test_text_that_is_not_utf8(self):
        path = archive({'index.md': b'caf\xe9 and \xed\xa0\x80 \xf0\x9f end'})
        self.assertIn(b'end', run(READER, path).stdout)
        run(READER, path).stdout.decode('utf-8')

    def test_a_long_document_is_left_out_and_the_rest_is_not(self):
        path = archive({'long.md': 'word ' * (16 * 1024 * 1024 // 5 + 1), 'z.md': 'short'})
        self.assertEqual(self.words(path), ['short'])

    def test_turned_off(self):
        path = archive({'index.md': 'words'})
        config = os.path.join(WORK.name, 'config')
        os.makedirs(os.path.join(config, 'mdzip-studio'), exist_ok=True)
        script = lambda: subprocess.run([os.path.join(HERE, 'mdzip-text'), path], capture_output=True, timeout=60,
                                        env={**os.environ, 'XDG_CONFIG_HOME': config})
        self.assertEqual(script().stdout.split(), [b'words'])
        open(os.path.join(config, 'mdzip-studio', 'search-off'), 'w').close()
        off = script()
        self.assertEqual((off.returncode, off.stdout), (0, b''))

    def test_kde_gets_the_same_words(self):
        # As KFileMetaData runs it, with this folder's mdzip-text and not the installed one.
        text = os.path.join(WORK.name, 'mdzip-text')
        shutil.copy(os.path.join(HERE, 'mdzip-text'), text)
        os.chmod(text, 0o755)
        extract = os.path.join(WORK.name, 'extract')
        with open(os.path.join(HERE, 'kde', 'extract')) as source, open(extract, 'w') as copy:
            copy.write(source.read().replace('/usr/bin/mdzip-text', text))

        def answer(path):
            given = json.dumps({'path': path, 'mimetype': 'application/vnd.mdzip+zip'}).encode()
            return json.loads(subprocess.run(['/usr/bin/python3', '-I', extract], input=given, capture_output=True, timeout=60).stdout)

        path = archive({'index.md': 'Zwölf "Boxen"'}, {'title': 'Kämpfer'}, name='a b $x.mdz')
        self.assertEqual(answer(path)['properties']['text'].split(), self.title_and(path))
        bad = answer(os.path.join(WORK.name, 'missing.mdz'))
        self.assertEqual((bad['status'], bad['properties']), ('Error', {}))

    def title_and(self, path):
        return run('/usr/bin/python3', '-I', os.path.join(HERE, 'mdzip-text'), path).stdout.decode().split()

    def test_not_an_archive(self):
        path = os.path.join(WORK.name, 'broken.mdz')
        with open(path, 'wb') as file:
            file.write(b'nonsense')
        self.assertEqual(run('/usr/bin/python3', '-I', os.path.join(HERE, 'mdzip-text'), path).returncode, 1)
        self.assertEqual(run(READER, path).returncode, 1)

    def test_damaged_files_do_no_harm(self):
        path = archive({'index.md': 'Some _text_ é ' * 40, 'b.md': 'data:a/b;base64,abc'},
                       {'title': 'T \u00e9', 'authors': [{'name': 'N'}], 'keywords': ['k']})
        result = run(READER, path, '20000')
        self.assertEqual((result.returncode, result.stderr), (0, b''))


if __name__ == '__main__':
    unittest.main()
