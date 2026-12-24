# Milestone 2: the real preview

Tested on 2026-12-24 in the Fedora 45 VM (GNOME 51.2, Sushi 51.2, WebKitGTK 6.0 2.54.5, GJS 1.90), with `@mdzip/editor` 2.8.0 and Mermaid 12.4.1.

## Result

It works. Space in GNOME Files (or `sushi FILE`) shows `.mdz` and Markdown files in MDZip's reading view, as the Windows preview does: the eye and # toolbar, an archive's file list, Mermaid diagrams, and light or dark with the desktop.

| Case | File | Result |
|---|---|---|
| Markdown | `mdzip-test-files/README.md` | Shown |
| Markdown, other extension | `formatting/markdown-extensions/sample.mkd` | Shown (its type is `text/markdown`) |
| Relative image, through `../` | a test file two folders from `loaf.png` | Shown, served as an asset |
| Document archive | `everyday/my-archive.mdz` | Shown, with the file-list button |
| Project archive | `links/svg-links-test.mdz` | Shown |
| Mermaid | a test file with a flowchart | `mermaid.min.js` loaded on demand; drawn |
| Dark desktop | the same file | Dark page and diagram |
| Mode `"Document"` | a test archive | "This archive's manifest declares mode "Document", which isn't a mode MDZip defines…" |
| No entry point | two root Markdown files, no manifest | "No unambiguous entry point found in the .mdz archive…" |
| Not a ZIP | text named `.mdz` | "The file is not a valid ZIP archive." |
| Link with a user gesture | `https://mdzip.org/` | Opened in Firefox, not in the preview |
| Navigation without one | `location.href` from a timer | Blocked |

Clicking a link by hand wasn't tested: I can't click inside the VM's window. WebKit counts script run with `evaluate_javascript` as a user gesture, so the gesture case above stands in for it.

## How it fits together

- **`plugin/mdzip-preview.js`** is the Sushi plugin. For each preview it makes a random host under the `mdzip-preview:` scheme, on the plugin's own `WebKit.WebContext`, and serves:
  - the page (the shell from `core.js`, with the page's Content-Security-Policy);
  - `/.mdzip-preview/file`, the file's bytes, read with Gio (128 MB cap for `.mdz`, 16 MB for Markdown);
  - `/.mdzip-preview/preview.js` and `mermaid.min.js`, from the plugin's folder;
  - for a Markdown file only, image, font, media and style files beside it, by path (64 MB cap).

  Every other request gets a 404. Nothing is written to disk.
- **`plugin/mdzip-preview/core.js`** has the parts that don't need GNOME: routes, asset types, the navigation rules, the page shell and messages. `test/core.test.mjs` tests it in Node.
- **`web/`** builds the page's script from `@mdzip/editor`, which opens the archive in JavaScript, so the plugin has no ZIP reader. `npm ci && npm run build` writes `plugin/mdzip-preview/preview.js`, `mermaid.min.js` and `versions.txt`; the built files are committed, so `install.sh` needs no Node.

## Findings

- **WebKit takes a custom scheme's MIME type from its headers.** Once `set_http_headers` is used, the type passed to the response is ignored unless the headers carry it too. Without `headers.set_content_type()`, `nosniff` refused the scripts.
- **The editor's sanitizer drops image URLs with a custom scheme.** `https:` is kept, `mdzip-preview:` isn't, so a Markdown file's relative images (made absolute by the page) came out with no `src`. The page now keeps each image's path in a `data-` attribute (allowed through the sanitizer) and sets `src` once the view has drawn the document. It also compares scheme and host instead of `URL.origin`, which is `"null"` for a custom scheme. Both changes would work the same on Windows.
- **The view shows a bad archive as an empty pane.** It doesn't throw for an unknown mode, a missing entry point or a file that isn't a ZIP. Windows checks the archive natively first (`archive_check.rs`); here the page does the same checks with `@mdzip/core-js` (already in the bundle) before opening the view, with Windows' messages.

## Testing

```sh
./install.sh
tools/preview.sh FILE
MDZIP_PREVIEW_PROBE='document.title' tools/preview.sh FILE   # also runs an expression in the page and logs it
cd web && npm test                                           # the core.js tests
```

## Next: milestone 3

Into MDZip Studio's `.deb` and `.rpm`, on a Studio branch, with Kyle's word.
