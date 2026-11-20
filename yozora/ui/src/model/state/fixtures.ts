/** Builders for unit tests. Not used by the app. */

import {
  type BrowserState,
  DEFAULT_SETTINGS,
  NO_INDICATORS,
  type Tab,
  type TabPlacement,
  type WindowState,
} from '../types';
import { createEmptyState } from './initial';

export function makeState(): BrowserState {
  // Tests mutate the result directly, so hand out an unfrozen deep copy.
  return structuredClone(
    createEmptyState(
      {
        platform: 'darwin',
        dark: false,
        accentColor: null,
        appVersion: '0',
        chromeVersion: '0',
        builtAt: null,
      },
      DEFAULT_SETTINGS,
    ),
  );
}

/** Adds a tab to its space — the first one by default — or to the profile's favorites. */
export function addTab(
  state: BrowserState,
  id: string,
  overrides: Partial<Tab> & { placement?: TabPlacement } = {},
): Tab {
  const spaceId = state.spaceOrder[0] as string;
  const placement = overrides.placement ?? 'tab';
  const tab: Tab = {
    id,
    profileId: 'default',
    spaceId: placement === 'favorite' ? null : spaceId,
    placement,
    url: `https://example.com/${id}`,
    title: id,
    favicon: null,
    status: 'ready',
    canGoBack: false,
    canGoForward: false,
    audible: false,
    inUse: false,
    media: null,
    readable: false,
    reading: false,
    muted: false,
    home: null,
    openerId: null,
    splitId: null,
    error: null,
    blockedCount: 0,
    blocking: true,
    bookmarked: false,
    zoom: 1,
    createdAt: 0,
    lastActiveAt: 0,
    ...overrides,
  };
  state.tabs[id] = tab;
  const space = state.spaces[tab.spaceId ?? spaceId];
  if (placement === 'tab') space?.tabs.push(id);
  else if (placement === 'pinned') space?.pinned.push(id);
  else if (placement === 'favorite') state.profiles.default?.favorites.push(id);
  return tab;
}

export function addWindow(state: BrowserState, id: string, activeTabId: string | null = null) {
  const window: WindowState = {
    id,
    kind: 'normal',
    origin: null,
    profileId: 'default',
    spaceId: state.spaceOrder[0] as string,
    activeTabId,
    tabsRead: true,
    lastActiveBySpace: {},
    sidebar: { width: 240, hidden: false, floating: false },
    width: 1200,
    height: 800,
    focused: true,
    fullscreen: false,
    pageFullscreen: false,
    commandBar: null,
    editing: null,
    find: null,
    peek: null,
    themeEditor: null,
    capture: null,
    quitAsked: false,
    hoveredUrl: '',
    toasts: [],
    notices: [],
    extensionButtons: [],
    extensionPanelGone: 'other',
    indicators: NO_INDICATORS,
  };
  state.windows[id] = window;
  return window;
}
