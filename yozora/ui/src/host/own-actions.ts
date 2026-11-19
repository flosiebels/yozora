import type { ActionId } from '@model/actions';
import { activeSpace, activeTab, hasSidebar, tabsOfSpace } from '@model/selectors';
import type { Store } from '@model/state/store';
import type { BrowserState, TabId } from '@model/types';
import { type OwnPage, shownUrl } from '@model/url';
import { createFolder, toggleFavorite, togglePin } from './arrange';
import { openCommandBar } from './command-bar';
import { WINDOW_ID } from './ids';
import {
  createSpace,
  editTheme,
  type SpaceDeeds,
  stepSpace,
  switchSpace,
  switchToSpaceAt,
} from './spaces';
import { toast } from './toast';

/** What an action of the shell's own needs done outside the page. */
export interface OwnActionDeeds extends SpaceDeeds {
  copyText(text: string): void;
  closeWindow(): void;
  setMuted(tabId: string, muted: boolean): void;
  unsplit(tabId: string): void;
  /** Makes a tab of the page being peeked at. */
  expandPeek(): void;
  /** Puts the page in front on the whiteboard changed last, as a card. */
  addToWhiteboard(): void;
  /** Says that there is no page in front that a picture could be taken of. */
  cannotCapture(): void;
  /** Opens a little window, empty: a window for one page. */
  newLittle(): void;
  /** In a little window: keeps its page as a tab of the space it was opened from. */
  keepLittle(): void;
  /** Asks the system to open links with this browser. The system asks the user. */
  setAsDefault(): void;
  /** Opens one of Yozora's own pages in a tab, or goes to the tab that has it. */
  openPage(page: OwnPage): void;
  /** Opens the find bar, or goes to the next or previous place found. */
  find(step: 'open' | 'next' | 'previous'): void;
  /** Shows a tab's page as its article alone, or goes back; `none` with no article. */
  reader(tabId: string): Promise<'entered' | 'left' | 'none'>;
  /** Floats a tab's video over everything, or brings it back; `false` with no video. */
  pictureInPicture(tabId: string): Promise<boolean>;
}

/** "Go to Space 3" and its like: the place in the switcher, counted from 0. */
const SPACE_AT = /^space\.select([1-9])$/;
/** "Go to Tab 3" and its like. */
const TAB_AT = /^tab\.select([1-8])$/;

/** The sidebar's tabs top to bottom: favorites, pinned, then ordinary tabs. */
function orderedTabs(state: BrowserState): TabId[] {
  const space = activeSpace(state, WINDOW_ID);
  return space ? tabsOfSpace(state, space) : [];
}

/**
 * Runs an action that the shell does with its own interface, whoever asked:
 * a press in the sidebar, a row of the command bar, or the browser, for a key
 * or a menu item. Returns `false` for an action that is not the shell's own:
 * the browser's then.
 */
export function runOwnAction(store: Store, id: ActionId, deeds: OwnActionDeeds): boolean {
  switch (id) {
    // Opening a tab begins in the command bar: the tab is made when there is
    // somewhere for it to go.
    case 'tab.new': {
      // A little window has the one page: a new address there replaces it.
      const window = store.state.windows[WINDOW_ID];
      const replaces = window?.kind === 'little' && window.activeTabId !== null;
      openCommandBar(store, replaces ? 'edit-url' : 'new-tab');
      return true;
    }
    // Closing a tab is the shell's to do: which tab is in front is its to
    // say, and so is what is left when that tab has gone. With no tab in
    // front, the key that closes a tab closes the window.
    case 'tab.close': {
      const window = store.state.windows[WINDOW_ID];
      const front = window?.activeTabId;
      // A little window is its page: closing the one closes the other.
      if (front && window?.kind !== 'little') deeds.close([front]);
      else deeds.closeWindow();
      return true;
    }
    // Only in a window with a sidebar, for a pinned tab or a favorite to be
    // in. A little window has none, and its page is no tab of a space until
    // it is kept; a private window has none either.
    case 'tab.togglePin': {
      const window = store.state.windows[WINDOW_ID];
      if (window?.activeTabId && hasSidebar(window)) togglePin(store, window.activeTabId);
      return true;
    }
    case 'tab.toggleFavorite': {
      const window = store.state.windows[WINDOW_ID];
      if (window?.activeTabId && hasSidebar(window)) toggleFavorite(store, window.activeTabId);
      return true;
    }
    case 'tab.toggleMute': {
      const tab = activeTab(store.state, WINDOW_ID);
      if (tab) deeds.setMuted(tab.id, !tab.muted);
      return true;
    }
    // "Clear": every ordinary tab of the space goes; pinned tabs are left alone.
    case 'tab.closeUnpinned': {
      const { state } = store;
      const space = state.spaces[state.windows[WINDOW_ID]?.spaceId ?? ''];
      if (space && space.tabs.length > 0) deeds.close([...space.tabs]);
      return true;
    }
    // A folder is of pinned tabs, in a sidebar: not in a window without one.
    case 'folder.new': {
      const window = store.state.windows[WINDOW_ID];
      const folderId = window && hasSidebar(window) ? createFolder(store, window.spaceId) : null;
      if (folderId) {
        store.update((draft) => {
          const window = draft.windows[WINDOW_ID];
          if (window) window.editing = { type: 'folder', id: folderId };
        });
      }
      return true;
    }
    case 'address.edit':
      openCommandBar(store, 'edit-url');
      return true;
    // What is picked in the bar then opens beside the tab in front.
    case 'split.new':
      openCommandBar(store, 'split');
      return true;
    case 'peek.expand': {
      // The key that makes a tab of a peek makes one of a little window's
      // page, where there is no peek.
      const window = store.state.windows[WINDOW_ID];
      if (window?.kind === 'little' && !window.peek) deeds.keepLittle();
      else deeds.expandPeek();
      return true;
    }
    case 'window.newLittle':
      // From an ordinary window, or from a little one. A private window
      // keeps to itself.
      if (store.state.windows[WINDOW_ID]?.kind !== 'private') deeds.newLittle();
      return true;
    case 'window.keepLittle':
      deeds.keepLittle();
      return true;
    case 'browser.setAsDefault':
      // The browser does not ask the system from a private window, which
      // is to leave nothing behind: said here, where it would otherwise
      // seem that nothing happened.
      if (store.state.windows[WINDOW_ID]?.kind === 'private') {
        toast(store, 'Open an ordinary window to make Yozora the default browser');
      } else {
        deeds.setAsDefault();
      }
      return true;
    // Yozora's own settings. The browser's are one press on from there.
    case 'settings.open':
      deeds.openPage('settings');
      return true;
    case 'archive.open':
      deeds.openPage('archive');
      return true;
    case 'welcome.open':
      deeds.openPage('welcome');
      return true;
    case 'whiteboards.open':
      deeds.openPage('whiteboards');
      return true;
    case 'whiteboards.addPage':
      deeds.addToWhiteboard();
      return true;
    case 'whiteboards.capture': {
      // The page in front is picked from: the overlay lies over it for that.
      const window = store.state.windows[WINDOW_ID];
      const front = window?.activeTabId ? store.state.tabs[window.activeTabId] : undefined;
      if (window?.kind !== 'private' && front && /^https?:/.test(front.url)) {
        store.update((draft) => {
          const target = draft.windows[WINDOW_ID];
          if (!target) return;
          target.capture = front.id;
          target.commandBar = null;
          target.themeEditor = null;
        });
      } else {
        deeds.cannotCapture();
      }
      return true;
    }
    case 'page.reader': {
      const front = store.state.windows[WINDOW_ID]?.activeTabId;
      void (front ? deeds.reader(front) : Promise.resolve('none' as const)).then((outcome) => {
        if (outcome === 'none') toast(store, 'This page has no article to show by itself');
      });
      return true;
    }
    case 'page.pictureInPicture': {
      const front = store.state.windows[WINDOW_ID]?.activeTabId;
      void (front ? deeds.pictureInPicture(front) : Promise.resolve(false)).then((found) => {
        if (!found) toast(store, 'This page has no video to float');
      });
      return true;
    }
    case 'find.open':
      deeds.find('open');
      return true;
    case 'find.next':
      deeds.find('next');
      return true;
    case 'find.previous':
      deeds.find('previous');
      return true;
    case 'split.close': {
      const front = store.state.windows[WINDOW_ID]?.activeTabId;
      if (front) deeds.unsplit(front);
      return true;
    }
    case 'address.copy': {
      const tab = activeTab(store.state, WINDOW_ID);
      if (tab?.url) {
        deeds.copyText(shownUrl(tab.url));
        toast(store, 'Copied URL');
      }
      return true;
    }
    case 'space.new': {
      // A private window has its one space, and no other.
      if (store.state.windows[WINDOW_ID]?.kind !== 'normal') return true;
      const spaceId = createSpace(store);
      switchSpace(store, deeds, spaceId);
      // Straight into naming it: a space called "New Space" helps nobody.
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.editing = { type: 'space', id: spaceId };
      });
      return true;
    }
    case 'space.next':
      stepSpace(store, deeds, 1);
      return true;
    case 'space.previous':
      stepSpace(store, deeds, -1);
      return true;
    case 'space.editTheme': {
      const spaceId = store.state.windows[WINDOW_ID]?.spaceId;
      if (spaceId) editTheme(store, spaceId);
      return true;
    }
    // Nothing in a window that has no sidebar to hide: a little one, a private one.
    case 'sidebar.toggle':
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (!window || !hasSidebar(window)) return;
        window.sidebar.hidden = !window.sidebar.hidden;
        window.sidebar.floating = false;
      });
      return true;
    case 'sidebar.peek':
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.sidebar.floating = window.sidebar.hidden && !window.sidebar.floating;
      });
      return true;
    // The next tab is the next in the sidebar, round and round. Chromium's
    // own row of tabs is in no order the user sees, and has other spaces'
    // tabs in it.
    case 'tab.next':
    case 'tab.previous': {
      const tabs = orderedTabs(store.state);
      const front = store.state.windows[WINDOW_ID]?.activeTabId ?? null;
      const at = front ? tabs.indexOf(front) : -1;
      const step = id === 'tab.next' ? 1 : -1;
      const next =
        at < 0
          ? tabs[step > 0 ? 0 : tabs.length - 1]
          : tabs[(at + step + tabs.length) % tabs.length];
      if (next && next !== front) deeds.activate(next);
      return true;
    }
    case 'tab.selectLast': {
      const last = orderedTabs(store.state).at(-1);
      if (last) deeds.activate(last);
      return true;
    }
    default: {
      const tab = TAB_AT.exec(id);
      if (tab) {
        const wanted = orderedTabs(store.state)[Number(tab[1]) - 1];
        if (wanted) deeds.activate(wanted);
        return true;
      }
      const place = SPACE_AT.exec(id);
      if (!place) return false;
      switchToSpaceAt(store, deeds, Number(place[1]) - 1);
      return true;
    }
  }
}
