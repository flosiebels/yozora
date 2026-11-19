/**
 * Pure questions about `BrowserState`, shared by the host and the interface so both
 * always give the same answer.
 */

import { computeLayout, LAYOUT, type Layout, littleFieldRect, type Rect } from './layout';
import type { BrowserState, Space, Tab, TabId, WindowId } from './types';
import { OWN_PAGES, ownPageOf } from './url';

/** The tabs on screen in a window: one, or every member of the active split. */
export function visibleTabIds(state: BrowserState, windowId: WindowId): TabId[] {
  const window = state.windows[windowId];
  const active = window?.activeTabId ? state.tabs[window.activeTabId] : undefined;
  if (!active) return [];
  const split = active.splitId ? state.splits[active.splitId] : undefined;
  if (!split) return [active.id];
  return split.tabIds.filter((id) => state.tabs[id] !== undefined);
}

// Stable references, so a selector returning these never looks "changed".
const NO_PANES: number[] = [];
const ONE_PANE: number[] = [1];

/** Width fractions of the visible panes, in the same order as `visibleTabIds`. */
export function paneSizes(state: BrowserState, windowId: WindowId): number[] {
  const window = state.windows[windowId];
  const active = window?.activeTabId ? state.tabs[window.activeTabId] : undefined;
  if (!active) return NO_PANES;
  const split = active.splitId ? state.splits[active.splitId] : undefined;
  return split ? split.sizes : ONE_PANE;
}

export function layoutOf(state: BrowserState, windowId: WindowId): Layout | null {
  const window = state.windows[windowId];
  if (!window) return null;
  return computeLayout({
    width: window.width,
    height: window.height,
    sidebarWidth: window.sidebar.width,
    // A little window has no sidebar, whatever was last chosen for windows.
    sidebarHidden: window.sidebar.hidden || window.kind === 'little',
    pageFullscreen: window.pageFullscreen,
    paneSizes: paneSizes(state, windowId),
    topBar: window.kind === 'little' ? LAYOUT.littleBarHeight : 0,
  });
}

/** Whether dragging the top of the page moves the window. */
export function pageTopMovesWindow(state: BrowserState, windowId: WindowId): boolean {
  const window = state.windows[windowId];
  if (!window) return false;
  if (window?.kind === 'little') return false;
  return !window.fullscreen && !window.pageFullscreen && !window.peek;
}

export function activeTab(state: BrowserState, windowId: WindowId): Tab | undefined {
  const id = state.windows[windowId]?.activeTabId;
  return id ? state.tabs[id] : undefined;
}

/**
 * Where the address field is in the bar of a little window; `null` in a
 * window of any other kind. It makes room for the button that keeps the
 * page, which is there when there is a page to keep.
 */
export function littleFieldOf(state: BrowserState, windowId: WindowId): Rect | null {
  const window = state.windows[windowId];
  if (window?.kind !== 'little') return null;
  return littleFieldRect(window.width, activeTab(state, windowId) !== undefined);
}

/**
 * Whether the sidebar floats over the page right now. Only a hidden sidebar
 * floats: when the pointer asked for it, or for as long as no tab is in
 * front, so that an empty window is never without its sidebar.
 */
export function sidebarFloating(state: BrowserState, windowId: WindowId): boolean {
  const window = state.windows[windowId];
  if (!window?.sidebar.hidden || window.kind === 'little') return false;
  return window.sidebar.floating || activeTab(state, windowId) === undefined;
}

export function activeSpace(state: BrowserState, windowId: WindowId): Space | undefined {
  const id = state.windows[windowId]?.spaceId;
  return id ? state.spaces[id] : undefined;
}

/** The window currently showing a tab — in a pane or as a peek — if any. */
export function windowShowing(state: BrowserState, tabId: TabId): WindowId | undefined {
  for (const window of Object.values(state.windows)) {
    if (window.peek?.tabId === tabId) return window.id;
    if (visibleTabIds(state, window.id).includes(tabId)) return window.id;
  }
  return undefined;
}

/** Every tab under a list of sidebar nodes, folders flattened, in visual order. */
export function tabsUnder(state: BrowserState, nodes: readonly string[]): TabId[] {
  const result: TabId[] = [];
  for (const id of nodes) {
    const folder = state.folders[id];
    if (folder) result.push(...tabsUnder(state, folder.children));
    else if (state.tabs[id]) result.push(id);
  }
  return result;
}

/** Every tab reachable from a space: its favorites, pinned tabs and ordinary tabs. */
export function tabsOfSpace(state: BrowserState, space: Space): TabId[] {
  const favorites = state.profiles[space.profileId]?.favorites ?? [];
  return [...favorites, ...tabsUnder(state, space.pinned), ...space.tabs];
}

/** What a tab is called in the sidebar: the name the user gave it, or the page's title. */
export function tabTitle(tab: Tab): string {
  if (tab.home?.title) return tab.home.title;
  // One of Yozora's own pages goes by its name, also while it has no page
  // loaded to say so (a tab brought back by a restart is its address until
  // it is looked at).
  const own = ownPageOf(tab.url);
  return own ? OWN_PAGES[own] : tab.title;
}

/** Whether two addresses are the same page, ignoring the fragment and a trailing slash. */
export function isSamePage(a: string, b: string): boolean {
  const normalize = (url: string) => url.replace(/#.*$/, '').replace(/\/$/, '');
  return normalize(a) === normalize(b);
}

/** Whether a pinned tab or favorite has wandered off the page it is pinned to. */
export function isAwayFromHome(tab: Tab): boolean {
  if (!tab.home || tab.status === 'asleep') return false;
  return !isSamePage(tab.url, tab.home.url);
}
