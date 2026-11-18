import { Command, type PageSuggestion, type ShellHandlerRemote } from 'chromium:shell-interface';
import type { TabStripServiceRemote } from 'chromium:tabs';
import type { ActionId } from '@model/actions';
import { isAppIcon } from '@model/app-icons';
import { readArchiveAfter } from '@model/archive';
import type { CommandArgs, CommandName, CommandResult, NoticeAnswer } from '@model/bridge';
import { clampSidebarWidth, LAYOUT } from '@model/layout';
import { showsSpace } from '@model/profiles';
import { withoutRoute, withRoute } from '@model/routes';
import type { SearchEngine } from '@model/search-engines';
import type { Store } from '@model/state/store';
import { OWN_PAGES, type OwnPage, ownPageOf, ownPageUrl, resolveInput } from '@model/url';
import { captureRect } from '@model/whiteboard';
import { Archive } from './archive';
import { moveInSidebar, renameTab, updateFolder } from './arrange';
import { closeCommandBar, openCommandBar } from './command-bar';
import { showDownloadsMenu } from './downloads';
import { readPinnedExtensions } from './extension-buttons';
import { TabFinder } from './find';
import { followLittle, keepLittle, type LittleDeeds, openFromOutside } from './little';
import {
  type MenuDeeds,
  showAddMenu,
  showFolderMenu,
  showSiteMenu,
  showSpaceMenu,
  showTabMenu,
} from './menus';
import { type KnownPage, OmniboxSuggestions } from './omnibox';
import { runOwnAction } from './own-actions';
import { closePeek, expandPeek, followPeek, openPeek, type PeekDeeds, splitPeek } from './peek';
import type { Profiles } from './profiles';
import { editTheme, moveSpaceToProfile, type SpaceDeeds, switchSpace, updateSpace } from './spaces';
import { WINDOW_ID } from './state';
import { randomId } from './tabs';
import { toast } from './toast';
import { type BlockerUpdates, barSummary, pinBookmarks } from './welcome';
import type { Put, Whiteboards } from './whiteboards';

/** A page as Chromium names it, as the command bar wants it. */
const knownPage = (page: PageSuggestion): KnownPage => ({
  url: page.url,
  title: page.title,
  bookmarked: page.bookmarked,
});

/** What is said of something put on a whiteboard, or not put on one that is full. */
const putOn = (put: Put) =>
  put.full ? `“${put.name}” is full: nothing more fits on it` : `Added to “${put.name}”`;

/** What each command of the interface is answered with, here: none may be left out. */
type Handlers = {
  [K in CommandName]: (
    ...args: CommandArgs<K>
  ) => CommandResult<K> | Promise<CommandResult<K>> | undefined;
};

/** Yozora's tabs, as far as they need Chromium: see `ChromiumTabs`. */
export interface OwnTabs {
  /** Brings a tab to the front, giving it a page first if it has none. */
  activate(tabId: string): Promise<void>;
  /** Closes tabs: a pinned tab or favorite goes back to its page and is unloaded. */
  close(tabIds: string[]): Promise<void>;
  /** Lets a tab's page go; the tab stays. */
  unload(tabId: string): Promise<void>;
  /** Chromium's id for a tab, or `null` for one that has no tab there now. */
  chromiumId(tabId: string): string | null;
  /** Shows a tab beside another. Answers whether it was done. */
  split(anchorId: string, addId: string, side?: 'left' | 'right'): Promise<boolean>;
  splitWithNew(anchorId: string, url: string): Promise<boolean>;
  unsplit(tabId: string): void;
  /** Shares the width of a tab's split anew. */
  resizeSplit(tabId: string, sizes: readonly number[]): void;
  /** Opens an address in a tab that is not brought forward, for a tab whose record is there. */
  openBehind(tabId: string, url: string): Promise<boolean>;
  navigate(tabId: string, url: string): void;
  /** Yozora's tab for one of Chromium's. */
  tabIdOf(chromiumId: string): string | null;
  /** Pauses what a tab is playing, or lets what was paused play on. */
  toggleMedia(tabId: string): void;
  /** Shows a tab's page as its article alone, or goes back; `none` with no article. */
  toggleReader(tabId: string): Promise<'entered' | 'left' | 'none'>;
  /** Floats a tab's video over everything, or brings it back; `false` with no video. */
  pictureInPicture(tabId: string): Promise<boolean>;
  /** Closes the pages of tabs outright, whatever kind of tab each is. */
  drop(tabIds: string[]): Promise<void>;
  /** Resolves when every tab that was dropped up to now has been closed. */
  dropped(): Promise<void>;
  /** Has the browser keep with a tab where it is to be in the window it is moved to. */
  sendOff(tabId: string, spaceId: string | null): string | null;
}

export interface Chromium {
  /** Chromium's row of tabs, for opening one. Everything else about tabs goes through `own`. */
  tabs: Pick<TabStripServiceRemote, 'createTabAt'>;
  window: ShellHandlerRemote;
  own: OwnTabs;
  /** The search engine a search goes to: see `followSearchEngine`. */
  searchEngine: () => SearchEngine;
  /** Hears of a link pressed for a peek: Chromium's id of the tab it is in, and where it leads. */
  onPeek: (listener: (chromiumTabId: string, url: string) => void) => void;
  /** Hears how a search of a tab's page stands: Chromium's id of the tab, the count, the place. */
  onFound: (listener: (chromiumTabId: string, matches: number, current: number) => void) => void;
  /** Answers one of the browser's notices about the page in front: see `followNotices`. */
  answerNotice: (id: string, answer: NoticeAnswer) => void;
  /** Switches settings of the browser's that Yozora has a switch for: see `followSettings`. */
  setSettings: (changes: {
    searchSuggestions?: boolean;
    confirmToQuit?: boolean;
    automaticUpdates?: boolean;
  }) => void;
  /** Resolves once the window's tabs have been read for the first time. */
  tabsRead: Promise<unknown>;
  /** The browser's profiles, which spaces belong to: see `Profiles`. */
  profiles?: Pick<Profiles, 'elsewhere' | 'list' | 'create'>;
  /** Whether the content blocker fetches newer block lists: see `followBlockerUpdates`. */
  blockerUpdates?: BlockerUpdates;
  whiteboards?: Whiteboards;
  /** Hears of a link opened from another program, for this window to open where it belongs. */
  onOutsideLink?: (listener: (url: string) => void) => void;
}

/**
 * Actions that are one of the browser's own commands: the action does what
 * the browser's menu item or key for it does, with the browser's own
 * interface where it has one (its find bar, its print dialog).
 */
const ACTIONS: Partial<Record<ActionId, Command>> = {
  'tab.reopen': Command.kReopenTab,
  'tab.duplicate': Command.kDuplicateTab,
  'page.back': Command.kBack,
  'page.forward': Command.kForward,
  'page.reload': Command.kReload,
  'page.hardReload': Command.kReloadIgnoringCache,
  'page.stop': Command.kStop,
  'page.print': Command.kPrint,
  'page.save': Command.kSavePage,
  'page.viewSource': Command.kViewSource,
  'page.devTools': Command.kDevTools,
  'page.zoomIn': Command.kZoomIn,
  'page.zoomOut': Command.kZoomOut,
  'page.zoomReset': Command.kZoomReset,
  'window.new': Command.kNewWindow,
  'window.newPrivate': Command.kNewPrivateWindow,
  'window.close': Command.kCloseWindow,
  'history.open': Command.kShowHistory,
  'downloads.open': Command.kShowDownloads,
  'downloads.show': Command.kShowDownloads,
  'bookmarks.open': Command.kShowBookmarks,
  'bookmarks.toggle': Command.kBookmarkPage,
  'passwords.open': Command.kShowPasswords,
};

// The page's own menu is the browser's, shown when asked for by name.
globalThis.addEventListener('contextmenu', (event) => event.preventDefault(), true);

/**
 * What answers the interface's commands: every command a page may send
 * (`Commands` in `@model/bridge`) has its handler here.
 *
 * A tab's id here is Yozora's own for it. Chromium knows its tabs by other
 * ids, which `own` keeps track of; what is asked of a tab that has a page
 * goes there.
 */
export function createHandlers(store: Store, chromium: Chromium): Handlers {
  const { tabs, window, own, searchEngine, onPeek, onFound, answerNotice, setSettings } = chromium;
  const { profiles, whiteboards } = chromium;
  // One of Yozora's own pages, in a tab: the tab that has it already, in the
  // space the window is on, or a new one.
  const openPage = (page: OwnPage) => {
    const { state } = store;
    const spaceId = state.windows[WINDOW_ID]?.spaceId;
    const open = Object.values(state.tabs).find(
      (tab) => tab.spaceId === spaceId && tab.placement !== 'peek' && ownPageOf(tab.url) === page,
    );
    if (open) void own.activate(open.id);
    else void tabs.createTabAt(null, ownPageUrl(page));
  };
  const active = () => store.state.windows[WINDOW_ID]?.activeTabId ?? null;
  // Back, forward and the rest are the window's commands: they act on the
  // tab in front. A button for another tab brings that one forward first.
  const inFront = async (tabId: string, command: Command) => {
    if (active() !== tabId) await own.activate(tabId);
    window.executeCommand(command);
  };
  const setMuted = (tabId: string, muted: boolean) => {
    const chromiumId = own.chromiumId(tabId);
    if (chromiumId) window.setTabMuted(chromiumId, muted);
    // A tab without a page keeps the wish for when it has one.
    store.update((draft) => {
      const tab = draft.tabs[tabId];
      if (tab) tab.muted = muted;
    });
  };
  // Blocking is the content blocker's to switch, for the whole site of the
  // tab's page. Which site that is, the browser says; it switches that site
  // only while the tab still shows a page of it, and then loads the page
  // again itself.
  const blockingSite = async (tabId: string) => {
    const chromiumId = own.chromiumId(tabId);
    return chromiumId ? (await window.getBlockingSite(chromiumId)).site : '';
  };
  const setBlocking = async (tabId: string, site: string, blocking: boolean) => {
    const chromiumId = own.chromiumId(tabId);
    const done =
      chromiumId && site ? (await window.setTabBlocking(chromiumId, site, blocking)).done : false;
    if (!done) toast(store, 'Blocking could not be switched for this page');
  };
  /** After the sidebar was rearranged: the window's tab in front may have left for another space. */
  const moved = (result: { front: string | null } | null) => {
    if (result?.front) void own.activate(result.front);
  };

  // What spaces need done in Chromium, which has the pages.
  const peekDeeds: PeekDeeds = {
    newId: randomId,
    openBehind: (tabId, url) => own.openBehind(tabId, url),
    navigate: (tabId, url) => own.navigate(tabId, url),
    activate: (tabId) => void own.activate(tabId),
    close: (tabIds) => void own.close(tabIds),
    split: (anchorId, addId) => own.split(anchorId, addId),
    chromiumId: (tabId) => own.chromiumId(tabId),
  };
  const spaceDeeds: SpaceDeeds = {
    activate: (tabId) => void own.activate(tabId),
    close: (tabIds) => void own.close(tabIds),
    ...(profiles
      ? { elsewhere: (profileId, spaceId) => profiles.elsewhere(profileId, spaceId) }
      : {}),
    drop: (tabIds) => void own.drop(tabIds),
    // Not at once. First the pages that were dropped are closed: a window
    // that closes with them still in it is kept by the browser with them,
    // and they would come back with it. And a moment later: what led to
    // this (the window's last space given away, or deleted) is written
    // first, and the browser is told things in the order they are said.
    closeWindow: () =>
      void own
        .dropped()
        .then(() => setTimeout(() => window.executeCommand(Command.kCloseWindow), 0)),
  };
  // A little window's page is kept by moving its tab to an ordinary window.
  const littleDeeds: LittleDeeds = {
    sendOff: (tabId, spaceId) => own.sendOff(tabId, spaceId),
    keep: (chromiumId) => void window.keepLittleTab(chromiumId),
    close: () => window.executeCommand(Command.kCloseWindow),
  };
  followLittle(store, littleDeeds);
  // A link from another program is opened where its site belongs.
  chromium.onOutsideLink?.((url) =>
    openFromOutside(
      store,
      {
        open: (address) => {
          void tabs.createTabAt(null, address);
          window.activateWindow();
        },
        goToSpace: (spaceId) => switchSpace(store, spaceDeeds, spaceId),
        elsewhere: (spaceId, address) => {
          const space = store.state.spaces[spaceId];
          return space ? profiles?.elsewhere(space.profileId, spaceId, address) : undefined;
        },
        little: (address, origin) => window.openLittleWindow(address, origin),
      },
      url,
    ),
  );
  // Tabs left alone for the time set in the settings are closed, and kept
  // to reopen from. Looked over once the window's tabs are known.
  const archive = new Archive(store, {
    close: (tabIds) => void own.close(tabIds),
    open: (url) => void tabs.createTabAt(null, url),
    goToSpace: (spaceId) => switchSpace(store, spaceDeeds, spaceId),
    // A tab of a space of another profile is opened by a window of that one.
    elsewhere: (spaceId, url) => {
      const space = store.state.spaces[spaceId];
      if (!space || !profiles || showsSpace(store.state, WINDOW_ID, spaceId)) return null;
      return profiles.elsewhere(space.profileId, spaceId, url);
    },
  });
  void chromium.tabsRead.then(() => archive.start());
  const runAction = (id: ActionId) => {
    const ownAction = runOwnAction(store, id, {
      ...spaceDeeds,
      copyText: (text) => window.copyText(text),
      closeWindow: () => window.executeCommand(Command.kCloseWindow),
      setMuted,
      unsplit: (tabId) => own.unsplit(tabId),
      expandPeek: () => void expandPeek(store, peekDeeds),
      addToWhiteboard: () => {
        const front = store.state.tabs[active() ?? ''];
        const put = front ? whiteboards?.addPage(front) : null;
        toast(store, put ? putOn(put) : 'There is no page here to put on a whiteboard');
      },
      cannotCapture: () => toast(store, 'There is no page here to take a picture of'),
      newLittle: () => {
        const from = store.state.windows[WINDOW_ID];
        // A little window opened from a little one has the same space to go back to.
        const origin = from?.kind === 'little' ? (from.origin ?? '') : (from?.spaceId ?? '');
        window.openLittleWindow(null, origin);
      },
      keepLittle: () => keepLittle(store, littleDeeds),
      setAsDefault: () => window.setAsDefaultBrowser(),
      openPage,
      find: (step) => (step === 'open' ? find.open() : find.step(step === 'next')),
      reader: (tabId) => own.toggleReader(tabId),
      pictureInPicture: (tabId) => own.pictureInPicture(tabId),
    });
    if (ownAction) return;
    const command = ACTIONS[id];
    if (command !== undefined) window.executeCommand(command);
  };
  const menuDeeds: MenuDeeds = {
    ...spaceDeeds,
    handler: window,
    run: runAction,
    unload: (tabId) => void own.unload(tabId),
    reload: (tabId) => void inFront(tabId, Command.kReload),
    duplicate: (tabId) => void inFront(tabId, Command.kDuplicateTab),
    setMuted,
    copyText: (text) => window.copyText(text),
    moved,
    // Beside the tab in front, and then the one with the keyboard.
    split: (anchorId, addId) =>
      void own.split(anchorId, addId).then((done) => {
        if (done) void own.activate(addId);
      }),
    unsplit: (tabId) => own.unsplit(tabId),
    blockingSite,
    setBlocking: (tabId, site, blocking) => void setBlocking(tabId, site, blocking),
    showSiteInfo: () => window.showSiteInfo(),
    ...(profiles ? { profiles } : {}),
  };
  // A link pressed for a peek, as Chromium tells of it: by its own name for
  // the tab the link is in.
  onPeek((chromiumId, url) => {
    const from = own.tabIdOf(chromiumId);
    if (from) void openPeek(store, peekDeeds, from, url);
  });
  followPeek(store, peekDeeds, window);

  // Find in page: Yozora's bar over the page, the browser's finder under it.
  const find = new TabFinder(store, {
    find: (tabId, text, forward) => {
      const chromiumId = own.chromiumId(tabId);
      if (chromiumId) window.findInTab(chromiumId, text, forward);
    },
    stop: (tabId, keepSelection) => {
      const chromiumId = own.chromiumId(tabId);
      if (chromiumId) window.stopFinding(chromiumId, keepSelection);
    },
    sharedText: async () => (await window.getFindText()).text,
  });
  onFound((chromiumId, matches, current) => {
    const tabId = own.tabIdOf(chromiumId);
    if (tabId) find.result(tabId, matches, current);
  });

  const omnibox = new OmniboxSuggestions(
    store,
    {
      activate: (tabId) => void own.activate(tabId),
      navigate: (url) => window.navigate(url),
      open: (url) => void tabs.createTabAt(null, url),
      // A tab that cannot be put beside the other is brought forward all the same.
      beside: (anchorId, tabId) => void own.split(anchorId, tabId).then(() => own.activate(tabId)),
      openBeside: (anchorId, url) => void own.splitWithNew(anchorId, url),
      run: runAction,
      close: () => closeCommandBar(store),
    },
    {
      matching: async (text) => (await window.getSuggestions(text)).pages.map(knownPage),
      most: async () => (await window.getTopSites()).pages.map(knownPage),
      searches: async (text) => (await window.getSearchSuggestions(text)).suggestions,
      engine: searchEngine,
    },
  );

  return {
    'state.snapshot': () => ({ state: store.state, version: store.version }),

    'actions.run': (id) => runAction(id),

    'tabs.create': async ({ input }) => {
      const url = resolveInput(input, searchEngine().searchUrl);
      if (!url) return null;
      await tabs.createTabAt(null, url);
      // The tab's own id is given when Chromium's word of it comes.
      return null;
    },
    'tabs.activate': (tabId) => void own.activate(tabId),
    'tabs.close': (tabId) => void own.close([tabId]),
    'tabs.goBack': (tabId) => void inFront(tabId, Command.kBack),
    'tabs.goForward': (tabId) => void inFront(tabId, Command.kForward),
    'tabs.reload': (tabId) => void inFront(tabId, Command.kReload),
    'tabs.stop': (tabId) => void inFront(tabId, Command.kStop),
    'tabs.showContextMenu': (tabId) => void showTabMenu(store, menuDeeds, tabId),
    'tabs.setMuted': (tabId, muted) => setMuted(tabId, Boolean(muted)),
    // The sidebar's player for a tab that plays out of sight.
    'tabs.toggleMedia': (tabId) => own.toggleMedia(tabId),
    'tabs.dismissMedia': (tabId) =>
      store.update((draft) => {
        const tab = draft.tabs[tabId];
        if (tab) tab.media = null;
      }),
    'tabs.sleep': (tabId) => void own.unload(tabId),
    'tabs.rename': (tabId, title) => renameTab(store, tabId, title),
    // Back to the page a pinned tab or favorite is pinned to.
    'tabs.goHome': (tabId) => {
      const home = store.state.tabs[tabId]?.home;
      const chromiumId = own.chromiumId(tabId);
      if (home && chromiumId) window.navigateTab(chromiumId, home.url);
      else if (home) void own.activate(tabId);
    },

    // The page that was put beside is the one in use.
    'tabs.split': (anchorId, addId, side) =>
      void own.split(anchorId, addId, side).then((done) => {
        if (done) void own.activate(addId);
      }),
    'tabs.resizeSplit': (tabId, sizes) => own.resizeSplit(tabId, sizes),

    'sidebar.move': (nodeId, target) => moved(moveInSidebar(store, nodeId, target)),
    'folders.update': (folderId, changes) => updateFolder(store, folderId, changes ?? {}),
    'folders.showMenu': (folderId) => void showFolderMenu(store, menuDeeds, folderId),

    'spaces.switch': (spaceId) => switchSpace(store, spaceDeeds, spaceId),
    'spaces.update': (spaceId, changes) => updateSpace(store, spaceId, changes ?? {}),
    'spaces.showMenu': (spaceId) => void showSpaceMenu(store, menuDeeds, spaceId),
    'spaces.setProfile': async (spaceId, profileId) => {
      const space = store.state.spaces[spaceId];
      if (!space || !profiles) return false;
      // One there is, or a new one: never a name from nowhere.
      if (profileId !== null && !profiles.list().some((profile) => profile.id === profileId)) {
        return false;
      }
      const target = profileId ?? (await profiles.create(space.name));
      if (target === null) return false;
      moveSpaceToProfile(store, spaceDeeds, spaceId, target);
      return true;
    },
    'sidebar.showAddMenu': () => void showAddMenu(menuDeeds),
    'window.editTheme': (spaceId) => editTheme(store, spaceId),

    'window.openCommandBar': (mode) => openCommandBar(store, mode),
    'window.closeCommandBar': () => closeCommandBar(store),
    'omnibox.query': (text, options) => omnibox.query(text, options),
    'omnibox.suggest': (text) => omnibox.suggest(text),
    'omnibox.accept': (target, options) => omnibox.accept(target, options),

    // The shield in the address field: blocking for the site of the page in
    // front, and the browser's own bubble about what the site is allowed
    // and how it is connected to.
    'site.showMenu': () => void showSiteMenu(store, menuDeeds),
    'site.showBlockedPopups': () => {
      if (active()) window.showBlockedPopups();
    },
    'site.showInfo': () => {
      if (active()) window.showSiteInfo();
    },
    'shields.setEnabledForTab': async (tabId, enabled) =>
      setBlocking(tabId, await blockingSite(tabId), Boolean(enabled)),

    'find.search': (query) => find.search(String(query ?? '')),
    'find.step': (forward) => find.step(Boolean(forward)),
    'find.close': () => find.close(),

    'notices.answer': (id, answer) => answerNotice(String(id), answer),

    // The sidebar's way back to what was downloaded: the latest by name, and
    // the browser's own page of all of them.
    'downloads.showMenu': () =>
      void showDownloadsMenu(
        store,
        window,
        () => window.executeCommand(Command.kShowDownloads),
        async () => (await window.getDownloads()).downloads,
      ),

    'settings.set': (changes) => {
      setSettings(changes ?? {});
      // Yozora's own setting: kept with the sidebar, the same in every window.
      const after = changes?.archiveAfterHours;
      if (after !== undefined && store.state.windows[WINDOW_ID]?.kind === 'normal') {
        store.update((draft) => {
          draft.settings.tabs.archiveAfterHours = readArchiveAfter(after);
        });
        archive.sweep();
      }
      // The blocker's own setting: it keeps it, and the state follows.
      if (
        typeof changes?.blockListUpdates === 'boolean' &&
        store.state.windows[WINDOW_ID]?.kind === 'normal'
      ) {
        // The blocker does not while it is still starting: the switch stays
        // as it was, and this says why.
        void chromium.blockerUpdates?.set(changes.blockListUpdates).then((done) => {
          if (!done) toast(store, 'The block lists were not switched: try again in a moment');
        });
      }
      // The app's icon is the browser's to keep: the state follows what it says.
      if (isAppIcon(changes?.appIcon)) window.setAppIcon(changes.appIcon);
      const little = changes?.littleWindows;
      if (typeof little === 'boolean' && store.state.windows[WINDOW_ID]?.kind === 'normal') {
        store.update((draft) => {
          draft.settings.littleWindows = little;
        });
      }
    },
    'settings.refresh': () => chromium.blockerUpdates?.ask(),
    // Where links from other programs open: Yozora's own settings, kept
    // with the sidebar. Not from a private window, which changes nothing.
    'routes.set': (site, spaceId) => {
      const { state } = store;
      const space = state.spaces[String(spaceId)];
      if (state.windows[WINDOW_ID]?.kind !== 'normal' || !space || space.ephemeral) return false;
      const routes = withRoute(state.settings.linkRoutes, String(site), space.id);
      if (!routes) return false;
      store.update((draft) => {
        draft.settings.linkRoutes = routes;
      });
      return true;
    },
    'routes.remove': (site) => {
      if (store.state.windows[WINDOW_ID]?.kind !== 'normal') return;
      store.update((draft) => {
        draft.settings.linkRoutes = withoutRoute(draft.settings.linkRoutes, String(site));
      });
    },
    // Whiteboards. What a page sends for one is checked by `Whiteboards`.
    'whiteboards.read': (id) => whiteboards?.get(String(id)) ?? null,
    'whiteboards.create': (name) =>
      whiteboards?.create(typeof name === 'string' ? name : undefined) ?? null,
    'whiteboards.save': (id, changes) =>
      whiteboards?.save(String(id), changes ?? {}) ?? { updatedAt: 0, items: null },
    'whiteboards.remove': (id) => whiteboards?.remove(String(id)),
    'whiteboards.finishCapture': async (part) => {
      const tabId = store.state.windows[WINDOW_ID]?.capture ?? null;
      store.update((draft) => {
        const target = draft.windows[WINDOW_ID];
        if (target) target.capture = null;
      });
      const tab = tabId ? store.state.tabs[tabId] : undefined;
      const chromiumId = tabId ? own.chromiumId(tabId) : null;
      const rect = part === 'all' ? null : captureRect(part);
      // Given up, or not a part: nothing is taken.
      if (!tab || !chromiumId || !whiteboards || (part !== 'all' && !rect)) return;
      // The overlay has to be gone from over the page before the picture is
      // taken, or it would be in it.
      await new Promise((done) => setTimeout(done, 120));
      const put = await whiteboards.capture(tab, chromiumId, rect);
      toast(store, put ? putOn(put) : 'No picture could be taken of this page');
    },
    'pages.open': (page) => {
      if (Object.hasOwn(OWN_PAGES, String(page))) openPage(page);
    },
    'bookmarks.bar': async () => barSummary(store.state, (await window.getBookmarksBar()).entries),
    'bookmarks.pinBar': async (folders, loose) =>
      pinBookmarks(
        store,
        (await window.getBookmarksBar()).entries,
        undefined,
        // Places among the bar's folders, and nothing else, from a page.
        Array.isArray(folders)
          ? folders.filter((place) => Number.isInteger(place) && place >= 0)
          : undefined,
        loose !== false,
      ),

    'tabs.archive': (tabId) => archive.archive(tabId),
    'archive.restore': (id) => archive.restore(String(id)),
    'archive.remove': (id) => archive.remove(String(id)),
    'archive.clear': () => archive.clear(),

    // The buttons of extensions are the browser's: it opens an extension's
    // panel, and its own menu for one.
    // Only with a tab in front: without one the browser's own tab in front
    // is a page of another space, which is not what was pressed for.
    'extensions.press': (id, button) => {
      if (!active()) return;
      // Whole numbers of a place in the window, or none: the browser checks
      // that it lies in the window.
      const x = Math.round(Number(button?.x));
      const y = Math.round(Number(button?.y));
      const width = Math.round(Number(button?.width));
      const height = Math.round(Number(button?.height));
      const placed = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;
      window.pressExtensionButton(String(id), placed ? { x, y, width, height } : null);
    },
    'extensions.showMenu': (id) => {
      if (active()) window.showExtensionButtonMenu(String(id));
    },
    'extensions.setPinned': (id, pinned) => {
      if (store.state.windows[WINDOW_ID]?.kind !== 'normal') return;
      const others = store.state.settings.pinnedExtensions.filter((one) => one !== id);
      const next = readPinnedExtensions(pinned ? [...others, id] : others);
      store.update((draft) => {
        draft.settings.pinnedExtensions = next;
      });
    },

    'peek.close': () => closePeek(store),

    // ⌘Q with "Ask before quitting" on. The browser has not quit: the window
    // asks, over everything else it was showing.
    'quit.ask': () =>
      store.update((draft) => {
        const target = draft.windows[WINDOW_ID];
        if (!target) return;
        target.quitAsked = true;
        target.commandBar = null;
        target.themeEditor = null;
        target.capture = null;
      }),
    'quit.answer': (answer) => {
      if (!store.state.windows[WINDOW_ID]?.quitAsked) return;
      store.update((draft) => {
        const target = draft.windows[WINDOW_ID];
        if (target) target.quitAsked = false;
      });
      if (answer === 'quit') window.quit();
      else if (answer === 'closeTab') runAction('tab.close');
    },
    'peek.expand': () => void expandPeek(store, peekDeeds),
    'peek.split': () => splitPeek(store, peekDeeds),

    // Asked for after every click in the sidebar, so that the keys go to the
    // page again and not to a button.
    'window.focusPage': () => window.focusPage(),

    // The sidebar is drawn by this page, so its width and whether it is
    // there are this page's to keep. The page card follows from them: see
    // `followWindow`.
    'window.setSidebarWidth': (width) => {
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) {
          state.sidebar.width = clampSidebarWidth(
            Number.isFinite(width) ? width : LAYOUT.sidebarDefaultWidth,
          );
        }
      });
    },
    'window.setSidebarHidden': (hidden) => {
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (!state) return;
        state.sidebar.hidden = hidden;
        state.sidebar.floating = false;
      });
    },
    // Hidden, the sidebar can come in over the page for as long as the
    // pointer is on it; the overlay page draws it then.
    'window.setSidebarFloating': (floating) => {
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.sidebar.floating = state.sidebar.hidden && Boolean(floating);
      });
    },
    'window.setEditing': (target) => {
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.editing = target;
      });
    },
  };
}
