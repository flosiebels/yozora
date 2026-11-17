import type { Store } from '@model/state/store';
import { pickSuccessor } from '@model/tabs/successor';
import { dissolveFolder, moveNode } from '@model/tabs/tree';
import type { FolderId, MoveTarget, NodeId, SpaceId, TabId } from '@model/types';
import { WINDOW_ID } from './ids';

/**
 * Arranging the sidebar: which list a tab or folder is in, and where. The
 * lists are the state's, and are edited by the functions in
 * `model/tabs/tree.ts`; Chromium, which has one row of tabs, is not asked. What it is asked for is only this: when the tab in front
 * leaves for another space, the window needs another tab in front.
 */

const newFolderId = (): FolderId => `f_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/**
 * Moves a tab or folder within the sidebar: reorder, pin, unpin, favorite,
 * refile. Returns the tab the window should now have in front, if that
 * changed: `null` for none.
 */
export function moveInSidebar(
  store: Store,
  nodeId: NodeId,
  target: MoveTarget,
): { front: TabId | null } | null {
  let front: { front: TabId | null } | null = null;
  store.update((draft) => {
    if (!moveNode(draft, nodeId, target)) return;
    // A tab that left for another space is no longer what the window on the
    // old space should be showing.
    const moved = draft.tabs[nodeId];
    const window = draft.windows[WINDOW_ID];
    if (!moved?.spaceId || !window) return;
    if (window.activeTabId === nodeId && window.spaceId !== moved.spaceId) {
      window.activeTabId = pickSuccessor(draft, WINDOW_ID, nodeId);
      front = { front: window.activeTabId };
    }
  });
  return front;
}

/** Pins an ordinary tab, or unpins a pinned tab or favorite back into the tab list. */
export function togglePin(store: Store, tabId: TabId): void {
  const { state } = store;
  const tab = state.tabs[tabId];
  const spaceId = tab?.spaceId ?? state.windows[WINDOW_ID]?.spaceId;
  if (!tab || !spaceId) return;
  if (tab.placement === 'tab') moveInSidebar(store, tabId, { list: 'pinned', spaceId });
  else moveInSidebar(store, tabId, { list: 'tabs', spaceId, index: 0 });
}

/** Adds a tab to the favorites, or takes it back out into the tab list. */
export function toggleFavorite(store: Store, tabId: TabId): void {
  const { state } = store;
  const tab = state.tabs[tabId];
  const spaceId = tab?.spaceId ?? state.windows[WINDOW_ID]?.spaceId;
  if (!tab || !spaceId) return;
  if (tab.placement === 'favorite')
    moveInSidebar(store, tabId, { list: 'tabs', spaceId, index: 0 });
  else moveInSidebar(store, tabId, { list: 'favorites' });
}

/** Gives a pinned tab or favorite a name of its own; `null` goes back to the page's title. */
export function renameTab(store: Store, tabId: TabId, title: string | null): void {
  store.update((draft) => {
    const tab = draft.tabs[tabId];
    if (tab?.home) tab.home.title = title?.trim() || null;
  });
}

/** Adds an empty folder to the end of a space's pinned tabs, and returns its id. */
export function createFolder(store: Store, spaceId: SpaceId, name = 'New Folder'): FolderId | null {
  if (!store.state.spaces[spaceId]) return null;
  const id = newFolderId();
  store.update((draft) => {
    draft.folders[id] = { id, spaceId, name, children: [], collapsed: false };
    draft.spaces[spaceId]?.pinned.push(id);
  });
  return id;
}

export function updateFolder(
  store: Store,
  folderId: FolderId,
  changes: { name?: string; collapsed?: boolean },
): void {
  store.update((draft) => {
    const folder = draft.folders[folderId];
    if (!folder) return;
    if (typeof changes.name === 'string' && changes.name.trim()) folder.name = changes.name.trim();
    if (typeof changes.collapsed === 'boolean') folder.collapsed = changes.collapsed;
  });
}

/** Deletes a folder. Its tabs stay, in the place the folder was. */
export function removeFolder(store: Store, folderId: FolderId): void {
  store.update((draft) => dissolveFolder(draft, folderId));
}
