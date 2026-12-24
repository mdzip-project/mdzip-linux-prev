#!/bin/sh
# Install the MDZip Sushi plugin for the current user, then restart Sushi.
# Usage: ./install.sh            install
#        ./install.sh --remove   uninstall
set -eu

here=$(cd "$(dirname "$0")" && pwd)
data=${XDG_DATA_HOME:-$HOME/.local/share}
plugins="$data/sushi/plugins-1"
mime="$data/mime"

if [ "${1:-}" = "--remove" ]; then
    rm -f "$plugins/mdzip-preview.js" "$mime/packages/mdzip-mime.xml"
    rm -rf "$plugins/mdzip-preview"
else
    mkdir -p "$plugins/mdzip-preview" "$mime/packages"
    # Sushi loads every .js file directly in plugins-1, so the page's scripts
    # and the plugin's own modules go in the mdzip-preview folder beside it.
    cp "$here/plugin/mdzip-preview.js" "$plugins/"
    cp "$here/plugin/mdzip-preview/core.js" "$here/plugin/mdzip-preview/preview.js" \
       "$here/plugin/mdzip-preview/mermaid.min.js" "$plugins/mdzip-preview/"
    cp "$here/data/mdzip-mime.xml" "$mime/packages/"
fi
update-mime-database "$mime"

# Sushi keeps running after a preview closes; stop it so the next one loads the plugin.
pkill -f '/usr/libexec/[o]rg.gnome.NautilusPreviewer' 2>/dev/null || true
if [ "${1:-}" = "--remove" ]; then
    echo "Removed the MDZip preview for this user."
    if [ -e /usr/lib/sushi/plugins-1/mdzip-preview.js ]; then
        echo "MDZip Studio's copy, in /usr/lib/sushi/plugins-1, still previews .md and .mdz files."
    fi
else
    echo "Done. Press Space on a .md or .mdz file in Files, or run: sushi FILE"
fi
