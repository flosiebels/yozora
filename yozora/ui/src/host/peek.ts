import type { ShellHandlerRemote } from 'chromium:shell-interface';
import { layoutOf } from '@model/selectors';
import type { Store } from '@model/state/store';
import { insertTab } from '@model/tabs/tree';
import type { TabId } from '@model/types';
import { isWebUrl } from '@model/url';
import { createTabRecord, WINDOW_ID } from './state';

/** What a peek needs of the window's tabs. Tabs are named by Yozora's ids here. */
export interface PeekDeeds {
  newId(): TabId;
  /**
   * Opens an address in a tab that is not brought forward, to be the tab
   * `tabId`, whose record is already there. Answers whether it was opened.
   */
  openBehind(tabId: TabId, url: string): Promise<boolean>;
  navigate(tabId: TabId, url: string): void;
  activate(tabId: TabId): void;
  close(tabIds: TabId[]): void;
  /** Shows a tab beside another. Answers whether it was done. */
  split(anchorId: TabId, addId: TabId): Promise<boolean>;
  /** Chromium's id for a tab, or `null` while it has no tab there. */
  chromiumId(tabId: TabId): string | null;
}

/**
 * Peek: a look at a link without leaving the page it is on.
 *
 * The peeked page is a tab like any other, with a record of placement
 * `peek`: it is in no list of the sidebar, and making a tab of it is no more
 * than changing that placement. In this build it is a tab of Chromium's too,
 * one that is never brought forward: Chromium shows its page over the page of
 * the tab in front, where the layout puts a peek (`followPeek`).
 *
 * Opens `url` in a peek over the tab `fromTabId`, in which the link was
 * pressed. A link pressed in the peek itself takes the peek there.
 */
export async function openPeek(
  store: Store,
  deeds: PeekDeeds,
  fromTabId: TabId,
  url: string,
): Promise<void> {
  if (!isWebUrl(url)) return;
  const { state } = store;
  const window = state.windows[WINDOW_ID];
  const from = state.tabs[fromTabId];
  if (!window || !from) return;

  if (window.peek) {
    if (fromTabId === window.peek.tabId) deeds.navigate(window.peek.tabId, url);
    return;
  }
  // Over the page the user is looking at, and no other.
  if (window.activeTabId !== fromTabId) return;

  const tabId = deeds.newId();
  store.update((draft) => {
    const target = draft.windows[WINDOW_ID];
    if (!target) return;
    draft.tabs[tabId] = {
      ...createTabRecord(tabId, Date.now()),
      // Of the profile the link was pressed in: the page is opened in this
      // window, beside that one.
      profileId: from.profileId,
      spaceId: from.spaceId ?? target.spaceId,
      placement: 'peek',
      url,
      status: 'loading',
      openerId: fromTabId,
    };
    target.peek = { tabId, parentId: fromTabId };
  });
  if (await deeds.openBehind(tabId, url)) return;
  // No tab came of it: there is nothing to look at.
  store.update((draft) => {
    const target = draft.windows[WINDOW_ID];
    if (target?.peek?.tabId === tabId) target.peek = null;
    delete draft.tabs[tabId];
  });
}

/** Puts the peek away. Its page goes with it (see `followPeek`). */
export function closePeek(store: Store): void {
  if (!store.state.windows[WINDOW_ID]?.peek) return;
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    if (window) window.peek = null;
  });
}

/**
 * Makes a tab of the peeked page, right below the tab it came from, and
 * brings it forward. Returns the tab, and the one it came from.
 */
export function expandPeek(
  store: Store,
  deeds: PeekDeeds,
): { tabId: TabId; parentId: TabId } | null {
  const peek = store.state.windows[WINDOW_ID]?.peek;
  const tab = peek ? store.state.tabs[peek.tabId] : undefined;
  if (!peek || !tab?.spaceId) return null;
  const spaceId = tab.spaceId;
  store.update((draft) => {
    const window = draft.windows[WINDOW_ID];
    const promoted = draft.tabs[peek.tabId];
    if (!window || !promoted) return;
    window.peek = null;
    promoted.placement = 'tab';
    insertTab(draft, promoted.id, spaceId, peek.parentId);
  });
  deeds.activate(peek.tabId);
  return peek;
}

/** Makes a tab of the peeked page and shows it beside the page it came from. */
export function splitPeek(store: Store, deeds: PeekDeeds): void {
  const promoted = expandPeek(store, deeds);
  // Only ordinary tabs can be side by side; over a pinned tab this is "expand".
  if (promoted) void deeds.split(promoted.parentId, promoted.tabId);
}

/**
 * Keeps the peek true to the state, both ways:
 *
 * - Chromium is told which tab to show over the page, and where: the tab the
 *   window's peek names, where the layout puts a peek. Not before that tab
 *   has a tab in Chromium, and with none when there is no peek.
 * - A peek belongs to the page beneath it. When the window goes to another
 *   tab, the peek is put away.
 * - A page that was peeked at and is not any more is closed: put away, or
 *   left behind when the tab beneath it went.
 */
export function followPeek(
  store: Store,
  deeds: Pick<PeekDeeds, 'close' | 'chromiumId'>,
  handler: Pick<ShellHandlerRemote, 'setPeek'>,
): void {
  let told = '';
  const closing = new Set<TabId>();
  const follow = () => {
    const { state } = store;
    const window = state.windows[WINDOW_ID];
    if (!window) return;

    if (window.peek && window.activeTabId !== window.peek.parentId) {
      closePeek(store);
      return;
    }

    const layout = layoutOf(state, WINDOW_ID);
    const chromium = window.peek ? deeds.chromiumId(window.peek.tabId) : null;
    const shown = chromium !== null && layout !== null;
    const key = shown ? JSON.stringify([chromium, layout.peek, layout.radius]) : '';
    if (key !== told) {
      told = key;
      if (shown) handler.setPeek(chromium, layout.peek, layout.radius);
      else handler.setPeek(null, { x: 0, y: 0, width: 0, height: 0 }, 0);
    }

    for (const tab of Object.values(state.tabs)) {
      if (tab.placement !== 'peek' || tab.id === window.peek?.tabId) continue;
      if (closing.has(tab.id)) continue;
      closing.add(tab.id);
      deeds.close([tab.id]);
    }
    for (const id of closing) {
      if (!state.tabs[id]) closing.delete(id);
    }
  };
  store.subscribe(follow);
  follow();
}
