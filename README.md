# mdzip-linux-prev

MDZip previewer for Linux: a plugin for GNOME's previewer, **Sushi**, that shows `.mdz` and Markdown files when you press Space in GNOME Files.

**Status: in MDZip Studio's next release.** The plugin previews `.mdz` and Markdown files on GNOME 51 (tested on Fedora 45). Studio's `.deb` and `.rpm` install it, from the release after 1.11.0; what's on `main` here is what Studio ships.

To try it without Studio on GNOME 51 or later, from this folder:

```sh
./install.sh            # for this user; restarts Sushi
./install.sh --remove   # take it out again
```

## What it is

The Linux counterpart of [mdzip-win-prev](https://github.com/mdzip-project/mdzip-win-prev) (File Explorer) and [mdzip-mac-prev](https://github.com/mdzip-project/mdzip-mac-prev) (Quick Look).

- **A Sushi plugin:** a JavaScript (GJS) module and its folder, using the plugin API that Sushi 51 (GNOME 51) introduced. It previews `.mdz` (document and project mode) and plain Markdown (`text/markdown`, which it takes over from Sushi's plain-text view).
- **The same reading view as MDZip Studio:** [`@mdzip/editor`](https://www.npmjs.com/package/@mdzip/editor), shown in a WebKitGTK web view, as the Windows preview does in WebView2.
- **Archives are read in memory** and served to the web view from memory. Nothing is extracted to a temporary folder, and a document can't reach the network.
- **Shipped in MDZip Studio's `.deb` and `.rpm`,** in `/usr/lib/sushi/plugins-1/`, with `.mdz`'s MIME type, `application/vnd.mdzip+zip`, and its icon. The AppImage can't install system files, so it can't include the plugin; installing it for one user, in `~/.local/share/sushi/plugins-1/`, also works.

## Where it works

| Desktop | Previewer | Works? |
|---|---|---|
| GNOME 51 or later (Fedora 45, Debian sid, and others as they reach GNOME 51) | Sushi 51 or later, Space in GNOME Files | Yes, the target |
| GNOME 50 and earlier (Ubuntu 26.04 LTS, Debian 13 and forky today) | Sushi 50 or earlier, whose older plugin API (`~/.local/share/sushi/viewers`) the GTK 4 port replaced | Not at first; maybe later |
| Cinnamon, on Debian | Sushi can be installed, but Nemo doesn't open it on Space. It can be opened from a Nemo action instead | Planned; see [docs/brief.md](docs/brief.md) |
| Cinnamon, on Linux Mint | Nemo opens Mint's own `nemo-preview` on Space, which has a fixed list of file types and no plugin API | No |
| KDE, Xfce, MATE | Thumbnails only, no Space previewer | No; a thumbnailer is a separate job |

## Documents

- [docs/brief.md](docs/brief.md): the plan, what's known so far, and how to test, in a VM or on a Linux PC.
- [docs/milestone-1.md](docs/milestone-1.md), [docs/milestone-2.md](docs/milestone-2.md) and [docs/milestone-3.md](docs/milestone-3.md): what was built and tested, and what was found.

## License

[Apache License 2.0](LICENSE)
