# How Yozora is put together

For anyone who wants to know what is under the browser, or to change it.
What Yozora is for someone using it is in the [README](../../README.md); why
it is the way it is, choice by choice, is in [DECISIONS.md](../DECISIONS.md);
building it is in [building.md](building.md).

This repository is a fork of
[ungoogled-chromium-macos](https://github.com/ungoogled-software/ungoogled-chromium-macos),
the macOS packaging of ungoogled-chromium. Everything upstream does is kept
as it is; what Yozora adds lives in [`yozora/`](..), so that taking a new
upstream release is a merge with little to resolve.

## What is in the repository

| | |
| --- | --- |
| `ungoogled-chromium/` | Upstream's core, as a submodule at the release this fork is on. Not changed. |
| `patches/`, `flags.macos.gn`, `build.sh`, … | Upstream's macOS packaging. Not changed, except that upstream's release workflow is left out. |
| `yozora/build.sh` | The build, one stage at a time, with a quicker configuration for development. |
| `yozora/patches/` | What Yozora changes, applied after upstream's patches. `series` gives the order. |
| `yozora/export-patches.sh` | Writes those patches from the source tree they were made in. |
| `yozora/patches/domains`, `yozora/restore-domains.py` | The few addresses Yozora needs as Chromium has them (the Chrome Web Store's), and what puts them back after ungoogled-chromium has rewritten every Google address in the source. |
| `yozora/rename-strings.py` | Has the browser's own texts say Yozora where they name the browser as Chromium, in every language. |
| `yozora/patches/yozora/` | The patches. |
| `yozora/ui/` | Yozora's interface: the pages the browser draws its window with, in TypeScript and React. |
| `yozora/icon/` | The app's icons: `draw.py`, which draws them, and `make.sh`, which makes the icon's files from the drawings. |
| `yozora/check.mjs` | A check of a finished build. |
| `yozora/package.sh` | Signs a build, has it notarized and makes a disk image of it. |
| `yozora/DECISIONS.md` | The choices that shape Yozora, and why they were made. |
| `yozora/docs/` | This page, and [building.md](building.md): building Yozora and changing it. |
| `yozora/LICENSE` | The licence of Yozora's own code: GPL 3.0. |

## What the browser does, and how

Based on ungoogled-chromium 156.0.8078.79-1.

- Builds and runs on Apple silicon, in the development configuration and in
  the release one (`yozora/build.sh -m release`).
- uBlock Origin comes with the browser. It is the extension as
  [its author publishes it](https://github.com/gorhill/uBlock), unchanged,
  and the browser loads it as one of its own: there from the first start,
  not installed by the user and not theirs to remove. Its files are a folder
  in the app (`ublock_origin`, in the framework's resources), and the browser
  reads the extension from there. It keeps its lists up to date by itself,
  as it does in any browser.
- The window is drawn by Yozora. A page of the browser's own,
  `chrome://yozora-shell`, lies under everything else in the window and draws
  all of it that is not a web page: the window's colour, the sidebar, the card
  the page sits on. The browser lays the web page into it where the shell
  says, with round corners, and shows none of its own toolbar or tab strip.
- The window's ground is the system's own material for what lies under a
  window's content: what is behind the window, blurred, as in a sidebar of
  the system's. The shell is see-through where it draws nothing and tints
  the ground with the space's colour; the browser's own frame is not
  painted. The window's own buttons sit 15 points in from its corner. The shell is told the colour the user has
  chosen in the system's settings for what is picked out, and uses it for
  the same.
- A second page, the overlay, lies over the web page, for what Yozora shows
  on top of it. It is only ever as large as what it is showing, so the web
  page beneath takes its own clicks everywhere else.
- In the sidebar the window's tabs are listed and followed, switched, closed
  and opened, with back, forward and reload. It can be resized and hidden.
  Hidden, it floats in over the page when the pointer comes to the window's
  leading edge, and leaves again with the pointer. The window's own buttons
  (close, minimise, zoom) go with it: hidden when it is, and set in with it
  when it floats.
- Addresses are typed into Yozora's command bar, which opens over the page:
  for a new tab, or to change the address of the tab in front. The browser's
  commands for those (the keys and the menu items for a new tab and for the
  address) open it, since the browser's own address bar is not shown. It
  offers what was typed, the open tabs that match, the browser's own
  commands by name, and the pages from the user's history and bookmarks that
  go with the text, each with the icon the browser has kept for it; before
  anything is typed, in a new tab, the sites gone to most. Those come from
  the browser's own address bar machinery (its bookmark and history
  providers, and its list of most visited sites), asked only for what it
  has in memory on this machine: nothing typed is sent anywhere for them.
  A search goes to the browser's default search engine, the one chosen in
  its settings, and the bar follows when another is chosen. That engine's
  suggestions are offered under the rest, with the user's earlier searches
  that go with the text; the browser asks the engine for them (which sends
  it what is typed) only where its own address bar would: when suggestions
  are switched on in the settings, which as in ungoogled-chromium they are
  not at first, never from a private window, and not for an address.
- What the browser itself shows over a page is placed for this window. A
  site's request for a permission hangs into the upper leading corner of the
  page; the list of downloads, the offer to save a password and whatever else
  the browser hangs from a toolbar button hang into its upper trailing
  corner. (The toolbar is still there for them to hang from: it lies unseen
  over the page's upper edge.)
- Yozora's keys where they differ from the browser's: Command-S hides and
  shows the sidebar (saving a page is Command-Option-Shift-S), Command-Option-S
  floats the hidden sidebar in, Command-Shift-C copies the address of the page
  in front, Command-D pins a tab (bookmarking the page is Command-Shift-D),
  Command-Shift-K clears a space of its unpinned tabs, Command-Option-Right and
  -Left go to the next and the previous space, Control-1 to 9 to a space by its
  place, Control-Shift-= opens the bar for a page to go beside the one in
  front, Control-Shift-- makes two pages side by side separate tabs
  again, Command-Option-R shows the article of the page in front by itself
  and Command-Option-P floats its video over everything (printing with the
  system's own dialog is Command-Option-Shift-P). Each is an item in the
  menu bar, which has a Spaces menu, a Tab menu
  of what a Yozora window does with tabs, and a View menu without what
  belongs to the toolbar and tab strip that are not shown.
- The next tab, the previous one and a tab by its number are the sidebar's:
  the browser's commands for those are handed to the shell, since its own
  row of tabs is in no order the user sees.
- The shell can run the browser's commands that Yozora has an action for:
  printing, saving, zooming, the developer tools, the
  page's source, closing, reopening and duplicating a tab, bookmarking the
  page, and so on. Each uses the browser's own interface where it has one;
  docked developer tools come up within the page card.
- What is Yozora's alone to remember (so far: a space's name, icon and
  colours, set in Yozora's theme editor) is kept by the browser, as a setting
  the shell writes and reads back (`yozora.shell_state`). A window starts out
  dark or light as the system is; colour is the user's to add.
- Spaces: the shell keeps several sets of tabs in the one row of tabs the
  browser has, and shows one set at a time. For that the browser lets the
  page area be left empty (a space with no tab in front shows none, though
  the browser always has one), shows a menu of the system's own for the
  shell where the pointer is, and asks a yes-or-no question for it before
  something that cannot be undone.
- What the shell knows about a tab and the browser does not (the space it
  is in, where it is among that space's tabs, whether it was the one in front
  there) is kept by the browser with the tab, in the session: it is there
  after a restart, and for a closed tab that is opened again. The browser
  starts with what was open when it was last quit.
- Profiles: a space can belong to one of the browser's profiles, each with
  logins, history, saved passwords and extensions of its own. A window of
  the browser belongs to one profile, so there is a window for each, all
  showing the same spaces. Going to a space of another profile brings that
  profile's window to where this one is, opening it if need be with what it
  had open; a space is given to a profile, or to a new one, in its menu. For
  this the shell is told its window's profile, can list the profiles and
  have one made, and can ask for a window of another to come forward on a
  space. What the sidebar is made of is kept with the browser's own
  settings, not in a profile; and the browser does not begin by asking
  which profile to use.
- Little windows: a window for one page, without a sidebar, with a thin bar
  that says what the page is and keeps it as a tab of the space the window
  was opened from. It is an ordinary window of the browser's underneath,
  which the browser marks as little, tells the shell so, and does not bring
  back with the next start. Keeping the page moves its tab into an ordinary
  window, with where it is to go kept with the tab.
- Links from other apps: the system hands a link to the browser, and the
  browser hands it to the shell of the window last in use, which opens it
  where it belongs: in the space its site was given in the settings, else
  in a little window if that is switched on, else as a tab where the window
  is. With no window open, the browser opens it as ever.
- A first start opens a welcome page of Yozora's own, in a tab: what the
  browser is, what it fetches by itself (with a switch for the block lists
  and for search suggestions, and a plain word on the rest), and bringing
  things over from another browser. Bookmarks come over by the browser's
  own import; what was on the bookmarks bar can then be pinned to the
  sidebar, a folder of the bar as a folder. For this the shell can ask what
  is on the bookmarks bar, and can read and switch the content blocker's
  own setting for fetching newer lists. The page is shown once, in a window
  that begins with nothing else to show, and can be opened again from the
  settings and the command bar.
- Whiteboards: boards to draw and think on, each on a tab of its own on
  one page of Yozora's (Show Whiteboards). A board holds rectangles,
  ellipses, diamonds, arrows and lines, lines drawn by hand, text, sticky
  notes, pages kept as cards (Add Page to Whiteboard) and pictures of parts
  of pages (Capture Part of Page). Things are picked out, moved, resized,
  recoloured, copied and put in front of or behind each other; every step
  can be undone; the board is zoomed and moved about; a board or a part of
  it is exported as a PNG or an SVG, or copied as an image. The browser
  keeps each board as a file in the profile's folder, with a folder of its
  pictures, takes the picture of a part of a page, and serves the pictures
  to the board's page; what is on a board is the shell's to say. A private
  window has no whiteboards.
- Every window shows the same sidebar: the spaces, the folders, what is
  pinned and the favorites. What one window changes, it writes to the
  profile, and the browser tells the others, which take it as it is written.
  The ordinary tabs are each window's own, as in any browser, and so is the
  page of a pinned tab: a window gets one when the tab is gone to there.
- Closing a tab is the shell's to do, the key for it included, so that a
  window which has lost its last tab stays open and empty. (The browser itself closes a window with its last tab; the
  shell keeps a blank tab out of sight for as long as there is no other.)
- Pinned tabs and favorites, which stay in the sidebar when they are closed.
  They are the shell's to keep; from the browser they need a given tab taken
  to an address, unloaded (its page let go, the tab staying), and muted, and
  what the shell keeps about a tab kept through the browser's own unloading
  of it.
- Split view: two pages side by side. It is the browser's own split of two
  tabs, which it shows, keeps with the session and ends when one of the two
  is closed; the shell asks for it (from a tab's menu, or with a page chosen
  in the command bar to go beside the one in front) and reads from the
  browser which tabs are beside each other and how the width is shared. The
  two pages are drawn as Yozora draws them: each a card of its own in the
  frame the shell draws for it, a gap between them, a ring around the one in
  use, and none of the browser's own outline, padding or small toolbar. The
  gap is the browser's divider and is dragged to share the width anew. Two
  pages: that is what the browser's split holds.
- Fullscreen is the same window, larger. The browser's own fullscreen on a
  Mac puts the toolbar and the row of tabs into a window of their own that
  slides in from the top; a Yozora window has neither, and does without
  that mode. The shell is told when the window fills the screen (it moves
  its buttons to where the window's own were) and when a page fills it by
  itself, a video say (it gives the page the whole window and draws
  nothing else).
- A private window is the browser's own, and the shell is told that it is
  in one. It then shows the one space of a private window, dark and not to
  be renamed or left, and neither shows nor writes what Yozora keeps
  between runs.
- A window that opens without anywhere to go (a new window, a first start)
  opens empty. The tab the browser opens on its own new tab page is kept out
  of sight, as the tab that keeps a window open is; a new tab in Yozora
  begins in the command bar. ungoogled-chromium opens a page about itself
  on a first start; here that page is not opened, and is still at
  `chrome://ungoogled-first-run`. Nor is the bar shown that Chromium puts
  over the page to say that it starts with what was open: in Yozora that is
  not news.
- What the browser has to say about a page is said by the shell. Chromium
  tells the user some things in a bar across the top of the page (an
  "infobar"): that a changed setting takes effect after a reload, that a
  flag in use is unsafe, that an extension is debugging the tab. In a
  Yozora window the shell is told what such a bar says and which answers it
  offers, shows it as a card at the top of the page, and passes back which
  button was pressed; the bar itself is not shown. A bar that is more than
  a message with buttons (the one with its own controls while a tab is
  being shared) is still the browser's to show, inside the page's card.
  The browser does not ask by a bar to be the default browser: that is the
  action Set as Default Browser, which asks the system.
- Extensions have their buttons in the sidebar, in a row under the address
  field: what a toolbar has beside its address bar. The browser's toolbar is
  not shown, but it is there, and the shell is given what it would show for
  the tab in front: each button's picture with whatever the extension writes
  over it, and its name. Pressing one is the browser's doing: the
  extension's own panel hangs from the button that was pressed (from the
  upper corner of the page when the extension opens it by itself), a second
  press puts it away,
  and a right-click shows the browser's own menu for the extension (its
  options, what it may read, removing it). uBlock Origin's button is there
  from the first start.
- Extensions are installed from the Chrome Web Store, and kept up to date.
  ungoogled-chromium takes that out; Yozora puts it back (`store.patch`, and
  the store's addresses in `yozora/patches/domains`). The store's page asks
  the browser to install an extension, the browser asks the user in its own
  prompt, which lists what the extension will be able to do, and only then
  fetches and installs it. Every few hours the browser asks the store's
  update address whether the installed extensions that name it have a newer
  version. What that tells Google is in
  [yozora/DECISIONS.md](../DECISIONS.md). `chrome://extensions` lists
  what is installed, and still installs from a file or a folder.
- Yozora's settings are a page of its own, shown in a tab
  (`chrome://yozora-shell/tab.html?page=settings`; Command-comma opens it).
  It has what a Yozora window asks about, in its own words: whether searches
  are suggested while typing, which is off until switched on; being the
  default browser; extensions. Each switch there is the browser's own
  setting, read from it and written to it, so the browser's own settings
  pages agree with it. Those pages are one press on from there, and have
  every setting there is.
- What was downloaded can be found again from the sidebar. The browser shows
  a download in a bubble over the upper corner of the page while it arrives,
  and the bubble goes away. A button at the sidebar's foot, there once
  something has been downloaded, lists the latest downloads by name: one
  that is all there opens when chosen, and the list leads on to the
  browser's page of all of them. The shell is told of the downloads the
  user is shown, not of files the browser fetches for itself.
- Where the link under the pointer leads is shown at the foot of the
  sidebar, by the shell, which is told of it. The browser's own bubble for
  that, over the lower corner of the page, is not shown in a Yozora window,
  nor is what else it says there (that a page is waiting or loading, which
  the page's tab shows).
- A tab that plays out of sight has a small player in the sidebar: what
  it is, pause or play on, mute, and a way back to it. Which tabs are
  sounding the shell knows from the tab strip's interface; pausing and
  playing on is asked of the browser, which does what the system's media
  keys would do for that tab.
- Finding in a page is done with Yozora's own bar, over the page, and the
  browser's finder under it: the shell asks for a text to be looked for in a
  tab's page, and is told how many places there are and which is shown. The
  marks in the page and on the scroll bar are the browser's. The browser's
  commands for finding (the keys and the menu items) open and drive that
  bar; the browser's own find bar is not shown. On a Mac the text being
  looked for is shared by every program: the bar starts with it, so text
  picked out with Use Selection for Find (Command-E) is what it looks for,
  and what the bar looks for is what the next program finds again. A
  private window reads that text and does not change it.
- What an address bar shows beside the address is in Yozora's address field,
  when it is out of the ordinary: that the page is shown at another size
  than your usual one (the percentage, which puts it back when pressed),
  that it is using the camera or the microphone, that it was kept from
  opening windows nobody asked for. The camera and the microphone lead to
  the browser's bubble about the site, where each is allowed or refused;
  the windows lead to the browser's bubble for those, where one can be
  opened after all, or the site allowed to open them.
- The two buttons in Yozora's address field are the browser's own doing.
  The shield shows whether the content blocker is at work on the page and
  how many requests it has stopped there, both of which the browser passes
  on from what uBlock Origin shows on its own button. It opens a menu that
  switches blocking off for the page's site, or on again, and reloads the
  page: that is uBlock Origin's own list of sites it leaves alone, changed
  the way its own switch changes it, by a script the browser runs in the
  extension's background page. The site is the name the page's address is
  registered under, so `example.com` is switched with its `www` and all its
  other parts, and the menu says which site it will switch. It is not
  switched from a private window, since uBlock Origin keeps that list on
  disk. The same menu opens the browser's bubble
  about the site (how it is connected to, its cookies, what it has been
  allowed), which hangs into the upper leading corner of the page. The star bookmarks
  the page with the
  browser's own bubble for that, and is filled for a page that is a
  bookmark: the shell asks which of its tabs' pages are, and is told when
  the bookmarks change.
- Peek: a link pressed with Option held is looked at without leaving the
  page. Its page opens over the one it was pressed in, in a card with the
  page beneath dimmed around it, and from there is put away (Escape, or a
  press beside it), made a tab, or put beside the page it came from. The
  peeked page is a tab of the window like any other, only never the one in
  front, so it has everything a tab has; the browser shows its page in a
  view of its own over the page of the tab in front, where the shell says.
  Between the two lies a third page of the shell's, the scrim, which dims
  and carries the buttons. In the browser itself a link pressed with Option
  is saved to disk; that is still in a link's menu, which also has Open
  Link in Peek.
- Reader view and picture in picture. Both are done inside the page, by
  scripts that come with Yozora's interface (the reader is Mozilla's
  Readability, the code behind Firefox's reader view) and are built into the
  browser beside the shell's pages. The shell asks for one of them, by name,
  to be run in a tab's page; it cannot have anything else run there. They run
  apart from the page's own scripts, in a world of their own, and only in
  pages of the web. The browser's own reading mode is not used: in this base
  its page does not start.
- Passwords, addresses and payment cards are the browser's own to keep, and
  it offers to save them from the first start.
  ungoogled-chromium has those offers switched off until the user switches
  them on; this is the one place where Yozora's defaults are less reserved
  than its base's. What is saved stays on the device: there is no sync in
  this browser to send it anywhere. Each can be switched off in the settings.
- Tabs that have long been out of sight are put to sleep, by the browser's
  own memory saver, which is switched on at first; the sidebar shows which
  tabs are asleep. The browser has it off until the
  user switches it on. It is in the settings, under Performance.
- A tab that has not been looked at for a day is closed, and kept in the
  archive to be opened again from. Only an ordinary tab: never a pinned tab
  or a favorite, never the one on screen or one that is playing. The archive
  is a page of Yozora's own (Show Archived Tabs in the command bar, and from
  the settings), newest first; an entry opens its page again in the space it
  was in. How long a tab may be left alone is in Yozora's settings: twelve
  hours, a day, a week, a month, or never. When a tab was last looked at is
  kept by the browser with the tab, so that the time does not begin again
  with every start; the archive and the setting are kept with the sidebar.
  What is kept of a closed tab is its address, its title and its space, not
  its page.
- The search engine is DuckDuckGo until the user chooses another in the
  settings. ungoogled-chromium starts with none ("No
  Search"), which is still there to be chosen.
- Yozora does not update itself, and looks nowhere for a newer build. A
  release build knows the date of the Chromium it was built from, and says
  so itself: from four weeks on, a line in the sidebar and the settings say
  that a newer build is likely out; from eight weeks on, that this one
  should no longer be used on the open web. See
  [How old a build may get](building.md#how-old-a-build-may-get).
- An Intel build has not been tried. Signing, notarizing and the disk image
  are in `yozora/package.sh`, which follows upstream's packaging script and
  has not been run on a finished build yet.

## Licences

- Yozora's own code is everything in [`yozora/`](..): the interface, the
  patches and the scripts. Copyright 2026 The Yozora Authors. It is free
  software under the GNU General Public License, version 3: see
  [yozora/LICENSE](../LICENSE). The files a patch adds to Chromium's
  source say so at their top. A browser built from Yozora and passed on has
  to come with its source, under the same licence.
- Upstream's packaging and ungoogled-chromium are under the BSD 3-Clause
  licence: see [LICENSE](../../LICENSE). Chromium's own licences are in its
  source.
- uBlock Origin is under GPL-3.0. It is not in this repository: the build
  downloads the release its author publishes and puts it into the app
  unchanged, as a set of files beside the browser's own. A build that is
  passed on has to say so and offer uBlock Origin's source, as GPL-3.0 asks.

Why these, and the other choices that are not obvious from the code, is in
[yozora/DECISIONS.md](../DECISIONS.md).
