# Decisions

Choices that shape Yozora and cannot be read off the code: what was chosen,
what the other way would have been, and why. Each is settled. Changing one is
a decision of its own, to be made on purpose and written down here, not a
detail of some other change.

## The interface

### Search suggestions are off until switched on

The command bar can ask the search engine what to suggest while something is
typed. That sends every letter typed into the bar to the search engine, as it
is typed. It is off at first, as in ungoogled-chromium: nothing typed leaves
the machine before Return is pressed. A user who wants suggestions switches
them on.

The other way: on from the first start, as most browsers have it.

### A private window's command bar suggests from history and bookmarks

In a private window the command bar offers pages from the history and the
bookmarks of the profile the window was opened from, as Chromium's own
address bar does. Nothing typed or visited in the private window is kept, and
no search suggestions are fetched from one.

The other way: a private window that shows nothing of what was done outside
it, and suggests only its own open tabs.

### Split view holds two pages

Two pages side by side is what Chromium's own split of tabs holds, and
Yozora's split view is that split, drawn Yozora's way. More than two would
mean laying pages out without it, and keeping that working across Chromium
releases.

### Windows share the sidebar, not the pages

Every window shows the same spaces, folders, pinned tabs and favorites, and
a change in one is in the others at once. The ordinary tabs of a space are
each window's own: a second window starts with none, and what is opened in
it stays in it. A pinned tab or favorite is one entry in every window, with
a page in each window that has gone to it, so the same pinned tab can be
open in two windows at once, each where it was left. When a space is deleted
in one window, its tabs are closed in the others too.

The other ways: one page for a pinned tab, moved to whichever window asks
for it, which takes it away from where it was being looked at; or all tabs
shown in all windows, where a tab pressed in one window would have to be
pulled out of another.

### A little window is for one page

A little window shows one page and nothing else of the browser: no sidebar,
no tabs. It is for a link to look at and then keep or close.

- Keeping the page makes it a tab of the space the window was opened from,
  at the top, and brings that window forward. The little window closes.
- A new address typed in a little window replaces its page. A link its page
  opens in a new tab is kept at once, as a tab of the same space: a little
  window has nowhere to show a second page.
- Closing the page closes the window.
- A little window is not brought back when the browser starts again. What
  is worth keeping is kept; the rest was only looked at.

### Where a link from another app opens

In this order: in the space its site was given in the settings, whichever
space the window is on, and in that space's profile; else in a little
window, if that is switched on in the settings; else as a tab in the space
the window last in use is on. Both settings start off, so that out of the
box a link opens as a tab where you are.

A site is given a space by its name (`github.com`, which covers
`gist.github.com` too) or with the beginning of a path
(`github.com/yozora`); where two cover a link, the longer one decides.

This is for links the system hands to the browser, which is how a link
pressed in another app arrives. An address given on the command line to a
browser that is already running is opened by Chromium's own rule, as a tab
in the window last in use.

### A profile is a window

A space can belong to a profile: a separate set of logins, history, saved
passwords and extensions. A Chromium window belongs to exactly one profile,
and so do its tabs, so Yozora has one window per profile and shows the same
sidebar in each. Going to a space of another profile brings that profile's
window forward in the same place.

What follows from that:

- A space is given to a profile in the space's menu: one there is, or a new
  one, which is named for the space. The profiles themselves are the
  browser's. Renaming one, and removing one for good, is done in the
  browser's own chooser of profiles (the Profiles menu in the menu bar).
- A page cannot change profiles: it has the logins of the profile it was
  opened in. When a space is given to another profile, the pages open in it
  are closed, after a question. What is pinned in the space stays, and gets
  pages in the new profile when it is gone to.
- For the same reason a tab can be moved to another space of its own
  profile only.
- Favorites belong to a profile, so each profile's window shows its own.
- A window whose profile has no space left closes: when its last space is
  deleted or given away. A window of a profile that no space belongs to (one
  opened from the Profiles menu) gets a space of its own, named for the
  profile.
- What the sidebar is made of is kept once for the whole browser, not in a
  profile, because every profile's window shows all of it. The names of
  spaces and of pinned pages of one profile can therefore be read in the
  window of another. What a profile keeps apart is what was done in it:
  logins, cookies, history, passwords, extensions.

The other ways: no profiles at all; or separate cookies for the tabs of a
space inside one profile, which would keep history, passwords and extensions
shared and reaches deep into Chromium.

### Extensions come from the Chrome Web Store

ungoogled-chromium does not talk to the Chrome Web Store, and extensions are
installed there by hand from a file. Yozora lets the store's pages install
extensions and keeps installed extensions up to date. This is the one place
where Yozora contacts Google by itself. Nothing else of what
ungoogled-chromium removes is put back for it.

What is sent, and when:

- **Visiting the store** is visiting a website of Google's. It differs from
  other websites in one way: its pages may ask the browser to install an
  extension, and to say which extensions are installed, which is what the
  "Add" button and the store's "Installed" marks are made of.
- **Installing** fetches the extension from the store's update address
  (`clients2.google.com`), which is told the extension's id, the operating
  system and processor, the browser's version and its language, and, as
  with any link pressed on a page, the address of the store page it was
  pressed on.
- **Every few hours**, and when Update is pressed on `chrome://extensions`,
  the same address is asked whether there is a newer version, for each
  installed extension that names it as the place its updates come from. It
  is told the same things, the version that is installed, how the
  extension came to be installed (from the store, by the user), and
  whether the asking is the browser's own or Update was pressed. An extension
  installed from a file that names no such place is never asked about, and
  neither is uBlock Origin, which comes with the browser.
- **Only the store is asked.** An extension installed from a file may name
  any address as the place its updates come from. Chromium would ask there
  every few hours, and tell that address what it tells the store. Yozora
  does not: such an extension stays at the version that was installed.
- **Without cookies.** Chromium fetches an extension that is being
  installed as an ordinary download of the profile's, with the profile's
  cookies, and adds the number of the Google account the store's page says
  is in use; and it asks again with the cookies when the store refuses a
  download of a newer version. Either would tell Google whose extension
  this is. Yozora asks without cookies and without that number, and leaves
  what is refused refused. An extension anyone may install is handed out
  all the same.

Chromium has a newer way of asking for updates that tells more about the
machine; Yozora does not use it. Nor does it send the counts Chrome sends of
how many days an extension has been in use, to any address.

One protection of Chromium's for the store's pages is put back with them:
no other site can show the store inside a frame of its own, where a press
meant for something else could be made to land on "Add".

The other way: by hand only, with no contact and no updates.

## The patches

### Where Yozora starts out differently from ungoogled-chromium

ungoogled-chromium starts with nearly everything switched off that could be.
Yozora keeps that, with four exceptions, each made because the browser is
meant to be used every day as it comes. All four are in `defaults.patch`,
and each can be switched back in the settings.

- **Offers to save passwords, addresses and payment cards are on.** This is
  the one place where Yozora is less reserved than its base. What is saved
  stays on the device: there is no sync in this browser to send it anywhere.
- **The browser starts with what was open** when it was last quit, where
  ungoogled-chromium starts with a new tab. A sidebar of tabs that is empty
  after every restart would not be a sidebar to keep things in.
- **The search engine is DuckDuckGo** until another is chosen.
  ungoogled-chromium starts with none, so that a first search goes nowhere.
- **Memory saver is on:** the pages of tabs long out of sight are let go, and
  the sidebar shows those tabs as asleep.

On a first start no page of ungoogled-chromium's about itself is opened. It
is still at `chrome://ungoogled-first-run`.

With more than one profile, Chromium begins by asking which to use. Yozora
does not: the windows that were open come back, as with one profile. The
browser's own chooser of profiles has a tick for asking at the start after
all. This too is in `defaults.patch`.

### The browser calls itself Yozora, and says what it is built from

Wherever Chromium's own texts name the browser (its settings, its bars and
dialogs, the About page, in every language) they say Yozora. Where they mean
the project, they are left alone: the About page still says that Yozora is
made possible by the Chromium open source project, and the copyright line
still names The Chromium Authors. Both are true, and the second is not
Yozora's to change.

This is done by a script on the source (`yozora/rename-strings.py`), not by
a patch: the sentences are in a handful of files, with eighty-one
translations of each, and a patch of them would be some ninety thousand
lines that break with every Chromium release. The script carries the translations over, so
that the renamed sentences are not shown in English in other languages.

The name is changed wherever it stands, also where a language writes an
ending straight onto it. The ending stays the one that was written for
"Chromium", which is not always the one Yozora would take (Finnish "Tietoja
Yozoraista", Korean "Yozora은"): it reads, and getting it right would take a
translator for each language.

In about a hundred of the forty-six thousand translations the translator
wrote "Chrome" where the English says "Chromium", or misspelt the name.
These are renamed too, but only in a sentence whose English names nothing
else that begins so (Chrome for Testing, ChromeOS, the Chromium project):
there the word can only mean the browser. A handful of translations that
write the name in a way of their own (Azerbaijani "Xrom") are left as they
are.

### What else carries Yozora's name, and what does not

The name is changed in the sentences every browser built from Chromium
shares as well, which are meant not to name the browser and now and then do
(what is said about a saved password, a card, a page that is not safe). The
first heading of the browser's settings, "You and Google", reads "You and
Yozora": nothing of Google's is under it but the page that is called
"Google services" by name.

The logo on the browser's own pages (its settings, the page about it) is
Yozora's: the app's icon, by itself and with the name beside it. The
pictures are made by `yozora/icon/logos.sh` and put over Chromium's by the
build's `icon` stage, since a patch cannot carry a picture.

The browser's own pages are shown as `yozora://settings` and can be typed
so. Underneath they are `chrome://settings` still, as in other browsers
built from Chromium: extensions and the pages themselves go by that name.
A sentence of Chromium's that spells such an address out still says
`chrome://`, and that address works.

Left as they are, on purpose:

- **What means Google itself**: its account, its services, Google Pay, the
  Chrome Web Store. These are Google's names for Google's things.
- **`Chrome/…` in what the browser tells a website it is** (the user
  agent). Websites decide by it what to send, and a name they do not know
  gets the page for an unknown browser.
- **`chrome-extension://`**, the address of an extension's own pages.
  Every extension is written against it.
- **The Chromium project's name and copyright**, as said above.

### Yozora does not update itself, and says when it is old

There is no updater: nothing in Yozora fetches and installs a newer Yozora,
and nothing asks a server whether there is one. A browser that does either
has to be trusted to do it well and to tell nobody who is asking.

What stands in for it: a release build knows the date of the Chromium it
was built from, and from four weeks on it says in the sidebar and the
settings that a newer build is likely out; from eight weeks on, that it
should not be used on the open web any more. It works that out from its
own date and the clock, and asks nobody.

The other way: to ask, with the user's leave, a page that lists the builds
whether a newer one is out. That says that there is one, where this only
says that there very likely is. It needs a public place for the builds
first, which Yozora does not have yet.

### A first start says what the browser fetches, and brings over what it can

The welcome page lists everything Yozora fetches without being asked, and
has a switch wherever there is something to switch: the content blocker's
newer lists (on, as in any browser that has it), and search suggestions
(off). Extensions' newer versions are asked for only once an extension from
the Chrome Web Store is installed. Nothing else is fetched: no statistics,
no crash reports, no newer Yozora.

Bringing things over is the browser's own import, which takes a file of
bookmarks exported from the other browser, and history and passwords from a
browser it can read on this Mac. Yozora adds one step after it: what is on
the bookmarks bar can be pinned to the sidebar, since both are where the
pages kept at hand are. A folder of the bar becomes a folder; folders inside
it are flattened into it.

Nothing is pinned before it has been shown: the page lists what is on the
bar, the pages on the bar itself as one line and each folder as another,
with how many pages each holds, and what is ticked is pinned. The pages on
the bar itself start ticked, the folders do not. The import puts everything
it brings onto the bar, and what was not on the other browser's bar into a
folder of its own there ("Imported"), or all of it loose when the file
names no bar: pinned without asking, that would be up to sixty pages nobody
kept at hand. The folder is not told apart by its name, which differs by
language and by where the import came from.

Spaces and pinned tabs are not read from another browser's own files.
Browsers that have them keep them in files of their own making that change
without notice, and reading one of those browsers is ruled out besides.
The bookmarks bar is something every browser has and can export.

### Whiteboards: many tools, few in sight

A whiteboard is for drawing and thinking: shapes, arrows, lines by hand,
text, sticky notes, and what only a browser's whiteboard has, pages as
cards and pictures of parts of pages. It has the tools such a board is
expected to have. So that they do not crowd it:

- **One bar of tools**, along the bottom, in four groups: getting about
  (select, hand), drawing by hand (pen, eraser), shapes and lines, and
  words (text, sticky note). Each has a letter that picks it.
- **The looks appear only when they apply.** Colour, thickness, fill and
  text size are in a small panel that is there only while a tool that makes
  something is in hand or something is picked out, and then only with the
  choices that thing has.
- **After a shape, the tool goes back to select**, because a shape is
  placed and then arranged. The pen stays, because a line by hand is seldom
  the only one.
- **Everything else is a gesture or a key that other such boards have
  too**: drag a corner to resize, Shift for a square or a straight line,
  Option-drag to copy, Space to move the board, pinch to zoom, Command-Z.
- **A board is a finite sheet** (8000 by 6000 points), not an endless one:
  it can be shown whole, and exported whole.

The boards are tabs along the top of one page, not a page each: they are
gone between with one press, and a page kept as a card goes to the board
that was changed last.

What it leaves out for now: text inside shapes, arrows that stay attached
to what they point at, pictures dropped or pasted in, and working on a
board with someone else.

### The browser's own bubbles look like Yozora's panels

Some things the browser asks or says are its own bubbles and dialogs:
whether to keep a password, a name and password a site asks for, what a
site may do, a window a page was kept from opening, holding ⌘Q to quit.
They stay the browser's (what they do is not rebuilt), and are drawn in the
looks of Yozora's own panels: the same flat surface, light or dark with the
system; corners of the same roundness; buttons with a quiet fill and
corners, not pills; one accent for the button a dialog is about, for links,
and for what has the keyboard. The picture the browser puts over a
password bubble is left out: Yozora's panels have none.

- **The accent is the one of a space that has no colour of its own.** A
  dialog belongs to the browser, not to a space, and the colours of all the
  browser's dialogs are worked out once.
- **In the dark, the fill of the main button is a deeper shade of the
  accent** than the sidebar uses, so that white letters read on it.
- **No line around a bubble.** Yozora's panels have a thin one. On a Mac a
  bubble of the browser's is told from the page by the system's shadow, and
  has no room for a line: drawing one stops a build that checks itself.
- Someone who has asked the system for more contrast gets the browser's
  own colours for that, untouched.

The other way: to rebuild each of them in the sidebar, as was done for the
bars over the page. That is right for something that only says and asks
(a bar), and wrong for what handles a password: the browser's own code for
that is the part to trust, and it is hung onto its own bubble.

### ⌘Q asks in the window, and offers to close the tab

⌘Q sits beside ⌘W, and is pressed by mistake for it. Chromium's answer is a
panel that wants ⌘Q held down. Yozora's is a dialog of its own in the
window: quit, close only the tab in front (what the slip was meant to do),
or neither. Return quits, Escape gives it up, and a box in the dialog
switches the asking off. The same setting is in Yozora's settings and is the
browser's own "Warn Before Quitting", which is on for a new profile.

- **Only ⌘Q asks.** Quit chosen from the menu with the pointer was meant.
- **The browser's panel stays for where no window can ask**: when the
  window in front has no shell running.
- What the browser asks before quitting by itself (downloads still going)
  it still asks afterwards.

### The app's icon can be chosen, and shows while the browser runs

The icon comes in six sets of colours, and Yozora's settings offer them
all. The chosen one is kept with the browser's own settings (it is the
app's, not a profile's) and put in the Dock when the browser starts.

- **While the browser is closed, the Dock and the Finder show the first
  icon**, the one the app is built with. To change that, the app's own file
  would have to be changed, which breaks the seal of its signature: a
  signed and notarized app that changes itself is one macOS may refuse to
  open.
- **The six come as one picture**, side by side, among the files of
  Yozora's pages: the settings page shows them from it, and the browser cuts
  the chosen one out. One picture and not six, because Chromium sets aside
  only so many numbers for those files.
- That picture is the one file of Yozora's in the source that no patch
  holds, because a patch cannot carry a picture. The build's `icon` stage
  puts it there, and `compile` says so if it is missing.

### A link pressed with Option opens a peek

Chromium saves a link to disk when it is pressed with Option held. In a
Yozora window that press shows the link's page in a card over the page it was
pressed in. Saving a link is still in the link's menu.

### The development build is run without the keychain

`yozora/build.sh run` starts the development build with a stand-in for the
keychain, and without asking to be the default browser. macOS takes a
development build for a different program after every rebuild and would ask
about the keychain each time. What that profile saves is therefore not
protected, and it is not for real logins. A release build uses the keychain
like any browser.

### Yozora's own code is under the GNU General Public License, version 3

Everything in `yozora/` is licensed under GPL 3.0 and no later version: the
interface, the scripts, and the patches. A file that a patch adds to
Chromium's source says so at its top. See [LICENSE](LICENSE). Whoever passes
on a browser built from Yozora has to pass on its source under the same
terms, so that what is built from it stays open. Chromium's own code, which
the patches change, stays under Chromium's licence, and the rest of this
repository is upstream's and stays under upstream's BSD 3-Clause licence.

The other ways: the BSD licence of the rest of the repository, which would let
a closed browser be built from Yozora; or the Mozilla Public License, which
asks for changes to Yozora's own files only.
