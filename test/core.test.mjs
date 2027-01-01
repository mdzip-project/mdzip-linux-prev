// Tests for plugin/mdzip-preview/core.js. Run with `npm test` in web/, or
// `node --test test/` here. The cases follow mdzip-win-prev's Rust tests.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import * as core from '../plugin/mdzip-preview/core.js';

const ORIGIN = `${core.SCHEME}://0b5e1c2a-0000-4000-8000-000000000000`;

test('asset types, any case', () => {
    assert.equal(core.assetType('a/b.PNG'), 'image/png');
    assert.equal(core.assetType('x.svg'), 'image/svg+xml');
    assert.equal(core.assetType('x.md'), null);
    assert.equal(core.assetType('x.js'), null);
    assert.equal(core.assetType('x.html'), null);
    assert.equal(core.assetType('x.png.'), null);
    assert.equal(core.assetType('dir.png/file'), null);
    assert.equal(core.assetType('png'), null);
});

test('asset paths resolve . and .. and never leave /', () => {
    assert.equal(core.assetFilePath('/home/kyle/notes/pics/a.png'), '/home/kyle/notes/pics/a.png');
    assert.equal(core.assetFilePath('/home/kyle/notes/../shared/./b.jpg'), '/home/kyle/shared/b.jpg');
    assert.equal(core.assetFilePath('/../../../etc/x.png'), '/etc/x.png');
    assert.equal(core.assetFilePath('/home/kyle/a.png/..'), null);
    assert.equal(core.assetFilePath('/etc/passwd'), null);
    assert.equal(core.assetFilePath('/home/kyle/.ssh/id_ed25519'), null);
    assert.equal(core.assetFilePath('/home/kyle/a\nb.png'), null);
    assert.equal(core.assetFilePath('/'), null);
});

test('routes of an archive preview', () => {
    const mdz = {documentPath: core.MDZ_DOCUMENT_PATH, hasFolder: false};
    assert.deepEqual(core.route(mdz, '/preview.html'), {kind: 'page'});
    assert.deepEqual(core.route(mdz, '/.mdzip-preview/file'), {kind: 'file'});
    assert.equal(core.route(mdz, '/.mdzip-preview/preview.js').kind, 'script');
    assert.equal(core.route(mdz, '/.mdzip-preview/mermaid.min.js').name, 'mermaid.min.js');
    assert.equal(core.route(mdz, '/.mdzip-preview/math.min.js').name, 'math.min.js');
    assert.deepEqual(core.route(mdz, '/.mdzip-preview/core.js'), {kind: 'none'});
    // An archive's own images come from the archive, in the page: never the disk.
    assert.deepEqual(core.route(mdz, '/home/kyle/a.png'), {kind: 'none'});
});

test('routes of a Markdown file preview', () => {
    const md = {documentPath: '/home/kyle/notes/README.md', hasFolder: true};
    assert.deepEqual(core.route(md, '/home/kyle/notes/README.md'), {kind: 'page'});
    assert.deepEqual(core.route(md, '/home/kyle/notes/pics/a.png'),
        {kind: 'asset', filePath: '/home/kyle/notes/pics/a.png', type: 'image/png'});
    assert.deepEqual(core.route(md, '/home/kyle/notes/other.md'), {kind: 'none'});
    assert.deepEqual(core.route(md, '/home/kyle/.bashrc'), {kind: 'none'});
    // Nothing under the plugin's prefix is read from disk, even with an asset name.
    assert.deepEqual(core.route(md, '/.mdzip-preview/a.png'), {kind: 'none'});
});

test('navigation', () => {
    const context = {origin: ORIGIN, documentPath: '/home/kyle/My notes/a.md', userInitiated: false};
    const page = `${ORIGIN}/home/kyle/My%20notes/a.md`;
    const cases = [
        [page, false, 'allow'],
        [`${page}#section`, true, 'allow'],
        [`${ORIGIN}/home/kyle/My%20notes/b.md`, true, 'block'],
        [`${ORIGIN}/.mdzip-preview/file`, true, 'block'],
        [`${ORIGIN}/.mdzip-preview/open-in-studio`, true, 'studio'],
        [`${ORIGIN}/.mdzip-preview/save-web-images-in-studio`, true, 'studio-save-web-images'],
        [`${ORIGIN}/.mdzip-preview/open-in-studio`, false, 'block'],
        [`${ORIGIN}/.mdzip-preview/open-in-studio?x`, true, 'block'],
        [`${core.SCHEME}://another/.mdzip-preview/open-in-studio`, true, 'block'],
        ['https://mdzip.org/', true, 'external'],
        ['http://example.com/a?b', true, 'external'],
        ['mailto:someone@example.com', true, 'external'],
        ['https://mdzip.org/', false, 'block'],
        ['file:///etc/passwd', true, 'block'],
        ['javascript:alert(1)', true, 'block'],
        ['https:///nohost', true, 'block'],
        ['not a url', true, 'block'],
    ];
    for (const [uri, userInitiated, expected] of cases)
        assert.equal(core.decideNavigation(uri, {...context, userInitiated}), expected, uri);
});

test("Studio's launcher command gets the option before the file", () => {
    assert.equal(core.saveWebImagesExec('"/opt/MDZip Studio/mdzip-studio" %U'),
        '"/opt/MDZip Studio/mdzip-studio" --save-web-images %U');
});

test('a Markdown file is opened under a name ending in .md', () => {
    assert.equal(core.markdownName('README.md'), 'README.md');
    assert.equal(core.markdownName('Notes.MARKDOWN'), 'Notes.MARKDOWN');
    assert.equal(core.markdownName('notes.mkd'), 'notes.md');
    assert.equal(core.markdownName('CHANGELOG'), 'CHANGELOG.md');
    assert.equal(core.fileStem('a.b.mdz'), 'a.b');
    assert.equal(core.fileStem('.hidden'), '.hidden');
});

test("a file name can't close its script element", () => {
    const page = core.shellHtml('t', {fileName: '</script><script>alert(1)</script>'}, 's.js');
    assert.ok(!page.includes('</script><script>alert'));
    assert.equal(page.split('<script src=').length - 1, 1);
    const json = /<script id="mdz-preview-config" type="application\/json">(.*?)<\/script>/.exec(page)[1];
    assert.equal(JSON.parse(json).fileName, '</script><script>alert(1)</script>');
});

test('messages and titles are encoded', () => {
    assert.ok(core.messageHtml('<b>', 'a & b').includes('<h2>&lt;b&gt;</h2><p>a &amp; b</p>'));
    assert.ok(core.shellHtml('"x"<y>', {}, 'a"b.js').includes('<title>&quot;x&quot;&lt;y&gt;</title>'));
    assert.ok(core.shellHtml('t', {}, 'a"b.js').includes('src="a&quot;b.js"'));
});

test('the policy allows nothing from outside the preview', () => {
    assert.match(core.CONTENT_SECURITY_POLICY, /default-src 'none'/);
    assert.match(core.CONTENT_SECURITY_POLICY, /script-src 'self';/);
    assert.doesNotMatch(core.CONTENT_SECURITY_POLICY, /unsafe-eval|https?:/);
});

test('size messages', () => {
    assert.equal(core.tooLargeMessage(core.MAX_MDZ_BYTES), 'This file is larger than 128 MB, too large to preview.');
});

test('a set colour scheme replaces the web view\'s', () => {
    const follows = core.shellHtml('t', {}, 's.js');
    assert.ok(follows.includes('content="light dark"') && follows.includes('@media (prefers-color-scheme: dark)'));
    const light = core.shellHtml('t', {colorScheme: 'light'}, 's.js');
    assert.ok(light.includes('content="light"') && !light.includes('prefers-color-scheme') && light.includes('@media not all'));
    const dark = core.messageHtml('h', 'd', 'dark');
    assert.ok(dark.includes('content="dark"') && dark.includes('@media all {') && !dark.includes('prefers-color-scheme'));
    assert.ok(core.messageHtml('h', 'd').includes('content="light dark"'));
});
