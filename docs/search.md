# Search inside .mdz files

File managers can find an `.mdz` file by the words inside it: the manifest's title, description, authors and keywords, and the text of every Markdown document in the archive. A result is the archive, not the document inside it. The Linux counterpart of mdzip-win-prev's `rust/search` and mdzip-mac-prev's Spotlight importer, with the same limits.

There are two parts, since the file managers search in two ways. Neither is in a Studio release yet.

| File manager | What it uses | Ours |
|---|---|---|
| Nemo (Linux Mint, Cinnamon) | Runs a helper on each file as it searches | `search/mdzip.nemo_search_helper`, which runs `search/mdzip-text` |
| GNOME Files, and the search in Activities | LocalSearch, an index kept in the background | `search/gnome`, a module and its rule |
| Dolphin (KDE) | Baloo, an index | Nothing yet |

## What they do

- **The archive is read in memory.** Nothing is extracted or written.
- **Left out:** the root `README.md` and `AGENTS.md`, which explain the format and would make every archive match the same words, and images kept in the text as `data:` addresses.
- **Limits:** 128 MB for a file, 1 MB for the manifest, 16 MB for a document (a longer one is left out) and 64 MB of text in all. LocalSearch takes 1 MB of text from a file, unless it's set otherwise.
- **A file they can't read** is still found by its name.
- **Turned off** for one person, while `~/.config/mdzip-studio/search-off` is there: both then give no words. Studio's Help > System Integration makes the file and removes it, and has LocalSearch read the `.mdz` files it knows again. LocalSearch's sandbox lets the module see it, in 3.8 and 3.11.

`mdzip-text` is Python, as the thumbnailer is. The module is C, since LocalSearch loads a library and lets it start no programs. Its code reads files from anyone, so `search/test_search.py` checks that both give the same words, and runs the module's reader on 20,000 damaged files with the compiler's memory checks on.

## The LocalSearch module

LocalSearch has no documented way to add a module. It reads every rule in `/usr/share/localsearch3/extract-rules`, and a rule may name a library anywhere under `/usr/lib`. The few functions the module uses are the same in LocalSearch 3.8 and 3.11, and one build works with both. If a later version lacks one, the module isn't loaded, and `.mdz` files are found by name as before.

It links with nothing and declares what it uses, so building it needs only a C compiler: `search/gnome/build.sh OUTPUT.so`.

- **Files from before the module** aren't read again by themselves. One is after it's saved, or with `localsearch reset -f FILE`, which takes a folder too.
- **`Hash` in the rule** must change when the module gives other text; LocalSearch then reads the files again.
- **Which folders are indexed** is a setting. Ubuntu 26.04 indexes the home folder, Debian 13 the desktop, documents, music, pictures and videos.

## Trying it

```sh
python3 search/test_search.py

# Nemo
sudo install -m 755 search/mdzip-text /usr/bin/
sudo install -m 644 search/mdzip.nemo_search_helper /usr/share/nemo/search-helpers/

# GNOME
search/gnome/build.sh /tmp/localsearch-mdzip.so
sudo install -D -m 755 /tmp/localsearch-mdzip.so /usr/lib/mdzip-studio/localsearch-mdzip.so
sudo install -m 644 search/gnome/10-mdzip.rule /usr/share/localsearch3/extract-rules/
systemctl --user restart localsearch-3
localsearch extract FILE.mdz
localsearch search WORD
```

Close Nemo (`nemo -q`) for it to find a new helper.

## Result (2026-12-31)

- **Linux Mint 27, Nemo 6.8.7:** a content search found the right files, also one with quotes, spaces and `$` in its name.
- **Ubuntu 26.04.1, LocalSearch 3.11.2:** a new file was found within a second by words in any of its documents, its title, author and keywords.
- **Debian 13, LocalSearch 3.8:** a file in Documents was found by a word inside it.

Not checked: the search box in GNOME Files itself (the searches above were LocalSearch's own command), Fedora, and Nemo on Debian.
