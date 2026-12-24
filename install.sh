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
else
    mkdir -p "$plugins" "$mime/packages"
    cp "$here/plugin/mdzip-preview.js" "$plugins/"
    cp "$here/data/mdzip-mime.xml" "$mime/packages/"
fi
update-mime-database "$mime"

# Sushi keeps running after a preview closes; stop it so the next one loads the plugin.
pkill -f org.gnome.NautilusPreviewer 2>/dev/null || true
echo "Done. Press Space on a .md or .mdz file in Files, or run: sushi FILE"
