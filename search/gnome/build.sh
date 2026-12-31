#!/bin/sh
# Builds the module for LocalSearch: search/gnome/build.sh OUTPUT.so. Needs only a C compiler.
set -eu
cd "$(dirname "$0")"
${CC:-cc} -std=c11 -O2 -fPIC -shared -fvisibility=hidden -fstack-protector-strong -D_FORTIFY_SOURCE=2 \
    -Wall -Wextra -Werror -Wl,-z,relro,-z,now -s -o "$1" mdz.c inflate.c extract.c
