// SPDX-License-Identifier: Apache-2.0
// The preview's rules, apart from GNOME: what each URL of a preview serves,
// which paths of a Markdown file's folder may be read, where the preview may
// navigate, and its HTML pages. Plain JavaScript, so the tests run in Node
// (test/core.test.mjs) as well as in GJS. Ported from mdzip-win-prev's
// content.rs, navigation.rs, html.rs and media_types.rs.

export const SCHEME = 'mdzip-preview';

// The plugin's own files are under this path of every preview. No real
// folder of a Markdown file can be reached through it: assets are only read
// for paths that name an image, style sheet, font or media file.
export const APP_PREFIX = '/.mdzip-preview/';
export const FILE_PATH = `${APP_PREFIX}file`;
export const PREVIEW_SCRIPT = 'preview.js';
export const MERMAID_SCRIPT = 'mermaid.min.js';
export const MATH_SCRIPT = 'math.min.js';

// Where the web images bar's links go. Nothing is served there: the host
// cancels the move and opens the file in MDZip Studio.
export const OPEN_IN_STUDIO_PATH = `${APP_PREFIX}open-in-studio`;
export const SAVE_WEB_IMAGES_PATH = `${APP_PREFIX}save-web-images-in-studio`;

// The page of an archive. A Markdown file's page is at the file's own path,
// so its relative images resolve against its folder.
export const MDZ_DOCUMENT_PATH = '/preview.html';

export const MAX_MDZ_BYTES = 128 * 1024 * 1024;
export const MAX_MARKDOWN_BYTES = 16 * 1024 * 1024;
export const MAX_ASSET_BYTES = 64 * 1024 * 1024;

// 'self' is this preview's own origin: mdzip-preview://<its random host>.
// Scripts come only from the plugin's two (no asset type is a script).
export const CONTENT_SECURITY_POLICY = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
].join('; ');

const ASSET_TYPES = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.css': 'text/css',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
};

/** The extension of a path's last segment, with its dot, or null.
 *  @param {string} path */
export function extension(path) {
    const name = path.split('/').pop();
    const dot = name.lastIndexOf('.');
    return dot < 0 || dot === name.length - 1 ? null : name.slice(dot);
}

/** The content type of an image, style sheet, font or media file, or null.
 *  @param {string} path */
export function assetType(path) {
    const ext = extension(path);
    return ext === null ? null : ASSET_TYPES[ext.toLowerCase()] ?? null;
}

/**
 * A decoded URL path as an absolute file system path, with `.` and `..`
 * resolved (never above /), or null if it isn't a file a page may load:
 * not an asset type, a control character in it, or nothing left.
 * @param {string} decodedPath
 */
export function assetFilePath(decodedPath) {
    if (assetType(decodedPath) === null)
        return null;
    const segments = [];
    for (const segment of decodedPath.split('/')) {
        if (segment === '' || segment === '.')
            continue;
        if (segment === '..') {
            segments.pop();
            continue;
        }
        // eslint-disable-next-line no-control-regex
        if (/[\u0000-\u001f\u007f]/.test(segment))
            return null;
        segments.push(segment);
    }
    if (segments.length === 0 || assetType(segments[segments.length - 1]) === null)
        return null;
    return `/${segments.join('/')}`;
}

/** An absolute path, each segment percent-encoded for a URL.
 *  @param {string} path */
export function escapePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
}

/** The name the view opens a Markdown file under: it must end in .md or
 *  .markdown for the view to read it as Markdown.
 *  @param {string} fileName */
export function markdownName(fileName) {
    const ext = extension(fileName)?.toLowerCase();
    if (ext === '.md' || ext === '.markdown')
        return fileName;
    const dot = fileName.lastIndexOf('.');
    return `${dot > 0 ? fileName.slice(0, dot) : fileName}.md`;
}

/** A file name without its last extension.
 *  @param {string} fileName */
export function fileStem(fileName) {
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/**
 * What a request to one preview serves.
 * @param {{documentPath: string, hasFolder: boolean}} preview
 * @param {string} decodedPath the request's path, percent-decoded
 * @returns {{kind: 'page'} | {kind: 'file'} | {kind: 'script', name: string, type: string}
 *         | {kind: 'asset', filePath: string, type: string} | {kind: 'none'}}
 */
export function route(preview, decodedPath) {
    if (decodedPath === preview.documentPath)
        return {kind: 'page'};
    if (decodedPath === FILE_PATH)
        return {kind: 'file'};
    if ([PREVIEW_SCRIPT, MERMAID_SCRIPT, MATH_SCRIPT].some(script => decodedPath === APP_PREFIX + script))
        return {kind: 'script', name: decodedPath.slice(APP_PREFIX.length), type: 'text/javascript'};
    if (decodedPath.startsWith(APP_PREFIX) || !preview.hasFolder)
        return {kind: 'none'};
    const filePath = assetFilePath(decodedPath);
    return filePath === null ? {kind: 'none'} : {kind: 'asset', filePath, type: assetType(filePath)};
}

/**
 * Where the preview may go. It shows its one page, and the view moves between
 * an archive's documents within it. A link the user clicks to a web page or an
 * email address opens outside the preview, and the web images bar's links open
 * the file in MDZip Studio; anything else is blocked.
 * @param {string} uri
 * @param {{origin: string, documentPath: string, userInitiated: boolean}} context
 * @returns {'allow' | 'external' | 'studio' | 'studio-save-web-images' | 'block'}
 */
export function decideNavigation(uri, {origin, documentPath, userInitiated}) {
    const match = /^([a-z][a-z0-9+.-]*):/i.exec(uri);
    if (!match)
        return 'block';
    const scheme = match[1].toLowerCase();
    const withoutFragment = uri.split('#')[0];
    if (withoutFragment === origin + escapePath(documentPath))
        return 'allow';
    if (!userInitiated)
        return 'block';
    if (uri === origin + OPEN_IN_STUDIO_PATH)
        return 'studio';
    if (uri === origin + SAVE_WEB_IMAGES_PATH)
        return 'studio-save-web-images';
    if (scheme === 'mailto')
        return 'external';
    if ((scheme === 'http' || scheme === 'https') && /^https?:\/\/[^/?#]/i.test(uri))
        return 'external';
    return 'block';
}

/**
 * MDZip Studio's launcher command with its option to go straight to saving a
 * file's web images. Studio versions without it just open the file.
 * @param {string} exec the Exec line of its .desktop file
 */
export function saveWebImagesExec(exec) {
    return exec.replace(/ (%[fFuU])(?= |$)/, ' --save-web-images $1');
}

/** HTML-encodes text for an element or an attribute value.
 *  @param {string} text */
export function encode(text) {
    return text.replace(/[<>&"']/g, c => ({'<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;'})[c]);
}

/** JSON that can't close its script element, whatever a string in it holds.
 *  @param {unknown} value */
export function scriptSafeJson(value) {
    return JSON.stringify(value).replace(/[<>&]/g, c => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
}

// The view brings its own styles; this only makes it fill the window, and
// gives the page the view's background before it draws.
const SHELL_STYLE = [
    'html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #ffffff; }',
    '@media (prefers-color-scheme: dark) { html, body { background: #1e1e1e; } }',
    '[hidden] { display: none !important; }',
    '#mdz-preview-host { position: absolute; inset: 0; }',
    '#mdz-preview-host > .mdzip-root { position: absolute !important; inset: 0 !important; height: auto !important; min-height: 0 !important; }',
    // The view's toolbar keeps a 48px minimum whatever its density; in a
    // preview, let the dense buttons and padding set its height.
    '#mdz-preview-host .mdzip-root .toolbar { min-height: 0; }',
    '#mdz-preview-error { position: absolute; inset: 0; padding: 24px; font-family: system-ui, sans-serif; }',
    '#mdz-preview-error h2 { color: #b91c1c; margin: 0 0 8px; } #mdz-preview-error p { color: #374151; line-height: 1.6; }',
    '@media (prefers-color-scheme: dark) { #mdz-preview-error h2 { color: #f87171; } #mdz-preview-error p { color: #c0c0c0; } }',
].join('\n    ');

const MESSAGE_STYLE = [
    'body { font-family: system-ui, sans-serif; padding: 24px; color: #1a1a1a; background: #fff; }',
    'h2 { color: #b91c1c; margin-bottom: 8px; } p { color: #374151; line-height: 1.6; }',
    '@media (prefers-color-scheme: dark) { body { color: #d4d4d4; background: #1e1e1e; }',
    ' h2 { color: #f87171; } p { color: #c0c0c0; } }',
].join('');

const DARK_QUERY = '@media (prefers-color-scheme: dark)';

/**
 * A page's styles and color-scheme meta value, following the web view's
 * light or dark setting, or a scheme the previewer chose. nemo-preview
 * always asks GTK for its dark theme, which the web view then reports to the
 * page whatever the desktop's own choice is.
 * @param {string} style
 * @param {'light'|'dark'|undefined} colorScheme
 */
function schemed(style, colorScheme) {
    if (colorScheme !== 'light' && colorScheme !== 'dark')
        return {style, meta: 'light dark'};
    return {style: style.split(DARK_QUERY).join(colorScheme === 'dark' ? '@media all' : '@media not all'), meta: colorScheme};
}

/**
 * The page the reading view runs in, as on Windows. preview.js reads its
 * settings from the JSON block (a data block, never run).
 * @param {string} title
 * @param {{file: string, fileName: string, mermaid: string, math: string, colorScheme?: 'light'|'dark'}} config
 *   colorScheme, when set, replaces the web view's own light or dark setting
 * @param {string} scriptUrl
 */
export function shellHtml(title, config, scriptUrl) {
    const {style, meta} = schemed(SHELL_STYLE, config.colorScheme);
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="${meta}">
  <title>${encode(title)}</title>
  <style>
    ${style}
  </style>
  <script id="mdz-preview-config" type="application/json">${scriptSafeJson(config)}</script>
  <script src="${encode(scriptUrl)}" defer></script>
</head>
<body>
  <div id="mdz-preview-host"></div>
  <div id="mdz-preview-loading"></div>
  <div id="mdz-preview-error" hidden><h2>Preview unavailable</h2><p></p></div>
</body>
</html>
`;
}

/** A short page for an error or informational message.
 *  @param {string} heading
 *  @param {string} detail
 *  @param {'light'|'dark'} [colorScheme] as in shellHtml */
export function messageHtml(heading, detail, colorScheme) {
    const {style, meta} = schemed(MESSAGE_STYLE, colorScheme);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="color-scheme" content="${meta}"><style>${style}</style></head><body><h2>${encode(heading)}</h2><p>${encode(detail)}</p></body></html>`;
}

/** The message for a file over a size limit.
 *  @param {number} max */
export function tooLargeMessage(max) {
    return `This file is larger than ${max / (1024 * 1024)} MB, too large to preview.`;
}
