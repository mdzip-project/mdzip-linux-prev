# Milestone 3: in MDZip Studio's packages

Merged into MDZip Studio on 2026-12-24 as [mdzip-studio#50](https://github.com/mdzip-project/mdzip-studio/pull/50), for the release after 1.11.0. Tested by building the `.rpm` in the Fedora 45 VM and upgrading Studio 1.10.0 to it.

## What Studio's `.deb` and `.rpm` install

Beyond the app in `/opt/MDZip Studio`:

| Path | What |
|---|---|
| `/usr/lib/sushi/plugins-1/mdzip-preview.js` and `mdzip-preview/` | This plugin: `core.js`, `preview.js`, `mermaid.min.js` |
| `/usr/share/mime/packages/mdzip-studio.xml` | The `.mdz` type, as in `data/mdzip-mime.xml`, plus a generic icon |
| `/usr/share/icons/hicolor/<size>/mimetypes/application-vnd.mdzip+zip.png` | MDZip's file icon, 16 to 256 px |

The desktop entry lists `application/vnd.mdzip+zip`, `application/vnd.mdzip`, `text/markdown` and `text/x-markdown`, so Studio opens `.mdz` and is offered for Markdown.

## How Studio gets the plugin

Studio's `scripts/stage-linux-files.cjs` runs in `prebuild` on Linux. It copies the four plugin files from this repository (`MDZIP_LINUX_PREV_DIR`, default `../mdzip-linux-prev`) into `build/linux-root`, which Studio's `deb.fpm` and `rpm.fpm` map to `/`. The release workflow checks this repository out at `main`, as it does mdzip-win-prev, so **what's on `main` here ships in the next Studio release**. The built page files are committed, so Studio doesn't build them: after changing `web/`, run `npm run build` and commit the output.

## Result

| Check | Result |
|---|---|
| Package contents | The plugin, MIME file and icons; no system folders owned |
| Space in GNOME Files | Previews from `/usr/lib/sushi/plugins-1`, with no per-user plugin |
| `.mdz` icon name | `application-vnd.mdzip+zip`, found in hicolor |
| Studio for Markdown | Listed for `text/markdown`; with no other default set, `gio open` chooses it |

Not checked: the `.deb` and AppImage (CI builds them), and opening a Markdown file by double-click in Files.

## Findings

- **electron-builder can't give `.mdz` an icon on Linux.** From `fileAssociations` it writes the MIME file itself, always with `<icon name="x-office-document"/>`, and installs no file icon. Studio dropped `linux.fileAssociations` and installs its own definition and icons. The AppImage no longer embeds a MIME type; it can't install system files anyway.
- **GNOME Files shows a generic icon anyway.** GTK 4 looks for each of a type's icon names in the current theme (Adwaita) before inherited ones (hicolor), and every type falls back to a generic name Adwaita has (`x-office-document`, `application-x-generic`). So no app's file icon shows on GNOME, LibreOffice's included. Other desktops should show MDZip's; not checked yet. A distinct look on GNOME would take a thumbnailer.
- **Sushi, WebKitGTK 6 and GJS** come with Fedora 45 Workstation. The packages don't ask for them; on an install without GNOME Files there's nothing for the plugin to do. A `Recommends: sushi` could be added.
- **Building the `.rpm` on Fedora** needs `rpm-build`, and `libxcrypt-compat` for electron-builder's bundled fpm. CI builds on Ubuntu, which has both.

## Next: milestone 4

Cinnamon on Debian: see the brief.
