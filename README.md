# mdzip-linux-prev

MDZip previewer for Linux: shows `.mdz` and Markdown files when you press Space, in GNOME Files (a plugin for GNOME's previewer, **Sushi**) and in Nemo on Cinnamon (a viewer for Linux Mint's previewer, **nemo-preview**).

**Status: in MDZip Studio's next release.** The plugin previews `.mdz` and Markdown files on GNOME 51 (tested on Fedora 45). Studio's `.deb` and `.rpm` install it, from the release after 1.11.0; what's on `main` here is what Studio ships.

The Nemo viewer (tested on Linux Mint 27) is on this branch, not yet in Studio.

To try them without Studio, from this folder:

```sh
./install.sh                  # GNOME 51 or later: the Sushi plugin, for this user
./install.sh --remove         # take it out again
./install.sh --nemo           # Cinnamon with nemo-preview: the Nemo viewer, for all users (sudo)
./install.sh --nemo --remove  # take it out again
```

## What it is

The Linux counterpart of [mdzip-win-prev](https://github.com/mdzip-project/mdzip-win-prev) (File Explorer) and [mdzip-mac-prev](https://github.com/mdzip-project/mdzip-mac-prev) (Quick Look).

- **A Sushi plugin:** a JavaScript (GJS) module and its folder, using the plugin API that Sushi 51 (GNOME 51) introduced. It previews `.mdz` (document and project mode) and plain Markdown (`text/markdown`, which it takes over from Sushi's plain-text view).
- **A nemo-preview viewer:** a script in `/usr/share/nemo-preview/js/viewers/`, which nemo-preview runs at start, with GTK 3 and WebKit2GTK 4.1. Both previewers share `plugin/mdzip-preview/host.js`, which serves the page, and the page itself.
- **The same reading view as MDZip Studio:** [`@mdzip/editor`](https://www.npmjs.com/package/@mdzip/editor), shown in a WebKitGTK web view, as the Windows preview does in WebView2.
- **A thumbnailer:** `thumbnailer/mdzip-thumbnailer`, a Python script that file managers run through `/usr/share/thumbnailers/mdzip.thumbnailer` (checked in GNOME Files, Nemo and KDE's Dolphin). It draws a page with the document's title and author, or its page count in project mode, and MDZip's file icon; when the manifest names a `cover`, the cover fills the page with the title along the bottom. Above 256 pixels, where Dolphin's Information panel draws it, a page without a cover shows the document's first lines under the title. It uses python3-gi and pycairo, with Pango through python3-gi-cairo where that's installed (Studio's `.deb` recommends it) and cairo's own text drawing otherwise. Tests: `python3 thumbnailer/test_thumbnailer.py`.
- **Search inside `.mdz` files:** a helper for Nemo's content search, and a module for LocalSearch, the indexer behind GNOME Files. See [docs/search.md](docs/search.md).
- **Archives are read in memory** and served to the web view from memory. Nothing is extracted to a temporary folder, and a document can't reach the network.
- **Images from the web are never loaded.** Each one shows as a labeled box, and a bar at the top says why. Its two links open the file in MDZip Studio, the second one at saving the images in an `.mdz` file (`--save-web-images`). Without Studio they're plain text.
- **Shipped in MDZip Studio's `.deb` and `.rpm`,** in `/usr/lib/sushi/plugins-1/`, with the thumbnailer in `/usr/bin` and `/usr/share/thumbnailers`, `.mdz`'s MIME type, `application/vnd.mdzip+zip`, and its icon. The AppImage can't install system files, so it can't include the plugin; installing it for one user, in `~/.local/share/sushi/plugins-1/`, also works.

## Where it works

| Desktop | Previewer | Works? |
|---|---|---|
| GNOME 51 or later (Fedora 45, Debian sid, and others as they reach GNOME 51) | Sushi 51 or later, Space in GNOME Files | Yes, the target |
| GNOME 50 and earlier (Ubuntu 26.04 LTS, Debian 13 and forky today) | Sushi 50 or earlier, which reads viewers only from each user's `~/.local/share/sushi/viewers` | Yes, once turned on for the user: `plugin/mdzip-preview/sushi50.js`, loaded by `sushi-viewers/mdzip.js` there (Studio's Turn On, or `install.sh`). Tested on Ubuntu 26.04.1, Sushi 50.0 |
| Cinnamon, on Linux Mint (27 tested) | Nemo opens Mint's `nemo-preview` on Space, which runs every viewer script in its viewers folder | Yes, with the Nemo viewer |
| Cinnamon, on Debian | Nemo opens `nemo-preview` on Space if it's installed; Sushi can be installed, but Nemo doesn't open it | Not checked; see [docs/brief.md](docs/brief.md) |
| Mint 27's preview pane in Nemo (F7) | Shows pictures, video, thumbnails and icons, with no way to add a viewer | No |
| KDE (Fedora 45, Plasma 6.8 tested) | No Space previewer | Thumbnails in Dolphin, and the first page in its Information panel; no preview |
| Xfce, MATE | No Space previewer | No preview; the thumbnails aren't checked there |

## Documents

- [docs/brief.md](docs/brief.md): the plan, what's known so far, and how to test, in a VM or on a Linux PC.
- [docs/search.md](docs/search.md): searching inside `.mdz` files, and how to try it.
- [docs/milestone-1.md](docs/milestone-1.md) to [docs/milestone-4.md](docs/milestone-4.md): what was built and tested, and what was found.

## License

[Apache License 2.0](LICENSE)
