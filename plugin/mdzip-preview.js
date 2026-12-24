// SPDX-License-Identifier: Apache-2.0
// MDZip preview for GNOME Sushi (the Space-bar previewer in GNOME Files).
//
// Shows a .mdz archive or a Markdown file in MDZip's own reading view, the
// same page the Windows File Explorer preview runs. Everything the page loads
// is served from memory through the mdzip-preview: scheme, under a random host
// name for each preview: the page, its scripts (from the mdzip-preview folder
// beside this file), the file's bytes, and for a Markdown file the images,
// style sheets, fonts and media of its folder. Nothing is extracted or written
// to disk, and every other request is refused.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Renderer, ResizePolicy} from 'resource://org/gnome/NautilusPreviewer/plugin-api-1.js';

import * as core from './mdzip-preview/core.js';

let WebKit, Soup;
try {
    WebKit = (await import('gi://WebKit?version=6.0')).default;
    Soup = (await import('gi://Soup?version=3.0')).default;
} catch {
    // Without WebKitGTK 6 the plugin offers no types, and Sushi keeps its own viewers.
    WebKit = undefined;
}

Gio._promisify(Gio.File.prototype, 'load_bytes_async', 'load_bytes_finish');
Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');
Gio._promisify(Gtk.UriLauncher.prototype, 'launch', 'launch_finish');

const pluginFolder = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('mdzip-preview');
const encoder = new TextEncoder();

/**
 * @typedef {object} Preview
 * @property {string} documentPath the page's path
 * @property {GLib.Bytes} html the page
 * @property {GLib.Bytes|null} file the file's bytes, for the page to fetch
 * @property {boolean} hasFolder whether the page may load assets from the file system
 */

/** Open previews, by host name. @type {Map<string, Preview>} */
const previews = new Map();

/** The plugin's two scripts, read once. @type {Map<string, GLib.Bytes>} */
const scripts = new Map();

/** @param {string} name */
const script = name => {
    if (!scripts.has(name))
        scripts.set(name, pluginFolder.get_child(name).load_bytes(null)[0]);
    return scripts.get(name);
};

/** @param {Gio.File} file
 *  @param {number} max
 *  @param {Gio.Cancellable|null} cancellable
 *  @returns {Promise<GLib.Bytes>} */
const readCapped = async (file, max, cancellable) => {
    const info = await file.query_info_async('standard::size,standard::type', Gio.FileQueryInfoFlags.NONE,
        GLib.PRIORITY_DEFAULT, cancellable);
    if (info.get_file_type() !== Gio.FileType.REGULAR)
        throw new Error('Not a file.');
    if (info.get_size() > max)
        throw new RangeError(core.tooLargeMessage(max));
    const [bytes] = await file.load_bytes_async(cancellable);
    if (bytes.get_size() > max)
        throw new RangeError(core.tooLargeMessage(max));
    return bytes;
};

/**
 * @param {WebKit.URISchemeRequest} request
 * @param {number} status
 * @param {string} reason
 * @param {string} type
 * @param {GLib.Bytes} body
 * @param {boolean} [isPage]
 */
const respond = (request, status, reason, type, body, isPage = false) => {
    const response = WebKit.URISchemeResponse.new(Gio.MemoryInputStream.new_from_bytes(body), body.get_size());
    response.set_status(status, reason);
    response.set_content_type(type);
    // With headers given, WebKit takes the type from them, not set_content_type.
    const headers = new Soup.MessageHeaders(Soup.MessageHeadersType.RESPONSE);
    headers.set_content_type(type, null);
    headers.append('Cache-Control', 'no-store');
    headers.append('X-Content-Type-Options', 'nosniff');
    if (isPage)
        headers.append('Content-Security-Policy', core.CONTENT_SECURITY_POLICY);
    response.set_http_headers(headers);
    request.finish_with_response(response);
};

const empty = new GLib.Bytes(new Uint8Array(0));
const notFound = request => respond(request, 404, 'Not Found', 'text/plain', empty);

/** @param {WebKit.URISchemeRequest} request */
const handleRequest = async request => {
    let preview, decodedPath;
    try {
        const uri = GLib.Uri.parse(request.get_uri(), GLib.UriFlags.NONE);
        preview = previews.get(uri.get_host() ?? '');
        decodedPath = GLib.Uri.unescape_string(uri.get_path(), null) ?? '';
    } catch {
        preview = undefined;
    }
    if (!preview) {
        notFound(request);
        return;
    }
    const target = core.route(preview, decodedPath);
    console.debug(`mdzip-preview: ${target.kind} ${decodedPath}`);
    try {
        switch (target.kind) {
        case 'page':
            respond(request, 200, 'OK', 'text/html', preview.html, true);
            return;
        case 'file':
            if (preview.file)
                respond(request, 200, 'OK', 'application/octet-stream', preview.file);
            else
                notFound(request);
            return;
        case 'script':
            respond(request, 200, 'OK', target.type, script(target.name));
            return;
        case 'asset':
            respond(request, 200, 'OK', target.type,
                await readCapped(Gio.File.new_for_path(target.filePath), core.MAX_ASSET_BYTES, null));
            return;
        default:
            notFound(request);
        }
    } catch (error) {
        console.debug(`mdzip-preview: ${decodedPath}: ${error.message}`);
        notFound(request);
    }
};

// The plugin's own context: Sushi's default one carries its HTML viewer's
// web-process extension, which blocks loads it treats as remote, ours included.
const webContext = WebKit ? new WebKit.WebContext() : null;
if (webContext) {
    webContext.register_uri_scheme(core.SCHEME, request => {
        handleRequest(request).catch(error => console.error(`mdzip-preview: ${error}`));
    });
    const security = webContext.get_security_manager();
    security.register_uri_scheme_as_secure(core.SCHEME);
    security.register_uri_scheme_as_cors_enabled(core.SCHEME);
}

/** @param {string} html */
const htmlBytes = html => new GLib.Bytes(encoder.encode(html));

/**
 * The preview of a file, or of a message about it.
 * @param {Gio.File} file
 * @param {string} contentType
 * @param {string} origin
 * @param {Gio.Cancellable} cancellable
 * @returns {Promise<Preview>}
 */
const makePreview = async (file, contentType, origin, cancellable) => {
    const fileName = file.get_basename() ?? '';
    const isMdz = Gio.content_type_is_a(contentType, 'application/vnd.mdzip+zip') ||
        contentType === 'application/vnd.mdzip' || /\.mdz$/i.test(fileName);
    const path = file.get_path();
    try {
        const bytes = await readCapped(file, isMdz ? core.MAX_MDZ_BYTES : core.MAX_MARKDOWN_BYTES, cancellable);
        const name = isMdz ? fileName : core.markdownName(fileName);
        // A Markdown file's page sits at its own path, so its relative images
        // load from its folder. A file with no local path (one Sushi reads
        // through GVfs, say) gets no folder.
        const documentPath = !isMdz && path ? path : core.MDZ_DOCUMENT_PATH;
        const config = {
            file: origin + core.FILE_PATH,
            fileName: name,
            mermaid: origin + core.APP_PREFIX + core.MERMAID_SCRIPT,
        };
        return {
            documentPath,
            html: htmlBytes(core.shellHtml(core.fileStem(fileName), config, origin + core.APP_PREFIX + core.PREVIEW_SCRIPT)),
            file: bytes,
            hasFolder: !isMdz && !!path,
        };
    } catch (error) {
        if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            throw error;
        return {
            documentPath: '/message.html',
            html: htmlBytes(core.messageHtml('Preview unavailable', error.message)),
            file: null,
            hasFolder: false,
        };
    }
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
        this._origin = `${core.SCHEME}://${this._host}`;
        this._documentPath = null;
        this._webView = new WebKit.WebView({web_context: webContext, hexpand: true, vexpand: true});
        // The page's console goes to Sushi's output when debugging (G_MESSAGES_DEBUG).
        if (GLib.getenv('G_MESSAGES_DEBUG'))
            this._webView.get_settings().set_enable_write_console_messages_to_stdout(true);
        // For tools/preview.sh: runs an expression in the page and logs its
        // value. Only whoever starts Sushi can set it.
        if (GLib.getenv('MDZIP_PREVIEW_PROBE')) {
            GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
                this._webView.evaluate_javascript(GLib.getenv('MDZIP_PREVIEW_PROBE'), -1, null, null, null, (v, r) => {
                    try {
                        console.debug(`mdzip-preview: probe ${v.evaluate_javascript_finish(r).to_string()}`);
                    } catch (e) {
                        console.debug(`mdzip-preview: probe failed ${e}`);
                    }
                });
                return GLib.SOURCE_REMOVE;
            });
        }
        this.append(this._webView);

        this._handlers = [
            this._webView.connect('load-failed', (_view, _event, uri, error) => {
                console.debug(`mdzip-preview: load-failed ${uri}: ${error.message}`);
                this.markFailed(error);
                return false;
            }),
            this._webView.connect('decide-policy', (_view, decision, type) => this._decide(decision, type)),
        ];

        this._load(file, fileInfo.get_content_type() ?? '');
    }

    /** @param {Gio.File} file
     *  @param {string} contentType */
    async _load(file, contentType) {
        try {
            const preview = await makePreview(file, contentType, this._origin, this.cancellable);
            previews.set(this._host, preview);
            this._documentPath = preview.documentPath;
            this._webView.load_uri(this._origin + core.escapePath(preview.documentPath));
            this.markReady();
        } catch (error) {
            this.markFailed(error);
        }
    }

    /** @param {WebKit.PolicyDecision} decision
     *  @param {WebKit.PolicyDecisionType} type */
    _decide(decision, type) {
        if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION &&
            type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION)
            return false;
        const action = decision.get_navigation_action();
        const uri = action.get_request().get_uri();
        const verdict = core.decideNavigation(uri, {
            origin: this._origin,
            // A new window is never the page itself.
            documentPath: type === WebKit.PolicyDecisionType.NAVIGATION_ACTION ? this._documentPath ?? '' : '\0',
            userInitiated: action.is_user_gesture(),
        });
        console.debug(`mdzip-preview: navigation ${verdict} ${uri}`);
        if (verdict === 'allow')
            return false;
        decision.ignore();
        if (verdict === 'external')
            this._openExternally(uri);
        return true;
    }

    /** @param {string} uri */
    async _openExternally(uri) {
        try {
            await Gtk.UriLauncher.new(uri).launch(this.get_root(), null);
        } catch (error) {
            console.warn(`mdzip-preview: failed to open '${uri}': ${error}`);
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
