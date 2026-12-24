// SPDX-License-Identifier: Apache-2.0
// MDZip preview for GNOME Sushi (the Space-bar previewer in GNOME Files).
//
// Shows a .mdz archive or a Markdown file in MDZip's own reading view, the
// same page the Windows File Explorer preview runs. The page and everything it
// loads are served from memory by mdzip-preview/host.js, shared with the
// nemo-preview viewer; nothing is extracted or written to disk.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {Renderer, ResizePolicy} from 'resource://org/gnome/NautilusPreviewer/plugin-api-1.js';

import {createHost} from './mdzip-preview/host.js';

let WebKit, Soup;
try {
    WebKit = (await import('gi://WebKit?version=6.0')).default;
    Soup = (await import('gi://Soup?version=3.0')).default;
} catch {
    // Without WebKitGTK 6 the plugin offers no types, and Sushi keeps its own viewers.
    WebKit = undefined;
}

Gio._promisify(Gtk.UriLauncher.prototype, 'launch', 'launch_finish');

const host = WebKit ? createHost({
    WebKit,
    Soup,
    scriptFolder: Gio.File.new_for_uri(import.meta.url).get_parent().get_child('mdzip-preview'),
}) : null;

export const Klass = WebKit ? class MdzipPreviewRenderer extends Gtk.Box {
    static {
        GObject.registerClass({
            Implements: [Renderer],
        }, this);
    }

    constructor(file, fileInfo, constructProperties = {}) {
        super(constructProperties);

        this._session = new host.Session();
        this._webView = host.newWebView({hexpand: true, vexpand: true});
        this.append(this._webView);

        this._handlers = [
            this._webView.connect('load-failed', (_view, _event, uri, error) => {
                console.debug(`mdzip-preview: load-failed ${uri}: ${error.message}`);
                this.markFailed(error);
                return false;
            }),
            this._webView.connect('decide-policy', (_view, decision, type) =>
                this._session.decide(decision, type, uri => this._openExternally(uri))),
        ];

        this._load(file, fileInfo.get_content_type() ?? '');
    }

    /** @param {Gio.File} file
     *  @param {string} contentType */
    async _load(file, contentType) {
        try {
            await this._session.load(this._webView, file, contentType, this.cancellable);
            this.markReady();
        } catch (error) {
            this.markFailed(error);
        }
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
        this._session.close();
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
