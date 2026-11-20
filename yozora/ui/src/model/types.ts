/**
 * The browser's data model.
 *
 * `BrowserState` is the single state tree. It lives in the shell page's host
 * and is mirrored, by patches, into each of the window's pages. Everything
 * here must be plain JSON: no classes, no Maps, no functions.
 */

import { type AppIconName, DEFAULT_APP_ICON } from './app-icons';
import type { ArchivedTab } from './archive';
import type { LinkRoute } from './routes';
import type { WhiteboardSummary } from './whiteboard';

export type TabId = string;
export type SpaceId = string;
export type FolderId = string;
export type ProfileId = string;
export type WindowId = string;
export type SplitId = string;
export type DownloadId = string;

/** A sidebar entry that can be ordered: a tab or a folder. */
export type NodeId = TabId | FolderId;

const FOLDER_PREFIX = 'f_';
export const isFolderId = (id: NodeId): id is FolderId => id.startsWith(FOLDER_PREFIX);

// ─── Tabs ────────────────────────────────────────────────────────────────────

/**
 * Where a tab lives in the sidebar.
 * - `favorite`: a tile in the grid at the top, shared by every space of a profile
 * - `pinned`:   kept in a space above the divider; survives "clear"
 * - `tab`:      an ordinary tab below the divider
 * - `peek`:     a temporary preview floating over another tab; not in the sidebar
 */
export type TabPlacement = 'favorite' | 'pinned' | 'tab' | 'peek';

/**
 * - `asleep`:  no web contents exists; the tab is only a record until shown
 * - `loading`: navigating
 * - `ready`:   loaded
 * - `crashed`: the process showing the page died
 */
export type TabStatus = 'asleep' | 'loading' | 'ready' | 'crashed';

export interface TabError {
  code: number;
  description: string;
  /** The URL that failed, which stays in the address field. */
  url: string;
}

/** The page a pinned tab or favorite belongs to, and how it looked when last there. */
export interface TabHome {
  url: string;
  /** A name the user gave the tab; `null` shows the page's own title. */
  title: string | null;
  /** The home page's title and icon, restored when the tab is reset. */
  pageTitle: string;
  favicon: string | null;
}

export interface Tab {
  id: TabId;
  profileId: ProfileId;
  /** `null` for favorites, which belong to the profile rather than one space. */
  spaceId: SpaceId | null;
  placement: TabPlacement;
  url: string;
  title: string;
  /** URL of the page's icon as reported by the page; rendered through the favicon proxy. */
  favicon: string | null;
  status: TabStatus;
  canGoBack: boolean;
  canGoForward: boolean;
  audible: boolean;
  muted: boolean;
  /**
   * The page is doing something that closing it would end, other than
   * sounding: recording from the camera or the microphone, sharing the
   * screen or a tab, showing a picture in picture, or talking to a
   * connected device. As the browser says in what it calls a tab's alerts.
   */
  inUse: boolean;
  /** The page looks like an article: a reader view can be offered for it. */
  readable: boolean;
  /** The page is showing its reader view. */
  reading: boolean;
  /**
   * The page has made a sound and is playing, or was and is paused. `null` for
   * a page that never has, and again when the tab goes elsewhere.
   */
  media: 'playing' | 'paused' | null;
  /** For favorites and pinned tabs: the page they return to. */
  home: TabHome | null;
  /** The tab that opened this one, used to place it and to pick a successor on close. */
  openerId: TabId | null;
  splitId: SplitId | null;
  error: TabError | null;
  /** Requests blocked by the ad blocker on the current page. */
  blockedCount: number;
  /**
   * The content blocker is at work on the page. `false` on a page of a site
   * the user has had it leave alone.
   */
  blocking: boolean;
  /**
   * The tab's profile has a bookmark for the page it is showing. Kept current
   * by the bookmark service, so the star never has to ask.
   */
  bookmarked: boolean;
  zoom: number;
  createdAt: number;
  lastActiveAt: number;
}

/** Tabs shown side by side. Member tabs are adjacent in their sidebar list. */
export interface Split {
  id: SplitId;
  tabIds: TabId[];
  /** Fraction of the width each pane takes; sums to 1. */
  sizes: number[];
}

// ─── Spaces, folders, profiles ───────────────────────────────────────────────

export interface SpaceTheme {
  /** Gradient stops as `#rrggbb`. Empty means the neutral, uncoloured look. */
  colors: string[];
  /** How strongly the colours cover the window's translucency, 0–1. */
  opacity: number;
  /** Film grain strength, 0–1. */
  grain: number;
}

export interface Space {
  id: SpaceId;
  name: string;
  /** An emoji, or the name of a built-in icon. */
  icon: string;
  profileId: ProfileId;
  theme: SpaceTheme;
  /** Pinned tabs and folders, top to bottom. */
  pinned: NodeId[];
  /** Ordinary tabs, top to bottom. */
  tabs: TabId[];
  /** Belongs to a private window: never persisted, closed with the window. */
  ephemeral: boolean;
}

export interface Folder {
  id: FolderId;
  spaceId: SpaceId;
  name: string;
  children: NodeId[];
  collapsed: boolean;
}

/**
 * A separate browsing identity: own cookies, storage, permissions and
 * history. One of the browser's profiles; its id says which (see
 * `@model/profiles`).
 */
export interface Profile {
  id: ProfileId;
  name: string;
  /** Favorite tabs, in grid order. */
  favorites: TabId[];
  /** In-memory only (private browsing). */
  ephemeral: boolean;
}

/**
 * A place in the sidebar to put a tab or folder. `index` counts positions in
 * the destination list once the moved item has been taken out; omitted, the
 * item goes to the end.
 */
export type MoveTarget =
  | { list: 'favorites'; index?: number }
  | { list: 'pinned'; spaceId: SpaceId; folderId?: FolderId | null; index?: number }
  | { list: 'tabs'; spaceId: SpaceId; index?: number };

/** The most favorites a profile can have; the grid is meant to stay glanceable. */
export const MAX_FAVORITES = 12;

// ─── Windows ─────────────────────────────────────────────────────────────────

/**
 * - `normal`:  an ordinary window, on the user's spaces
 * - `private`: on a profile and a space that exist only until it closes;
 *              it has no sidebar, but a little window's bar under a row of tabs
 * - `little`:  a small window for one page that arrived from elsewhere, on a
 *              space of its own that goes with it; the page can be kept by
 *              sending it to the space the window was opened from
 */
export type WindowKind = 'normal' | 'private' | 'little';

export interface SidebarState {
  width: number;
  /** Compact mode: the sidebar is hidden and the page takes the whole window. */
  hidden: boolean;
  /** While hidden, the sidebar is temporarily floating over the page. */
  floating: boolean;
}

/**
 * - `new-tab`:  open what is chosen in a new tab
 * - `edit-url`: replace the current tab's page
 * - `split`:    open what is chosen beside the current tab
 */
export type CommandBarMode = 'new-tab' | 'edit-url' | 'split';

/** The most pages a split can show side by side. */
export const MAX_SPLIT_PANES = 4;

export interface CommandBarState {
  mode: CommandBarMode;
  /** Text the field starts with (the current URL when editing). */
  initialText: string;
}

/** A brief confirmation that fades by itself ("Copied URL"). */
export interface Toast {
  id: string;
  message: string;
}

/**
 * Something the browser has to say about the page in front, with the answers
 * it offers: that an extension is debugging the tab, that a setting takes
 * effect after a reload. Chromium would show it as a bar across the top of
 * the page; here it is a card over the page.
 */
export interface Notice {
  /** The browser's name for it, among the notices of its tab. */
  id: string;
  tabId: TabId;
  /** What it says, at a length that fits its card. */
  message: string;
  /** What it says, whole: for the tooltip, where the card's text was cut. */
  full: string;
  /** What the button that agrees says; empty when there is none. */
  accept: string;
  /** What the button that declines says; empty when there is none. */
  cancel: string;
  /** What its link ("Learn more") says; empty when it has none. */
  link: string;
  /** It can be put away without being answered. */
  closeable: boolean;
}

/**
 * The id of the uBlock Origin that comes with the browser (in the browser's
 * source: `yozora::kUBlockOriginId`).
 */
export const UBLOCK_ORIGIN_ID = 'ncmpilanfjcjfimkboaofipndnpjhnii';

/**
 * Why an extension's panel is not open any more: a button of the sidebar was
 * pressed for it (`button`); the window was used, which puts a panel away,
 * and a press that did that is heard of about then (`window`); or anything
 * else (`other`: by itself, with a key, with its tab).
 */
export type PanelGone = 'button' | 'window' | 'other';

/**
 * The button of an extension, as a toolbar would show it for the tab in
 * front. The browser draws it; the sidebar shows the picture.
 */
export interface ExtensionButton {
  id: string;
  /** What the button is for, as its tooltip says it. */
  title: string;
  /** The button's picture, badge and all, as a `data:` address; empty if it has none. */
  icon: string;
  /** The extension has something to do on the page in front. */
  enabled: boolean;
  /** Pressing the button opens a panel of the extension's. */
  hasPanel: boolean;
  /** That panel is open now. */
  open: boolean;
}

/**
 * What an address bar shows beside the address about the page in front:
 * that it was kept from opening windows, that it is using the camera or the
 * microphone, that it is shown larger or smaller than its site made it.
 */
export interface TabIndicators {
  popupsBlocked: boolean;
  camera: boolean;
  microphone: boolean;
  /** In percent; 100 is as the site made it. */
  zoom: number;
  /**
   * The page is shown at another size than the user's usual one, which is
   * theirs to set in the browser's settings and need not be 100 percent.
   */
  zoomed: boolean;
}

export const NO_INDICATORS: TabIndicators = {
  popupsBlocked: false,
  camera: false,
  microphone: false,
  zoom: 100,
  zoomed: false,
};

/** A page previewed over the tab it was opened from, without leaving that tab. */
export interface PeekState {
  /** The preview itself: a tab with placement `peek`, not listed in the sidebar. */
  tabId: TabId;
  /** The tab it floats over. */
  parentId: TabId;
}

/** Find-in-page for the tab on screen. */
export interface FindState {
  tabId: TabId;
  query: string;
  /** Number of matches on the page, and which one is highlighted (1-based; 0 for none). */
  matches: number;
  current: number;
  /** Bumped whenever the bar is asked for again, so it re-focuses its field. */
  focusRequest: number;
  /**
   * Bumped whenever `query` is replaced from outside the bar (by the text
   * the whole machine is looking for), so the bar shows it in its field.
   */
  replaced: number;
}

/** Something in the sidebar whose name is being edited in place. */
export interface EditTarget {
  type: 'space' | 'tab' | 'folder';
  id: string;
}

export interface WindowState {
  id: WindowId;
  kind: WindowKind;
  /** For a little window: the space its page goes to when it is kept. */
  origin: SpaceId | null;
  /**
   * The profile the window belongs to, as the browser says. It shows the
   * pages of this profile's spaces only: see `@model/profiles`.
   */
  profileId: ProfileId;
  spaceId: SpaceId;
  /** The tab on screen (the focused pane, when it is part of a split). */
  activeTabId: TabId | null;
  tabsRead: boolean;
  /** The last active tab of each space, restored when switching back. */
  lastActiveBySpace: Record<SpaceId, TabId>;
  sidebar: SidebarState;
  /** Content size in CSS pixels; lets every page run the same layout as the host. */
  width: number;
  height: number;
  focused: boolean;
  fullscreen: boolean;
  /** A page asked for fullscreen (video): chrome is hidden entirely. */
  pageFullscreen: boolean;
  commandBar: CommandBarState | null;
  /** The sidebar item being renamed, if any. */
  editing: EditTarget | null;
  find: FindState | null;
  /** A link being previewed in a card over its page. */
  peek: PeekState | null;
  /** The space whose theme is being edited, while the editor is open. */
  themeEditor: SpaceId | null;
  /** The tab a part of whose page is being picked out for a whiteboard. */
  capture: TabId | null;
  /** ⌘Q was pressed: the window asks whether to quit, or only close the tab in front. */
  quitAsked: boolean;
  /** Where the link under the pointer leads; empty when it is over none. */
  hoveredUrl: string;
  toasts: Toast[];
  /** What the browser has to say about the tab in front. */
  notices: Notice[];
  /** The buttons of extensions, as they are for the tab in front. */
  extensionButtons: ExtensionButton[];
  /** Why the extension's panel that was open last is not open any more. */
  extensionPanelGone: PanelGone;
  /** What an address bar would show about the page in front. */
  indicators: TabIndicators;
}

// ─── Downloads ───────────────────────────────────────────────────────────────

export type DownloadStatus = 'progressing' | 'completed' | 'cancelled' | 'failed';

/** A file the browser has fetched, or is fetching. The browser keeps them; this is what is shown. */
export interface Download {
  id: DownloadId;
  filename: string;
  status: DownloadStatus;
  receivedBytes: number;
  /** 0 when the server has not said how much there is. */
  totalBytes: number;
  /** It is all there, and still where it was put. */
  canOpen: boolean;
}

// ─── Settings ────────────────────────────────────────────────────────────────

export interface Settings {
  /** Id of an entry in the search engine list. */
  searchEngine: string;
  /**
   * The command bar asks the search engine what to suggest while something
   * is typed. This is the browser's own setting, read from it and written
   * to it.
   */
  searchSuggestions: boolean;
  /**
   * Links from other programs open in a small window of their own, to be
   * kept or closed, instead of as a tab. A site with a route still goes to
   * its space.
   */
  littleWindows: boolean;
  /**
   * The extensions whose buttons are kept in a row under the address field,
   * by id. The others are in the menu behind the puzzle piece in the field.
   */
  pinnedExtensions: string[];
  /**
   * ⌘Q asks first whether to quit or only close the tab in front. This is
   * the browser's own setting, read from it and written to it.
   */
  confirmToQuit: boolean;
  /**
   * The browser looks for a newer version of itself when it starts and
   * every hour, and fetches what it finds. The browser's own setting, read
   * from it and written to it. It does something only in a build that
   * updates itself: see `SystemInfo.updatesItself`.
   */
  automaticUpdates: boolean;
  /**
   * The icon chosen for the app, shown in the Dock while it runs. Kept by
   * the browser, read from it and written to it.
   */
  appIcon: AppIconName;
  /**
   * The first-run page has been seen, here or in an earlier run. Until then
   * nothing is fetched that the user did not ask for: no newer block lists, no
   * look for a newer Chromium.
   */
  welcomed: boolean;
  /**
   * Where links from other programs open, by site. Changed only through the
   * page commands made for it, which check what they are given.
   */
  linkRoutes: LinkRoute[];
  shields: {
    /** Fetch newer block lists once a day. Off: the lists the build came with stay. */
    updateLists: boolean;
    /**
     * The blocker has said how it has that. It cannot while it is still
     * starting, and until then `updateLists` is only what is usual.
     */
    known: boolean;
  };
  tabs: {
    /**
     * Ordinary tabs that have not been looked at for this many hours are
     * closed and kept in the archive; 0 for never. One of
     * `ARCHIVE_AFTER_HOURS`. Yozora's own setting, kept with the sidebar.
     */
    archiveAfterHours: number;
  };
}

// ─── Root ────────────────────────────────────────────────────────────────────

export interface SystemInfo {
  platform: 'darwin' | 'win32' | 'linux';
  /** The OS (or the appearance setting) currently asks for dark UI. */
  dark: boolean;
  /** The system accent colour as `#rrggbb`, where the OS has one. */
  accentColor: string | null;
  appVersion: string;
  chromeVersion: string;
  /** When this build was made, in milliseconds since 1970; `null` until the browser has said. */
  builtAt: number | null;
  /**
   * This build keeps itself up to date: it was packaged with the address of
   * a feed of newer versions. A build made for one Mac does not. Optional so
   * that a test's hand-written state need not say.
   */
  updatesItself?: boolean;
  /**
   * Yozora is the system's default browser. The host always sets it (false in
   * development); it is optional so that a test's hand-written state need not.
   */
  defaultBrowser?: boolean;
}

export interface BrowserState {
  system: SystemInfo;
  settings: Settings;
  profiles: Record<ProfileId, Profile>;
  spaces: Record<SpaceId, Space>;
  /** Order of non-ephemeral spaces in the switcher. */
  spaceOrder: SpaceId[];
  folders: Record<FolderId, Folder>;
  tabs: Record<TabId, Tab>;
  splits: Record<SplitId, Split>;
  windows: Record<WindowId, WindowState>;
  downloads: Record<DownloadId, Download>;
  /** Newest first. */
  downloadOrder: DownloadId[];
  /** Tabs closed for the user because they had gone unvisited; newest first. */
  archived: ArchivedTab[];
  /** The whiteboards there are, last changed first. What is on one, its page asks for. */
  whiteboards: WhiteboardSummary[];
}

export const DEFAULT_PROFILE_ID: ProfileId = 'default';

export const DEFAULT_SETTINGS: Settings = {
  searchEngine: 'duckduckgo',
  // What is typed is not sent anywhere until the user says it may be.
  searchSuggestions: false,
  littleWindows: false,
  pinnedExtensions: [],
  confirmToQuit: true,
  automaticUpdates: true,
  appIcon: DEFAULT_APP_ICON,
  welcomed: false,
  linkRoutes: [],
  shields: { updateLists: true, known: false },
  // A day: long enough that a tab closed for the user was not being used.
  tabs: { archiveAfterHours: 24 },
};

export const DEFAULT_THEME: SpaceTheme = { colors: [], opacity: 0.5, grain: 0 };
