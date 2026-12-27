// SPDX-License-Identifier: Apache-2.0
// MDZip preview for nemo-preview, the Space-bar previewer in Nemo (Cinnamon's
// file manager, on Linux Mint and elsewhere).
//
// nemo-preview runs every script in its viewers folder at start, and each one
// registers the content types it shows. This one shows a .mdz archive or a
// Markdown file in MDZip's own reading view, the page the Sushi plugin and the
// Windows File Explorer preview run, served from memory by host.js. Nothing is
// extracted or written to disk.
//
// Installed as /usr/share/nemo-preview/js/viewers/mdzip.js, with the shared
// files in SHARED below (not in the viewers folder, where nemo-preview would
// try to run them).

imports.gi.versions.Gtk = '3.0';
imports.gi.versions.WebKit2 = '4.1';
imports.gi.versions.Soup = '3.0';

const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Gtk = imports.gi.Gtk;
const GtkClutter = imports.gi.GtkClutter;

const MimeHandler = imports.ui.mimeHandler;
const Utils = imports.ui.utils;

const SHARED = '/usr/share/nemo-preview/mdzip-preview';

let WebKit = null, Soup = null;
try {
    WebKit = imports.gi.WebKit2;
    Soup = imports.gi.Soup;
} catch (e) {
    // Without WebKit2GTK 4.1 the viewer registers no types, and nemo-preview
    // keeps its own viewers.
    log(`mdzip-preview: no WebKit2GTK 4.1: ${e}`);
}

let hostPromise = null;
const getHost = () => {
    hostPromise ??= import(`file://${SHARED}/host.js`).then(({createHost}) =>
        createHost({WebKit, Soup, scriptFolder: Gio.File.new_for_path(SHARED)}));
    return hostPromise;
};

/**
 * The desktop's own light or dark choice. nemo-preview always asks GTK for its
 * dark theme, so the web view would report dark to the page on a light
 * desktop. Mint's Appearance setting (org.x.apps.portal) comes first; with
 * that at its default, a theme whose name says Dark (Mint-Y-Dark-Aqua, say)
 * means dark.
 * @returns {'light'|'dark'}
 */
const desktopColorScheme = () => {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup('org.x.apps.portal', true);
    if (schema?.has_key('color-scheme')) {
        const choice = new Gio.Settings({settings_schema: schema}).get_string('color-scheme');
        if (choice === 'prefer-dark')
            return 'dark';
        if (choice === 'prefer-light')
            return 'light';
    }
    const theme = Gtk.Settings.get_default()?.gtk_theme_name ?? '';
    return /dark/i.test(theme) ? 'dark' : 'light';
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

/** A message in place of the preview, when the viewer itself can't start. */
const messageActor = text => {
    const label = new Gtk.Label({label: text, wrap: true});
    label.show();
    return new GtkClutter.Actor({contents: label});
};

// nemo-preview keeps one renderer per viewer and calls prepare() for each
// file, and clear() before the next one and on closing.
function MdzipRenderer() {
    this.moveOnClick = false;
    this.canFullScreen = true;
}

MdzipRenderer.prototype = {
    prepare(file, mainWindow, callback) {
        this.clear();
        this._mainWindow = mainWindow;
        this._file = file;
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;

        getHost().then(host => {
            if (cancellable.is_cancelled())
                return;
            const session = new host.Session({colorScheme: desktopColorScheme()});
            const webView = host.newWebView();
            this._session = session;
            this._webView = webView;
            this._handlers = [
                // No context menu: its reload and inspector don't belong in a preview.
                webView.connect('context-menu', () => true),
                webView.connect('decide-policy', (_view, decision, type) =>
                    session.decide(decision, type, openExternally)),
            ];
            webView.show_all();
            this._actor = new GtkClutter.Actor({contents: webView});
            this._actor.set_reactive(true);
            callback();

            file.query_info_async('standard::content-type', Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT, cancellable, (_file, result) => {
                    let contentType = '';
                    try {
                        contentType = file.query_info_finish(result).get_content_type() ?? '';
                    } catch (error) {
                        if (cancellable.is_cancelled())
                            return;
                    }
                    session.load(webView, file, contentType, cancellable).catch(error => {
                        if (!cancellable.is_cancelled())
                            log(`mdzip-preview: ${error}`);
                    });
                });
        }).catch(error => {
            logError(error, 'mdzip-preview: failed to start');
            if (cancellable.is_cancelled())
                return;
            this._actor = messageActor('Preview unavailable: MDZip’s preview files are missing.');
            callback();
        });
    },

    render() {
        return this._actor;
    },

    getSizeForAllocation(allocation) {
        return allocation;
    },

    createToolbar() {
        // As nemo-preview's HTML viewer: full screen, and open in the default app.
        const toolbar = new Gtk.Toolbar({icon_size: Gtk.IconSize.MENU});
        toolbar.get_style_context().add_class('osd');
        toolbar.set_show_arrow(false);
        toolbar.insert(Utils.createFullScreenButton(this._mainWindow), 0);
        const separator = new Gtk.SeparatorToolItem();
        separator.show();
        toolbar.insert(separator, 1);
        toolbar.insert(Utils.createOpenButton(this._file, this._mainWindow), 2);
        toolbar.show();
        return new GtkClutter.Actor({contents: toolbar});
    },

    clear() {
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._webView) {
            for (const id of this._handlers)
                this._webView.disconnect(id);
            this._webView = null;
        }
        this._handlers = [];
        this._session?.close();
        this._session = null;
    },
};

if (WebKit) {
    new MimeHandler.MimeHandler().registerMimeTypes([
        'text/markdown',
        'application/vnd.mdzip+zip',
        'application/vnd.mdzip',
    ], new MdzipRenderer());
}
