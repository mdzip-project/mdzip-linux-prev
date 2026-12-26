// SPDX-License-Identifier: Apache-2.0
// MDZip preview for Sushi 50 and earlier (GNOME Files' Space-bar preview on
// Ubuntu 26.04 and Debian 13). Put here, in ~/.local/share/sushi/viewers/, by
// MDZip Studio's System Integration (Turn On) or mdzip-linux-prev's
// install.sh; delete it to turn the preview off.
//
// It loads the viewer that MDZip Studio's packages install, so it stays up to
// date with them, and offers nothing when that's gone. Sushi 51 and later
// don't read this folder.

const {GLib} = imports.gi;

var mimeTypes = [];
var Klass;

const folder = [
    GLib.build_filenamev([GLib.get_user_data_dir(), 'sushi', 'plugins-1', 'mdzip-preview']),
    '/usr/lib/sushi/plugins-1/mdzip-preview',
].find(candidate => GLib.file_test(`${candidate}/sushi50.js`, GLib.FileTest.EXISTS));

if (folder) {
    imports.searchPath.unshift(folder);
    try {
        ({Klass, mimeTypes} = imports.sushi50);
    } catch (e) {
        logError(e, 'mdzip-preview');
        mimeTypes = [];
    } finally {
        imports.searchPath.shift();
    }
}
