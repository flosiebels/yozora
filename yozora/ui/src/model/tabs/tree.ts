import {
  type BrowserState,
  type FolderId,
  isFolderId,
  MAX_FAVORITES,
  MAX_SPLIT_PANES,
  type MoveTarget,
  type NodeId,
  type SpaceId,
  type SplitId,
  type TabId,
} from '../types';

/**
 * Edits to the sidebar's structure: which list a tab or folder is in, and
 * where. These run inside `store.update`, on an Immer draft, and keep the
 * lists and the records consistent with each other.
 */

/** Removes a tab or folder id from every list that can hold one. */
export function detachNode(state: BrowserState, id: NodeId): void {
  const without = (list: string[]) => {
    const index = list.indexOf(id);
    if (index >= 0) list.splice(index, 1);
  };
  for (const space of Object.values(state.spaces)) {
    without(space.pinned);
    without(space.tabs);
  }
  for (const folder of Object.values(state.folders)) without(folder.children);
  for (const profile of Object.values(state.profiles)) without(profile.favorites);
}

/** Takes a tab out of its split, dissolving the split if one tab would be left. */
export function leaveSplit(state: BrowserState, tabId: TabId): void {
  const tab = state.tabs[tabId];
  const split = tab?.splitId ? state.splits[tab.splitId] : undefined;
  if (tab) tab.splitId = null;
  if (!split) return;

  const index = split.tabIds.indexOf(tabId);
  if (index >= 0) {
    split.tabIds.splice(index, 1);
    split.sizes.splice(index, 1);
  }
  if (split.tabIds.length < 2) {
    for (const remaining of split.tabIds) {
      const other = state.tabs[remaining];
      if (other) other.splitId = null;
    }
    delete state.splits[split.id];
    return;
  }
  // Hand the freed width to the remaining panes proportionally.
  const total = split.sizes.reduce((sum, size) => sum + size, 0) || 1;
  split.sizes = split.sizes.map((size) => size / total);
}

/**
 * Adds a new ordinary tab to a space. Tabs opened from another tab go right
 * below it, so a trail of links stays together; anything else goes to the top.
 */
export function insertTab(
  state: BrowserState,
  tabId: TabId,
  spaceId: SpaceId,
  openerId: TabId | null,
): void {
  const list = state.spaces[spaceId]?.tabs;
  if (!list) return;
  const openerIndex = openerId ? list.indexOf(openerId) : -1;
  list.splice(openerIndex >= 0 ? openerIndex + 1 : 0, 0, tabId);
}

/** Deletes a tab record and every reference to it. */
export function deleteTab(state: BrowserState, tabId: TabId): void {
  if (!state.tabs[tabId]) return;
  leaveSplit(state, tabId);
  detachNode(state, tabId);
  delete state.tabs[tabId];

  for (const window of Object.values(state.windows)) {
    // A peek goes when either it or the tab it floats over does.
    if (window.peek?.tabId === tabId || window.peek?.parentId === tabId) window.peek = null;
    if (window.activeTabId === tabId) window.activeTabId = null;
    for (const [spaceId, remembered] of Object.entries(window.lastActiveBySpace)) {
      if (remembered === tabId) delete window.lastActiveBySpace[spaceId];
    }
  }
  for (const other of Object.values(state.tabs)) {
    if (other.openerId === tabId) other.openerId = null;
  }
}

function insertAt(list: string[], id: string, index: number | undefined): void {
  const position = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  list.splice(position, 0, id);
}

/** Whether `candidate` is `folderId` itself or nested somewhere inside it. */
function isWithinFolder(state: BrowserState, folderId: FolderId, candidate: FolderId): boolean {
  if (folderId === candidate) return true;
  const children = state.folders[folderId]?.children ?? [];
  return children.some((child) => isFolderId(child) && isWithinFolder(state, child, candidate));
}

/**
 * Moves a tab or folder to a new place in the sidebar, changing what kind of
 * tab it is along the way (dropping a tab among the pinned tabs pins it).
 * Returns `false`, changing nothing, if the move is not allowed.
 */
export function moveNode(state: BrowserState, nodeId: NodeId, target: MoveTarget): boolean {
  const tab = state.tabs[nodeId];
  const folder = state.folders[nodeId];
  if (!tab && !folder) return false;

  // Work out the destination list before touching anything.
  if (target.list === 'favorites') {
    if (!tab) return false; // folders cannot be favorites
    const profile = state.profiles[tab.profileId];
    if (!profile) return false;
    const isNew = !profile.favorites.includes(nodeId);
    if (isNew && profile.favorites.length >= MAX_FAVORITES) return false;

    leaveSplit(state, nodeId);
    detachNode(state, nodeId);
    insertAt(profile.favorites, nodeId, target.index);
    tab.placement = 'favorite';
    tab.spaceId = null;
    tab.home ??= { url: tab.url, title: null, pageTitle: tab.title, favicon: tab.favicon };
    return true;
  }

  const space = state.spaces[target.spaceId];
  if (!space) return false;
  // A tab's page belongs to its profile, and cannot follow the tab into a
  // space of another.
  const from = tab ? tab.profileId : state.spaces[folder?.spaceId ?? '']?.profileId;
  if (from !== space.profileId) return false;

  if (target.list === 'tabs') {
    if (!tab) return false; // folders live among the pinned tabs only
    // Dragging a tab out of a split takes it out of the split.
    leaveSplit(state, nodeId);
    detachNode(state, nodeId);
    insertAt(space.tabs, nodeId, target.index);
    tab.placement = 'tab';
    tab.spaceId = space.id;
    tab.home = null;
    return true;
  }

  const parent = target.folderId ? state.folders[target.folderId] : undefined;
  if (target.folderId && (!parent || parent.spaceId !== space.id)) return false;
  // A folder cannot be put inside itself.
  if (folder && target.folderId && isWithinFolder(state, folder.id, target.folderId)) return false;

  if (tab) leaveSplit(state, nodeId);
  detachNode(state, nodeId);
  insertAt(parent ? parent.children : space.pinned, nodeId, target.index);
  if (tab) {
    tab.placement = 'pinned';
    tab.spaceId = space.id;
    tab.home ??= { url: tab.url, title: null, pageTitle: tab.title, favicon: tab.favicon };
  } else if (folder) {
    setFolderSpace(state, folder.id, space.id);
  }
  return true;
}

/** Re-homes a folder and everything in it when it moves to another space. */
function setFolderSpace(state: BrowserState, folderId: FolderId, spaceId: SpaceId): void {
  const folder = state.folders[folderId];
  if (!folder) return;
  folder.spaceId = spaceId;
  for (const child of folder.children) {
    if (isFolderId(child)) setFolderSpace(state, child, spaceId);
    else {
      const tab = state.tabs[child];
      if (tab) tab.spaceId = spaceId;
    }
  }
}

/** Removes a folder, leaving its contents where the folder was. */
export function dissolveFolder(state: BrowserState, folderId: FolderId): void {
  const folder = state.folders[folderId];
  if (!folder) return;
  const containers = [
    ...Object.values(state.spaces).map((space) => space.pinned),
    ...Object.values(state.folders).map((other) => other.children),
  ];
  for (const list of containers) {
    const index = list.indexOf(folderId);
    if (index >= 0) list.splice(index, 1, ...folder.children);
  }
  delete state.folders[folderId];
}

/**
 * Puts `addId` beside `anchorId`, creating a split or growing the one the
 * anchor is already in. Both must be ordinary tabs of the same space; the
 * added tab is moved next to the anchor in the list so the split reads as one
 * group in the sidebar. Returns `false`, changing nothing, if it cannot be done.
 */
export function splitTabs(
  state: BrowserState,
  anchorId: TabId,
  addId: TabId,
  side: 'left' | 'right',
  newSplitId: SplitId,
): boolean {
  const anchor = state.tabs[anchorId];
  const added = state.tabs[addId];
  if (!anchor || !added || anchorId === addId) return false;
  if (anchor.placement !== 'tab' || added.placement !== 'tab') return false;
  if (!anchor.spaceId || anchor.spaceId !== added.spaceId) return false;
  const list = state.spaces[anchor.spaceId]?.tabs;
  if (!list) return false;

  const existing = anchor.splitId ? state.splits[anchor.splitId] : undefined;
  if (existing && existing.tabIds.length >= MAX_SPLIT_PANES) return false;

  leaveSplit(state, addId);
  const split = existing ?? { id: newSplitId, tabIds: [anchorId], sizes: [1] };
  state.splits[split.id] = split;
  anchor.splitId = split.id;

  const position = split.tabIds.indexOf(anchorId) + (side === 'right' ? 1 : 0);
  split.tabIds.splice(position, 0, addId);
  split.sizes = split.tabIds.map(() => 1 / split.tabIds.length);
  added.splitId = split.id;

  // Keep the members together in the list, in pane order. The group stays
  // where it already was (where the anchor is); the added tab comes to it.
  const resident = split.tabIds.filter((id) => id !== addId);
  const start = Math.min(...resident.map((id) => list.indexOf(id)).filter((i) => i >= 0));
  const before = list.slice(0, start).filter((id) => !split.tabIds.includes(id)).length;
  const others = list.filter((id) => !split.tabIds.includes(id));
  others.splice(before, 0, ...split.tabIds);
  list.splice(0, list.length, ...others);
  return true;
}

/** Ends a split; its tabs stay where they are as separate tabs. */
export function dissolveSplit(state: BrowserState, splitId: SplitId): void {
  const split = state.splits[splitId];
  if (!split) return;
  for (const tabId of split.tabIds) {
    const tab = state.tabs[tabId];
    if (tab) tab.splitId = null;
  }
  delete state.splits[splitId];
}
