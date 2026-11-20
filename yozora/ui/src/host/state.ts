import { LAYOUT } from '@model/layout';
import {
  type BrowserState,
  DEFAULT_PROFILE_ID,
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  NO_INDICATORS,
  type Space,
  type Tab,
  type WindowState,
} from '@model/types';
import { SPACE_ID, WINDOW_ID } from './ids';

export { SPACE_ID, WINDOW_ID };

/**
 * The state the interface is drawn from, before anything is known of the
 * window: one profile, one space, no tabs. `tabs.ts` fills in the tabs.
 */
export function createStartingState(): BrowserState {
  const space: Space = {
    id: SPACE_ID,
    name: 'Personal',
    icon: '🌙',
    profileId: DEFAULT_PROFILE_ID,
    // No colour of its own: dark or light as the system is.
    theme: DEFAULT_THEME,
    pinned: [],
    tabs: [],
    ephemeral: false,
  };
  const window: WindowState = {
    id: WINDOW_ID,
    kind: 'normal',
    origin: null,
    profileId: DEFAULT_PROFILE_ID,
    spaceId: SPACE_ID,
    activeTabId: null,
    tabsRead: false,
    lastActiveBySpace: {},
    sidebar: { width: LAYOUT.sidebarDefaultWidth, hidden: false, floating: false },
    width: globalThis.innerWidth,
    height: globalThis.innerHeight,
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
  return {
    system: {
      platform: 'darwin',
      dark: globalThis.matchMedia('(prefers-color-scheme: dark)').matches,
      accentColor: null,
      appVersion: '',
      chromeVersion: /Chrome\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '',
      builtAt: null,
    },
    settings: DEFAULT_SETTINGS,
    profiles: {
      [DEFAULT_PROFILE_ID]: {
        id: DEFAULT_PROFILE_ID,
        name: 'Personal',
        favorites: [],
        ephemeral: false,
      },
    },
    spaces: { [SPACE_ID]: space },
    spaceOrder: [SPACE_ID],
    folders: {},
    tabs: {},
    splits: {},
    windows: { [WINDOW_ID]: window },
    downloads: {},
    downloadOrder: [],
    archived: [],
    whiteboards: [],
  };
}

/** A tab record for a tab of the window, with everything not yet known left plain. */
export function createTabRecord(id: string, now: number): Tab {
  return {
    id,
    profileId: DEFAULT_PROFILE_ID,
    spaceId: SPACE_ID,
    placement: 'tab',
    url: '',
    title: '',
    favicon: null,
    status: 'ready',
    canGoBack: false,
    canGoForward: false,
    audible: false,
    muted: false,
    inUse: false,
    readable: false,
    reading: false,
    media: null,
    home: null,
    openerId: null,
    splitId: null,
    error: null,
    blockedCount: 0,
    blocking: true,
    bookmarked: false,
    zoom: 1,
    createdAt: now,
    lastActiveAt: now,
  };
}
