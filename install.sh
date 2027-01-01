#!/bin/sh
# Install the MDZip preview, then restart the previewer.
# Usage: ./install.sh                  the Sushi plugin (GNOME Files), for this user;
#                                      with Sushi 50 or earlier, its viewer too
#        ./install.sh --remove         uninstall it
#        ./install.sh --nemo           the nemo-preview viewer (Nemo, on Cinnamon)
#        ./install.sh --nemo --remove  uninstall it
# nemo-preview only reads viewers from its own folder under /usr/share, so the
# Nemo viewer is installed for all users, with sudo.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
data=${XDG_DATA_HOME:-$HOME/.local/share}
mime="$data/mime"
shared="$here/plugin/mdzip-preview"
viewers=/usr/share/nemo-preview/js/viewers

nemo=false
remove=false
for arg in "$@"; do
    case "$arg" in
    --nemo) nemo=true ;;
    --remove) remove=true ;;
    *) echo "Usage: $0 [--nemo] [--remove]" >&2; exit 2 ;;
    esac
done

if $nemo; then
    files=/usr/share/nemo-preview/mdzip-preview
    # MDZip Studio's .deb installs the same files; leave a packaged copy alone.
    if [ -e "$viewers/mdzip.js" ] && command -v dpkg >/dev/null && dpkg -S "$viewers/mdzip.js" >/dev/null 2>&1; then
        echo "MDZip Studio's package installed the Nemo viewer; remove that package to test this one." >&2
        exit 1
    fi
    if $remove; then
        sudo rm -f "$viewers/mdzip.js"
        sudo rm -rf "$files"
    else
        if [ ! -d "$viewers" ]; then
            echo "nemo-preview isn't installed ($viewers is missing)." >&2
            exit 1
        fi
        sudo install -m 644 "$here/nemo/mdzip.js" "$viewers/"
        sudo install -d "$files"
        sudo install -m 644 "$shared/core.js" "$shared/host.js" \
            "$shared/preview.js" "$shared/mermaid.min.js" "$shared/math.min.js" "$files/"
    fi
else
    plugins="$data/sushi/plugins-1"
    if $remove; then
        rm -f "$plugins/mdzip-preview.js"
        rm -rf "$plugins/mdzip-preview"
        rm -f "$data/sushi/viewers/mdzip.js"
    else
        mkdir -p "$plugins/mdzip-preview"
        # Sushi loads every .js file directly in plugins-1, so the page's scripts
        # and the plugin's own modules go in the mdzip-preview folder beside it.
        cp "$here/plugin/mdzip-preview.js" "$plugins/"
        cp "$shared/core.js" "$shared/host.js" "$shared/preview.js" \
           "$shared/mermaid.min.js" "$shared/math.min.js" "$shared/sushi50.js" "$plugins/mdzip-preview/"
        # Sushi 50 and earlier read viewers only from here; Sushi 51 ignores it.
        mkdir -p "$data/sushi/viewers"
        cp "$here/sushi-viewers/mdzip.js" "$data/sushi/viewers/"
    fi
fi

# The .mdz type, for this user. Both previewers use it, so it goes only when
# neither is left.
if $remove; then
    if [ ! -e "$data/sushi/plugins-1/mdzip-preview.js" ] && [ ! -e "$viewers/mdzip.js" ]; then
        rm -f "$mime/packages/mdzip-mime.xml"
    fi
else
    mkdir -p "$mime/packages"
    cp "$here/data/mdzip-mime.xml" "$mime/packages/"
fi
update-mime-database "$mime"

# The previewers keep running after a preview closes; stop them so the next
# preview loads the new files. (-x matches the process name, which the kernel
# cuts to 15 characters; the bracket keeps -f from matching a shell whose
# command line names Sushi.)
if $nemo; then
    pkill -x 'nemo-preview-st' 2>/dev/null || true
else
    pkill -f '/usr/libexec/[o]rg.gnome.NautilusPreviewer' 2>/dev/null || true
fi

if $remove; then
    if $nemo; then
        echo "Removed the MDZip preview from Nemo."
    else
        echo "Removed the MDZip preview for this user."
        if [ -e /usr/lib/sushi/plugins-1/mdzip-preview.js ]; then
            echo "MDZip Studio's copy, in /usr/lib/sushi/plugins-1, still previews .md and .mdz files."
        fi
    fi
elif $nemo; then
    echo "Done. Press Space on a .md or .mdz file in Nemo."
else
    echo "Done. Press Space on a .md or .mdz file in Files, or run: sushi FILE"
fi
