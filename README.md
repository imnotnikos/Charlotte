# <img src="docs/icon.png" width="40" alt=""> Charlotte

A small Windows web browser written in Rust, named after the spider in *Charlotte's Web*.

Charlotte draws its own window, tabs and Home Tab, and uses Microsoft's WebView2 engine to show
websites. That keeps the program itself at about 4 MB, while Microsoft keeps the engine patched.

> **Early version.** It works, but it has had no independent security review, isn't signed, and doesn't update itself.
> Use your normal browser for banking for now.

## Features

- **Tabs** The memory saver keeps three
  background tabs loaded, preferring the ones you keep coming back to, plus any that play sound, download something or
  hold a form you filled in or sent. The others load again when you open them.
- **Address bar** that opens addresses, searches DuckDuckGo for everything else, and suggests searches as you type.
  It completes to the sites you visit most. Remove one with its X or Shift+Delete.
  Start with `?` to always search.
- **Bookmarks** in folders, with a star button, a bookmarks bar, a manager, and import and export of the HTML bookmark
  files that Chrome, Edge and Firefox use.
- **Passwords and autofill**, encrypted with a master password. Import them from Edge, Chrome or Firefox, and click a
  sign-in or address box to fill it in.
- **History and Settings** screens with search.
- **Default browser:** choose it in Settings under System and performance. Links from other programs open as tabs.
- **Split view:** two pages side by side, with a divider you can drag.
- **Always in Focus:** pick sites that shouldn't notice when you switch away. They keep running at full speed.
- **Wiki Mode (F9)** turns a page into plain text, images and working buttons, with a contents box. Pick a look, hide
  images, load pages without scripts, or keep it off on some sites: right-click its button in the address bar.
- **Home Tab** with your favorite sites as tiles. Add a site by pasting its address, and Charlotte
  reads its icon, main color, title and description. Drag tiles to sort them, and pick your own wallpaper.
- **Ad and tracker blocking** with EasyList, EasyPrivacy and uBlock Origin's lists, updated daily. The shield in the
  address bar shows how much was blocked, and turns blocking off for a site that needs it.
- **Protection:** SmartScreen warnings for dangerous sites, blocked popups, and a "Not secure"
  label that stays even if you click past a certificate warning.

What comes next is in [docs/PLAN.md](docs/PLAN.md).

## Install it

Download `Charlotte-Setup.exe` from the [latest release](../../releases/latest) and run it. It installs for your Windows account
only, and needs no administrator rights. It isn't signed, so Windows may warn about it: compare its SHA-256 with the one in
the release notes.

| System | Status |
|---|---|
| Windows 11, 64-bit | Tested |
| Windows 10, 64-bit | Same installer. Should work, but nobody has tested it yet. If the WebView2 engine is missing, the installer says where to get it |
| Linux | Not supported. WebView2 only exists for Windows |

## Build it

You need 64-bit Windows, [Rust](https://rustup.rs) and the Visual Studio C++ Build Tools with a Windows SDK.

```powershell
cargo build --release
```

Then run `target\release\charlotte.exe`. You can add addresses after it to open them.

To build the installer for other PCs, `dist\Charlotte-Setup.exe`, run `powershell -ExecutionPolicy Bypass -File package.ps1`.

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+T / Ctrl+W | New tab / close tab |
| Ctrl+Shift+T | Reopen the closed tab |
| Ctrl+Shift+K | Duplicate the tab |
| Ctrl+Shift+W | Close the window |
| Ctrl+Tab / Ctrl+Shift+Tab, or Ctrl+Page Down / Page Up | Next / previous tab |
| Ctrl+1 to Ctrl+8, Ctrl+9 | Pick a tab, last tab |
| Ctrl+L, Alt+D or F6 | Address bar |
| Alt+Left / Alt+Right / Alt+Home | Back / forward / Home |
| Ctrl+D | Bookmark this page |
| Ctrl+Shift+B | Show or hide the bookmarks bar |
| Ctrl+Shift+O | Bookmark manager |
| Ctrl+R or F5 | Reload |
| Ctrl+F | Find in page |
| Ctrl+N | New window |
| Ctrl+H | History |
| Ctrl+J / Ctrl+P | Downloads / print |
| Shift+Esc | Browser task manager |
| F12 or Ctrl+Shift+I | Inspect the page |
| F9 | Wiki Mode |
| F11 | Full screen |

Ctrl+click or middle-click a link or tile to open it in a tab behind the page. It loads when you go to it.

## Your data

Everything stays on your PC in `%LOCALAPPDATA%\Charlotte`: `bookmarks.json`, `home.json` (tiles and settings),
`passwords.json` (encrypted), `history.jsonl`, `wallpaper.jpg`, `filters` (downloaded filter lists), `window.json` (where the window
was closed), and `EBWebView` (cookies, cache and logins, managed by the engine). To back up your bookmarks and tiles,
copy the files, not the folders. The passwords can't be opened without your master password.

[docs/SECURITY.md](docs/SECURITY.md) lists what leaves your PC.

## Documentation

- [Plan](docs/PLAN.md): the five phases and their status
- [Architecture](docs/ARCHITECTURE.md): how it works, and why it was built this way
- [Security and privacy](docs/SECURITY.md): protections, known gaps, and network use
- [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE). Ad blocking uses Brave's [adblock](https://github.com/brave/adblock-rust) library (MPL-2.0). The filter
lists are downloaded from their makers and have their own licenses. The starter tile logos come from [Simple Icons](https://simpleicons.org) (CC0) and are trademarks of their
owners. The WebView2 engine is separate and has its own license from Microsoft.
