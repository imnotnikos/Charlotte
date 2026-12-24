# Plan

Charlotte is built in five phases. Each phase must work and be tested before the next one starts.

Charlotte uses Rust with Microsoft's WebView2 engine, so where the original wish list named other tools
(Electron, CEF, `@ghostery/adblocker`), this plan uses the option that fits WebView2.

Status: `[x]` done and tested, `[~]` partly done, `[ ]` not started.

## Phase 1: Core data, search and Home Tab

### Search
- [x] Tell addresses from searches (protocol, domain, IP address, `localhost`) and search DuckDuckGo
- [x] Live DuckDuckGo suggestions in the address bar and the Home Tab, with a setting to turn them off

### Bookmarks and favorites
Two separate things: **bookmarks** are a tree of folders and links. **Favorites** are the flat, ordered list of tiles
on the Home Tab.
- [x] Versioned JSON files in the user data folder
- [x] Bookmarks: folders, subfolders, URLs, titles, icons, timestamps
- [x] Favorites: order, color, description
- [x] Star in the address bar for quick saving
- [x] Bookmarks bar, toggled with Ctrl+Shift+B
- [x] Bookmark manager: add, rename, move and delete
- [x] Import and export in the standard Netscape HTML format

### Home Tab
- [x] Search box centered over the wallpaper
- [x] Two-column grid of wide tiles: colored icon panel, title and description
- [x] `+` tile that reads a site's icon, main color, title and description from its address
- [x] Right-click a tile: open in new tab, open in split view, edit, move, remove
- [x] Drag tiles to reorder them
- [x] Wallpaper picker, blur and card opacity

Left for later, on purpose:
- **Sync** needs accounts and a server, which no phase includes.
- **History tile:** the history page exists now, the tile doesn't.

## Phase 2: Windowing and focus control

### Split view
- [x] Two panes side by side, with a button in the tab bar
- [x] "Send tab to left/right pane" when right-clicking a tab, and "Open in Split View" on Home Tab tiles
- [x] Draggable divider: starts at 50/50, each pane at least 320 px wide
- [x] Track the active pane. The address bar, back, forward, reload, Ctrl+T, Ctrl+W and Ctrl+F apply to it, and a thin
      accent border marks it

Notes: each tab is its own native web view, so a pane is a second rectangle (`panes.rs`), not a CSS container. Closing the
tab in one pane ends the split. A window snapped to less than two minimum widths gives each pane half.

### Always in Focus mode
Keeps pages from noticing that you switched away.
- [x] Per-site switch, off by default, because it breaks normal behavior such as videos pausing themselves
- [x] Script added before any page script (`AddScriptToExecuteOnDocumentCreated`) that overrides `document.hidden`,
      `document.visibilityState` and `document.hasFocus()`, and stops `visibilitychange`, `webkitvisibilitychange`,
      `blur`, `focusout` and `mouseleave`
- [x] Don't put these tabs to sleep, and keep their web view visible to the engine so timers and
      `requestAnimationFrame` aren't slowed down
- [x] Limit event blocking to the window and document. Blocking every `blur` and `focusout` while capturing also stops
      them for text boxes and menus, which breaks many forms

Notes: turning it on applies to the open page at once. Turning it off reloads the page, because that's the only way to
undo it. These pages also keep running while the window is minimized, which uses more power.

### Added along the way
- [x] Menus drawn inside the window, like Edge's, with icons, shortcuts, a zoom row and submenus
- [x] One vector icon set for the toolbar, the menus and the Home Tab, at matching sizes
- [x] Home Tab without the sidebar and categories. Settings is a gear at the bottom right
- [x] Vector logos on the starter tiles. Other tiles use the site's own icon, kept as a vector if the site has one
- [x] New window (Ctrl+N), full screen (F11), and Ctrl+F, Ctrl+P and Ctrl+J from anywhere in the window

## Phase 3: Privacy and automated maintenance

### Ad and tracker blocking
- [x] Strict tracking prevention from the engine
- [x] `adblock` crate (Brave's filter engine) checked on every request (`WebResourceRequested`)
- [x] EasyList, EasyPrivacy and four uBlock Origin lists, downloaded from their makers and refreshed every 24 hours. No
      copies are shipped
- [x] Hide the empty boxes that blocked ads leave behind, including ones added later
- [x] Helper scripts that lists call against stubborn ads (`src/scriptlets.js`). Only uBlock Origin's lists may use the
      ones that change what a page receives
- [x] Shield icon with the blocked count for the tab, and a switch to turn blocking off for the site
- [ ] Try it on the big sites, YouTube first
- [ ] Rules that Charlotte skips for now: `$csp`, `$removeparam`, and hiding rules that need more than CSS

### Security updates
- [x] Engine: WebView2 Evergreen is patched by Microsoft through Windows
- [~] Notice in the toolbar when a new engine is waiting. One click restarts and reopens the tabs (not tested against a
      real engine update)
- [ ] Charlotte itself: GitHub Releases, signed builds, signature checked before installing. Needs the public repository
      and a signing key first

## Phase 4: Wiki Mode

A switch that turns the current page into a plain, Wikipedia-style layout: white background, black text, clean images and
links, no motion or brand styling. Unlike a normal reader mode, buttons and forms keep working.

### Modes
Each tab is `off`, `interactive` or `strict`.

| Mode | Scripts | Method |
|---|---|---|
| **Interactive** (default) | The site's own scripts run | Restyle the real page in place |
| **Strict** (safest, fastest) | None | Reload without scripts, then restyle. Links and ordinary forms still work |
| **Rebuilt view** (fallback inside Interactive, for heavy web apps) | The site's own scripts run | Show a clean copy whose controls operate the originals |

### Switch and exit
- [x] Per-tab state, with a button in the address bar and a shortcut (F9). Right-click the button for the options
- [x] One click to leave, back to the untouched page
- [x] In Strict, a toolbar notice: "Some interactive buttons may be disabled"
- [x] "Never on this site" list, for checkouts, games and other pages that need their full design

### Content
- [x] Find the smallest part that holds most of the text and controls, so articles lose the site around them and apps keep
      their containers
- [x] Always keep `button`, `a`, `input`, `select`, `textarea`, `form`, `details`, `summary`, `table` and content images
- [x] Remove fixed and sticky overlays, cookie banners, chat widgets, tracking pixels, ad canvases and empty spacers
- [x] Collapsible Contents box built from `h2` and `h3`
- [x] Switch to hide images, for text only

### Look
- [x] Wikipedia Light: `#ffffff` background, `#111111` text, `#0645ad` links, system fonts, generous line height, column of
      about 78 characters
- [x] Paper (sepia) and High-Contrast Print presets
- [x] No animations, transitions, smooth scrolling, parallax or filters
- [x] Images as simple figures, captioned from `figcaption` or `alt`
- [x] Buttons and form fields as plain bordered controls

### Staying clean and working
- [x] Debounced `MutationObserver`, so web apps can't bring their styling back
- [x] Rebuilt view: a `WeakMap` links each copied control to its original, passes on clicks, typing and submits, then copies
      visible changes back
- [x] Closed shadow roots, through the engine's debugging protocol. Ones created after Wiki Mode starts keep their look
- [x] Limit scroll hijacking and `requestAnimationFrame` abuse in Interactive
- [x] Run after the page has filled in its content, and fall back to the normal view if too little text is found

### Design notes
- **Restyle first, copy second.** A cloned button loses its click handlers. Interactive mode therefore hides clutter and
  restyles the live page, and only uses the copy when that isn't enough.
- **Copied controls have limits.** Clicks passed on by a script are marked as untrusted (`isTrusted` is false), so some sites
  ignore them, and they can't open file pickers or popups reliably. Frameworks such as React also need the original field's
  value set through its native setter, followed by an `input` event.
- **Strict needs more than request blocking.** Blocking requests doesn't stop scripts written inside the page. The plan is to
  turn scripts off for the tab (`IsScriptEnabled`) and reload. First check that Charlotte's own restyling still runs then.
- **Closed shadow roots** can't be reached from page scripts. Either note them as they are created with a script at document
  start, or read them through the engine's debugging protocol. Open ones can be walked normally.
- **Forms:** submit the original form, so cookies, login state and CSRF tokens stay intact. Never rewrite `action`.
- **Overlays:** keep any that hold a login, payment or other form the user needs. Hiding a cookie banner is not consent, and
  Charlotte must never click "accept".
- **Security:** the switch, notice and exit live in the toolbar, not the page, so a site can't fake or remove them. The page
  still gets no channel to the app, and the lock and address keep showing the real site.
- **Paywalls:** Wiki Mode only restyles what the site gives the browser. It isn't a way around paywalls or bot checks.

### Left for later
- [ ] Switch to the rebuilt view by itself. For now it's a choice in the menu
- [ ] The rebuilt view leaves out video, canvas and embedded pages
- [ ] Try more real sites. So far: Wikipedia, GitHub, MDN, BBC, Guardian, Stack Overflow and Hacker News

### Order of work
1. Interactive restyling, one preset, switch and exit
2. Contents box, image switch, other presets, "Never on this site"
3. Mutation guard and Strict mode
4. Rebuilt view for heavy web apps

### Done when
Tests cover an article, a form page, a page with open and closed shadow roots, and a web app that redraws itself. On each,
the controls work, nothing moves, and leaving restores the original page.

Depends on Phase 3's request filter for blocking third-party scripts, and on Phase 2 if both panes should switch separately.

## Phase 5: Speed, memory and site suggestions

In this order, because memory hurts most.

### Only load the tabs in use
Seen on 2026-12-23: about 35 tabs opened within a minute or two used 4.6 GB in 49 processes. A minute later it was 1.9 GB. Every tab
loads at once and stays for `unload_minutes` after you leave it, and nothing limits how many are loaded.

- [x] Memory saver: on by default, with a switch in Settings, System and performance
- [x] At most 3 background tabs stay loaded (1, 3, 5, 10 or no limit). One more unloads the one left first, at once
- [x] Tabs with sound, a download or typed text, and Always in Focus sites, stay loaded and don't count
- [x] Tabs that were still loading when their time came were frozen, not unloaded. They are tried again instead
- [x] Tabs you keep coming back to stay loaded. Each visit of a second or more adds to a tab's score, and the score halves
  every 30 minutes. Over the limit, the lowest score goes first, but never the tab you just left
- [x] A tab isn't unloaded if that would lose a form: typed text (also in a hidden step), a frame you used, the answer to a
  sent form, or a site that warns before you leave. Words in a search box don't count
- [x] Reloading the answer to a sent form asks first, with "Resubmit form data". Without that click, nothing is sent
- [x] A tab opened in the background (Ctrl+click or middle-click on a link, a tile or a visit) only loads when you go to it.
  Until then it's named after the link
- [x] Moving quickly through tabs loads only the one you stop at, a quarter of a second after you stop
- [x] When 90% of the computer's memory is in use, only one background tab stays loaded, until it drops below 85%. Checked
  every 5 seconds, because Windows' own signal only comes with 64 MB left

Measured with 36 tabs of nine real sites, one opened each second, all processes together:

| | Before | With the memory saver |
|---|---|---|
| Most memory used | 5,505 MB | 2,447 MB |
| 15 seconds after the last tab | 5,212 MB | 1,405 MB |
| Loaded tabs | 37 of 37 | 5 of 37 |

Measured again on 2026-12-23, with tabs you come back to: 2,080 MB at most, 1,457 MB 15 seconds after the last tab, 5 of 37 loaded.
By private working set, which counts shared memory only once: 1,252 MB at most, 775 MB 15 seconds after the last tab.
The same 36 as links opened behind the page: 106 MB at most, with 1 of 37 loaded. Going to each new tab for a second still
peaks at 1,250 to 1,390 MB (it differs per run), because every one of them really loads.

Measured once more that day with the release build, private working set, twice: 1,001 and 979 MB at most, 700 and 818 MB
15 seconds after the last tab, with 4 or 5 pages loaded. That is right at the goal, and it differs per run.

**Done when** the most memory used is under 1 GB too, no typed text is lost, and going back to an unloaded tab brings
back its page and its back and forward list. Links opened behind the page meet the
memory goal. Going to every tab as it opens doesn't yet: what's left to gain there is what hidden pages do while they load.

### Processes, the way Edge does it
Compared on 2026-12-23. WebView2 uses Edge's own process model: one browser process, a GPU process, helpers for network,
storage and sound, and separate page processes. Both already run hidden pages at low priority in Windows' efficiency mode.
Charlotte adds two of its own: `charlotte.exe` and the toolbar page.

| | Edge | Charlotte |
|---|---|---|
| GPU process, private memory | 213 MB | 686 MB (a different page was open, so measure again with the same one) |
| Crashed page or engine | Shows a page with a reload button | Handled since, see below |
| Task manager of its own | Yes, with names, memory and "End task" | No |
| Spare page process, back/forward cache | Yes | Unknown |

- [x] Measure both browsers with the same pages. Private working set with YouTube, BBC, GitHub and Wikipedia open:
  Charlotte 474 MB in 14 processes, Edge 877 MB in 17. Empty: 98 MB in 7, and 200 MB in 15. Edge ran without a window and
  with its built-in extensions, which take about 90 MB. The open page takes about the same in both (210 and 204 MB). Edge
  spends more on its browser process, its extensions, and the ads and trackers that Charlotte blocks
- [x] Check the GPU process. The 686 MB above were reserved, not used: it really holds 27 MB with the Home Tab, 37 MB with
  Wikipedia and 80 MB with YouTube. Making the toolbar view only as high as the bar saved nothing there, and 20 to 55 MB of
  reserved memory, so it keeps covering the window, which is what makes menus fast
- [x] The toolbar and the Home Tab come back by themselves when their process ends. A page shows the engine's error page,
  and Refresh loads it again
- [x] A hung page gets a "Not responding" button that loads it again, about 15 seconds after it stops answering clicks. The
  engine notices this by itself, but not while its developer tools are connected
- [x] A crashed engine restarts Charlotte with the same tabs. In the first minute, a new tab opens in front, because the open
  page may be the reason. A second crash there ends Charlotte with a message, so it can't go on forever
- [x] "Browser task manager" in the "..." menu, with Shift+Esc like Edge. It's the engine's own window, which names the tab
  of each process and has "End task", so Charlotte doesn't need its own
- [x] Inspect, in the menu of a page, in the "..." menu, and on F12 and Ctrl+Shift+I. These are the engine's own developer
  tools, in a window of their own. They stay off for the browser's own pages
- [x] Default browser, from Settings. Windows only lets the user choose, so the button opens the right place in its settings.
  Links from other programs go to a window that's already open, but never to a private one
- [x] Everything hidden is in efficiency mode, including the Home Tab: all hidden page processes were idle and "eco"
- [x] The spare process is on, and holds 3 MB, so it stays
- [x] The back/forward cache is left as the engine has it. Turning it off changed neither the memory after six pages (247 and
  252 MB) nor the time to go back

Not possible or not wanted: the names in Windows' Task Manager ("WebView2: ...") come from Windows and the engine, so
Charlotte can't count on changing them. Edge's extension, wallet and search index processes belong to features that
Charlotte doesn't have. Site isolation stays on. Turning it off would save processes, but it keeps sites from reading each other.

**Done when** closing a page process by hand brings up the reload page and leaves the other tabs alone, and with the same
pages open Charlotte uses no more private memory than Edge without extensions.

### Find and cut what uses memory
- [x] Memory, CPU and network use per tab and per process, in the browser task manager above. A click on a column sorts it
- [x] "Unload now" and "Never unload this site" in the menu of a tab, because the engine's window can't have them
- [x] What background pages do is limited by the engine: a page that asked for something 10 times a second got to do it once
  a second when hidden, and later less. Charlotte freezes tabs that can't be unloaded
- [x] Service workers close by themselves 16 to 45 seconds after their last tab
- [x] Turning off more of the engine's built-in parts saved nothing (95 MB with and without), so they stay as they are
- [ ] Charlotte has no extensions. If they are ever added, each one shows its memory use and has its own switch
- [x] The memory saver, its limit, and "Never unload this site" can be changed. Nothing else gets in the way of sites

**Ground rules** for memory, kept to what applies to Windows and WebView2:
- Judge by the *private working set*. Adding up working sets, as in the tables above, counts the memory that processes share
  once for each process, so the real total is lower
- Unloading a tab gives its memory back. Freezing only stops it from growing, so it's for tabs that can't be unloaded
- Don't empty working sets (`EmptyWorkingSet`) to get nicer numbers. Pages then stall while Windows brings the memory back.
  If it's ever tried, only on hidden pages after a while, never on the active page, the GPU process or the browser process
- No hard memory limit (job objects), because that can kill pages with video or 3D
- Next to memory, write down the slowest 1% of clicks and key presses, and page faults per second

**How each change is tested:** the same 36 tabs before and after, and a long session with typical browsing. Memory, CPU, the
time to switch tabs and the time to bring back an unloaded tab are all written down. A change that saves memory but makes
those slower, or causes a crash, doesn't stay. All live tests must pass.

### Site suggestions from history
In the address bar and the Home Tab's search box.

- [x] Typing completes to the most used matching site, with the added part selected: `red` becomes `reddit.com`.
  Enter opens it, and typing on or Backspace drops the added part
- [x] Rank by how often and how recently a site was visited. Match the start of the site name, without `https://` and `www.`
- [x] Complete to the site, not to a full address, so one-time links such as `reddit.com/?js_challenge=...` never show up
- [x] The list shows matching sites from history above the DuckDuckGo suggestions, with their icons
- [x] Remove a suggestion with its X or Shift+Delete. The next most used site takes its place at once
- [x] Removed sites stay out of the suggestions but remain in History. Settings can bring them back
- [x] Matching happens on this PC. Visited sites are never sent to DuckDuckGo
- [x] Deleting history also deletes what the suggestions know

**Done when** tests cover ranking, removing down to the second and third site, Backspace, and a site that was never visited,
and a completion appears within one frame with 90 days of history.

### A more responsive interface
- [x] Measure first: clicking a tab, opening a tab, typing, resizing, and all of them again with 37 tabs
- [x] Every click shows a reaction within 50 ms, also when a tab has to be brought back. The tab bar shows the choice before
  the browser answers
- [x] Update only the tabs that changed, instead of building the whole tab bar again each time
- [x] Many tabs: a tab is never narrower than 100 px. Those that don't fit go on further pages, and a > button with the
  page number turns to the next one, and from the last back to the first. Choosing a tab turns to its page
- [x] The toolbar, Settings, History and Home Tab fit narrow windows and split view
- [x] Short animations for opening, closing and moving tabs. None when Windows has animations turned off
- [x] Tabs can be dragged, pinned, muted, duplicated and reopened (Ctrl+Shift+T), from the tab's menu
- [x] "Restart to update" asks first if a page holds typed text

Measured on 2026-12-23 with a local test page, worst case in milliseconds from the press to the frame that shows it:

| | 2 tabs before | 2 tabs now | 37 tabs before | 37 tabs now |
|---|---|---|---|---|
| Go to a loaded tab | 17 | 7 | 25 | 7 |
| Go to an unloaded tab | | | 35 | 6 |
| Open a tab | 30 | 26 | 14 | 18 |
| Close a tab | 14 | 12 | 31 | 34 |
| Type a letter | 1 | 3 | 5 | 4 |
| Longest pause while resizing | 131 | 8 | 157 | 7 |


**Done when** the measurements with 36 tabs are within 50 ms, and pictures at 500, 900 and 2000 px wide show nothing cut
off or overlapping.

## Phase 6: More features
Tick an item only when it's tested.

- [ ] Wiki Mode, Simple: keeps the rows and columns of the page, with its popups, nested parts and drop-downs working
- [~] Wiki Mode, Advanced: keeps the layout and hides clutter with built-in rules. To do: try it on more real sites
- [x] Download manager: asks where to save, shows progress, checks every file before it's finished. One connection for each
  file, because the engine ignored its switch for several. 500 MB from this PC take 5 seconds
- [x] No downloads from unsafe sites, unless the user clearly insists
- [x] History is kept by default. Choices: delete after 6 months, 3 months, 1 month, 1 week, 3 days, or on close
- [x] Suspicious sites and downloads are flagged
- [ ] Stronger ad blocking and tracking protection
- [ ] VPN: find out if one can work inside Charlotte
- [~] Engine updates install by themselves (tested with a pretended update, not a real one)
- [x] Private windows
- [x] An installer: `package.ps1` builds `dist\Charlotte-Setup.exe`. It isn't signed yet
- [ ] The popular features of other browsers, except extensions
- [ ] Every change is documented
