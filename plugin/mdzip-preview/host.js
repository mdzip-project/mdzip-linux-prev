// SPDX-License-Identifier: Apache-2.0
// The preview's GNOME side, shared by both previewers: the Sushi plugin (GTK 4
// and WebKitGTK 6) and the nemo-preview viewer (GTK 3 and WebKit2GTK 4.1).
// Each passes in its own WebKit and Soup; the APIs used here are the same in
// both.
//
// Everything a page loads is served from memory through the mdzip-preview:
// scheme, under a random host name for each preview: the page, its scripts
// (from the folder given), the file's bytes, and for a Markdown file the
// images, style sheets, fonts and media of its folder. Nothing is extracted
// or written to disk, and every other request is refused.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as core from './core.js';

Gio._promisify(Gio.File.prototype, 'load_bytes_async', 'load_bytes_finish');
Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');

// DesktopAppInfo is in GioUnix from GLib 2.80, and in Gio before it.
const {DesktopAppInfo} = await import('gi://GioUnix').then(module => module.default, () => Gio);

const encoder = new TextEncoder();
const empty = new GLib.Bytes(new Uint8Array(0));

/** @param {string} html */
const htmlBytes = html => new GLib.Bytes(encoder.encode(html));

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

/** MDZip Studio, as its package registers it, or null.
 *  @param {boolean} [saveWebImages] started at saving the file's web images */
const studioApp = (saveWebImages = false) => {
    const app = DesktopAppInfo.new('mdzip-studio.desktop');
    if (!app || !saveWebImages)
        return app;
    const entry = new GLib.KeyFile();
    entry.load_from_file(app.get_filename(), GLib.KeyFileFlags.NONE);
    entry.set_string('Desktop Entry', 'Exec', core.saveWebImagesExec(entry.get_string('Desktop Entry', 'Exec')));
    return DesktopAppInfo.new_from_keyfile(entry);
};

/**
 * @typedef {object} Preview
 * @property {string} documentPath the page's path
 * @property {GLib.Bytes} html the page
 * @property {GLib.Bytes|null} file the file's bytes, for the page to fetch
 * @property {boolean} hasFolder whether the page may load assets from the file system
 */

/**
 * The preview of a file, or of a message about it.
 * @param {Gio.File} file
 * @param {string} contentType
 * @param {string} origin
 * @param {Gio.Cancellable|null} cancellable
 * @param {'light'|'dark'|null} colorScheme the page's scheme, or null to follow the web view
 * @returns {Promise<Preview>}
 */
const makePreview = async (file, contentType, origin, cancellable, colorScheme) => {
    const fileName = file.get_basename() ?? '';
    const isMdz = Gio.content_type_is_a(contentType, 'application/vnd.mdzip+zip') ||
        contentType === 'application/vnd.mdzip' || /\.mdz$/i.test(fileName);
    const path = file.get_path();
    try {
        const bytes = await readCapped(file, isMdz ? core.MAX_MDZ_BYTES : core.MAX_MARKDOWN_BYTES, cancellable);
        const name = isMdz ? fileName : core.markdownName(fileName);
        // A Markdown file's page sits at its own path, so its relative images
        // load from its folder. A file with no local path (one read through
        // GVfs, say) gets no folder.
        const documentPath = !isMdz && path ? path : core.MDZ_DOCUMENT_PATH;
        const config = {
            file: origin + core.FILE_PATH,
            fileName: name,
            mermaid: origin + core.APP_PREFIX + core.MERMAID_SCRIPT,
            math: origin + core.APP_PREFIX + core.MATH_SCRIPT,
            ...(colorScheme ? {colorScheme} : {}),
            // Studio opens local files.
            ...(path && studioApp() ? {
                openInStudio: origin + core.OPEN_IN_STUDIO_PATH,
                saveWebImages: origin + core.SAVE_WEB_IMAGES_PATH,
            } : {}),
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
            html: htmlBytes(core.messageHtml('Preview unavailable', error.message, colorScheme ?? undefined)),
            file: null,
            hasFolder: false,
        };
    }
};

/**
 * The previewer's side of the preview, for one WebKit.
 * @param {{WebKit: any, Soup: any, scriptFolder: Gio.File}} options
 *   scriptFolder holds the page's scripts, preview.js, mermaid.min.js and math.min.js
 */
export function createHost({WebKit, Soup, scriptFolder}) {
    /** Open previews, by host name. @type {Map<string, Preview>} */
    const previews = new Map();

    /** The page's two scripts, read once. @type {Map<string, GLib.Bytes>} */
    const scripts = new Map();

    /** @param {string} name */
    const script = name => {
        if (!scripts.has(name))
            scripts.set(name, scriptFolder.get_child(name).load_bytes(null)[0]);
        return scripts.get(name);
    };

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

    const notFound = request => respond(request, 404, 'Not Found', 'text/plain', empty);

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

    // The previews' own context: a previewer's default one may carry its HTML
    // viewer's web-process extension (Sushi's does), which blocks loads it
    // treats as remote, ours included.
    const webContext = new WebKit.WebContext();
    webContext.register_uri_scheme(core.SCHEME, request => {
        handleRequest(request).catch(error => console.error(`mdzip-preview: ${error}`));
    });
    const security = webContext.get_security_manager();
    security.register_uri_scheme_as_secure(core.SCHEME);
    security.register_uri_scheme_as_cors_enabled(core.SCHEME);

    /** One preview shown in one web view. */
    class Session {
        /** @param {{colorScheme?: 'light'|'dark'|null}} [options] colorScheme
         *  sets the page's light or dark scheme; without it the page follows
         *  the web view, which follows GTK. */
        constructor({colorScheme = null} = {}) {
            this.colorScheme = colorScheme;
            this.host = GLib.uuid_string_random();
            this.origin = `${core.SCHEME}://${this.host}`;
            this.documentPath = null;
            this.file = null;
            this.webView = null;
        }

        /** Loads the file's preview into the web view.
         *  @param {any} webView
         *  @param {Gio.File} file
         *  @param {string} contentType
         *  @param {Gio.Cancellable|null} cancellable */
        async load(webView, file, contentType, cancellable) {
            const preview = await makePreview(file, contentType, this.origin, cancellable, this.colorScheme);
            previews.set(this.host, preview);
            this.documentPath = preview.documentPath;
            this.file = file;
            this.webView = webView;
            webView.load_uri(this.origin + core.escapePath(preview.documentPath));
        }

        /**
         * Handles the web view's decide-policy signal: returns true when the
         * decision is made (blocked, or opened outside the preview).
         * @param {any} decision
         * @param {any} type
         * @param {(uri: string) => void} openExternally
         */
        decide(decision, type, openExternally) {
            if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION &&
                type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION)
                return false;
            const action = decision.get_navigation_action();
            const uri = action.get_request().get_uri();
            const verdict = core.decideNavigation(uri, {
                origin: this.origin,
                // A new window is never the page itself.
                documentPath: type === WebKit.PolicyDecisionType.NAVIGATION_ACTION ? this.documentPath ?? '' : '\0',
                userInitiated: action.is_user_gesture(),
            });
            console.debug(`mdzip-preview: navigation ${verdict} ${uri}`);
            if (verdict === 'allow')
                return false;
            decision.ignore();
            if (verdict === 'external')
                openExternally(uri);
            else if (verdict === 'studio' || verdict === 'studio-save-web-images')
                this.openInStudio(verdict === 'studio-save-web-images');
            return true;
        }

        /** Opens the file in MDZip Studio.
         *  @param {boolean} saveWebImages */
        openInStudio(saveWebImages) {
            try {
                const context = this.webView.get_display().get_app_launch_context();
                studioApp(saveWebImages)?.launch([this.file], context);
            } catch (error) {
                console.warn(`mdzip-preview: failed to open MDZip Studio: ${error}`);
            }
        }

        close() {
            this.webView = null;
            previews.delete(this.host);
        }
    }

    /** A web view for a preview. With G_MESSAGES_DEBUG set, the page's console
     *  goes to the previewer's output; with MDZIP_PREVIEW_PROBE set (by
     *  tools/preview.sh), the expression runs in the page 3 seconds after
     *  loading and its value is logged. Only whoever starts the previewer can
     *  set either.
     *  @param {object} properties the web view's other properties */
    const newWebView = (properties = {}) => {
        const webView = new WebKit.WebView({web_context: webContext, ...properties});
        if (GLib.getenv('G_MESSAGES_DEBUG'))
            webView.get_settings().set_enable_write_console_messages_to_stdout(true);
        const probe = GLib.getenv('MDZIP_PREVIEW_PROBE');
        if (probe) {
            GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
                webView.evaluate_javascript(probe, -1, null, null, null, (v, r) => {
                    try {
                        console.debug(`mdzip-preview: probe ${v.evaluate_javascript_finish(r).to_string()}`);
                    } catch (e) {
                        console.debug(`mdzip-preview: probe failed ${e}`);
                    }
                });
                return GLib.SOURCE_REMOVE;
            });
        }
        return webView;
    };

    return {Session, newWebView};
}
