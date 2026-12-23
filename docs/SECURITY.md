# Security and privacy

## Protections

| Risk | What Charlotte does |
|---|---|
| Engine security holes | WebView2 is updated by Windows. Charlotte restarts for an update by itself after ten minutes without use, or with one click |
| Phishing and malware sites | Microsoft SmartScreen is on. Three lists of dangerous sites are also checked on your PC. A listed site doesn't open unless you insist |
| Harmful downloads | None from listed sites, over open connections or with a wrong certificate, unless you insist. Each file is checked before it's put in its place: SmartScreen, virus scanner, size, disguised names, programs with another name, and signatures |
| Websites controlling the browser | Page views have no message channel. The trusted pages can't navigate away, and a content policy blocks everything they don't need |
| Fake secure sites | No lock for http, or for a site whose certificate failed, even if you continue. The site name stands out in the address |
| Harmful filter lists | Lists come over HTTPS from their makers. They can only call the scripts built into Charlotte, and only uBlock Origin's lists may call the ones that change what a page receives |
| Stolen password file | `passwords.json` is encrypted with AES-256-GCM. The key is made from the master password with PBKDF2-HMAC-SHA-256 (600,000 rounds) and is never stored. SHA-256 alone can't encrypt, it only makes the key |
| Sites tricking autofill | Nothing is filled in until you pick it. Only the exact same site matches (give or take `www.`), and never an https password on an http page. The script that fills forms runs in its own world, which the page can't reach |
| Unattended PC | Passwords lock after 30 minutes without use, and when Charlotte closes |
| Popups | Only opened by a click |
| Hostile bookmark files or sites added as tiles | Only http and https links are kept. Text is shown as text, and icons are only used as images, which can't run scripts |
| Ads and tracking | Tracking codes are cut from addresses, and sites are told not to sell data (Global Privacy Control). Filter lists block requests, and strict tracking prevention is on. Charlotte's own requests carry no cookies |

## What leaves your PC

- **DuckDuckGo** gets your searches, and what you type in a search box unless you turn suggestions off in Settings. Text that
  looks like an address isn't sent. Suggestions of visited sites are made on your PC. A completed site isn't sent, only the
  letters you typed.
- **Microsoft** may get addresses and downloads through SmartScreen. The engine may also send its own diagnostic data.
- **easylist.to, ublockorigin.github.io and malware-filter.gitlab.io** are contacted once a day for the filter lists.
- **A site you add as a tile** is contacted when you add it or choose "Read from site", and once per start while its tile has
  no icon.

Charlotte itself has no accounts, sync, analytics or telemetry.

## Known gaps

- No independent review.
- The engine updates itself, but Charlotte doesn't, and its builds aren't signed (Phase 3). Windows therefore
  warns about the installer.
- On the very first start, only strict tracking prevention works until the filter lists have been downloaded.
- A list of dangerous sites is never complete. Rules with wildcards are left out of it.
- Your internet provider can see which sites you visit. Charlotte has no VPN.
- Some filter rules are skipped (see the plan), so some ads can get through. Requests over WebSockets aren't checked.
- Sites where you turned blocking or Wiki Mode off are saved in `home.json`.
- The engine is closed source.
- A site can find out that Wiki Mode is on, and could interfere with it. The button and notice are in the toolbar, which
  it can't touch. Wiki Mode hides cookie banners without answering them.
- A site can find out that Always in Focus is on if it looks for it.
- The list of Always in Focus sites is saved in `home.json`.
- A forgotten master password can't be recovered.
- While passwords are unlocked, a program running as you could read them from Charlotte's memory.
- A password file exported from another browser is plain text. Delete it after the import.
- Forms inside frames aren't filled in, and neither are payment cards.
- `bookmarks.json`, `home.json` and `history.jsonl` aren't encrypted. Anyone who can use your Windows account can read them.
- "Read from site" fetches whatever address you enter, including ones on your home network.
- The engine may refuse fullscreen on a page that has just opened a popup.

## Reporting a problem

Please report security problems privately through the repository's **Security** tab, not in a public issue.
