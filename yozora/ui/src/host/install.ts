/**
 * Makes the shell page the host of its window's interface.
 *
 * The interface's components know one thing about the outside: the bridge
 * (`window.yozora`). Through it they ask for the state once, follow its
 * patches, and send commands. This module is what answers. It keeps the
 * state in the shell page, fills it from Chromium, and carries out each
 * command, so that the components need to know nothing about the browser.
 *
 * This module must be the first thing the page's entry imports: the
 * interface reads `window.yozora` as soon as its own modules load.
 */

import { connectShell } from 'chromium:shell';
import {
  Command,
  ExtensionPanelGone,
  NoticeAnswer,
  PageScript,
  Setting,
} from 'chromium:shell-interface';
import { TabStripService } from 'chromium:tabs';
import { ACTIONS, type ActionId } from '@model/actions';
import { isAppIcon } from '@model/app-icons';
import type { EventName, Events, YozoraBridge } from '@model/bridge';
import { profileIdOf } from '@model/profiles';
import { searchEngine } from '@model/search-engines';
import { Store } from '@model/state/store';
import { followBlocked } from './blocked';
import { followBookmarks } from './bookmarked';
import { serveBridge, windowChannel } from './channel';
import { createHandlers } from './commands';
import { followDownloads } from './downloads';
import { followExtensionButtons } from './extension-buttons';
import { followIndicators } from './indicators';
import { keepState } from './kept';
import { becomeLittle } from './little';
import { followNotices } from './notices';
import { becomePrivate } from './private';
import { Profiles } from './profiles';
import { followSearchEngine } from './search';
import { followSettings } from './settings';
import { createStartingState, WINDOW_ID } from './state';
import { ChromiumTabs } from './tabs';
import { followBlockerUpdates, shouldWelcome } from './welcome';
import { Whiteboards } from './whiteboards';
import { followWindow, rememberedFronts, rememberedSpace, restoreFronts } from './window';

/** Yozora's page scripts, by the names the browser has them under. */
const PAGE_SCRIPTS = {
  readable: PageScript.kReadable,
  reader: PageScript.kReader,
  pictureInPicture: PageScript.kPictureInPicture,
};

/** What is done with a notice, by the names the browser has for it. */
const NOTICE_ANSWERS = {
  accept: NoticeAnswer.kAccept,
  cancel: NoticeAnswer.kCancel,
  link: NoticeAnswer.kLink,
  dismiss: NoticeAnswer.kDismiss,
};

/** The settings Yozora has a switch for, by the names the browser has for them. */
const SETTINGS = {
  searchSuggestions: Setting.kSearchSuggestions,
  confirmToQuit: Setting.kConfirmToQuit,
  automaticUpdates: Setting.kAutomaticUpdates,
};

const store = new Store(createStartingState());
// Resolved once the window's tabs have been read for the first time.
let tabsRead: () => void = () => {};
const whenTabsRead = new Promise<void>((done) => {
  tabsRead = done;
});
// Resolved once this shell knows where links from other programs go and
// can open them: not in a little window, which opens none.
let linksCanOpen: () => void = () => {};
const whenLinksCanOpen = new Promise<void>((done) => {
  linksCanOpen = done;
});
// Resolved with how many links the browser had held for this shell, once
// they have been handed over: a start by a link is known by it.
let linksTaken: (count: number) => void = () => {};
const whenLinksTaken = new Promise<number>((done) => {
  linksTaken = done;
});
const shell = connectShell();
// The window's tabs, followed from Chromium. A tab's own id, which outlasts
// a restart, is kept by the browser with its tab.
const chromiumTabs = new ChromiumTabs(store, () => TabStripService.getRemote(), {
  remembered: async (ids) => (await shell.handler.getTabData(ids)).data,
  remember: (id, data) => shell.handler.setTabData(id, data),
  unloaded: async (ids) => (await shell.handler.getUnloadedTabs(ids)).unloaded,
  unload: async (id) => (await shell.handler.unloadTab(id)).unloaded,
  navigate: (id, url) => shell.handler.navigateTab(id, url),
  setPlaying: (id, playing) => shell.handler.setTabPlaying(id, playing),
  pageScript: async (id, script) =>
    (await shell.handler.runPageScript(id, PAGE_SCRIPTS[script])).result,
  openBehind: async (url, data) => (await shell.handler.openTabBehind(url, data)).tabId,
  split: async (first, second) => (await shell.handler.splitTabs(first, second)).split,
  unsplit: (id) => shell.handler.unsplitTab(id),
  setSplitRatio: (id, ratio) => shell.handler.setSplitRatio(id, ratio),
});
// The browser's profiles, which spaces belong to. This window shows the
// spaces of its own, and has a window of another show the rest.
const profiles = new Profiles(store, shell, {
  activate: (tabId) => void chromiumTabs.activate(tabId),
  close: (tabIds) => void chromiumTabs.close(tabIds),
  drop: (tabIds) => void chromiumTabs.drop(tabIds),
  // Once the pages that were dropped are closed, and a moment later: what
  // led to it is written first (see `createHandlers`).
  closeWindow: () =>
    void chromiumTabs
      .dropped()
      .then(() => setTimeout(() => shell.handler.executeCommand(Command.kCloseWindow), 0)),
  open: (url) => void TabStripService.getRemote().createTabAt(null, url),
});
// Whiteboards are kept by the browser as files; the windows of a profile tell
// each other when one has changed.
const whiteboardNews = new BroadcastChannel('yozora-whiteboards');
const whiteboards = new Whiteboards(store, {
  read: async () => (await shell.handler.readWhiteboards()).texts,
  write: async (id, text) => (await shell.handler.writeWhiteboard(id, text)).done,
  remove: async (id) => (await shell.handler.deleteWhiteboard(id)).done,
  capture: async (tabId, part, whiteboardId, image) =>
    (await shell.handler.captureTab(tabId, part, whiteboardId, image)).size,
  tell: () => whiteboardNews.postMessage('changed'),
  onTold: (listener) => whiteboardNews.addEventListener('message', listener),
});
const chromium = {
  tabs: TabStripService.getRemote(),
  window: shell.handler,
  own: chromiumTabs,
  profiles,
  onOutsideLink: (listener: (url: string) => void) => {
    void shell.page.onOutsideLink.addListener(listener);
    // A link that started the browser, or came while this window was still
    // opening, was held by the browser: it is asked for once this shell
    // knows where links go, and from then on the browser tells of each.
    void whenLinksCanOpen
      .then(() => shell.handler.takeOutsideLinks())
      .then(({ urls }) => {
        for (const url of urls) listener(url);
        linksTaken(urls.length);
      })
      .catch(() => linksTaken(0));
  },
  whiteboards,
  // Whether the content blocker fetches newer block lists is its own
  // setting, which the welcome page and the settings have a switch for.
  blockerUpdates: followBlockerUpdates(store, {
    get: () => shell.handler.getBlockerUpdates(),
    set: async (on) => (await shell.handler.setBlockerUpdates(on)).done,
  }),
  onPeek: (listener: (chromiumTabId: string, url: string) => void) =>
    void shell.page.onPeekRequested.addListener(listener),
  onFound: (listener: (chromiumTabId: string, matches: number, current: number) => void) =>
    void shell.page.onFindResult.addListener(listener),
  // The browser's own choice of search engine; ours until it has said.
  searchEngine: followSearchEngine(shell, searchEngine(store.state.settings.searchEngine)),
  // What the browser has to say about the page in front, which it would
  // show as a bar across the top of the page.
  answerNotice: followNotices(store, {
    chromiumId: (tabId) => chromiumTabs.chromiumId(tabId),
    tabIdOf: (chromiumId) => chromiumTabs.tabIdOf(chromiumId),
    read: async (chromiumId) => (await shell.handler.getNotices(chromiumId)).notices,
    answer: (chromiumId, id, answer) =>
      shell.handler.answerNotice(chromiumId, id, NOTICE_ANSWERS[answer]),
    onChanged: (listener) => void shell.page.onNoticesChanged.addListener(listener),
  }),
  // The settings Yozora's own page switches are the browser's own.
  setSettings: followSettings(store, {
    get: async (setting) => (await shell.handler.getSetting(SETTINGS[setting])).on,
    set: (setting, on) => shell.handler.setSetting(SETTINGS[setting], on),
    onChanged: (listener) =>
      void shell.page.onSettingChanged.addListener((setting, on) => {
        if (setting === Setting.kSearchSuggestions) listener('searchSuggestions', on);
        if (setting === Setting.kConfirmToQuit) listener('confirmToQuit', on);
        if (setting === Setting.kAutomaticUpdates) listener('automaticUpdates', on);
      }),
    isDefaultBrowser: async () => (await shell.handler.isDefaultBrowser()).isDefault,
    onWindowActive: (listener) =>
      void shell.page.onWindowStateChanged.addListener((state) => {
        if (state.active) listener();
      }),
  }),
  tabsRead: whenTabsRead,
};
const handlers = createHandlers(store, chromium);

type Listener = (...args: never[]) => void;
const listeners = new Map<EventName, Set<Listener>>();

const bridge: YozoraBridge = {
  windowId: WINDOW_ID,
  surface: 'shell',
  platform: 'darwin',

  invoke: async (name, ...args) => {
    // Every command there is has its handler (see `createHandlers`), so a
    // name without one is not a command: a slip in the console, or a page
    // of another build still open.
    if (!Object.hasOwn(handlers, name)) throw new Error(`Yozora: there is no command "${name}"`);
    const handler = handlers[name] as (...given: unknown[]) => unknown;
    return (await handler(...args)) as never;
  },

  on: (name, listener) => {
    const set = listeners.get(name) ?? new Set<Listener>();
    listeners.set(name, set);
    set.add(listener as Listener);
    return () => set.delete(listener as Listener);
  },
};

// The interface follows the state by its patches.
store.subscribe((_state, _previous, patches) => {
  const send = listeners.get('state.patch') as Set<Events['state.patch']> | undefined;
  for (const listener of send ?? []) listener(store.version, patches as never);
});

// Whether there is a page to go back or forward to is the window's
// knowledge, and is about the tab in front.
const setNavigation = (command: Command, enabled: boolean) => {
  if (command !== Command.kBack && command !== Command.kForward) return;
  store.update((draft) => {
    const tab = draft.tabs[draft.windows[WINDOW_ID]?.activeTabId ?? ''];
    if (!tab) return;
    if (command === Command.kBack) tab.canGoBack = enabled;
    else tab.canGoForward = enabled;
  });
};
shell.page.onCommandStateChanged.addListener(({ command, enabled }) =>
  setNavigation(command, enabled),
);
const readNavigation = async () => {
  const { states } = await shell.handler.getCommandStates();
  for (const { command, enabled } of states) setNavigation(command, enabled);
};

// The tab in front changing changes what back and forward mean, without the
// commands themselves necessarily changing state.
let front: string | null = null;
store.subscribe((state) => {
  const now = state.windows[WINDOW_ID]?.activeTabId ?? null;
  if (now === front) return;
  front = now;
  void readNavigation();
});

globalThis.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  store.update((draft) => {
    draft.system.dark = event.matches;
  });
});

// What Yozora keeps between runs is in the browser's keeping, with its own
// settings: once for all its profiles.
// Taken before `followWindow` below starts writing the window's own. It is
// written again only once the window's tabs have been read: until then the
// state's account of the sidebar is no more than what was kept.
const start = { spaceId: rememberedSpace() };
// Likewise the tab that was in front in each space: `followWindow` writes
// the window's notes anew at once, when no tab is known to be in front.
const fronts = rememberedFronts();
// A private window keeps none of it: it neither shows what is kept nor
// writes anything to it. Which kind of window this is, the browser says.
const kept = shell.handler.getWindowState().then(async ({ state }) => {
  if (state.privateWindow) {
    becomePrivate(store);
    return;
  }
  // Which profile the window belongs to decides which spaces it shows, so
  // it is known before what was kept is read.
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (window) window.profileId = profileIdOf(state.profile);
  });
  await keepState(
    store,
    {
      read: async () => (await shell.handler.getStoredState()).state,
      write: (text) => {
        shell.handler.setStoredState(text);
        // The other windows have what this one made for itself from here on.
        profiles.written();
      },
      onChanged: (listener) => void shell.page.onStoredStateChanged.addListener(listener),
      drop: (tabIds) => void chromiumTabs.drop(tabIds),
      activate: (tabId) => void chromiumTabs.activate(tabId),
      settled: () => profiles.settle(),
    },
    start,
    whenTabsRead,
  );
  restoreFronts(store, fronts);
  // A window that was opened to show a space goes there once its tabs are
  // known, and opens the address it was given there then.
  const forAddress = await profiles.start(whenTabsRead);
  // In a little window too: its page can be put on a whiteboard, and that
  // is the one changed last, which has to be known for it.
  void whiteboards.start();
  // A little window, as the browser says: after what was kept is read, so
  // that the space it came from is known by its name and looks. One that
  // was opened with no page begins by asking for an address.
  if (state.little) {
    becomeLittle(store, state.originSpace);
    if (state.littleIsEmpty) {
      void whenTabsRead.then(() => bridge.invoke('window.openCommandBar', 'new-tab'));
    }
    return;
  }
  // What was kept is read, and with it where links from other programs go;
  // and the window's tabs are known, for a link's tab to be one more.
  void whenTabsRead.then(linksCanOpen);
  // The welcome page, once: in a window that begins with nothing to show.
  // Not before the links the browser held have been handed over: a start
  // by a link shows that link's page, which is no tab yet when the window's
  // tabs are first read, and the welcome waits for a later start. The same
  // for a window that was opened to show an address.
  void Promise.all([whenTabsRead, whenLinksTaken]).then(([, links]) => {
    if (links > 0 || forAddress || !shouldWelcome(store.state)) return;
    store.update((draft) => {
      draft.settings.welcomed = true;
    });
    void bridge.invoke('pages.open', 'welcome');
  });
});

// Resolved once the interface has been drawn for the first time.
let firstDrawn: () => void = () => {};
const whenDrawn = new Promise<void>((done) => {
  firstDrawn = done;
});
/** Says that the interface has been drawn: the page is then put in its place. */
export const drawn = (): void => firstDrawn();

followWindow(store, shell, whenDrawn);

// The browser lets go of the pages of tabs that have long been out of sight,
// without saying so. The sidebar shows such a tab as asleep, so it asks: every
// half minute, and when the window is come back to.
const UNLOADED_CHECK_MS = 30_000;
setInterval(() => void chromiumTabs.noteUnloaded(), UNLOADED_CHECK_MS);
globalThis.addEventListener('focus', () => void chromiumTabs.noteUnloaded());
followBookmarks(store, shell);
// What the build is made from and when, for it to say when it has become old.
void shell.handler
  .getBuildInfo()
  .then(({ info }) => {
    store.update((draft) => {
      if (info.chromiumVersion) draft.system.chromeVersion = info.chromiumVersion;
      draft.system.builtAt = Number.isFinite(info.built) && info.built > 0 ? info.built : null;
      draft.system.appVersion = info.version ?? '';
      draft.system.updatesItself = info.updates === true;
    });
  })
  .catch(() => {});
followIndicators(store, {
  chromiumId: (tabId) => chromiumTabs.chromiumId(tabId),
  read: async (chromiumId) => (await shell.handler.getTabIndicators(chromiumId)).indicators,
  onChanged: (listener) => void shell.page.onTabIndicatorsChanged.addListener(listener),
});
followDownloads(store, {
  read: async () => (await shell.handler.getDownloads()).downloads,
  onChanged: (listener) => void shell.page.onDownloadsChanged.addListener(listener),
});
followExtensionButtons(store, {
  read: async () => (await shell.handler.getExtensionButtons()).buttons,
  onChanged: (listener) => void shell.page.onExtensionButtonsChanged.addListener(listener),
  onPanelChanged: (listener) =>
    void shell.page.onExtensionPanelChanged.addListener((id, gone) =>
      listener(
        id,
        gone === ExtensionPanelGone.kButtonPressed
          ? 'button'
          : gone === ExtensionPanelGone.kWindowUsed
            ? 'window'
            : 'other',
      ),
    ),
});
followBlocked(store, shell, (chromiumId) => chromiumTabs.tabIdOf(chromiumId));

// A key or a menu item for something the shell does itself: Chromium's own
// address bar is not shown, so its commands for that ask for ours; the
// sidebar, the spaces, which tab is the next one, are ours to begin with.
// It names the action as the interface does.
// The app's icon is kept by the browser, the same for every window.
const takeAppIcon = (name: string) => {
  if (!isAppIcon(name) || store.state.settings.appIcon === name) return;
  store.update((draft) => {
    draft.settings.appIcon = name;
  });
};
void shell.handler
  .getAppIcon()
  .then(({ name }) => takeAppIcon(name))
  .catch(() => {});
shell.page.onAppIconChanged.addListener(takeAppIcon);

shell.page.onActionRequested.addListener((action) => {
  // Escape with a page in a peek, which no page had a use for: not one of
  // the interface's actions, but a command of its own.
  if (action === 'peek.close') void bridge.invoke('peek.close');
  // ⌘Q with "Ask before quitting" on: the window asks, instead of the
  // browser's own panel.
  else if (action === 'quit.ask') void bridge.invoke('quit.ask');
  else if (action in ACTIONS) void bridge.invoke('actions.run', action as ActionId);
});

Object.defineProperty(globalThis, 'yozora', { value: bridge });

// The overlay page of this window is answered from here.
serveBridge(bridge, windowChannel());

/**
 * Resolves when there is something to draw: what was kept is back, and the
 * window's tabs have been read for the first time. In that order: the tabs
 * Chromium has are fitted to the sidebar that was kept.
 */
export const ready: Promise<void> = kept
  .then(() => chromiumTabs.start())
  .then(() => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.tabsRead = true;
    });
    tabsRead();
  })
  .then(readNavigation);
