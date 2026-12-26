# Milestone 4: Nemo, on Cinnamon

Built and tested on 2026-12-24 in the `Linux Mint 27 Cinnamon` Hyper-V VM: Linux Mint 27 (Ubuntu 26.04 base), Cinnamon 6.8.7, Nemo 6.8.7, nemo-preview 6.8.2, WebKit2GTK 4.1 2.52.6. Not yet in MDZip Studio's packages.

## How nemo-preview takes a viewer

Pressing Space in Nemo calls `org.nemo.Preview.ShowFile` on D-Bus, which starts `/usr/bin/nemo-preview` (a script that sets nemo-preview's module paths, then runs `/usr/libexec/nemo-preview-start`). At start it runs every file in `/usr/share/nemo-preview/js/viewers/` as a legacy GJS script (CJS, Cinnamon's GJS). Each viewer calls `MimeHandler.registerMimeTypes(types, renderer)`. For a file, nemo-preview picks the viewer registered for its exact type, then one for a parent type, then its fallback. Its text viewer registers `text/plain`, so it shows Markdown as text until a viewer registers `text/markdown`.

A renderer is one object per viewer, reused for every file: nemo-preview calls `prepare(file, mainWindow, callback)`, then `render()` for a Clutter actor, `getSizeForAllocation`, `createToolbar`, and `clear()` before the next file and on closing.

This isn't a documented plugin API. A nemo-preview update could change it.

## What was built

- **`nemo/mdzip.js`,** installed as `/usr/share/nemo-preview/js/viewers/mdzip.js`. It registers `text/markdown`, `application/vnd.mdzip+zip` and `application/vnd.mdzip`, and shows each file in a WebKit2GTK 4.1 web view in a `GtkClutter.Actor`, with nemo-preview's usual toolbar (full screen, open in the default app). Web and email links open in the default app with `Gio.AppInfo`. Without WebKit2GTK 4.1 it registers nothing.
- **`plugin/mdzip-preview/host.js`:** the scheme handler, size limits, preview pages and navigation rules, moved out of the Sushi plugin so both previewers use the same code. Each passes in its own WebKit and Soup; the calls are the same in WebKitGTK 6 and WebKit2GTK 4.1. The Sushi plugin now uses it too (checked again in the Fedora 45 VM).
- **Shared files** in `/usr/share/nemo-preview/mdzip-preview/`: `core.js`, `host.js`, `preview.js`, `mermaid.min.js`. They can't go in the viewers folder, where nemo-preview would try to run them. The viewer loads `host.js` with `import()`, which CJS allows in a legacy script.
- **`install.sh --nemo`** installs them with sudo, since nemo-preview reads no per-user folder, plus the `.mdz` type for the user. It refuses to touch a copy installed by a package.
- **`tools/nemo-preview.sh FILE`** restarts nemo-preview with a debug log in `/tmp/nemo-preview.log`, previews the file over D-Bus as Nemo does, and with `SHOT=path.png` takes a screenshot through Cinnamon.

## Result

| Check | Result |
|---|---|
| Space in Nemo on a `.mdz` | The reading view (checked by Kyle with the first test viewer, then over D-Bus) |
| `.mdz` document, project (`svg-links-test.mdz`) | Shown, with the file list and the eye and # toolbar |
| Markdown: front matter, Mermaid, a picture two folders up | Shown |
| Not a ZIP, no entry point, a bad manifest mode | Windows' messages |
| A second file in the same nemo-preview | Shown, with a new host name |
| Sushi plugin on Fedora after the move to `host.js` | Unchanged |

Not checked: clicking a web link, Space on a Markdown file with the full viewer, and Debian with Cinnamon.

## Findings

- **Light or dark follows the desktop, not nemo-preview.** nemo-preview always asks GTK for its dark theme, so WebKit tells the page the desktop is dark. The viewer reads the desktop's own choice instead: Mint's Appearance setting (`org.x.apps.portal color-scheme`), or, with that at its default, whether the GTK theme's name says Dark. It passes that to the page. Checked on Mint 27 both ways. (Until 2026-12-25 the preview was always dark.)
- **The `.mdz` type has to be registered.** Without Studio, Mint sees an `.mdz` as `application/zip`. Studio's packages install the type.
- **Starting `nemo-preview-start` directly** loads no viewer: the module paths come from `/usr/bin/nemo-preview`.
- **Mint 27's preview pane in Nemo (F7)** is a different thing: it shows pictures, video, thumbnails and icons, and has no way to add a viewer. An `.mdz` there would need a thumbnailer.

## Next

- **Studio's `.deb`** installs `mdzip.js` and the shared folder (a Studio change, which needs Kyle's word). The `.rpm` can too, for Cinnamon on Fedora, if nemo-preview is packaged there.
- **Debian with Cinnamon,** in a VM: does Debian package nemo-preview now?
- **Ubuntu 26.04's Sushi 46** may take an older-style viewer like this one.
