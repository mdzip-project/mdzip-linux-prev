// The Sushi preview page: MDZip's read-only reading view, the same one
// mdzip.org's viewer, MDZip Studio and the Windows File Explorer preview use,
// over the file the plugin serves from memory. Built into
// plugin/mdzip-preview/preview.js by build.mjs. Kept the same as
// mdzip-win-prev/web/preview.mjs, apart from comments and three changes that
// would work the same on Windows: relativeImageUrl's same-origin test and
// relativeImages setting each URL after the view draws (a custom scheme needs
// both), and archiveProblem, the archive check Windows makes natively.
import { MdzipWorkspaceView } from '@mdzip/editor';
import { mdzipMathExtension } from '@mdzip/editor/math';
import { mdzipMermaidExtension } from '@mdzip/editor/mermaid';
import { installLinkHint } from './link-hint.mjs';
import { installWebImages, webImages } from './web-images.mjs';
import { MdzArchiveCore } from '@mdzip/core-js';

const config = JSON.parse(document.getElementById('mdz-preview-config').textContent);

const scripts = {};

// mermaid.min.js and math.min.js (plain scripts that set window.mermaid and
// window.mdzipMath) are served beside this one, and each is loaded only the
// first time a document has a diagram or a formula.
function loadScript(url, global) {
  scripts[global] ??= new Promise((resolve, reject) => {
    if (window[global]) {
      resolve(window[global]);
      return;
    }
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => (window[global] ? resolve(window[global]) : reject(new Error(`${global} did not load`)));
    script.onerror = () => {
      delete scripts[global];
      reject(new Error(`${url} failed to load`));
    };
    document.head.append(script);
  });
  return scripts[global];
}
const loadMermaid = () => loadScript(config.mermaid, 'mermaid');
const loadMath = () => loadScript(config.math, 'mdzipMath');

// A plain Markdown file's relative images (./pics/a.png, ../shared/b.png) are
// not in the view's workspace, so it would drop them. Before the view sees
// them, they become absolute URLs on the page's own origin, which serves the
// file's folder (images and media only); the view leaves absolute URLs alone.
// MDZip Studio does the same with blob: URLs. Unlike Studio, ../ is allowed:
// the plugin's folder server takes care of it.
function relativeImageUrl(source) {
  const ref = source.trim();
  if (!ref || ref.startsWith('#') || ref.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(ref)) return null;
  try {
    const url = new URL(ref.replace(/\\/g, '/'), window.location.href);
    // Scheme and host, not url.origin: a URL's origin is "null" for a custom
    // scheme like the Sushi preview's mdzip-preview:, though the page's isn't.
    return url.protocol === window.location.protocol && url.host === window.location.host ? url.href : null;
  } catch {
    return null;
  }
}

// The URL's path waits in a data attribute until the view has drawn the
// document: the view's sanitizer keeps https: image URLs, but drops one with
// a custom scheme, such as the Sushi preview's mdzip-preview:, from any
// attribute. The page's Content-Security-Policy still limits images to its
// own origin.
const RELATIVE_IMAGE_ATTRIBUTE = 'data-mdz-preview-src';

const relativeImages = {
  name: 'preview-relative-images',
  // Nothing here depends on the theme. Without this the view draws the whole
  // document again when the theme changes, and the reader loses their place.
  updateColorScheme() {},
  sanitize: { addAttr: [RELATIVE_IMAGE_ATTRIBUTE] },
  transformHtml(html, context) {
    if (context.sourceFormat !== 'markdown') return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let changed = false;
    for (const img of doc.querySelectorAll('img[src]')) {
      const url = relativeImageUrl(img.getAttribute('src'));
      if (url) {
        const { pathname, search } = new URL(url);
        img.removeAttribute('src');
        img.setAttribute(RELATIVE_IMAGE_ATTRIBUTE, pathname + search);
        changed = true;
      }
    }
    return changed ? doc.body.innerHTML : html;
  },
  mount(container) {
    for (const img of container.querySelectorAll(`img[${RELATIVE_IMAGE_ATTRIBUTE}]`)) {
      const path = img.getAttribute(RELATIVE_IMAGE_ATTRIBUTE);
      img.removeAttribute(RELATIVE_IMAGE_ATTRIBUTE);
      if (path.startsWith('/') && !path.startsWith('//')) img.setAttribute('src', new URL(path, window.location.href).href);
    }
  },
};

function cssLength(value) {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return `${trimmed}px`;
  if (/^\d+(?:\.\d+)?(?:px|em|rem|vh|vw|vmin|vmax|%)$/i.test(trimmed)) return trimmed;
  return null;
}

// <img width height align> laid out as MDZip Studio does.
const htmlImageLayout = {
  name: 'preview-html-image-layout',
  updateColorScheme() {},
  mount(container) {
    for (const image of container.querySelectorAll('img')) {
      const height = cssLength(image.getAttribute('height'));
      const width = cssLength(image.getAttribute('width'));
      if (height) image.style.height = height;
      if (width) image.style.width = width;
      if (height && !width) image.style.width = 'auto';
      if (width && !height) image.style.height = 'auto';
      const align = image.getAttribute('align')?.trim().toLowerCase();
      if (align === 'left' || align === 'right') image.style.cssFloat = align;
      if (align === 'center' || align === 'middle') {
        image.style.display = 'block';
        image.style.marginLeft = 'auto';
        image.style.marginRight = 'auto';
      }
    }
  },
};

const NO_ENTRY_POINT = "No unambiguous entry point found in the .mdz archive. " +
  "The archive must contain an 'index.md', a single root-level Markdown file, " +
  "or a manifest.json with an 'entryPoint' field.";

// The checks mdzip-win-prev's archive_check.rs makes before the page opens,
// with its messages: the view itself shows a bad archive as an empty pane.
// Document mode (the default) needs an entry point; a project needs none;
// any other mode, wrong casing included, is refused. Returns null when the
// archive can be shown.
async function archiveProblem(bytes) {
  try {
    const archive = await MdzArchiveCore.open(bytes);
    if ((await archive.resolveMode()) === 'document') await archive.resolveEntryPoint();
    return null;
  } catch (e) {
    const message = String(e?.message || e || 'The file could not be opened.');
    if (e?.code === 'ERR_MODE_UNSUPPORTED') {
      const mode = /mode '(.*)';/.exec(message)?.[1];
      return mode === undefined
        ? 'This archive\'s manifest declares a mode MDZip doesn\'t define ("document" or "project", in lower case), so it can\'t be previewed.'
        : `This archive's manifest declares mode "${mode}", which isn't a mode MDZip defines ("document" or "project", in lower case), so it can't be previewed.`;
    }
    if (e?.code === 'ERR_ENTRYPOINT_UNRESOLVED') return NO_ENTRY_POINT;
    return message.replace(/^ERR_[A-Z_]+: /, '');
  }
}

function fail(message) {
  document.getElementById('mdz-preview-loading')?.remove();
  const box = document.getElementById('mdz-preview-error');
  box.querySelector('p').textContent = message;
  box.hidden = false;
}

async function main() {
  // The previewer may set the scheme (nemo-preview, which always asks GTK for
  // its dark theme); otherwise it's the web view's, which follows the desktop.
  const dark = config.colorScheme
    ? config.colorScheme === 'dark'
    : window.matchMedia('(prefers-color-scheme: dark)').matches;
  const view = new MdzipWorkspaceView(document.getElementById('mdz-preview-host'), {
    markdownExtensions: [mdzipMermaidExtension({ theme: 'auto', loadMermaid }), mdzipMathExtension({ loadMath }), htmlImageLayout, webImages, relativeImages],
    controls: {
      preset: 'viewer',
      // Rendered (eye) and source (#) views, as in Studio; no split view in a pane.
      layout: { source: true, split: false, preview: true },
      lineNumbers: true,
      // The source view's only toolbar button here; without it the row goes too.
      whitespace: false,
      contextMenu: { editor: true, preview: true },
      // An archive's file list, as in Studio (it starts closed). A plain
      // Markdown file is the only file there is.
      navigation: /\.mdz$/i.test(config.fileName),
      search: false,
      title: { visible: false, editable: false },
    },
    // The smallest toolbar: a preview pane is short of room.
    toolbarDensity: 'dense',
    initialLayout: 'preview',
    initialColorScheme: dark ? 'dark' : 'light',
    navigationButtonActive: false,
    progressiveTextRendering: true,
  });

  let bytes;
  try {
    const response = await fetch(config.file, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    fail('The file could not be read.');
    return;
  }

  if (/\.mdz$/i.test(config.fileName)) {
    const problem = await archiveProblem(bytes);
    if (problem) {
      view.destroy();
      fail(problem);
      return;
    }
  }

  try {
    await view.open(bytes, { mode: 'read-only', fileName: config.fileName });
  } catch (e) {
    view.destroy();
    fail(String(e?.message || e || 'The file could not be opened.'));
    return;
  }
  document.getElementById('mdz-preview-loading')?.remove();
}

installLinkHint();
installWebImages(config.openInStudio, config.saveWebImages);
main();
