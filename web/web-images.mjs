// Pictures from the web are never loaded in the preview: asking for one tells
// its website that the file was looked at, and here that would take no more
// than selecting it. The page's Content-Security-Policy blocks them. This
// says so: each one becomes a labeled box instead of a broken picture, and a
// bar at the top says why and where to see them. MDZip's VS Code extension
// has a bar like it.
// From mdzip-win-prev, where both addresses are always given or neither is; keep them alike otherwise.
const PLACEHOLDER = 'mdz-web-image';

const STYLE = `
body { display: flex; flex-direction: column; }
#mdz-preview-host { position: relative !important; flex: 1 1 auto; min-height: 0; }
#mdz-web-images-bar {
  flex: none; display: flex; align-items: flex-start; gap: 8px; box-sizing: border-box;
  padding: 5px 6px 5px 12px; font: 12px/18px "Segoe UI", system-ui, sans-serif;
  color: #1f2328; background: #e8f2fc; border-bottom: 1px solid #b6d4f0;
}
#mdz-web-images-bar svg { flex: none; width: 16px; height: 16px; margin-top: 1px; color: #0969da; }
#mdz-web-images-bar span { flex: 1 1 auto; min-width: 0; }
#mdz-web-images-bar button {
  flex: none; width: 20px; height: 20px; margin: -1px 0; padding: 0; border: 0; border-radius: 3px;
  font: inherit; color: inherit; background: transparent; cursor: pointer;
}
#mdz-web-images-bar button:hover { background: rgba(128, 128, 128, 0.25); }
#mdz-web-images-bar button:focus-visible { outline: 2px solid #0969da; }
.${PLACEHOLDER} {
  display: inline-block; box-sizing: border-box; max-width: 100%; padding: 2px 8px;
  border: 1px dashed rgba(128, 128, 128, 0.7); border-radius: 4px;
  font-size: 0.9em; opacity: 0.85; overflow-wrap: anywhere;
}
#mdz-web-images-bar button.link {
  width: auto; height: auto; margin: 0; border-radius: 2px; color: #0969da; text-align: left; text-decoration: underline;
}
#mdz-web-images-bar button.link:hover { background: transparent; text-decoration: none; }
.${PLACEHOLDER}-left { float: left; margin-right: 8px; }
.${PLACEHOLDER}-right { float: right; margin-left: 8px; }
.${PLACEHOLDER}-center { display: block; width: fit-content; margin-left: auto; margin-right: auto; }
body:has(.mdzip-theme-dark) #mdz-web-images-bar { color: #d4d4d4; background: #1b2b3a; border-bottom-color: #2f4a63; }
body:has(.mdzip-theme-dark) #mdz-web-images-bar svg,
body:has(.mdzip-theme-dark) #mdz-web-images-bar button.link { color: #6cb6ff; }
`;

function isWebUrl(source) {
  const ref = source?.trim() ?? '';
  if (!/^(?:https?:)?\/\//i.test(ref)) return false;
  try {
    // The page's own origin serves the file's folder.
    return new URL(ref, window.location.href).host !== window.location.host;
  } catch {
    return true;
  }
}

let bar = null;
let closed = false;
let studio = {};

function createBar() {
  const element = document.createElement('div');
  element.id = 'mdz-web-images-bar';
  element.setAttribute('role', 'status');
  element.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.2"/>'
    + '<rect x="7.4" y="7" width="1.2" height="4.5" fill="currentColor"/><circle cx="8" cy="5" r="0.8" fill="currentColor"/></svg>'
    + '<span>Images from the web aren\'t shown in the preview, to protect your privacy. '
    + '<button type="button" class="link">Open in MDZip Studio</button> to see them, or '
    + '<button type="button" class="link">save them in an .mdz file</button>.</span>'
    + '<button type="button" class="close" title="Close" aria-label="Close">\u2715</button>';
  const [open, save] = element.querySelectorAll('.link');
  for (const [link, address] of [[open, studio.open], [save, studio.saveWebImages]]) {
    // The previewer sees the address, cancels the move and starts Studio.
    if (address) link.addEventListener('click', () => window.location.assign(address));
    else link.replaceWith(link.textContent);
  }
  element.querySelector('.close').addEventListener('click', () => {
    closed = true;
    element.hidden = true;
  });
  document.body.prepend(element);
  return element;
}

// The bar is for the document on screen; a project can move to another one.
function updateBar() {
  if (closed) return;
  const found = document.querySelector(`.${PLACEHOLDER}`) !== null;
  if (found) bar ??= createBar();
  if (bar) bar.hidden = !found;
}

/**
 * Call once, before the view is made. The addresses have the preview open the
 * file in MDZip Studio, the second one at saving its web images; leave out
 * one that can't, and its words are plain text.
 */
export function installWebImages(open, saveWebImages) {
  studio = { open, saveWebImages };
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
}

/** List it before any extension that makes image addresses absolute. */
export const webImages = {
  name: 'preview-web-images',
  updateColorScheme() {},
  transformHtml(html) {
    if (!/<img\b/i.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let changed = false;
    for (const img of doc.querySelectorAll('img[src]')) {
      const source = img.getAttribute('src');
      if (!isWebUrl(source)) continue;
      const box = doc.createElement('span');
      const align = img.getAttribute('align')?.trim().toLowerCase();
      const side = align === 'middle' ? 'center' : align;
      box.className = PLACEHOLDER;
      if (['left', 'right', 'center'].includes(side)) box.classList.add(`${PLACEHOLDER}-${side}`);
      box.textContent = img.getAttribute('alt')?.trim() || 'Image from the web';
      box.title = `Not shown: ${source.trim()}`;
      (img.closest('picture') ?? img).replaceWith(box);
      changed = true;
    }
    return changed ? doc.body.innerHTML : html;
  },
  mount() {
    // Once the view has put this part of the document on the page.
    setTimeout(updateBar, 0);
  },
};
