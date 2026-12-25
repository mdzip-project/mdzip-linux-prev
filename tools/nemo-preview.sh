#!/bin/sh
# Restart nemo-preview with its debug log in /tmp/nemo-preview.log, then
# preview FILE, as Nemo does when you press Space. With SHOT set to a .png
# path, also takes a screenshot of the desktop (Cinnamon only).
# Works from a terminal on the desktop or over SSH (it finds the X session).
# Usage: tools/nemo-preview.sh FILE
# MDZIP_PREVIEW_PROBE works as for tools/preview.sh.
set -u

uid=$(id -u)
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
export DISPLAY="${DISPLAY:-:0}"
export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"

# -x matches the process name (cut to 15 characters), never this shell.
pkill -x 'nemo-preview-st'
sleep 1
# /usr/bin/nemo-preview sets the module paths before starting the previewer.
G_MESSAGES_DEBUG=all MDZIP_PREVIEW_PROBE="${MDZIP_PREVIEW_PROBE:-}" setsid /usr/bin/nemo-preview > /tmp/nemo-preview.log 2>&1 < /dev/null &
sleep 3
gdbus call --session --dest org.nemo.Preview --object-path /org/nemo/Preview \
    --method org.nemo.Preview.ShowFile "file://$(realpath "$1")" 0 false > /dev/null
sleep 4
if [ -n "${SHOT:-}" ]; then
    gdbus call --session --dest org.cinnamon.Screenshot --object-path /org/cinnamon/Screenshot \
        --method org.cinnamon.Screenshot.Screenshot false "$SHOT" false > /dev/null
fi
grep -i -E 'mdzip-preview|JS ERROR|Unable to parse viewer' /tmp/nemo-preview.log
