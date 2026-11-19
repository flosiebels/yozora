# Yozora's interface

Everything in a Yozora window that is not a web page: the space's colour
across the window, the sidebar, the card the page sits on, the command bar.
It is written in TypeScript and React, and the browser serves what is built
from it at `chrome://yozora-shell`.

```sh
npm ci
npm run build    # dist/: the pages and scripts the browser's build takes
npm run check    # types, lint, unit tests
```

`yozora/build.sh ui` in the repository's root does the first two and puts
the result into the browser's source. None of this needs that source: the
modules Chromium generates for talking to it are described in
`src/chromium.d.ts` and loaded when a page runs.

## What is built

Four pages, each one `.html`, one `.js` and one `.css`:

- **shell** lies under the web page and draws the window.
- **overlay** lies over the web page, for the command bar and whatever else
  is shown on top of a page. It is only ever as large as what it shows.
- **scrim** lies between a page and a peek over it.
- **tab** is shown in a tab, for what is Yozora's own to show there: its
  settings. Which of Yozora's pages it is, its address says (`?page=`).

And three scripts the browser runs in a web page (`page-readable.js`,
`page-reader.js`, `page-pip.js`), for reader view and picture in picture.
The browser builds them in, and the shell asks for one of them by name to be
run in a tab's page: it cannot have anything else run there.

A page of the browser's own lives under a strict content security policy, so
each page is a single script with nothing inline and nothing loaded later.

## Where things are

|                     |                                                                                                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/ui/`           | The React components: `shell/`, `sidebar/`, `overlay/`, and what they share in `common/`.                                                                                                                             |
| `src/model/`        | Types and plain logic, with no browser in them: the model of spaces and tabs (`types.ts`), the store the state is kept in (`state/`), the tree of tabs (`tabs/`), actions, themes, addresses, the command bar's rows. |
| `src/host/`         | What stands between the components and Chromium.                                                                                                                                                                      |
| `src/pages/`        | Where each of the three pages starts: `shell/`, `overlay/`, `scrim/`.                                                                                                                                                 |
| `src/chromium.d.ts` | The types of the scripts Chromium generates for talking to it, written by hand.                                                                                                                                       |

The components ask for everything through one object, `window.yozora`, whose
shape is in `src/model/bridge.ts`. `src/host` answers it. It keeps the state
in the shell page, fills it from Chromium's tabs and window, carries out each
command, and tells Chromium where the layout puts the web page and the
overlay. The overlay, the scrim and a page in a tab have the same object,
answered by the shell across the window (`host/channel.ts`). The pages the
browser makes for a window are told which window in their address; a page in
a tab asks the browser.

`src/chromium.d.ts` is not made from Chromium's interface definitions and
nothing checks it against them. When `yozora_shell.mojom` changes, or
Chromium changes its tab strip interface, bring it into line by reading the
definitions: a mismatch does not fail the build, it fails when the page runs.

## How it sits on Chromium

**Tabs.** Chromium has one row of tabs to a window, always one in front, and
ids for them that last until it quits. So a tab has an id of Yozora's own,
which the browser is asked to keep with its tab. Where a tab is in the
sidebar is the shell's to say, and Chromium is not asked. The window's tab
in front is Chromium's only while that tab belongs where the window is. A
window that has lost its last tab stays open, the shell keeping a blank tab
out of sight for as long as there is no other; a window that opens with
nowhere to go opens empty in the same way (`host/tabs.ts`).

**Spaces, pinned tabs, favorites, folders** are the shell's own, edited by
`src/model/tabs/tree.ts` under the rules in `src/model/space-edits.ts`. A
pinned tab or favorite stays when it is closed: it goes back to its page and
is unloaded. The menus of a tab and of a space are native ones that Chromium
shows for the shell.

**What is kept.** The spaces with their names, icons and themes, the
folders, and what is pinned and a favorite, are kept by the browser, with its own settings,
as one text (`host/kept.ts`). Where an ordinary tab is (its space, and a
number that says where among that space's tabs, `src/model/tabs/order.ts`)
is kept by the browser with the tab itself. After a restart the tabs
Chromium brings back are put where they say they were; a pinned tab or
favorite that did not come back is still there, and gets a tab when it is
next wanted.

**Profiles.** A space belongs to one of the browser's profiles
(`src/model/profiles.ts`), and so does a window, with every page in it. A
window shows the pages of its own profile's spaces and lists all the spaces;
going to a space of another profile asks the browser for a window of that
profile, which comes forward where this one is (`host/profiles.ts`). A
space's profile is in what is kept, as are each profile's favorites. The
rules for giving a space to another profile and for a window left without a
space are in `host/spaces.ts`.

**Little windows and links from other apps** are in `host/little.ts`: what
makes a window a little one (a space of its own that is not kept, no
sidebar, `ui/shell/LittleBar.tsx` across the top), keeping its page, and
where a link from another program opens. Which sites have a space of their
own (`src/model/routes.ts`) and whether such links open in little windows
are settings of Yozora's own, kept with the sidebar and set on the settings
page.

**The welcome page** (`ui/tab/Welcome.tsx`, `host/welcome.ts`) is one of the
pages shown in a tab. Whether it has been shown is kept with the sidebar.
What it says the browser fetches by itself is meant to be all of it: when
something is added that fetches, a line is added there.

**Whiteboards.** What a board holds, and all the reckoning about it (what
an item may be, where it is, moving and resizing, the board as an SVG
picture), is in `src/model/whiteboard.ts` and `src/model/whiteboard-svg.ts`,
with no page and no browser in it. `host/whiteboards.ts` has the browser
keep the boards and adds what comes from a page. The page is in
`ui/tab/whiteboard/`: `Whiteboards.tsx` (the boards as tabs, reading and
keeping), `Board.tsx` (the board and everything the pointer and the keys
do), `Item.tsx` (how each thing is drawn), `Tools.tsx` (the bars) and
`export.ts`. Everything the pointer does is a gesture that changes the board
once, when it is let go, so that each is one step to undo.

**Several windows.** Each window has a shell page with a state of its own,
and they are kept the same through that one text: the browser tells every
shell when it is written, and a shell that did not write it takes all of it
as it is (`adoptKept` in `host/kept.ts`). A change is written at once, so
that what another window writes next has it already; only a space's colours,
which are dragged through, wait until they have been still for a moment.
Ordinary tabs are not in the text, so every window keeps its own. A tab pinned in another window appears here
without a page and gets one when it is gone to; a tab unpinned elsewhere
becomes an ordinary tab here if it has a page here, and goes if it has not;
the tabs of a space deleted elsewhere are closed. A private window is Chromium's own: the
shell is told it is in one and shows a private window's one space, reading
and writing nothing that is kept (`host/private.ts`). It has no sidebar: it
looks like a little window, with the same bar across the top, and above
that bar a row for its tabs (`ui/shell/PrivateBar.tsx`,
`ui/shell/TabStrip.tsx`), where a new tab goes to the end.

**The command bar** offers what was typed, the open tabs that match and the
browser's commands by name (`src/model/omnibox-rows.ts`), then bookmarks
and visited pages (`src/model/omnibox/arrange.ts`), and the sites gone to
most before anything is typed. Which pages those are is Chromium's to say:
it is asked with every key and answers from its own bookmark and history
lookups, on this machine only. A search goes to the search engine chosen in
Chromium's settings, and that engine's suggestions come through Chromium
too, which asks for them only when they are switched on in its settings
(they are not at first) and never from a private window.

**Actions** that are something the browser does itself (print, zoom, the
developer tools, closing and reopening tabs, bookmarking) run the browser's
own command, with its own bubbles on the page. Every action that has a
name is answered, and so is every command of the bridge: one that is
declared and has no handler does not compile.

**Finding in a page** is done with Yozora's find bar over the page; under it
is Chromium's finder, which marks the page and counts what it finds
(`host/find.ts`).

**Reader view and picture in picture** are the scripts in
`src/model/reader.ts` and `src/model/picture-in-picture.ts`. A page that
has loaded is asked whether it is an article, and the book appears in the
address field if it is. Chromium's own reading mode is not used: in
ungoogled-chromium its page does not start.

**Sleeping tabs.** Tabs long out of sight are put to sleep by Chromium's own
memory saver, on by default. Chromium does not say when it lets go of a
tab's page, so the shell asks which tabs have none, every half minute and
when the window is come back to, and shows those as asleep.

**The archive.** An ordinary tab that has not been looked at for the time
set in the settings is closed and put on a list to reopen from
(`host/archive.ts`, `src/model/archive.ts`). The tabs are looked over every
few minutes. When a tab was last looked at is written into what Chromium
keeps with the tab, when it comes to the front and when it leaves.

**Sound.** Chromium says which tabs are sounding, not whether anything is
playing, so a tab is a media tab once it sounds and paused when it stops.
The player's button pauses and plays through Chromium's media session for
the tab (`host/media.ts`).

**Extensions' buttons** are a row under the address field
(`host/extension-buttons.ts`). Chromium draws each button as its toolbar
would, badge and all, for the tab in front, and hands the picture over; it
says when to ask again. Pressing one and its menu are Chromium's.

**The address field's buttons.** The shield shows Chromium's own bubble
about the site (its connection, its cookies, what it has been allowed). The
star bookmarks the page with Chromium's bubble and is filled when the page
is one of Chromium's bookmarks (`host/bookmarked.ts`). Where the link under
the pointer leads is shown at the foot of the sidebar; Chromium's own bubble
for it is not shown.

**A peek** is opened by pressing a link with Option held: the peeked page in
a card over the dimmed page. It is a tab of Chromium's that is never brought
forward, which Chromium shows over the page of the tab in front where the
layout puts it. Its record, of placement `peek`, is made before the tab is
asked for, so that the tab is known for it when it turns up
(`host/peek.ts`). Putting the peek away closes that tab; making a tab of it
changes the placement and brings it forward.

**Split view** is Chromium's own split of two tabs. The shell draws a card
for each page, the gap and the ring around the page in use, and Chromium
puts its two pages exactly into the cards. Which tabs are side by side and
how the width is shared is read back from Chromium, which keeps a split with
the session and ends it when one of the two is closed (`host/splits.ts`).
Only when the sidebar takes two apart itself (one is pinned, dragged out of
the row, sent to another space) is Chromium told.

## Licence

The interface is free software under the GNU General Public License,
version 3, like the rest of Yozora's own code: see [LICENSE](../LICENSE).
