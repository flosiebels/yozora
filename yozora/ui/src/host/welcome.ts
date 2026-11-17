import type { BookmarkEntry } from 'chromium:shell-interface';
import type { Store } from '@model/state/store';
import type { BrowserState, FolderId, NodeId, TabId } from '@model/types';
import { titleFromUrl } from '@model/url';
import { WINDOW_ID } from './ids';
import { createTabRecord } from './state';

/**
 * A first start: the page that says what the browser is and what it fetches
 * by itself, and brings things over from another browser.
 *
 * Bookmarks, history and passwords are brought over by the browser's own
 * import, which reads the other browser's files. What the sidebar can take
 * from it is what was on the bookmarks bar, the pages kept at hand there:
 * they become pinned tabs, a folder of the bar a folder of pinned tabs.
 */

/**
 * Whether the welcome page is to be opened by itself: once, in an ordinary
 * window that begins with nothing in it. A window that begins with a page
 * (the browser was started by a link) is left to show that page; the welcome
 * waits for a start that has nothing else to show.
 */
export function shouldWelcome(state: BrowserState): boolean {
  const window = state.windows[WINDOW_ID];
  if (window?.kind !== 'normal' || state.settings.welcomed) return false;
  return Object.values(state.tabs).every((tab) => tab.status === 'asleep');
}

/** The most pinned tabs made from a bookmarks bar in one go. */
export const MAX_PINNED_FROM_BAR = 60;
const MAX_NAME = 80;

const randomId = (): TabId => `t_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
const newFolderId = (): FolderId => `f_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

const web = (entry: BookmarkEntry): entry is BookmarkEntry & { url: string } =>
  typeof entry.url === 'string' && /^https?:/.test(entry.url);
/** The bookmarks of a folder and of the folders under it, in their order. */
const within = (entry: BookmarkEntry): BookmarkEntry[] =>
  entry.url ? [entry] : entry.children.flatMap(within);
/** The addresses pinned in the space the window is on. */
const pinnedHere = (state: BrowserState, spaceId: string): Set<string> =>
  new Set(
    Object.values(state.tabs)
      .filter((tab) => tab.spaceId === spaceId && tab.placement === 'pinned')
      .map((tab) => tab.home?.url ?? tab.url),
  );

/** What is on the bookmarks bar that pinning it would pin. */
export interface BarSummary {
  /** The bookmarks that are on the bar itself. */
  pages: number;
  /** The folders on the bar, in their order, each with how many bookmarks are in it. */
  folders: { name: string; pages: number }[];
}

/**
 * What is on the bookmarks bar, without what is pinned in the space
 * already: for the page to say, before anything is pinned, how much it
 * would be. The browser's import puts everything it brings onto the bar,
 * most of it in a folder of its own, so "what is on the bar" can be a few
 * pages or a few hundred.
 */
export function barSummary(state: BrowserState, entries: readonly BookmarkEntry[]): BarSummary {
  const spaceId = state.windows[WINDOW_ID]?.spaceId ?? '';
  const have = pinnedHere(state, spaceId);
  const fresh = (list: readonly BookmarkEntry[]) =>
    new Set(list.filter((entry) => web(entry) && !have.has(entry.url)).map((entry) => entry.url))
      .size;
  return {
    pages: fresh(entries.filter((entry) => entry.url)),
    folders: entries
      .filter((entry) => !entry.url)
      .map((entry) => ({
        name: entry.title.trim().slice(0, MAX_NAME) || 'Folder',
        pages: fresh(entry.children.flatMap(within)),
      })),
  };
}

/**
 * Pins what is on the bookmarks bar to the space the window is on: a
 * bookmark becomes a pinned tab without a page, which gets one when it is
 * gone to; a folder becomes a folder, folded, with the bookmarks in it and
 * in the folders under it. A page that is pinned in the space already is
 * left out. Returns how many tabs were pinned.
 *
 * `folders` says which of the bar's folders are wanted, by their place
 * among the folders (as `barSummary` lists them); without it, all are.
 * `loose` says whether the bookmarks on the bar itself are.
 */
export function pinBookmarks(
  store: Store,
  entries: readonly BookmarkEntry[],
  newId: () => TabId = randomId,
  folders?: readonly number[],
  loose = true,
): number {
  const { state } = store;
  const window = state.windows[WINDOW_ID];
  const spaceId = window?.spaceId ?? '';
  if (window?.kind !== 'normal' || !state.spaces[spaceId]) return 0;

  const have = pinnedHere(state, spaceId);
  const wanted = folders ? new Set(folders) : null;

  let count = 0;
  const now = Date.now();
  store.update((draft) => {
    const space = draft.spaces[spaceId];
    if (!space) return;
    const pin = (entry: BookmarkEntry, list: NodeId[]) => {
      if (!web(entry) || have.has(entry.url) || count >= MAX_PINNED_FROM_BAR) return;
      have.add(entry.url);
      const id = newId();
      const title = entry.title.trim().slice(0, 200);
      draft.tabs[id] = {
        ...createTabRecord(id, now),
        profileId: space.profileId,
        spaceId,
        placement: 'pinned',
        status: 'asleep',
        url: entry.url,
        title: title || titleFromUrl(entry.url),
        home: { url: entry.url, title: null, pageTitle: title, favicon: null },
      };
      list.push(id);
      count += 1;
    };
    let folder = -1;
    for (const entry of entries) {
      if (entry.url) {
        if (loose) pin(entry, space.pinned);
        continue;
      }
      folder += 1;
      if (wanted && !wanted.has(folder)) continue;
      const id = newFolderId();
      const children: NodeId[] = [];
      for (const inside of entry.children.flatMap(within)) pin(inside, children);
      if (children.length === 0) continue;
      draft.folders[id] = {
        id,
        spaceId,
        name: entry.title.trim().slice(0, MAX_NAME) || 'Folder',
        children,
        collapsed: true,
      };
      space.pinned.push(id);
    }
  });
  return count;
}

/** What following the blocker's own setting needs of the browser. */
export interface BlockerDeeds {
  get(): Promise<{ known: boolean; on: boolean }>;
  set(on: boolean): Promise<boolean>;
}

/** The blocker's setting, as the shell has it switched and read again. */
export interface BlockerUpdates {
  /**
   * Asks the blocker how it has the setting now. It can be changed where the
   * shell is not told: in another window, or in the blocker's own settings.
   */
  ask(): void;
  /** Switches it. Answers whether the blocker did. */
  set(on: boolean): Promise<boolean>;
}

/** How often, and how many times, the blocker is asked while it is not running yet. */
const ASK_AGAIN_MS = 2000;
const ASK_TIMES = 15;

/**
 * Keeps the state's account of whether the content blocker fetches newer
 * block lists true to the blocker's own setting. It is the blocker's to
 * keep: the shell reads it (asking again while the blocker is still
 * starting) and has it switched. Until the blocker has said, the state says
 * that it is not known, and the pages leave their switch alone.
 */
export function followBlockerUpdates(
  store: Store,
  deeds: BlockerDeeds,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): BlockerUpdates {
  const take = (on: boolean) => {
    const { shields } = store.state.settings;
    if (shields.updateLists === on && shields.known) return;
    store.update((draft) => {
      draft.settings.shields.updateLists = on;
      draft.settings.shields.known = true;
    });
  };
  // One round of asking at a time: a second would only ask the same.
  let asking = false;
  const ask = async () => {
    if (asking) return;
    asking = true;
    try {
      for (let time = 0; time < ASK_TIMES; time += 1) {
        const { known, on } = await deeds.get().catch(() => ({ known: false, on: false }));
        if (known) {
          take(on);
          return;
        }
        await wait(ASK_AGAIN_MS);
      }
    } finally {
      asking = false;
    }
  };
  void ask();
  return {
    ask: () => void ask(),
    set: async (on) => {
      const done = await deeds.set(on).catch(() => false);
      if (done) take(on);
      // Done or not, what the blocker now has is what the switch is to show.
      void ask();
      return done;
    },
  };
}
