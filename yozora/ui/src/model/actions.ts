/**
 * Everything the browser can be told to do, defined once.
 *
 * The menu bar, keyboard shortcuts, context menus and the interface all refer
 * to actions by id. The host answers each one (`src/host/commands.ts` and
 * `own-actions.ts`), with the browser's own command or with code of its own.
 */

export interface ActionDefinition {
  title: string;
  /**
   * Shortcut, written as `CmdOrCtrl+Shift+K`. `CmdOrCtrl` is ⌘ on macOS and
   * Ctrl elsewhere.
   */
  accelerator?: string;
  /** Further shortcuts for the same action, not shown in the menu. */
  alternates?: string[];
  /**
   * The browser handles this shortcut before the page sees it, so a website
   * can never take it over (you can always open a tab or leave a page).
   * Unreserved shortcuts go to the page first, as in other browsers.
   */
  reserved?: boolean;
}

const define = <T extends Record<string, ActionDefinition>>(actions: T) => actions;

export const ACTIONS = define({
  // Tabs
  'tab.new': { title: 'New Tab', accelerator: 'CmdOrCtrl+T', reserved: true },
  'tab.close': { title: 'Close Tab', accelerator: 'CmdOrCtrl+W', reserved: true },
  'tab.reopen': { title: 'Reopen Closed Tab', accelerator: 'CmdOrCtrl+Shift+T', reserved: true },
  'tab.duplicate': { title: 'Duplicate Tab' },
  'tab.togglePin': { title: 'Pin or Unpin Tab', accelerator: 'CmdOrCtrl+D', reserved: true },
  'tab.toggleFavorite': { title: 'Add to or Remove from Favorites' },
  'tab.closeUnpinned': { title: 'Clear Unpinned Tabs', accelerator: 'CmdOrCtrl+Shift+K' },
  'folder.new': { title: 'New Folder' },
  'tab.toggleMute': { title: 'Mute Tab' },
  'tab.next': {
    title: 'Next Tab',
    accelerator: 'Control+Tab',
    alternates: ['CmdOrCtrl+Alt+Down'],
    reserved: true,
  },
  'tab.previous': {
    title: 'Previous Tab',
    accelerator: 'Control+Shift+Tab',
    alternates: ['CmdOrCtrl+Alt+Up'],
    reserved: true,
  },
  'tab.select1': { title: 'Go to Tab 1', accelerator: 'CmdOrCtrl+1', reserved: true },
  'tab.select2': { title: 'Go to Tab 2', accelerator: 'CmdOrCtrl+2', reserved: true },
  'tab.select3': { title: 'Go to Tab 3', accelerator: 'CmdOrCtrl+3', reserved: true },
  'tab.select4': { title: 'Go to Tab 4', accelerator: 'CmdOrCtrl+4', reserved: true },
  'tab.select5': { title: 'Go to Tab 5', accelerator: 'CmdOrCtrl+5', reserved: true },
  'tab.select6': { title: 'Go to Tab 6', accelerator: 'CmdOrCtrl+6', reserved: true },
  'tab.select7': { title: 'Go to Tab 7', accelerator: 'CmdOrCtrl+7', reserved: true },
  'tab.select8': { title: 'Go to Tab 8', accelerator: 'CmdOrCtrl+8', reserved: true },
  'tab.selectLast': { title: 'Go to Last Tab', accelerator: 'CmdOrCtrl+9', reserved: true },

  // Page
  'page.reload': { title: 'Reload Page', accelerator: 'CmdOrCtrl+R' },
  'page.hardReload': { title: 'Reload Ignoring Cache', accelerator: 'CmdOrCtrl+Shift+R' },
  'page.stop': { title: 'Stop Loading', accelerator: 'CmdOrCtrl+.' },
  'page.back': { title: 'Back', accelerator: 'CmdOrCtrl+[' },
  'page.forward': { title: 'Forward', accelerator: 'CmdOrCtrl+]' },
  'page.print': { title: 'Print…', accelerator: 'CmdOrCtrl+P' },
  'page.save': { title: 'Save Page As…', accelerator: 'CmdOrCtrl+Alt+Shift+S' },
  'page.viewSource': { title: 'View Page Source', accelerator: 'CmdOrCtrl+Alt+U' },
  'page.devTools': { title: 'Developer Tools', accelerator: 'CmdOrCtrl+Alt+I' },
  // An article by itself, without what the page puts around it.
  'page.reader': { title: 'Reader View', accelerator: 'CmdOrCtrl+Alt+R' },
  // A page's video in a small window that floats over everything else.
  'page.pictureInPicture': { title: 'Picture in Picture', accelerator: 'CmdOrCtrl+Alt+P' },
  'page.zoomIn': { title: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', alternates: ['CmdOrCtrl+='] },
  'page.zoomOut': { title: 'Zoom Out', accelerator: 'CmdOrCtrl+-' },
  'page.zoomReset': { title: 'Actual Size', accelerator: 'CmdOrCtrl+0' },

  // Peek
  'peek.expand': { title: 'Open Peek as Tab', accelerator: 'CmdOrCtrl+O', reserved: true },

  // Split view
  'split.new': { title: 'Add Split View', accelerator: 'Control+Shift+=', reserved: true },
  'split.close': { title: 'Separate Split View', accelerator: 'Control+Shift+-', reserved: true },

  // The browser's own pages
  'settings.open': { title: 'Settings…', accelerator: 'CmdOrCtrl+,', reserved: true },
  // What a first start opens by itself: what the browser is and what it fetches.
  'welcome.open': { title: 'Show Welcome Page' },
  'downloads.open': { title: 'Show All Downloads' },
  'history.open': { title: 'Show History', accelerator: 'CmdOrCtrl+Y', reserved: true },
  'passwords.open': { title: 'Passwords…' },
  'bookmarks.open': { title: 'Show Bookmarks', accelerator: 'CmdOrCtrl+Alt+B', reserved: true },
  // The tabs that were closed for the user because they had been left alone.
  'archive.open': { title: 'Show Archived Tabs' },
  'whiteboards.open': { title: 'Show Whiteboards', accelerator: 'CmdOrCtrl+Alt+E' },
  // Puts the page on the whiteboard changed last, as a card.
  'whiteboards.addPage': { title: 'Add Page to Whiteboard', accelerator: 'CmdOrCtrl+Shift+E' },
  // A picture of a part of the page, picked out by dragging over it.
  'whiteboards.capture': { title: 'Capture Part of Page…', accelerator: 'CmdOrCtrl+Shift+2' },

  // Bookmarks. ⌘D, which bookmarks elsewhere, pins the tab here (as in Arc),
  // so the star takes the key next to it. Reserved like ⌘D: a page should not
  // be able to keep itself from being bookmarked.
  'bookmarks.toggle': {
    title: 'Bookmark This Page',
    accelerator: 'CmdOrCtrl+Shift+D',
    reserved: true,
  },

  // Downloads
  'downloads.show': { title: 'Downloads', accelerator: 'CmdOrCtrl+Shift+J' },

  // Find
  'find.open': { title: 'Find…', accelerator: 'CmdOrCtrl+F' },
  'find.next': { title: 'Find Next', accelerator: 'CmdOrCtrl+G' },
  'find.previous': { title: 'Find Previous', accelerator: 'CmdOrCtrl+Shift+G' },

  // Address
  'address.edit': { title: 'Open Location…', accelerator: 'CmdOrCtrl+L', reserved: true },
  'address.copy': { title: 'Copy URL', accelerator: 'CmdOrCtrl+Shift+C', reserved: true },

  // Spaces
  'space.new': { title: 'New Space' },
  'space.editTheme': { title: 'Edit Space Theme…' },
  'space.next': { title: 'Next Space', accelerator: 'CmdOrCtrl+Alt+Right', reserved: true },
  'space.previous': {
    title: 'Previous Space',
    accelerator: 'CmdOrCtrl+Alt+Left',
    reserved: true,
  },
  'space.select1': { title: 'Go to Space 1', accelerator: 'Control+1', reserved: true },
  'space.select2': { title: 'Go to Space 2', accelerator: 'Control+2', reserved: true },
  'space.select3': { title: 'Go to Space 3', accelerator: 'Control+3', reserved: true },
  'space.select4': { title: 'Go to Space 4', accelerator: 'Control+4', reserved: true },
  'space.select5': { title: 'Go to Space 5', accelerator: 'Control+5', reserved: true },
  'space.select6': { title: 'Go to Space 6', accelerator: 'Control+6', reserved: true },
  'space.select7': { title: 'Go to Space 7', accelerator: 'Control+7', reserved: true },
  'space.select8': { title: 'Go to Space 8', accelerator: 'Control+8', reserved: true },
  'space.select9': { title: 'Go to Space 9', accelerator: 'Control+9', reserved: true },

  // Window
  'window.new': { title: 'New Window', accelerator: 'CmdOrCtrl+N', reserved: true },
  // A small window for one page: to look at, and to keep or close.
  'window.newLittle': { title: 'New Little Window', accelerator: 'CmdOrCtrl+Alt+N' },
  // In a little window: its page becomes a tab of the space it was opened from.
  // ⌘O does it too: the key that turns a peek into a tab turns this into one.
  'window.keepLittle': { title: 'Keep Page in Space' },
  'window.newPrivate': {
    title: 'New Private Window',
    accelerator: 'CmdOrCtrl+Shift+N',
    reserved: true,
  },
  'window.close': { title: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W', reserved: true },
  'sidebar.toggle': { title: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+S', reserved: true },
  'sidebar.peek': {
    title: 'Show Floating Sidebar',
    accelerator: 'CmdOrCtrl+Alt+S',
    reserved: true,
  },

  // App
  'browser.setAsDefault': { title: 'Set as Default Browser' },
});

export type ActionId = keyof typeof ACTIONS;

// ─── Shortcut matching ───────────────────────────────────────────────────────

/** The parts of a key press needed to recognise a shortcut. */
export interface KeyPress {
  key: string;
  meta: boolean;
  control: boolean;
  alt: boolean;
  shift: boolean;
}

interface Chord {
  key: string;
  meta: boolean;
  control: boolean;
  alt: boolean;
  shift: boolean;
}

/** Accelerator key names that differ from the DOM `key` value. */
const KEY_NAMES: Record<string, string> = {
  plus: '+',
  space: ' ',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  esc: 'escape',
  return: 'enter',
};

export function parseAccelerator(accelerator: string, isMac: boolean): Chord {
  const chord: Chord = { key: '', meta: false, control: false, alt: false, shift: false };
  // "CmdOrCtrl+Plus" must not be split on the plus it is named after.
  for (const part of accelerator.split('+')) {
    const name = part.toLowerCase();
    if (name === 'cmdorctrl' || name === 'commandorcontrol') {
      if (isMac) chord.meta = true;
      else chord.control = true;
    } else if (name === 'cmd' || name === 'command' || name === 'meta' || name === 'super') {
      chord.meta = true;
    } else if (name === 'ctrl' || name === 'control') {
      chord.control = true;
    } else if (name === 'alt' || name === 'option') {
      chord.alt = true;
    } else if (name === 'shift') {
      chord.shift = true;
    } else {
      chord.key = KEY_NAMES[name] ?? name;
    }
  }
  return chord;
}

/** What Shift turns the symbol keys used in shortcuts into. */
const SHIFTED: Record<string, string> = { '=': '+', '-': '_' };

function matches(chord: Chord, press: KeyPress): boolean {
  if (chord.meta !== press.meta || chord.control !== press.control || chord.alt !== press.alt) {
    return false;
  }
  const key = press.key.toLowerCase();
  // Letters, digits and named keys are the same key with or without Shift, so
  // Shift is compared separately.
  const symbol = key.length === 1 && !/[a-z0-9]/.test(key);
  if (!symbol) return chord.shift === press.shift && chord.key === key;
  // Shift changes the character of a symbol key ("+" is Shift+"="). A shortcut
  // written with Shift and a symbol arrives either as the plain character with
  // Shift held, or as the character Shift makes of it.
  if (chord.shift) return (press.shift && chord.key === key) || SHIFTED[chord.key] === key;
  return chord.key === key;
}

/** Builds a function that finds the reserved action for a key press, if any. */
export function createReservedMatcher(isMac: boolean): (press: KeyPress) => ActionId | null {
  const table: { id: ActionId; chord: Chord }[] = [];
  for (const [id, definition] of Object.entries(ACTIONS) as [ActionId, ActionDefinition][]) {
    if (!definition.reserved) continue;
    for (const accelerator of [definition.accelerator, ...(definition.alternates ?? [])]) {
      if (accelerator) table.push({ id, chord: parseAccelerator(accelerator, isMac) });
    }
  }
  return (press) => table.find((entry) => matches(entry.chord, press))?.id ?? null;
}

// ─── Actions by name ─────────────────────────────────────────────────────────

/**
 * Actions that make no sense to run from the command bar: ones that are about
 * the bar itself, that need a place in a list to mean anything, or that only
 * apply while something else is open.
 */
const NOT_IN_COMMAND_BAR =
  /^(tab\.new$|address\.edit$|tab\.select|space\.select|find\.(next|previous)$|peek\.|window\.keepLittle$)/;

/**
 * The actions whose title has a word beginning with each word typed, best
 * first: "find" gives Find…, "new w" gives New Window and New Private Window.
 * Two letters at least, so that ordinary typing does not fill the list with
 * commands.
 */
export function matchActions(text: string, limit = 3): ActionId[] {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (typed.length === 0 || typed.join('').length < 2) return [];

  const scored: { id: ActionId; score: number }[] = [];
  for (const [id, definition] of Object.entries(ACTIONS) as [ActionId, ActionDefinition][]) {
    if (NOT_IN_COMMAND_BAR.test(id)) continue;
    const words = definition.title
      .toLowerCase()
      .replace(/…/g, '')
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    if (!typed.every((word) => words.some((candidate) => candidate.startsWith(word)))) continue;
    // A title that starts with what was typed beats one that merely contains it.
    const first = typed[0] ?? '';
    scored.push({ id, score: words[0]?.startsWith(first) ? 0 : 1 });
  }
  return scored
    .sort((a, b) => a.score - b.score || ACTIONS[a.id].title.length - ACTIONS[b.id].title.length)
    .slice(0, limit)
    .map((entry) => entry.id);
}

const KEY_SYMBOLS: Record<string, string> = {
  plus: '+',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  tab: '⇥',
  esc: '⎋',
  return: '↩',
  space: 'Space',
};

/** A shortcut as macOS writes it: `CmdOrCtrl+Shift+T` becomes `⇧⌘T`. */
export function formatAccelerator(accelerator: string, isMac: boolean): string {
  const chord = parseAccelerator(accelerator, isMac);
  const name = accelerator.split('+').at(-1) ?? '';
  const key = KEY_SYMBOLS[name.toLowerCase()] ?? (name.length === 1 ? name.toUpperCase() : name);
  if (!isMac) {
    const parts = [chord.control && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift'];
    return [...parts.filter(Boolean), key].join('+');
  }
  return `${chord.control ? '⌃' : ''}${chord.alt ? '⌥' : ''}${chord.shift ? '⇧' : ''}${chord.meta ? '⌘' : ''}${key}`;
}
