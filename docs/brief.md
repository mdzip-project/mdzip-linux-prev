# Brief: a Sushi preview for MDZip

The plan and what's known, written on 2026-12-24. Check anything here before relying on it.

## Kyle's rules

- **Nothing is extracted to a temporary folder.** Archive contents are read in memory and served to the web view from memory.
- **Pushing, opening pull requests, posting and releasing each need Kyle's explicit word,** one at a time. Work on a branch.
- **Commit messages end with** `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or the trailer for the model doing the work).
- **No change to `mdzip-studio` without Kyle's word.**

## Sushi's plugin API

From Sushi's source (`plugins/Plugins.md`, `plugins/example.js`, `src/core/rendererSelector.js`, `src/viewers/html.js`), at the commit of 2026-12-20, version 52.alpha:

- **A plugin is a `.js` module** (ES module, GJS) in `/usr/lib/sushi/plugins-1/` (all users) or `~/.local/share/sushi/plugins-1/` (one user). Sushi loads every `.js` file there when it starts.
- **It exports** `Klass`, a widget class implementing `Renderer` (from `resource://org/gnome/NautilusPreviewer/plugin-api-1.js`, the stable API), and `contentTypes` (a list of MIME types) or `supportsContentType(type)`. It may also export `supportsFile(file)`.
- **The renderer** is constructed with `(file, fileInfo)`, calls `markReady()` when it can be shown and `markFailed(error)` on failure, and may override `stop`, `cleanup`, `resizePolicy` and `topBarStyle`. Disconnect signal handlers in `cleanup()`, or the plugin leaks.
- **Order:** built-in viewers load first, then the system folder, then the user folder, and a later one wins for the same exact type. So a plugin listing `text/markdown` replaces the plain-text view for Markdown.
- **WebKit:** Sushi's own HTML viewer imports `gi://WebKit?version=6.0` (WebKitGTK 6) when it's installed, blocks remote content and sends non-web links to other apps. A plugin can use WebKit the same way. A custom URI scheme (`WebKit.WebContext.register_uri_scheme`) can serve the page and the archive's files from memory. It must be on the plugin's own `WebKit.WebContext`: the default one carries Sushi's web-process extension, which blocks the scheme's loads (found at milestone 1).
- **Before 51,** plugins went in `~/.local/share/sushi/viewers`, with an API that the GTK 4 port broke.

## What to build

1. **The page:** bundle `@mdzip/editor`'s reading view into `preview.js` (and `mermaid.min.js`) the way `mdzip-win-prev/web/build.mjs` does, so all three previews look alike and update together.
2. **The plugin:** a `Renderer` with a `WebKit.WebView` that loads the page from a custom scheme. The scheme handler serves the page, and the archive's entries read in memory. Every other request is refused.
   - Reading the ZIP: the page does it. `@mdzip/editor` opens the archive's bytes in JavaScript, and `@mdzip/core-js` checks its mode and entry point first, as the Windows preview does natively (milestone 2).
   - Match the Windows preview's behaviour: document and project mode, an undefined manifest `mode` shows a message, a Markdown file's relative images come from its folder, the eye and # toolbar, the archive's file list, light or dark with the system.
3. **Packaging:** `install.sh` puts the plugin in the user folder, for testing. Studio's `.deb` and `.rpm` install it in `/usr/lib/sushi/plugins-1/` (milestone 3).

## Milestones

1. **A plugin that shows a fixed page in a WebKit view** for `text/markdown` and `application/vnd.mdzip+zip`. Done on 2026-12-24 in the Fedora 45 VM: see [milestone-1.md](milestone-1.md).
2. **The real preview,** with tests. Done on 2026-12-24 in the Fedora 45 VM: see [milestone-2.md](milestone-2.md).
3. **Into MDZip Studio's `.deb` and `.rpm`.** Merged into Studio on 2026-12-24, for the release after 1.11.0: see [milestone-3.md](milestone-3.md).
4. **Cinnamon:** a nemo-preview viewer. Built and tested on 2026-12-24 in a Linux Mint 27 VM: see [milestone-4.md](milestone-4.md). Debian with Cinnamon isn't checked yet.
5. **Documentation:** this README, Studio's changelog and mdzip.org's Studio pages.

## Cinnamon

Kyle's laptop runs Debian with Cinnamon.

- **Nemo doesn't call Sushi.** On Space it opens `nemo-preview`, Linux Mint's own previewer, if it's installed. Debian doesn't package `nemo-preview` (not rechecked).
- **nemo-preview takes viewers.** It runs every file in `/usr/share/nemo-preview/js/viewers/` at start, and each registers its content types. That's how the MDZip viewer gets in (milestone 4). It isn't a documented plugin API, so a nemo-preview update could change it.
- **Sushi can still run there.** It's a D-Bus service (`org.gnome.NautilusPreviewer`), and the `sushi` command previews any file. A Nemo action (a `.nemo_action` file in `~/.local/share/nemo/actions/`) can add **Preview** to the right-click menu for `.mdz` and Markdown files.
- **Debian's Sushi** (Debian 2026-12): trixie (13) has 46.0, forky (testing) 50.0, sid 51.2. The plugin needs 51, so on trixie this waits for a newer Sushi, or the older API.

## Testing

### In a Hyper-V VM on Windows (Fedora 45)

The `Fedora 45 Workstation` VM on Kyle's PC has GNOME 51, Nautilus, Sushi 51 and WebKitGTK 6, and Claude reaches it over SSH. Its checkpoint restores a signed-in desktop with `~/mdzip-test-files` cloned (`git pull` it first).

- Install the plugin for the VM's user with `./install.sh`, which also restarts Sushi.
- Preview a file with `tools/preview.sh FILE`: it restarts Sushi with a debug log in `/tmp/sushi.log` and shows the plugin's lines. Or press Space in GNOME Files.
- Sushi's messages, including a plugin that fails to load (`failed to load renderer`), go to that log.

### In a Hyper-V VM on Windows (Linux Mint 27)

The `Linux Mint 27 Cinnamon` VM has Cinnamon, Nemo, nemo-preview and WebKit2GTK 4.1, and Claude reaches it over SSH. Its checkpoint has `~/mdzip-test-files` cloned.

- Install the viewer with `./install.sh --nemo`.
- Preview a file with `tools/preview.sh`'s counterpart, `tools/nemo-preview.sh FILE` (`SHOT=/tmp/x.png` for a screenshot). Or press Space in Nemo.

### Not in WSL

WSLg can show GTK windows (with `GSK_RENDERER=cairo`), but WebKitGTK draws only the page background there, so the preview can't be checked in WSL.

### On a Linux PC

The same, with GNOME 51 or later. On Debian with Cinnamon, install `gnome-sushi` and use the `sushi` command or the Nemo action.
