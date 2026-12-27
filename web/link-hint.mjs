// Shows where a link goes, in the page's bottom corner, and highlights the link under the mouse,
// links in SVG images included. The file manager already shows a hand over a link; this says where it goes.
// The same file is in mdzip-mac-prev and mdzip-win-prev: keep the three alike.
const HOVER = 'data-mdz-hover';
const LINK_STYLE = `
  a[${HOVER}] { background: rgba(64, 128, 255, .22); box-shadow: 0 0 0 2px rgba(64, 128, 255, .22); border-radius: 2px; }
  svg a[${HOVER}] { opacity: .7; }
  svg a[${HOVER}] > :is(rect, circle, ellipse, polygon, path) { stroke-width: 3px; }
`;

export function installLinkHint() {
  const hint = document.createElement('div');
  hint.id = 'mdz-link-hint';
  hint.hidden = true;
  hint.setAttribute('aria-hidden', 'true');
  hint.style.cssText = 'position: fixed; bottom: 6px; z-index: 2147483647; pointer-events: none;'
    + 'box-sizing: border-box; max-width: calc(100% - 12px); padding: 3px 8px; border-radius: 5px;'
    + 'overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 12px system-ui, sans-serif;'
    + 'color: #eee; background: rgba(40, 40, 40, .95); border: 1px solid rgba(128, 128, 128, .6);';
  document.body.append(hint);

  // A style sheet reaches only its own root, and the view keeps an SVG with links in a shadow root.
  const styled = new WeakSet();
  function styleRootOf(link) {
    const root = link.getRootNode();
    if (styled.has(root)) return;
    styled.add(root);
    const style = document.createElement('style');
    style.textContent = LINK_STYLE;
    (root.head ?? root).append(style);
  }

  // A web or email address in full, as it will be opened; for a link in the archive, its path.
  function address(link) {
    const href = (link.getAttribute('href') ?? link.getAttribute('xlink:href') ?? '').trim();
    if (!href) return '';
    if (/^(https?|mailto):/i.test(href)) {
      try { return new URL(href).href; } catch { return ''; }
    }
    if (/^([a-z][a-z0-9+.-]*:|[/][/])/i.test(href)) return '';  // not one the preview opens
    try { return decodeURI(href); } catch { return href; }
  }

  let current = null;
  function point(link, event) {
    if (link !== current) {
      current?.removeAttribute(HOVER);
      current = link;
      const text = link ? address(link) : '';
      hint.textContent = text;
      hint.hidden = !text;
      if (link) {
        styleRootOf(link);
        link.setAttribute(HOVER, '');
      }
    }
    if (link) {
      // Out of the way of a link in that corner.
      const right = event.clientY > innerHeight - 48 && event.clientX < innerWidth / 2;
      hint.style.left = right ? 'auto' : '6px';
      hint.style.right = right ? '6px' : 'auto';
    }
  }

  document.addEventListener('mousemove', event => {
    const target = event.composedPath()[0];
    const link = target instanceof Element ? target.closest('a') : null;
    point(link?.hasAttribute('href') || link?.hasAttribute('xlink:href') ? link : null, event);
  }, { capture: true, passive: true });
  // The link moves away from the mouse, or its page does.
  for (const type of ['scroll', 'click', 'wheel']) {
    document.addEventListener(type, () => point(null), { capture: true, passive: true });
  }
  document.documentElement.addEventListener('mouseleave', () => point(null));
}
