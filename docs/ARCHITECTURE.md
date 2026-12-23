# Architecture

## Overview

One Windows window holds several WebView2 views:

```
+--------------------------------------------------+
| Toolbar view (ui.html): tabs, address bar,       |  trusted, can send commands
| bookmarks bar, suggestions                       |
+--------------------------------------------------+
| Home view (home.html)                            |  trusted, can send commands
|   or                                             |  shown when the tab is at about:blank
| Page view of the active tab                      |  untrusted, has no channel to the app
| (in split view: two of these, side by side)      |
+--------------------------------------------------+
```

The Rust side owns all state. The trusted pages send it short text commands (`go rust`, `select 3`), and it answers
by calling a function in the page, such as `render(...)` or `setState(...)`.

| File | Job |
|---|---|
| `src/main.rs` | Window, tabs, commands, engine events, keyboard shortcuts |
| `src/session.rs` | What is remembered of tabs during a restart, and of closed ones |
| `src/address.rs` | Is it an address or a search? |
| `src/store.rs` | Versioned JSON files |
| `src/bookmarks.rs` | Bookmark tree |
| `src/home.rs` | Tiles and settings |
| `src/vault.rs` | Encrypted passwords and personal info, and the import of password files |
| `src/forms.rs`, `src/fill.js` | Autofill: the browser's part, and the part next to the page |
| `src/history.rs` | Visited pages |
| `src/usage.rs` | Which tabs you keep coming back to |
| `src/menus.rs` | Menu entries |
| `src/panes.rs` | Where the two panes go |
| `src/focus.js` | Always in Focus, runs inside listed sites |
| `src/icons.svg`, `src/brands/` | All icons, and the logos of the starter tiles |
| `src/shield.rs` | Ad blocking in the page views |
| `src/lists.rs` | Downloads filter lists and builds the filter engine |
| `src/scriptlets.js`, `src/sweeper.js` | Scripts that lists call, and the search for leftover ad boxes |
| `src/wiki.rs`, `src/wiki.js` | Wiki Mode: starting it, and the part that runs in the page |
| `src/icon.ico`, `src/icon.png`, `build.rs` | The program's icon, the one on new tabs, and putting the first in the program file |
| `src/downloads.rs` | Downloads: is the place safe, the check of each file, and the list |
| `src/setup.rs`, `package.ps1` | Installing and removing, and building the installer |
| `src/net.rs` | Suggestions and reading site details |
| `src/native.rs` | Title bar, uncovering menus, painting behind the panes, error box |
| `src/ui.html`, `src/home.html`, `src/screens.html`, `src/shared.js` | The two trusted pages, the Settings and History screens inside the second one, and the code they share |
| `tests/` | Live test of the real browser |

## How the main parts work

**Event loop.** Engine callbacks only queue a `Msg`. The event loop handles them one at a time, so state is never changed
from inside a callback.

**Menus.** Also drawn by the toolbar view. The view always covers the whole window, and a window region
(`native::clip`) uncovers only the bar and open menus. Resizing it for each menu could take the engine half a second. Everything else still shows, and gets clicks from, the page. The view
is transparent, so menu shadows fall on the page.

**Split view.** `Browser::split` holds the tab of each pane, and `active` is the one the toolbar works on. It follows the
keyboard focus. The window itself paints the divider and the line around the active pane, and gets the mouse there.

**Always in Focus.** `focus.js` is registered to run before every page, with the list of sites filled in. On those sites it
overrides the visibility properties and stops the events. The view of such a tab is moved outside the window instead of
hidden, so the engine doesn't slow it down.

**Ad blocking.** `lists.rs` runs on its own thread. It downloads the lists, builds the engine and saves the result, so the
next start only has to load it. `shield.rs` checks every request of a page view. It also registers a script for the site
that is about to load, which adds the hiding rules and list scripts before the page's own code runs. Rules for well-known
class names are looked up later: `sweeper.js` reports the names a page uses as the answer to a question from Charlotte, so
pages still have no channel to it.

**Wiki Mode.** `wiki.js` runs in the page when its text is ready. It scores text and controls to find the main part, marks
elements with `data-wiki`, and adds style sheets that work on those marks. Leaving removes both, so nothing has to be
reloaded. Its rules sit in a cascade layer that is named before the site's own, because the first layer wins for
`!important`. Strict turns scripts off in the engine and reloads. The rebuilt view hides the page and shows a copy, in
which each control passes clicks and typing on to its original.

**Autofill.** `fill.js` runs next to every page in a JavaScript world of its own, and reports through a DevTools binding
that only exists there. The binding is added again for each page, because the engine only carries it over after
`Runtime.enable`, which sites can notice. Rust takes the address from the engine, never from the report.

**Memory saver.** `place_pages` gives each hidden tab a time to be unloaded, later for one with a high score in `usage.rs`, and
at once for the lowest scores over the limit. `unload` then asks `fill.js` if something would be lost (`hasWork`). That
includes sending the page a `beforeunload` event, because sites with unsaved work answer it. `shield.rs` sees every request,
so it also knows if a page is the answer to a sent form (`posted`). Such a page isn't unloaded, and `reload` asks first.
The engine doesn't say how a link was clicked, so `fill.js` reports Ctrl+click and the middle button just before the new tab
arrives. `load_at` holds back the page of a tab that the user only passes by. `watch_memory` checks how full the memory is.

**Downloads.** The engine saves each file in a hidden folder next to the place the user chose, under its real name, so
SmartScreen and the virus scanner judge it as what it is. `check` then looks at its size, its name and its first bytes, and
at the signature of a program. Only a file that passes moves to its place. When a connection breaks, the engine tries again
by itself and announces the file a second time with a new object. `start_downloads` joins that to the old row, and keeps the
old object, because the new one goes silent when the old one is released. The page of a closed tab stays, empty and hidden,
until its download is done (`leaving`), because the engine would stop it with the page.

**Dangerous sites.** `lists.rs` turns three lists of phishing and malware places into sorted numbers. `shield.rs` checks each
address against them. Canceling a page isn't enough: the engine may already be sending its request, so `refused` stops that
too.

**Private windows.** Started as a process of its own with `--private`. Its pages use the engine's private mode, and history,
closed tabs and the list of downloads are only kept in memory.

**Engine updates.** When the engine reports a new version, `update_if_unused` checks once a minute. After ten minutes
without a key or the mouse, with one window and nothing that a restart would lose, Charlotte restarts with the same tabs.

**Installer.** The program installs itself when its file name contains `setup`: a copy goes to
`%LOCALAPPDATA%\Programs\Charlotte`, with a Start menu entry and one in Windows' list of apps. `/S` does it without
questions, and `--uninstall` removes it but leaves the user's data. `package.ps1` builds it with the C runtime inside,
collects the licenses in `THIRD-PARTY.txt`, keeps this PC's folder names out, and stops if it still finds the user's or PC's name.

**Home Tab.** One Home view serves every empty tab, and a second one is added when both panes are empty. When the active tab is at `about:blank`, it is shown in place of the
page. This makes new tabs cheap, gives back and forward for free, and means websites never load in a view that can send
commands.

**Suggestions.** They must appear over the page, but a view can't draw outside itself. More of the toolbar view
is uncovered while the list is open. When a box gets the keyboard, `history::sites` ranks the visited sites and sends them to
the page, which does the matching itself, so a completion never waits for Rust. Only the typed text goes to the search engine.

**Title bar.** Windows still believes the window has a normal frame, so shadow, snapping and side borders work.
`native.rs` only gives the title bar's space to the toolbar.

**Adding a site.** Rust downloads the page. The Home Tab reads it with `DOMParser`, which runs no scripts and loads
nothing, then keeps a vector icon or redraws others as a 192 px PNG and picks its most common strong color.

## Data files

Every file looks like this:

```json
{ "version": 1, "revision": 12, "data": { } }
```

- `version` is the format. To change the format, raise `VERSION` in `store.rs` and convert older files when loading.
  Files from a newer version are refused and left alone.
- `revision` goes up with each save. A save based on an old revision is refused, so two running copies of Charlotte can't
  silently overwrite each other.
- Saves replace the file in one step. Unreadable files are renamed to `*.damaged-<time>.json`, never overwritten.
- `Document::check` runs on every load and save. It only allows http and https links and embedded icons.

## Decisions

| Decision | Reason |
|---|---|
| WebView2, not an own engine | A secure engine needs a large team. Microsoft patches this one. The cost: Windows only, and the engine isn't open source |
| JSON, not SQLite | A few hundred bookmarks don't need a database, and people can read and back up the files |
| Windows' web client, not a networking library | Nothing extra to ship or patch |
| Bookmarks and favorites kept apart | A tree for keeping, and a short ordered list for the Home Tab |
| Starter logos are built in | Sharp at any size, and no site is contacted to get them. The drawings are CC0, from Simple Icons, but the logos are still their owners' trademarks |
| `CalculateNativeWinOcclusion` is off | The engine would slow down Always in Focus pages. Charlotte hides ordinary pages itself when minimized, but pages in a window that is only covered keep running |

## Testing

```powershell
cargo test
cargo build --release
node tests/live.mjs
```

`node tests/live.mjs 0` tests the tab bar, a hung page and a crash of the engine. `node tests/live.mjs 1` runs only the first part, with small filter lists of its own. `2` downloads the real ones, `3` tests Wiki Mode,
`4` passwords, autofill and history, `5` tabs and processes, `6` forms that a reload would break, `7` visited sites as suggestions, `8` tabs that wait to be loaded, `9` a computer short of
memory, private windows and update restarts, `a` Advanced Wiki Mode and history that deletes itself, and `b` downloads,
dangerous sites and tracking codes.

`cargo test` covers addresses, storage, bookmarks, tab scores and settings rules. `tests/live.mjs` drives the real browser through its
debugging port, using a temporary profile. It needs Node 22 or newer, Python 3, OpenSSL and an internet connection, and takes
about a minute, because twelve copies each test one part. `tests/offscreen.py` starts the browser on a separate, invisible Windows desktop, so it never takes your
keyboard.

Set `CHARLOTTE_SLEEP_SECS` to make tabs sleep sooner while testing, and `CHARLOTTE_MEMORY_FULL` to the percentage that counts
as short of memory.

## Notes for contributors

- The engine removes a registered page script too late for a page that is already on its way. Remove it before the reload,
  and don't register the same one again (`Page::forget` and `add_script` in `shield.rs`).
- The `adblock` crate only injects list scripts typed as `ApplicationJavascript`, and skips others without an error.
- wry turns SmartScreen **off** by default. Keep our own browser flags in `run()`.
- wry blocks all popups. Our handler runs after it and allows only the ones the user clicked.
- The `windows` crate version must match the one wry uses.
- A temporary Edge profile signs in to your Microsoft account by itself. Use `--headless=new --disable-sync` when comparing.
