# Changelog

## 0.1.1
- Inspect: right-click something on a page, or press F12 or Ctrl+Shift+I, for the engine's developer tools
- Charlotte can be the default browser, from Settings under System and performance. Links from other programs open as tabs
  in the window you used last
- A small spider comes down from the star when you bookmark a page

## 0.1.0

### Phase 5: Speed, memory and site suggestions (in progress)
- An installer for one Windows account, with an entry in Windows' list of apps to remove it
- Private windows, in the menu and with their own color
- Charlotte restarts for an engine update by itself when nobody is using it, and brings the same tabs back
- Downloads: asks where to save, shows progress, and checks each file before it's put in its place. Pause, resume, and a lost
  connection is picked up where it stopped. Closing a tab doesn't stop its download, and closing Charlotte asks first
- Dangerous sites don't open, and downloads from unsafe places are stopped, unless you insist
- Tracking codes are cut from addresses
- Wiki Mode, Advanced: keeps the layout and leaves out the clutter
- History can delete itself after 6 months, 3 months, 1 month, 1 week, 3 days, or when Charlotte closes
- The memory saver keeps the tabs you keep coming back to, and unloads the ones you use least
- Tabs with a half-filled or sent form, or unsaved work, aren't unloaded
- Reloading a page that came from a form asks first, with "Resubmit form data"
- Tabs that don't fit go on further pages, with a > button to turn them
- Links opened with Ctrl+click or the middle button open behind the page, and load when you go to them
- Moving quickly through tabs loads only the one you stop at
- When the computer runs short of memory, only one background tab stays loaded
- Typing completes to the visited site you use most. Visited sites are listed first and can be removed with X or Shift+Delete
- "Browser task manager" in the menu and on Shift+Esc
- The toolbar and the Home Tab come back when their process ends
- The tab bar only updates tabs that changed, and shows your choice at once. Opening, closing and moving tabs is animated
- Drag tabs to reorder them. The tab menu can pin, mute, duplicate and reopen tabs, close the others, unload a tab now, or
  never unload its site
- The toolbar, Settings, History and the Home Tab fit narrow windows
- A page that hangs gets a button to load it again, and a crash of the engine brings the same tabs back
- "Restart to update" asks first if a page holds typed text
- Right-click works in Charlotte's own text boxes, for cut, copy and paste

### Passwords, autofill, History and Settings
- Saved passwords and personal info, encrypted with a master password
- Import of password files from Edge, Chrome and Firefox
- Sign-in and address forms are filled in when you pick an account, and new passwords are offered for saving
- History (Ctrl+H) with search, and "Delete browsing data"
- Settings is a full screen with sections and a search box
- Memory saver, on by default: at most three background tabs stay loaded, except those with sound, a download or typed text
- Removed "Close Charlotte" from the menu

### Phase 4: Wiki Mode
- Interactive, Strict (no scripts) and Rebuilt (for web apps) modes, per tab
- Contents box, picture descriptions, three looks, hidden images, and "Never on this site"
- Leaving restores the page without reloading it, except in Strict
- New app icon

### Phase 3: Privacy and automated maintenance (in progress)
- Ad and tracker blocking with six filter lists that update daily
- Leftover ad boxes are hidden, and list scripts run before the page's own
- Shield with the blocked count, a switch per site, and "Update filter lists"
- One click restarts Charlotte for an engine update and reopens the tabs

### Phase 2: Windowing and focus control
- Split view: two panes with a draggable divider, a button in the tab bar, and entries in the tab, tile and bookmark menus
- Always in Focus, per site
- Menus inside the window with icons, shortcuts, zoom and submenus, replacing the Windows popup menus
- New window, full screen, find, print and downloads shortcuts
- One vector icon set at matching sizes, and logos on the starter tiles and search box
- Home Tab: removed the sidebar, categories and profile name. Settings is a gear at the bottom right

### Phase 1: Core data, search and Home Tab
- DuckDuckGo suggestions in the address bar and Home Tab
- `? text` always searches, and numbers such as `3.14` are no longer opened as addresses
- Bookmarks with folders, a bar, a manager, and HTML import and export
- Home Tab with categories, tiles, drag and drop, and wallpaper settings
- Versioned data files that survive crashes and damage

### Fixed
- Menus could show up late or half-drawn
- Text that was typed in the address bar and abandoned could come back
- Clicking away from the address bar left its text selected and drawn twice
- Windows open where the last one was closed, at the same size, instead of in a random place
- Text in the address bar sat too close to its round end
- Fullscreen left a thin border on three sides
- The address bar kept showing abandoned text after the page changed

### Prototype
- Window, tabs, sleeping tabs, navigation, SmartScreen, strict tracker blocking, popup blocking, fullscreen video
- Top bar modeled on Microsoft Edge
