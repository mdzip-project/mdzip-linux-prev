# Milestone 1: a fixed page in WebKit

Tested on 2026-12-24 in a Hyper-V VM on Kyle's PC: Fedora 45 Workstation, GNOME 51.2, Nautilus 51.2, Sushi 51.2, WebKitGTK 6.0 2.54.5, GJS 1.90.

## Result

It works. `plugin/mdzip-preview.js` is a Sushi plugin that shows a fixed page in a WebKit view for Markdown and `.mdz` files.

| File | Content type | Read in memory | Page, style sheet and script | Theme |
|---|---|---|---|---|
| `mdzip-test-files/README.md` | `text/markdown` | 13,521 bytes | all served, script ran | light |
| `mdzip-test-files/apps/solomd/export-note.mdz` | `application/vnd.mdzip+zip` | 6,143 bytes, ZIP signature found | all served, script ran | dark, following the desktop |

The page, `style.css` and `page.js` all come from memory through the `mdzip-preview:` scheme, under a random host name for each preview. Any other request gets an error, and the page's Content-Security-Policy is `default-src 'self'`. Navigation away from the preview's own pages is refused.

Tested with `sushi FILE`, which uses the same D-Bus service as pressing Space in GNOME Files. Space in Files itself still needs a look on screen.

## Findings

- **The plugin needs its own WebKit context.** Sushi's HTML viewer registers a web-process extension on WebKit's default context, which blocks loads it treats as remote. With the default context, our scheme's page was never requested and the view showed `about:blank`. With `new WebKit.WebContext()` it loads.
- **`.mdz` is `application/zip` without Studio.** Fedora's MIME database doesn't know `.mdz`, so Sushi sees a plain ZIP. `data/mdzip-mime.xml` declares `application/vnd.mdzip+zip` (alias `application/vnd.mdzip`, a subclass of `application/zip`, glob `*.mdz`), and `install.sh` installs it for the user. Studio's packages should install the same definition, at milestone 3.
- **Studio's Linux type names differ.** Its `fileAssociations` gives `.mdz` the type `application/vnd.mdzip+zip`, but its desktop entry's `mimeTypes` lists `application/vnd.mdzip`. The plugin accepts both. Worth making them match in Studio (with Kyle's word).
- **WSL can't test this.** In WSLg, WebKitGTK loads pages and runs their scripts but draws only the page background, whatever renderer settings are used. GTK itself draws once `GSK_RENDERER=cairo` is set. A VM with a full desktop is needed.
- **Sushi stays running** after a preview closes, so a changed plugin is only loaded after `pkill -f '/usr/libexec/[o]rg.gnome.NautilusPreviewer'`. `install.sh` and `tools/preview.sh` do that.

## How to run it

```sh
./install.sh                 # plugin and MIME type for this user; restarts Sushi
tools/preview.sh FILE        # restart Sushi with a debug log, preview FILE, show the plugin's lines
./install.sh --remove        # take it out again
```

## Next: milestone 2

Replace the fixed page with `@mdzip/editor`'s reading view, bundled as `mdzip-win-prev/web/build.mjs` does, and serve the archive's entries through the scheme.
