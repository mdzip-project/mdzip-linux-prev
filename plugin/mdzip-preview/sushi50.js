// SPDX-License-Identifier: Apache-2.0
// MDZip preview for Sushi 50 and earlier (GTK 3), as on Ubuntu 26.04 and
// Debian 13. Sushi 51 and later use the plugin, ../mdzip-preview.js, instead;
// they load only the .js files directly in plugins-1, so not this one.
//
// These Sushi versions load extra viewers only from the user's own
// ~/.local/share/sushi/viewers/ folder: each module there exports the content
// types it shows (mimeTypes) and a widget class (Klass) that Sushi creates for
// each file. The small mdzip.js there (sushi-viewers/ in mdzip-linux-prev), put
// there by MDZip Studio's Turn On or by install.sh, loads this one. It shows a .mdz archive or a
// Markdown file in MDZip's own reading view, served from memory by host.js.
// Nothing is extracted or written to disk.

imports.gi.versions.Gtk = '3.0';
imports.gi.versions.WebKit2 = '4.1';
imports.gi.versions.Soup = '3.0';

const {Gio, GLib, GObject, Gtk} = imports.gi;

const Renderer = imports.ui.renderer;

// This folder: the user's copy from install.sh, else the packages' copy.
const SHARED = [
    GLib.build_filenamev([GLib.get_user_data_dir(), 'sushi', 'plugins-1', 'mdzip-preview']),
    '/usr/lib/sushi/plugins-1/mdzip-preview',
].find(folder => GLib.file_test(`${folder}/host.js`, GLib.FileTest.EXISTS));

let WebKit = null, Soup = null;
try {
    // Without the shared files (MDZip Studio uninstalled), no types either.
    if (SHARED) {
        WebKit = imports.gi.WebKit2;
        Soup = imports.gi.Soup;
    }
} catch (e) {
    // Without WebKit2GTK 4.1 the viewer registers no types, and Sushi keeps
    // its own viewers.
    log(`mdzip-preview: no WebKit2GTK 4.1: ${e}`);
}

let hostPromise = null;
const getHost = () => {
    hostPromise ??= import(`file://${SHARED}/host.js`).then(({createHost}) =>
        createHost({WebKit, Soup, scriptFolder: Gio.File.new_for_path(SHARED)}));
    return hostPromise;
};

/** @param {string} uri */
const openExternally = uri => {
    Gio.AppInfo.launch_default_for_uri_async(uri, null, null, (_source, result) => {
        try {
            Gio.AppInfo.launch_default_for_uri_finish(result);
        } catch (error) {
            log(`mdzip-preview: failed to open '${uri}': ${error}`);
        }
    });
};

var Klass = WebKit ? GObject.registerClass({
    Implements: [Renderer.Renderer],
    Properties: {
        fullscreen: GObject.ParamSpec.boolean('fullscreen', '', '', GObject.ParamFlags.READABLE, false),
        ready: GObject.ParamSpec.boolean('ready', '', '', GObject.ParamFlags.READABLE, false),
    },
}, class MdzipRenderer extends Gtk.Box {
    get ready() {
        return !!this._ready;
    }

    get fullscreen() {
        return !!this._fullscreen;
    }

    // Clicks belong to the page (links, the toolbar), not to moving the window.
    get moveOnClick() {
        return false;
    }

    _init(file, fileInfo) {
        super._init({hexpand: true, vexpand: true});
        this._cancellable = new Gio.Cancellable();
        this.connect('destroy', () => {
            this._cancellable.cancel();
            this._session?.close();
            this._session = null;
        });
        const contentType = fileInfo?.get_content_type() ?? '';
        const cancellable = this._cancellable;

        getHost().then(host => {
            if (cancellable.is_cancelled())
                return;
            const session = new host.Session();
            const webView = host.newWebView({hexpand: true, vexpand: true});
            this._session = session;
            // No context menu: its reload and inspector don't belong in a preview.
            webView.connect('context-menu', () => true);
            webView.connect('decide-policy', (_view, decision, type) =>
                session.decide(decision, type, openExternally));
            this.add(webView);
            webView.show_all();
            this.isReady();
            session.load(webView, file, contentType, cancellable).catch(error => {
                if (!cancellable.is_cancelled())
                    log(`mdzip-preview: ${error}`);
            });
        }).catch(error => {
            logError(error, 'mdzip-preview: failed to start');
            if (cancellable.is_cancelled())
                return;
            const label = new Gtk.Label({label: 'Preview unavailable: MDZip’s preview files are missing.', wrap: true});
            this.add(label);
            label.show();
            this.isReady();
        });
    }
}) : undefined;

var mimeTypes = WebKit ? [
    'text/markdown',
    'application/vnd.mdzip+zip',
    'application/vnd.mdzip',
] : [];
