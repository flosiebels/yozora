import { ownSpaces, showsSpace } from '@model/profiles';
import { applySpaceChanges, type SpaceChanges } from '@model/space-edits';
import type { Store } from '@model/state/store';
import { deleteTab } from '@model/tabs/tree';
import { DEFAULT_PROFILE_ID, DEFAULT_THEME, type ProfileId, type SpaceId } from '@model/types';
import { WINDOW_ID } from './ids';

/** What spaces need done in the browser. */
export interface SpaceDeeds {
  /** Brings a tab to the front in Chromium. */
  activate(tabId: string): void;
  /** Closes tabs in Chromium, in the way that keeps the window (`ChromiumTabs.close`). */
  close(tabIds: string[]): void;
  /**
   * Shows a space that belongs to another profile than this window's: a
   * window of that profile comes forward in this one's place, on that space.
   * Answers whether one did: none can be had for a profile the browser no
   * longer has. Without it, such a space is not gone to.
   */
  elsewhere?(profileId: ProfileId, spaceId: SpaceId): Promise<boolean>;
  /**
   * Closes the pages of these tabs outright, whatever kind of tab each is
   * (`ChromiumTabs.drop`): what is pinned in a space that is being deleted,
   * and the pages of a space that now belongs to another profile.
   */
  drop?(tabIds: string[]): void;
  /** Closes the window: it has no space of its profile left to show. */
  closeWindow?(): void;
}

/** The icons new spaces are given in turn, to tell them apart. */
const DEFAULT_ICONS = ['🌙', '⭐️', '🪐', '☄️', '🌌', '🔭', '🌠', '🛰️'];

const newSpaceId = (): SpaceId => `s_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

export function updateSpace(store: Store, spaceId: SpaceId, changes: SpaceChanges): void {
  store.update((draft) => {
    const space = draft.spaces[spaceId];
    if (space) applySpaceChanges(space, changes);
  });
}

/** Opens the theme editor on a space, or closes it with `null`. */
export function editTheme(store: Store, spaceId: SpaceId | null): void {
  const known = spaceId !== null && store.state.spaces[spaceId] !== undefined;
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (!window) return;
    window.themeEditor = known ? spaceId : null;
    // The editor and the command bar both want the whole overlay.
    if (known) window.commandBar = null;
  });
}

/**
 * Makes a space: named "New Space" unless a name is given, with the next icon
 * in turn and no colour of its own. It belongs to the profile of the window
 * it is made in. Returns its id.
 */
export function createSpace(store: Store, name = 'New Space'): SpaceId {
  const id = newSpaceId();
  store.update((draft) => {
    const count = draft.spaceOrder.length;
    draft.spaces[id] = {
      id,
      name,
      icon: DEFAULT_ICONS[count % DEFAULT_ICONS.length] ?? '🌙',
      profileId: draft.windows[WINDOW_ID]?.profileId ?? DEFAULT_PROFILE_ID,
      theme: DEFAULT_THEME,
      pinned: [],
      tabs: [],
      ephemeral: false,
    };
    draft.spaceOrder.push(id);
  });
  return id;
}

/**
 * Shows a space in the window, returning to the tab that was last in front
 * there. A space that has none (it is new, or that tab was closed) is shown
 * with no tab in front: the tab Chromium still has in front belongs to
 * another space, and is not shown.
 */
export function switchSpace(store: Store, deeds: SpaceDeeds, spaceId: SpaceId): void {
  // A little window is on a space of its own, for its one page: it shows
  // no other, whatever asks (a key, or another window).
  if (store.state.windows[WINDOW_ID]?.kind === 'little') return;
  const there = store.state.spaces[spaceId];
  // A space of another profile is shown by a window of that profile.
  if (there && !showsSpace(store.state, WINDOW_ID, spaceId)) {
    void deeds.elsewhere?.(there.profileId, spaceId);
    return;
  }
  let front: string | null = null;
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    const space = draft.spaces[spaceId];
    if (!window || !space || window.spaceId === spaceId) return;

    if (window.activeTabId) window.lastActiveBySpace[window.spaceId] = window.activeTabId;
    window.spaceId = spaceId;
    const remembered = window.lastActiveBySpace[spaceId];
    front = remembered !== undefined && space.tabs.includes(remembered) ? remembered : null;
    window.activeTabId = front;
    // Neither belongs to the space that was left.
    window.themeEditor = null;
    window.editing = null;
  });
  if (front !== null) deeds.activate(front);
}

/** Moves to the next or the previous space, round and round. */
export function stepSpace(store: Store, deeds: SpaceDeeds, direction: 1 | -1): void {
  const { state } = store;
  const order = state.spaceOrder;
  const index = order.indexOf(state.windows[WINDOW_ID]?.spaceId ?? '');
  if (index < 0 || order.length < 2) return;
  const next = order[(index + direction + order.length) % order.length];
  if (next) switchSpace(store, deeds, next);
}

/** Switches to the space at a place in the switcher, counted from 0. */
export function switchToSpaceAt(store: Store, deeds: SpaceDeeds, index: number): void {
  const target = store.state.spaceOrder[index];
  if (target) switchSpace(store, deeds, target);
}

/**
 * Where a window that has to leave a space goes: the nearest space of its
 * own profile, after the one it leaves if there is one, else before.
 */
function neighbour(store: Store, leaving: SpaceId): SpaceId | null {
  const own = ownSpaces(store.state, WINDOW_ID).map((space) => space.id);
  const at = own.indexOf(leaving);
  const rest = own.filter((id) => id !== leaving);
  if (at < 0) return rest[0] ?? null;
  return rest[at] ?? rest[at - 1] ?? null;
}

/**
 * Deletes a space and closes its tabs. The last space cannot be deleted. A
 * window on the space goes to the nearest space of its profile; if that was
 * the profile's last, the nearest space of all is shown by a window of its
 * profile, and this window closes. If no such window can be had, the space
 * stays: this window would be left with nothing to show.
 */
export function removeSpace(store: Store, deeds: SpaceDeeds, spaceId: SpaceId): void {
  const { state } = store;
  if (!state.spaces[spaceId] || state.spaceOrder.length <= 1) return;

  if (state.windows[WINDOW_ID]?.spaceId === spaceId) {
    const own = neighbour(store, spaceId);
    if (own) {
      switchSpace(store, deeds, own);
    } else {
      const index = state.spaceOrder.indexOf(spaceId);
      const other = state.spaces[state.spaceOrder[index + 1] ?? state.spaceOrder[index - 1] ?? ''];
      const handed = other ? deeds.elsewhere?.(other.profileId, other.id) : undefined;
      if (handed) {
        // The space goes, and this window with it, only once the other
        // window is there: until the browser has answered, nothing is
        // lost, and if it could open none, the user still has this one.
        void handed.then((shown) => {
          if (!shown) return;
          // The answer can take a second, and the profile may have got a
          // space in that time (made here, or given by another window):
          // then this window has something to show, and stays.
          const since = neighbour(store, spaceId);
          if (since && store.state.windows[WINDOW_ID]?.spaceId === spaceId) {
            switchSpace(store, deeds, since);
          }
          discardSpace(store, deeds, spaceId, since === null);
        });
        return;
      }
      discardSpace(store, deeds, spaceId, true);
      return;
    }
  }
  discardSpace(store, deeds, spaceId, false);
}

/**
 * Takes a space away, with its tabs: what `removeSpace` does once the window
 * is seen to. `closes` is whether the window closes afterwards, having no
 * space of its profile left.
 */
function discardSpace(store: Store, deeds: SpaceDeeds, spaceId: SpaceId, closes: boolean): void {
  const { state } = store;
  const space = state.spaces[spaceId];
  // It may have gone meanwhile, where the browser was waited for.
  if (!space || state.spaceOrder.length <= 1) return;

  // What is pinned in it goes with it: the pages, which closing in the
  // ordinary way would only send back to where they are pinned, and the
  // records, which would otherwise be left in no list.
  const pinned = Object.values(state.tabs)
    .filter((tab) => tab.spaceId === spaceId && tab.placement === 'pinned')
    .map((tab) => tab.id);
  // All of them in one asking, so that whether the window has a tab left
  // afterwards is reckoned once, over all of them: asked for in two lots,
  // each would count the other's tabs as staying, and the window would
  // close with its last tab. Also when the window is about to close: the
  // browser keeps what a window had open to bring it back, and the pages of
  // a deleted space would come back with it, as tabs of some other space.
  const going = [...space.tabs, ...pinned];
  if (deeds.drop) {
    if (going.length > 0) deeds.drop(going);
  } else if (!closes && space.tabs.length > 0) {
    deeds.close([...space.tabs]);
  }

  store.update((draft) => {
    delete draft.spaces[spaceId];
    draft.spaceOrder = draft.spaceOrder.filter((id) => id !== spaceId);
    for (const id of pinned) deleteTab(draft, id);
    for (const folder of Object.values(draft.folders)) {
      if (folder.spaceId === spaceId) delete draft.folders[folder.id];
    }
    const window = draft.windows[WINDOW_ID];
    if (window) delete window.lastActiveBySpace[spaceId];
    // The ordinary tabs' records go when Chromium says they are closed;
    // until then they are in no space, and in no list.
  });
  // Once its pages are closed: see `closeWindow`.
  if (closes) deeds.closeWindow?.();
}

/**
 * Gives a space to another profile. Its pinned tabs and folders stay as they
 * are in the sidebar. The pages this window has open for the space are
 * closed: a page belongs to the profile it was opened in, with that
 * profile's logins, and cannot be handed to another. A window on the space
 * hands over to a window of the new profile; if the space was the last of
 * this window's profile, this window closes.
 */
export function moveSpaceToProfile(
  store: Store,
  deeds: SpaceDeeds,
  spaceId: SpaceId,
  profileId: ProfileId,
): void {
  const { state } = store;
  const space = state.spaces[spaceId];
  const window = state.windows[WINDOW_ID];
  if (!space || !window || space.ephemeral || window.kind !== 'normal') return;
  if (space.profileId === profileId) return;

  const wasHere = window.spaceId === spaceId;
  const leaves = space.profileId === window.profileId;
  const own = leaves && wasHere ? neighbour(store, spaceId) : null;
  if (own) switchSpace(store, deeds, own);

  // The pages are named before their records go: see `ChromiumTabs.drop`.
  const here = Object.values(state.tabs).filter((tab) => tab.spaceId === spaceId);
  if (leaves && here.length > 0) deeds.drop?.(here.map((tab) => tab.id));

  store.update((draft) => {
    const target = draft.spaces[spaceId];
    if (!target) return;
    target.profileId = profileId;
    draft.profiles[profileId] ??= { id: profileId, name: '', favorites: [], ephemeral: false };
    for (const tab of Object.values(draft.tabs)) {
      if (tab.spaceId !== spaceId) continue;
      if (tab.placement === 'tab') {
        deleteTab(draft, tab.id);
      } else {
        tab.profileId = profileId;
        tab.status = 'asleep';
      }
    }
    const now = draft.windows[WINDOW_ID];
    if (now) {
      delete now.lastActiveBySpace[spaceId];
      if (now.activeTabId && !draft.tabs[now.activeTabId]) now.activeTabId = null;
    }
  });

  if (!leaves || !wasHere) return;
  // What was on screen is shown again, by a window of the profile it now
  // belongs to. Written first: that window is to know the space is its own
  // when it is asked to show it, or it would not go there.
  store.flush();
  const handed = deeds.elsewhere?.(profileId, spaceId);
  if (own) return;
  // The profile's last space: this window has nothing left to show, and
  // closes. Only once the other window is there, though.
  if (!handed) {
    deeds.closeWindow?.();
    return;
  }
  void handed.then((shown) => {
    if (shown) {
      // Unless its profile has got a space while the browser was asked
      // (made here, or given by another window): then it stays, on that.
      const since = ownSpaces(store.state, WINDOW_ID)[0];
      if (!since) deeds.closeWindow?.();
      else if (store.state.windows[WINDOW_ID]?.spaceId === spaceId) {
        switchSpace(store, deeds, since.id);
      }
      return;
    }
    // No window could be had for the space, and this one would be left on a
    // space it cannot show: it takes the space back. What is pinned there is
    // as it was; the pages that were closed stay closed.
    const now = store.state;
    if (now.windows[WINDOW_ID]?.spaceId !== spaceId) return;
    if (now.spaces[spaceId]?.profileId !== profileId) return;
    moveSpaceToProfile(store, deeds, spaceId, window.profileId);
  });
}

/**
 * Sees to it that the window is on a space it can show: one of its profile.
 * It goes to the first such space if it is not. Returns false when there is
 * none, which is for the caller to deal with.
 */
export function settleWindow(store: Store, deeds: SpaceDeeds): boolean {
  const { state } = store;
  const window = state.windows[WINDOW_ID];
  if (window?.kind !== 'normal') return true;
  if (showsSpace(state, WINDOW_ID, window.spaceId)) return true;
  const first = ownSpaces(state, WINDOW_ID)[0];
  if (!first) return false;
  // Not `switchSpace`: where the window is now is nowhere to remember.
  let front: string | null = null;
  store.update((draft) => {
    const target = draft.windows[WINDOW_ID];
    if (!target) return;
    target.spaceId = first.id;
    const remembered = target.lastActiveBySpace[first.id];
    front = remembered !== undefined && first.tabs.includes(remembered) ? remembered : null;
    target.activeTabId = front;
    target.themeEditor = null;
    target.editing = null;
  });
  if (front !== null) deeds.activate(front);
  return true;
}
