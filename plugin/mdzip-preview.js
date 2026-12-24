// SPDX-License-Identifier: Apache-2.0
// MDZip preview for GNOME Sushi (the Space-bar previewer in GNOME Files).
//
// Milestone 1: a fixed page in a WebKit view for Markdown and .mdz files.
// The page and everything it loads are served from memory through the
// mdzip-preview: scheme; nothing is written to disk, and every other
// request is refused.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Renderer, ResizePolicy} from 'resource://org/gnome/NautilusPreviewer/plugin-api-1.js';

let WebKit;
try {
    WebKit = (await import('gi://WebKit?version=6.0')).default;
} catch {
    // Without WebKitGTK 6 the plugin offers no types, and Sushi keeps its own viewers.
}

Gio._promisify(Gio.File.prototype, 'load_bytes_async', 'load_bytes_finish');

const SCHEME = 'mdzip-preview';

// Open previews, by the random host name each one's page is served under.
/** @type {Map<string, Map<string, {type: string, data: Uint8Array}>>} */
const previews = new Map();

const encoder = new TextEncoder();

/** @param {string} text */
const escapeHtml = text => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** @param {WebKit.URISchemeRequest} request */
const handleRequest = request => {
    let resource;
    try {
        const uri = GLib.Uri.parse(request.get_uri(), GLib.UriFlags.NONE);
        resource = previews.get(uri.get_host() ?? '')?.get(uri.get_path());
    } catch {
        resource = undefined;
    }
    console.debug(`mdzip-preview: ${resource ? 'serving' : 'refusing'} ${request.get_uri()}`);
    if (!resource) {
        request.finish_error(new GLib.Error(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND,
            `Not part of this preview: ${request.get_uri()}`));
        return;
    }
    const bytes = new GLib.Bytes(resource.data);
    request.finish(Gio.MemoryInputStream.new_from_bytes(bytes), bytes.get_size(), resource.type);
};

// The plugin's own context: Sushi's default one carries its HTML viewer's
// web-process extension, which blocks loads it treats as remote, ours included.
const webContext = WebKit ? new WebKit.WebContext() : null;
if (webContext) {
    webContext.register_uri_scheme(SCHEME, handleRequest);
    webContext.get_security_manager().register_uri_scheme_as_secure(SCHEME);
}

/**
 * The fixed milestone-1 page: proves the plugin is chosen for the file, that
 * the file is read in memory, and that the page, its style sheet and its
 * script all come through the scheme.
 *
 * @param {Gio.File} file
 * @param {string} contentType
 * @param {Uint8Array} data
 */
const fixedPage = (file, contentType, data) => {
    const isZip = data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
    const name = escapeHtml(file.get_basename() ?? '');
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'">
<meta name="color-scheme" content="light dark">
<title>${name}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<h1>MDZip preview</h1>
<p class="lead">Milestone 1: a fixed page in WebKit, served from memory.</p>
<table>
<tr><th>File</th><td>${name}</td></tr>
<tr><th>Content type</th><td>${escapeHtml(contentType)}</td></tr>
<tr><th>Size read</th><td>${data.length.toLocaleString('en-US')} bytes</td></tr>
<tr><th>ZIP signature</th><td>${isZip ? 'yes' : 'no'}</td></tr>
<tr><th>Script</th><td id="script">did not run</td></tr>
</table>
<script src="page.js"></script>
</body>
</html>
`;
    const css = `body { font: 15px/1.5 system-ui, sans-serif; margin: 2rem; }
h1 { margin: 0 0 .25rem; }
.lead { color: GrayText; margin-top: 0; }
table { border-collapse: collapse; margin-top: 1.5rem; }
th, td { text-align: left; padding: .35rem 1.25rem .35rem 0; border-bottom: 1px solid color-mix(in srgb, currentColor 20%, transparent); }
th { font-weight: 600; }
`;
    const js = `document.getElementById('script').textContent = 'ran (' + (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') + ')';\n`;
    return new Map([
        ['/index.html', {type: 'text/html', data: encoder.encode(html)}],
        ['/style.css', {type: 'text/css', data: encoder.encode(css)}],
        ['/page.js', {type: 'text/javascript', data: encoder.encode(js)}],
    ]);
};

export const Klass = WebKit ? class MdzipPreviewRenderer extends Gtk.Box {
    static {
        GObject.registerClass({
            Implements: [Renderer],
        }, this);
    }

    constructor(file, fileInfo, constructProperties = {}) {
        super(constructProperties);

        this._host = GLib.uuid_string_random();
        this._webView = new WebKit.WebView({web_context: webContext, hexpand: true, vexpand: true});
        this.append(this._webView);

        this._handlers = [
            this._webView.connect('load-changed', (_view, event) => {
                console.debug(`mdzip-preview: load-changed ${event} ${this._webView.get_uri()}`);
            }),
            this._webView.connect('load-failed', (_view, _event, uri, error) => {
                console.debug(`mdzip-preview: load-failed ${uri}: ${error.message}`);
                this.markFailed(error);
                return false;
            }),
            // Stay on this preview's own pages: no navigation anywhere else.
            this._webView.connect('decide-policy', (_view, decision, type) => {
                if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION &&
                    type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION)
                    return false;
                const uri = decision.get_navigation_action().get_request().get_uri();
                if (uri.startsWith(`${SCHEME}://${this._host}/`))
                    return false;
                decision.ignore();
                return true;
            }),
        ];

        this._load(file, fileInfo.get_content_type() ?? '');
    }

    /** @param {Gio.File} file
     *  @param {string} contentType */
    async _load(file, contentType) {
        try {
            const [bytes] = await file.load_bytes_async(this.cancellable);
            previews.set(this._host, fixedPage(file, contentType, bytes.toArray()));
            this._webView.load_uri(`${SCHEME}://${this._host}/index.html`);
            this.markReady();
        } catch (error) {
            this.markFailed(error);
        }
    }

    cleanup() {
        for (const id of this._handlers)
            this._webView.disconnect(id);
        this._handlers = [];
        previews.delete(this._host);
    }

    get resizePolicy() {
        return ResizePolicy.MAX_SIZE;
    }

    get topBarStyle() {
        return Adw.ToolbarStyle.RAISED_BORDER;
    }
} : undefined;

export const contentTypes = WebKit ? [
    'text/markdown',
    'application/vnd.mdzip+zip',
    'application/vnd.mdzip',
] : [];
