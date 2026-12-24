#!/bin/sh
# Restart Sushi with its debug log in /tmp/sushi.log, then preview FILE.
# Works from a terminal on the desktop or over SSH (it finds the desktop session).
# Usage: tools/preview.sh FILE
# With MDZIP_PREVIEW_PROBE set to a JavaScript expression, the plugin runs it in
# the page 3 seconds after loading and logs its value as "mdzip-preview: probe".
# For example: MDZIP_PREVIEW_PROBE='document.title' tools/preview.sh README.md
set -u

uid=$(id -u)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"

# The bracket keeps pkill from matching a shell whose command line names Sushi.
pkill -f '/usr/libexec/[o]rg.gnome.NautilusPreviewer'
sleep 1
G_MESSAGES_DEBUG=all MDZIP_PREVIEW_PROBE="${MDZIP_PREVIEW_PROBE:-}" setsid /usr/libexec/org.gnome.NautilusPreviewer > /tmp/sushi.log 2>&1 &
sleep 2
sushi "$1"
sleep 4
grep -i -E 'mdzip-preview|critical|JS ERROR|failed to load renderer' /tmp/sushi.log
