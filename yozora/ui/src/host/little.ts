import { showsSpace } from '@model/profiles';
import { routeFor } from '@model/routes';
import type { Store } from '@model/state/store';
import { DEFAULT_THEME, type SpaceId, type TabId } from '@model/types';
import { WINDOW_ID } from './ids';

/**
 * Little windows, and links from other programs.
 *
 * A little window is a window for one page: no sidebar, a thin bar across
 * the top with a field that says what the page is and takes an address or a
 * search (a plain field, in place of the command bar), and one thing to do
 * with the page besides closing it, which is to keep it as a tab of the space
 * the window was opened from. It is the browser's own kind of window underneath, so that
 * the shell draws it; the browser says that it is a little one, and does not
 * bring it back with the next start.
 *
 * A link opened from another program is handed by the browser to the shell
 * of the ordinary window last in use, which opens it where it belongs: in
 * the space its site was given in the settings; else in a little window, if
 * that is switched on; else as a tab where the window is.
 */

/** The space a little window is on: its own, and gone with it. */
export const LITTLE_SPACE_ID: SpaceId = 's_little';

/**
 * Makes the window a little one, as the browser says it is. `origin` is the
 * space of the window it was opened from, where its page goes when kept.
 *
 * The window is put on a space of its own that is not kept and not listed
 * anywhere, with the looks of the space it came from, so that the tabs of
 * that space are not shown in it and its page is no tab of that space until
 * it is kept.
 */
export function becomeLittle(store: Store, origin: string): void {
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (!window) return;
    const from = draft.spaces[origin];
    const known = from && !from.ephemeral ? from : undefined;
    window.kind = 'little';
    window.origin = known?.id ?? null;
    draft.spaces[LITTLE_SPACE_ID] = {
      id: LITTLE_SPACE_ID,
      name: known?.name ?? 'Little Window',
      icon: known?.icon ?? '🌙',
      profileId: window.profileId,
      theme: known?.theme ?? DEFAULT_THEME,
      pinned: [],
      tabs: [],
      ephemeral: true,
    };
    if (!draft.spaceOrder.includes(LITTLE_SPACE_ID)) draft.spaceOrder.push(LITTLE_SPACE_ID);
    window.spaceId = LITTLE_SPACE_ID;
    window.activeTabId = null;
    window.lastActiveBySpace = {};
  });
}

/** What little windows need done in the browser. */
export interface LittleDeeds {
  /**
   * Has the browser keep with a tab the space it is to be in, in the window
   * it is about to be moved to. Returns the browser's id for the tab, or
   * `null` if it has no page.
   */
  sendOff(tabId: TabId, spaceId: SpaceId | null): string | null;
  /** Moves a tab, by the browser's id for it, into an ordinary window of the profile. */
  keep(chromiumId: string): void;
  close?(): void;
}

/** Keeps a little window's page: it becomes a tab of the space the window was opened from. */
export function keepLittle(store: Store, deeds: LittleDeeds, tabId?: TabId): void {
  const window = store.state.windows[WINDOW_ID];
  const id = tabId ?? window?.activeTabId;
  if (window?.kind !== 'little' || !id) return;
  // The space may have been deleted since the window was opened: the page
  // then goes where the other window is.
  const origin = window.origin && store.state.spaces[window.origin] ? window.origin : null;
  const chromiumId = deeds.sendOff(id, origin);
  if (chromiumId) deeds.keep(chromiumId);
}

/**
 * A little window is for one page. A second tab in it (a link its page
 * opened in a new tab) has nowhere to be shown, so it is kept at once: it
 * goes to the space the window was opened from, like the page would.
 */
export function followLittle(store: Store, deeds: LittleDeeds): void {
  let first: TabId | null = null;
  const sent = new Set<TabId>();
  store.subscribe((state) => {
    if (state.windows[WINDOW_ID]?.kind !== 'little') return;
    const tabs = state.spaces[LITTLE_SPACE_ID]?.tabs ?? [];
    // A little window is its page. When the page has left for an ordinary
    // window, the browser closes this one, unless something else is still
    // in it: a peek that was open over the page. The window then has
    // nothing to show, and closes all the same. That the page has left is
    // told by its record being gone, not by the list being empty: a tab
    // can leave a list and still be here.
    if (first !== null && tabs.length === 0 && !state.tabs[first]) {
      first = null;
      deeds.close?.();
      return;
    }
    // New tabs go to the top of a space: the one that was there first is the last.
    if (first === null || !tabs.includes(first)) first = tabs.at(-1) ?? first;
    for (const id of tabs) {
      if (id === first || sent.has(id)) continue;
      sent.add(id);
      keepLittle(store, deeds, id);
    }
  });
}

/** What opening a link from another program needs done. */
export interface OutsideDeeds {
  /** Opens an address in a new tab of the space the window is on, and brings the window forward. */
  open(url: string): void;
  /** Takes the window to a space of its own profile. */
  goToSpace(spaceId: SpaceId): void;
  /**
   * Opens an address in a space of another profile, by a window of that
   * profile. Resolves to whether one has; nothing, if none can be asked for.
   */
  elsewhere(spaceId: SpaceId, url: string): Promise<boolean> | undefined;
  /** Opens an address in a little window. */
  little(url: string, origin: SpaceId): void;
}

/** Opens a link that came from another program where it belongs. */
export function openFromOutside(store: Store, deeds: OutsideDeeds, url: string): void {
  const { state } = store;
  const window = state.windows[WINDOW_ID];
  if (window?.kind !== 'normal' || !/^https?:/.test(url)) return;
  // A link whose site has no space of its own, or none that can be shown.
  const unrouted = () => {
    const now = store.state;
    const here = now.windows[WINDOW_ID];
    if (here && now.settings.littleWindows) deeds.little(url, here.spaceId);
    else deeds.open(url);
  };
  const routed = routeFor(url, state.settings.linkRoutes);
  const space = routed ? state.spaces[routed] : undefined;
  if (space && !space.ephemeral) {
    // The site has a space of its own: there, whatever else is set.
    if (showsSpace(state, WINDOW_ID, space.id)) {
      deeds.goToSpace(space.id);
      deeds.open(url);
      return;
    }
    // In a window of the space's profile. If none can be had (the profile
    // was deleted in the browser, say) the link is not lost: it opens as
    // one whose site has no space.
    const handed = deeds.elsewhere(space.id, url);
    if (handed) {
      void handed.then((shown) => {
        if (!shown) unrouted();
      });
    } else {
      unrouted();
    }
    return;
  }
  unrouted();
}
