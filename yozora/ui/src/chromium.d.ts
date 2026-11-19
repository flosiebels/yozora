/**
 * The scripts the browser hands Yozora's pages for talking to it.
 *
 * These modules are generated when Chromium is built, from its interface
 * definitions, and served next to the page (chrome://yozora-shell/…). They
 * are not bundled: the page imports them by address when it runs. Here they
 * have names (`chromium:…`), which the build turns into those addresses; see
 * `CHROMIUM_MODULES` in `vite.config.ts`. Only what Yozora uses of
 * them is described.
 */

declare module 'chromium:tabs' {
  /** `tabs.mojom.TabAlertState`: only the two the interface shows are named. */
  export type TabAlertState = number;

  export interface ChromiumTab {
    /** Opaque, and stable for as long as the tab lives. */
    id: string;
    title: string;
    /** Addresses cross as plain text. */
    url: string;
    /** The icon as a `data:` address; empty when the page has none. */
    favicon: { dataUrl: string };
    alertStates: TabAlertState[];
    /** 0 none, 1 waiting, 2 loading, 3 error. */
    networkState: number;
    isActive: boolean;
    isSelected: boolean;
    isBlocked: boolean;
  }

  export interface SplitTab {
    id: string;
    /** `splitRatio`: the part of the width the first of the two takes. */
    data: { splitRatio: number };
  }

  /** A node of the tab strip's tree: exactly one of the fields is set. */
  export interface NodeData {
    tab?: ChromiumTab;
    tabStrip?: { id: string };
    pinnedTabs?: { id: string };
    unpinnedTabs?: { id: string };
    tabGroup?: { id: string };
    splitTab?: SplitTab;
    window?: { id: string };
  }

  export interface Container {
    data: NodeData;
    children: Container[];
  }

  export interface Position {
    path: { components: { id: string; type: number }[] };
    index: number;
  }

  export interface TabsEvent {
    tabsCreatedEvent?: { tabs: { tab: ChromiumTab; position: Position }[] };
    nodesClosedEvent?: { nodeIds: string[] };
    nodeMovedEvent?: { id: string; from: Position; to: Position };
    dataChangedEvent?: {
      tab?: { data: ChromiumTab };
      tabGroup?: unknown;
      splitTab?: { data: SplitTab };
    };
    collectionCreatedEvent?: { position: Position; collection: Container };
  }

  /** The end of a pipe that tab events arrive on; handed to a `TabsObserverReceiver`. */
  export interface TabsObserverPendingReceiver {
    handle: unknown;
  }

  export interface TabsSnapshot {
    tabStrip: Container;
    stream: TabsObserverPendingReceiver;
  }

  export interface TabStripServiceRemote {
    $: { close(): void };
    /** Answers once for a connection; see `ChromiumTabs`. */
    getTabs(): Promise<TabsSnapshot>;
    createTabAt(position: Position | null, url: string | null): Promise<ChromiumTab>;
    closeNodes(ids: string[]): Promise<unknown>;
    activateTab(id: string): Promise<unknown>;
    moveNode(id: string, position: Position): Promise<unknown>;
  }

  /** `getRemote` makes a new connection each time it is called. */
  export const TabStripService: { getRemote(): TabStripServiceRemote };

  export class TabsObserverReceiver {
    constructor(observer: { onTabEvents(events: TabsEvent[]): void });
    $: { bindHandle(handle: unknown): void; close(): void };
  }
}

declare module 'chromium:tab-menus' {
  export interface TabStripUIControllerRemote {
    showTabContextMenu(id: string, location: { x: number; y: number }): Promise<unknown>;
  }
  export const TabStripUIController: { getRemote(): TabStripUIControllerRemote };
}

declare module 'chromium:shell-interface' {
  /** The commands of a browser window the shell may run (`yozora.mojom.Command`). */
  export enum Command {
    kBack,
    kForward,
    kReload,
    kStop,
    kNewWindow,
    kNewPrivateWindow,
    kShowHistory,
    kShowDownloads,
    kShowBookmarks,
    kShowSettings,
    kShowExtensions,
    kReopenTab,
    kDuplicateTab,
    kCloseWindow,
    kReloadIgnoringCache,
    kFind,
    kFindNext,
    kFindPrevious,
    kZoomIn,
    kZoomOut,
    kZoomReset,
    kPrint,
    kSavePage,
    kViewSource,
    kDevTools,
    kBookmarkPage,
    kShowPasswords,
  }

  export interface CommandState {
    command: Command;
    enabled: boolean;
  }

  /** A page the browser knows of: one visited, or one kept as a bookmark. */
  export interface PageSuggestion {
    url: string;
    /** The page's title, or the bookmark's name. May be empty. */
    title: string;
    bookmarked: boolean;
  }

  /** What Yozora runs in a web page: scripts the browser has with it, asked for by name. */
  export enum PageScript {
    /** Whether the page looks like an article: `true` or `false`. */
    kReadable,
    /** Shows the page's article by itself, or goes back: `entered`, `left` or `none`. */
    kReader,
    /** Floats the page's video, or brings it back: `true`, or `false` with no video. */
    kPictureInPicture,
  }

  /** The search engine a search goes to: the browser's default one. */
  export interface SearchEngine {
    name: string;
    /** Where a search goes, with `%s` for what is searched for. Empty when there is no engine. */
    searchUrl: string;
  }

  /** One line of a menu. With an empty `id` it is a dividing line. */
  export interface MenuItem {
    id: string;
    label: string;
    enabled: boolean;
    checked: boolean;
  }

  /** What the shell cannot see for itself about its window. */
  export interface WindowState {
    /** The window is the one the user is working in. */
    active: boolean;
    fullscreen: boolean;
    /** A page fills the screen by itself (a video, say): nothing else of the window shows. */
    pageFullscreen: boolean;
    /** The window is a private one. Does not change while it lives. */
    privateWindow: boolean;
    /** The system's accent colour as `#rrggbb`; empty if it gives none. */
    accentColor: string;
    /** The window's number, which the channel of its pages is named for. */
    windowId: number;
    /** The key of the profile the window belongs to: see `BrowserProfile`. */
    profile: string;
    /** The window is a little one: for one page, drawn without a sidebar. */
    little: boolean;
    /** For a little window, the space its page goes to when kept; empty otherwise. */
    originSpace: string;
    /** The little window was opened without a page. */
    littleIsEmpty: boolean;
  }
  /** A bookmark (with an address), or a folder of bookmarks (with children). */
  export interface BookmarkEntry {
    title: string;
    url: string | null;
    children: BookmarkEntry[];
  }
  /** One of the browser's profiles: logins, history and extensions of its own. */
  export interface BrowserProfile {
    /** The name of its folder ("Default", "Profile 1"), which does not change. */
    key: string;
    name: string;
  }

  /**
   * Something the browser has to say about a tab's page, which it would
   * show as a bar across the top of the page.
   */
  export interface Notice {
    /** The browser's number for it, among the notices of its tab. */
    id: number;
    message: string;
    /** What its buttons and its link say; empty for one it does not have. */
    acceptLabel: string;
    cancelLabel: string;
    linkLabel: string;
    /** It can be put away without being answered. */
    closeable: boolean;
  }

  export enum NoticeAnswer {
    kAccept,
    kCancel,
    kLink,
    kDismiss,
  }

  /** Why an extension's panel is not open any more (`yozora.mojom.ExtensionPanelGone`). */
  export enum ExtensionPanelGone {
    kOther,
    kWindowUsed,
    kButtonPressed,
  }

  /** The button of an extension, as the browser's toolbar would show it for the tab in front. */
  export interface ExtensionButton {
    id: string;
    /** What the button is for, as its tooltip says it. */
    title: string;
    /** The button's picture with its badge, as a `data:` address of a PNG. */
    icon: string;
    /** The extension has something to do on the page in front. */
    enabled: boolean;
    /** Pressing the button opens a panel of the extension's. */
    hasPanel: boolean;
    /** That panel is open now. */
    open: boolean;
  }

  /** What the browser's address bar shows beside the address about a tab's page. */
  export interface TabIndicators {
    /** The page tried to open windows the user did not ask for, and was not let. */
    popupsBlocked: boolean;
    camera: boolean;
    microphone: boolean;
    /** How large the page is shown, in percent; 100 is as the site made it. */
    zoomPercent: number;
    /** The page is shown at another size than the user's usual one. */
    zoomed: boolean;
  }

  export interface Download {
    id: string;
    name: string;
    /** `Download.State`: in progress (0), complete, cancelled, failed. */
    state: number;
    receivedBytes: bigint;
    /** 0 when the server has not said how much there is. */
    totalBytes: bigint;
    /** It is all there, and still where it was put. */
    canOpen: boolean;
  }

  /** The settings of the browser's own that Yozora's settings page has a switch for. */
  export enum Setting {
    /** The address bar asks the search engine what to suggest while something is typed. */
    kSearchSuggestions,
    /** ⌘Q asks first whether to quit (the browser's "Warn Before Quitting"). */
    kConfirmToQuit,
    /** The browser looks for a newer version of itself when it starts and every hour. */
    kAutomaticUpdates,
  }

  /** A rectangle in the page's own coordinates. */
  export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
  }

  export interface ShellHandlerRemote {
    executeCommand(command: Command): void;
    getCommandStates(): Promise<{ states: CommandState[] }>;
    /** Where in the window the web page goes, and how round its corners are. */
    setContentBounds(bounds: Rect, cornerRadius: number, shown: boolean): void;
    getWindowState(): Promise<{ state: WindowState }>;
    /**
     * Shows the overlay page over that part of the window, or takes it away
     * with `null`. With `takesKeyboard` the keyboard goes to the overlay, and
     * back to the web page when that stops being so.
     */
    setOverlay(bounds: Rect | null, takesKeyboard: boolean): void;
    /** Takes the tab in front to an address, as typing it into an address bar would. */
    navigate(url: string): void;
    focusPage(): void;
    /**
     * Shows or hides the window's own buttons (close, minimise, zoom), and
     * moves them `inset` further in from the window's corner, both ways.
     */
    setWindowControls(visible: boolean, inset: number): void;
    /**
     * Where on the shell a drag moves the window while a press that drags
     * nowhere still goes to the shell.
     */
    setPressDragAreas(areas: Rect[]): void;
    copyText(text: string): void;
    /** What the shell keeps between runs, as it last wrote it; empty before it has. */
    getStoredState(): Promise<{ state: string }>;
    /** Keeps that for the next run, and tells the profile's other windows. */
    setStoredState(state: string): void;
    /**
     * Shows a menu of the system's own where the pointer is, and answers with
     * the id of the line that was chosen: `null` when none was.
     */
    showMenu(items: MenuItem[]): Promise<{ chosen: string | null }>;
    /** Asks a yes-or-no question in a box of the system's own, before something that cannot be undone. */
    confirm(title: string, message: string): Promise<{ confirmed: boolean }>;
    /**
     * Keeps text about a tab with the tab: through a restart, and with a
     * closed tab that is opened again. Empty text keeps nothing.
     */
    setTabData(tabId: string, data: string): void;
    /** What is kept about each of these tabs, for those about which anything is. */
    getTabData(tabIds: string[]): Promise<{ data: Record<string, string> }>;
    /** Takes a tab to an address, whether or not it is the one in front. */
    navigateTab(tabId: string, url: string): void;
    /** Lets a tab's page go; the tab stays. A tab in front is not unloaded. */
    unloadTab(tabId: string): Promise<{ unloaded: boolean }>;
    getUnloadedTabs(tabIds: string[]): Promise<{ unloaded: string[] }>;
    setTabMuted(tabId: string, muted: boolean): void;
    setTabPlaying(tabId: string, playing: boolean): void;
    /** Shows two tabs side by side, the first first. */
    splitTabs(tabId: string, otherTabId: string): Promise<{ split: boolean }>;
    /** Ends the split a tab is in. Both tabs stay. */
    unsplitTab(tabId: string): void;
    /** The part of the width the first tab of a tab's split takes. */
    setSplitRatio(tabId: string, ratio: number): void;
    runPageScript(tabId: string, script: PageScript): Promise<{ result: string }>;
    /** Looks for text in a tab's page; asked again for the same text, goes on to the next place. */
    findInTab(tabId: string, text: string, forward: boolean): void;
    /** Stops looking in a tab's page and takes the marks away. */
    stopFinding(tabId: string, keepSelection: boolean): void;
    /** Shows the browser's own bubble about the site of the tab in front. */
    showSiteInfo(): void;
    /** Shows the browser's bubble for the windows the page in front was kept from opening. */
    showBlockedPopups(): void;
    getBookmarked(urls: string[]): Promise<{ bookmarked: string[] }>;
    /**
     * Opens an address in a new tab without bringing it forward, and keeps
     * `data` about the tab as `setTabData` does. Answers with the tab's id.
     */
    openTabBehind(url: string, data: string): Promise<{ tabId: string | null }>;
    /**
     * Shows the page of a tab that is not in front over the page of the one
     * that is: a peek. With no tab, shows none.
     */
    setPeek(tabId: string | null, bounds: Rect, cornerRadius: number): void;
    /**
     * The pages from the user's history and bookmarks that go with the text,
     * best first. Looked up on this machine only.
     */
    getSuggestions(text: string): Promise<{ pages: PageSuggestion[] }>;
    /** The sites the user goes to most. None in a private window. */
    getTopSites(): Promise<{ pages: PageSuggestion[] }>;
    getSearchEngine(): Promise<{ engine: SearchEngine }>;
    /**
     * What the search engine suggests searching for. The browser asks it only
     * where its own address bar would: with suggestions switched on in its
     * settings, and never from a private window.
     */
    getSearchSuggestions(text: string): Promise<{ suggestions: string[] }>;
    /**
     * What the browser has to say about a tab's page. From then on the shell
     * is told when that changes for the tab (`onNoticesChanged`).
     */
    getNotices(tabId: string): Promise<{ notices: Notice[] }>;
    /** Presses a notice's button, follows its link, or puts it away. */
    answerNotice(tabId: string, id: number, answer: NoticeAnswer): void;
    /**
     * The site the content blocker is switched for, for a tab's page: the
     * name the page's address is registered under. Empty where blocking
     * cannot be switched (a page that is not of the web, a private window).
     */
    getBlockingSite(tabId: string): Promise<{ site: string }>;
    /**
     * Has the content blocker filter a site, or leave it alone, from now on.
     * The site is what `getBlockingSite` said for the tab, and is switched
     * only if the tab still shows a page of it. Answers whether the blocker
     * did it; the page is then loaded again.
     */
    setTabBlocking(tabId: string, site: string, blocking: boolean): Promise<{ done: boolean }>;
    /** The buttons of extensions, as they are for the tab in front. */
    getExtensionButtons(): Promise<{ buttons: ExtensionButton[] }>;
    /**
     * Does what pressing an extension's button in a toolbar does. `button` is
     * where the shell drew the button, in its page's coordinates: the
     * extension's panel hangs from there.
     */
    pressExtensionButton(id: string, button: Rect | null): void;
    /** Shows the browser's own menu for an extension where the pointer is. */
    showExtensionButtonMenu(id: string): void;
    getTabIndicators(tabId: string): Promise<{ indicators: TabIndicators }>;
    /**
     * The text that is being looked for on this machine: what was last
     * searched for in any program, or picked out with Use Selection for Find.
     */
    getFindText(): Promise<{ text: string }>;
    readWhiteboards(): Promise<{ texts: string[] }>;
    writeWhiteboard(id: string, text: string): Promise<{ done: boolean }>;
    /** Takes a whiteboard away, with its pictures. */
    deleteWhiteboard(id: string): Promise<{ done: boolean }>;
    /**
     * Takes a picture of a part of a tab's page (or all that is seen) and
     * keeps it as a picture of a whiteboard; answers the size it was taken at.
     */
    captureTab(
      tabId: string,
      part: Rect | null,
      whiteboardId: string,
      image: string,
    ): Promise<{ size: { width: number; height: number } }>;
    /** Whether the content blocker fetches newer block lists by itself; not `known` while it is starting. */
    getBlockerUpdates(): Promise<{ known: boolean; on: boolean }>;
    /** Switches that, as the blocker's own settings do. */
    setBlockerUpdates(on: boolean): Promise<{ done: boolean }>;
    /** What is on the bookmarks bar, folders with what is in them. */
    getBookmarksBar(): Promise<{ entries: BookmarkEntry[] }>;
    /**
     * What this build was made from, and when (milliseconds since 1970);
     * Yozora's own version, empty in a build that was not packaged; and
     * whether the build keeps itself up to date.
     */
    getBuildInfo(): Promise<{
      info: { chromiumVersion: string; built: number; version: string; updates: boolean };
    }>;
    getProfiles(): Promise<{ profiles: BrowserProfile[] }>;
    /** Makes a profile, and answers with its key: empty if none was made. */
    createProfile(name: string): Promise<{ key: string }>;
    /**
     * Brings a window of a profile to where this window is, opening one if
     * none is open, and has it show a space, with an address in a new tab
     * there if one is given.
     */
    showSpaceInProfile(
      key: string,
      spaceId: string,
      url: string | null,
    ): Promise<{ shown: boolean }>;
    /** The space this window was opened to show, once; empty if none. */
    takeWantedSpace(): Promise<{ spaceId: string; url: string | null }>;
    /** Opens a little window on an address, or empty; `spaceId` is where its page goes when kept. */
    openLittleWindow(url: string | null, spaceId: string): void;
    /**
     * From a little window: moves a tab into an ordinary window of the
     * profile, which comes forward. Where the tab goes there is kept with it.
     */
    keepLittleTab(tabId: string): Promise<{ kept: boolean }>;
    /**
     * The links from other programs that came before any shell could take
     * them. Asked for once this shell knows where links go; later links are
     * told as they come (`onOutsideLink`).
     */
    takeOutsideLinks(): Promise<{ urls: string[] }>;
    activateWindow(): void;
    /** The files the browser has fetched most lately, newest first. */
    getDownloads(): Promise<{ downloads: Download[] }>;
    /**
     * Has the browser look whether the files it fetched are still where it
     * put them. What it finds is told as a change to a download.
     */
    lookForMissingDownloads(): void;
    /** Opens a download's file with the program the system has for it. */
    openDownload(id: string): void;
    showDownloadInFolder(id: string): void;
    getSetting(setting: Setting): Promise<{ on: boolean }>;
    /** Switches it. Nothing in a private window. */
    setSetting(setting: Setting, on: boolean): void;
    /** Whether this browser is the one the system opens links with. */
    isDefaultBrowser(): Promise<{ isDefault: boolean }>;
    /** Asks the system to make it that. The system asks the user. */
    setAsDefaultBrowser(): void;
    /** Quits the browser, without asking again whether to. */
    quit(): void;
    getAppIcon(): Promise<{ name: string }>;
    setAppIcon(name: string): void;
  }

  export interface ShellPageCallbackRouter {
    onCommandStateChanged: { addListener(listener: (state: CommandState) => void): number };
    onWindowStateChanged: { addListener(listener: (state: WindowState) => void): number };
    /**
     * A key or a menu item asked for something the shell does itself. The
     * action is named as the shell names it ("tab.new", "sidebar.toggle").
     */
    onActionRequested: { addListener(listener: (action: string) => void): number };
    /** Another window of the profile wrote the state they share. */
    onStoredStateChanged: { addListener(listener: (state: string) => void): number };
    onSearchEngineChanged: { addListener(listener: (engine: SearchEngine) => void): number };
    /** How a search of a tab's page stands: how many places, and which is shown (from 1). */
    onFindResult: {
      addListener(listener: (tabId: string, matches: number, current: number) => void): number;
    };
    /** The pointer came over a link that leads to this address, or (empty) left one. */
    onLinkHovered: { addListener(listener: (url: string) => void): number };
    /**
     * How the content blocker stands with a tab's page: how many requests it
     * has stopped there so far, and whether it is at work there at all.
     */
    onBlockedCountChanged: {
      addListener(listener: (tabId: string, count: number, blocking: boolean) => void): number;
    };
    onBookmarksChanged: { addListener(listener: () => void): number };
    /** A link in a tab was pressed with Option held: a peek at it is asked for. */
    onPeekRequested: { addListener(listener: (tabId: string, url: string) => void): number };
    /** What the browser has to say about a tab's page changed: see `getNotices`. */
    onNoticesChanged: { addListener(listener: (tabId: string) => void): number };
    /** An extension was added or taken away, or changed its button for the tab in front. */
    onExtensionButtonsChanged: { addListener(listener: () => void): number };
    /**
     * The panel of the extension `id` is open now, from when it is asked for;
     * with an empty `id` none is, and `gone` says why.
     */
    onExtensionPanelChanged: {
      addListener(listener: (id: string, gone: ExtensionPanelGone) => void): number;
    };
    /** What the address bar would show about a page of this window may have changed. */
    onTabIndicatorsChanged: { addListener(listener: () => void): number };
    onProfilesChanged: { addListener(listener: () => void): number };
    /** A link was opened from another program, for this window's shell to open where it belongs. */
    onOutsideLink: { addListener(listener: (url: string) => void): number };
    /** Another window asked for this one to show a space: see `showSpaceInProfile`. */
    onSpaceWanted: {
      addListener(listener: (spaceId: string, url: string | null) => void): number;
    };
    /** A download began, came further, ended or was taken off the list. */
    onDownloadsChanged: { addListener(listener: () => void): number };
    /** A setting was switched, here or in the browser's own settings. */
    onSettingChanged: { addListener(listener: (setting: Setting, on: boolean) => void): number };
    /** Another icon was chosen for the app, in this window or another. */
    onAppIconChanged: { addListener(listener: (name: string) => void): number };
  }
}

declare module 'chromium:shell' {
  import type { ShellHandlerRemote, ShellPageCallbackRouter } from 'chromium:shell-interface';

  export interface ShellConnection {
    handler: ShellHandlerRemote;
    page: ShellPageCallbackRouter;
  }
  export function connectShell(): ShellConnection;
}
