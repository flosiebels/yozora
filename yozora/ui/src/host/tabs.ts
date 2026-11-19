import type { ChromiumTab, Container, TabStripServiceRemote, TabsEvent } from 'chromium:tabs';
import { TabsObserverReceiver } from 'chromium:tabs';
import { showsSpace } from '@model/profiles';
import { visibleTabIds } from '@model/selectors';
import type { Store } from '@model/state/store';
import { orderKeys, placeFor } from '@model/tabs/order';
import { pickSuccessor } from '@model/tabs/successor';
import { deleteTab, insertTab } from '@model/tabs/tree';
import type { BrowserState, SplitId, Tab, TabId } from '@model/types';
import { isWebUrl, titleFromUrl } from '@model/url';
import { mediaAfter, SETTLING_MS } from './media';
import { type FoundSplit, sizesFor, syncSplits } from './splits';
import { createTabRecord, SPACE_ID, WINDOW_ID } from './state';

/** `tabs.mojom.TabAlertState`, the two the interface shows. */
const AUDIO_MUTING = 1;
const AUDIO_PLAYING = 3;
/** `tabs.mojom.TabNetworkState`. */
const WAITING = 1;
const LOADING = 2;

/** What the browser keeps about one of its tabs for the shell, as the shell writes it. */
interface Remembered {
  /** The tab's own id in Yozora, which outlasts a restart; Chromium's does not. */
  id?: string;
  /** The tab is the one kept on nothing so that the window has a tab: not a tab of Yozora's. */
  spare?: boolean;
  /**
   * When the tab was last looked at, in milliseconds since 1970: written
   * when it comes to the front and when it leaves it. A tab left alone for
   * long is closed for the user (`archive.ts`), and that time is not to
   * begin again with every start of the browser.
   */
  seen?: number;
  /**
   * For an ordinary tab: the space it is in, and a number for its place
   * there, which grows down the list (`@model/tabs/order`). Every window has
   * ordinary tabs of its own, so where they are cannot be kept with the
   * sidebar the windows share; it is kept with each tab, and comes back
   * with it. A pinned tab or a favorite has neither: its place is the
   * shared sidebar's.
   */
  space?: string;
  at?: number;
}

/** What the tabs need of the browser beyond its tab strip. Tabs are named by Chromium's ids here. */
export interface TabDeeds {
  /** What the browser keeps about each of these tabs, for those about which it keeps anything. */
  remembered(chromiumIds: string[]): Promise<Record<string, string>>;
  remember(chromiumId: string, data: string): void;
  unloaded(chromiumIds: string[]): Promise<string[]>;
  /** Lets a tab's page go; the tab stays. Not done for the tab Chromium has in front. */
  unload(chromiumId: string): Promise<boolean>;
  /** Takes a tab to an address, whether or not it is in front. */
  navigate(chromiumId: string, url: string): void;
  setPlaying(chromiumId: string, playing: boolean): void;
  /**
   * Runs one of Yozora's scripts in a tab's page and answers with what it
   * comes to: `readable` (`true` or `false`), `reader` (`entered`, `left` or
   * `none`), `pictureInPicture` (`true` or `false`).
   */
  pageScript(
    chromiumId: string,
    script: 'readable' | 'reader' | 'pictureInPicture',
  ): Promise<string>;
  /**
   * Opens an address in a new tab that is not brought forward, and has the
   * browser keep `data` about it from the start. Answers with the tab's id.
   */
  openBehind(url: string, data: string): Promise<string | null>;
  /** Shows two tabs side by side, the first first. Answers whether it was done. */
  split(firstChromiumId: string, secondChromiumId: string): Promise<boolean>;
  unsplit(chromiumId: string): void;
  /** The part of the width the first of a tab's split takes. */
  setSplitRatio(chromiumId: string, ratio: number): void;
  /** A new id for a tab. Random unless a test says otherwise. */
  newId?(chromiumId: string): string;
}

function readRemembered(text: string | undefined): Remembered {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Remembered) : {};
  } catch {
    return {};
  }
}

/** What is kept about a tab, as text: the same things always give the same text. */
function keptText({ id, spare, seen, space, at }: Remembered): string {
  return JSON.stringify({ id, spare, seen, space, at } satisfies Remembered);
}

/** Where the spare tab is opened: a page with nothing on it. */
const NOTHING = 'about:blank';

/**
 * The page the browser opens a tab on when it has not been told where to go:
 * in a new window, on a first start. Yozora has no such page. A new tab here
 * begins in the command bar, and a window without a tab shows that it has
 * none.
 */
const BROWSERS_NEW_TAB = /^chrome:\/\/(newtab|new-tab-page(-third-party)?)\/?$/;

/** Whether an address is nowhere: where a spare is, and a tab that has not been anywhere yet. */
const isNowhere = (url: string) => url === '' || url === NOTHING || BROWSERS_NEW_TAB.test(url);

export const randomId = (): string => `t_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** A tab that stays when it is closed: closing it takes it back to its page and lets the page go. */
const isKept = (tab: Tab | undefined): boolean =>
  tab?.placement === 'pinned' || tab?.placement === 'favorite';

/** The tabs of a tab strip's tree, top to bottom, whatever they are grouped in. */
export function tabsIn(container: Container, into: ChromiumTab[] = []): ChromiumTab[] {
  if (container.data.tab) into.push(container.data.tab);
  for (const child of container.children) tabsIn(child, into);
  return into;
}

/** A split as Chromium's tree has it: its own id for it, and its tabs by Chromium's ids. */
interface ChromiumSplit {
  id: string;
  tabs: string[];
  ratio: number;
}

export function splitsIn(container: Container, into: ChromiumSplit[] = []): ChromiumSplit[] {
  const split = container.data.splitTab;
  if (split) {
    into.push({
      id: split.id,
      tabs: tabsIn(container).map((tab) => tab.id),
      ratio: split.data.splitRatio,
    });
  }
  for (const child of container.children) splitsIn(child, into);
  return into;
}

/** Yozora's id for a split Chromium has. */
const splitIdOf = (chromiumSplitId: string): SplitId => `x_${chromiumSplitId}`;

/**
 * Keeps the state's tabs true to the window's.
 *
 * Chromium owns the pages. This reads its tabs once, then follows its events:
 * a change to one tab (title, address, icon, loading, sound, which is in
 * front) is applied as it comes; anything that changes which tabs there are
 * is answered by reading the whole strip again, which is cheap and cannot
 * drift. A reading comes with the stream of events that follow it, and a
 * connection to the tab strip gives one reading, so every reading is made on
 * a connection of its own and the one before is closed once the new one is in.
 *
 * Yozora's tabs are not Chromium's, one for one:
 *
 * - **A tab has an id of its own.** Chromium's ids last until it quits; the
 *   sidebar's lists, a pinned tab, a favorite must outlast that. So a tab's
 *   record goes by an id Yozora gives it, and the browser is asked to keep
 *   that id with its tab (`TabDeeds.remember`): a tab that comes back with a
 *   restart is known again.
 * - **Where a tab is in the sidebar is Yozora's to say**: which space, which
 *   list, in what order. Chromium has one row of tabs and is not asked. A tab
 *   it has that Yozora does not know is new, and goes to the top of the space
 *   the window is on.
 * - **A space may have no tab in front**, where Chromium always has one. The
 *   window's own "tab in front" is Chromium's only while that tab belongs
 *   where the window is (see `activated`).
 * - **A pinned tab or a favorite stays when it is closed.** It goes back to
 *   its page and is unloaded; if Chromium has lost it altogether it is still
 *   in the sidebar, and gets a new tab when it is next wanted.
 * - **A window outlives its last tab**, where Chromium closes one with it. So
 *   Chromium's last tab is never closed alone: a tab on nothing is opened
 *   first and kept out of the sidebar, unseen, until a real tab is in front.
 *
 * One thing is Chromium's to say outright: **which two pages are side by
 * side**. It shows them, brings them back with a session, and ends a split
 * when one of the two goes. The state's splits are read from it; a split is
 * asked for there and appears here when Chromium has made it. The other way
 * round only when the sidebar takes one apart (a tab dragged out of its row,
 * pinned, sent to another space): then Chromium is told to end it.
 */
export class ChromiumTabs {
  private following: { connection: TabStripServiceRemote; stream: TabsObserverReceiver } | null =
    null;
  private reading = false;
  private again = false;
  private started = false;

  /** Chromium's id for each of Yozora's tabs that has a tab there, and back. */
  private readonly live = new Map<TabId, string>();
  private readonly owner = new Map<string, TabId>();
  /** The tab Chromium has in front, by its id there, whatever it is. */
  private front: string | null = null;
  /** The tab kept on nothing so that the window has one, by Chromium's id. */
  private spare: string | null = null;
  /** A spare has been asked for and has not turned up yet. */
  private spareWanted = false;
  /** A tab of Yozora's that has been given a new Chromium tab, which has not turned up yet. */
  private waking: TabId | null = null;
  /** Tabs whose page has been let go. */
  private readonly asleep = new Set<TabId>();
  /**
   * Chromium is being made to bring another tab forward only so that the one
   * it has in front can be let go. The window does not follow.
   */
  private parking = false;
  /** Tabs whose page is loading, and tabs whose page has been asked whether it is an article. */
  private readonly loading = new Set<TabId>();
  private readonly judged = new Set<TabId>();
  /** Tabs the browser last said were sounding. */
  private readonly sounding = new Set<TabId>();
  /** Tabs whose player was just pressed, and until when the browser's word on their sound waits. */
  private readonly settling = new Map<TabId, number>();
  /** Tabs asked to be closed before Chromium's tab for them had turned up. */
  private readonly doomed = new Set<TabId>();
  /** The splits Chromium has that the state has taken on: one of the tabs of each, by Chromium's id. */
  private readonly splits = new Map<SplitId, string>();
  /** The tab the window had in front when that was last looked at: see `followFront`. */
  private lookedAt: readonly TabId[] = [];
  /** The number for each ordinary tab's place in its list: see `@model/tabs/order`. */
  private readonly keys = new Map<TabId, number>();
  /** What the browser was last told to keep about each tab, as it was told. */
  private readonly told = new Map<TabId, string>();
  /** Tabs on their way to another window: what was sent with them stands. See `sendOff`. */
  private readonly sentOff = new Set<TabId>();
  /** Each space's list of ordinary tabs as it was when the places were last gone over. */
  private readonly lists = new Map<string, readonly string[]>();

  constructor(
    private readonly store: Store,
    private readonly connect: () => TabStripServiceRemote,
    private readonly deeds: TabDeeds,
  ) {}

  /** Reads the window's tabs and starts following them. */
  async start(): Promise<void> {
    await this.read();
    this.started = true;
    // A split the sidebar has taken apart is ended in Chromium too.
    this.store.subscribe(() => this.endSplitsTakenApart());
    this.lookedAt = visibleTabIds(this.store.state, WINDOW_ID);
    this.store.subscribe(() => this.followFront());
    // A window comes back on the space its own tab in front is in. Which
    // space a window was on is remembered for the next window to begin on,
    // and with several windows that is the last one's.
    this.goToFront();
    this.followPlaces();
    this.store.subscribe(() => this.followPlaces());
    // What was kept names the tabs the sidebar had. An ordinary tab among
    // them that Chromium did not bring back is gone; a pinned tab or a
    // favorite stays, to be opened when it is wanted.
    this.store.update((draft) => {
      for (const tab of Object.values(draft.tabs)) {
        if (this.live.has(tab.id)) continue;
        if (isKept(tab)) tab.status = 'asleep';
        else deleteTab(draft, tab.id);
      }
    });
  }

  /**
   * Notes when a tab was last looked at: the moment it comes onto the
   * screen, and the moment it leaves it, which for a tab that was read for
   * an hour is an hour later. On the screen is the tab in front and, in a
   * split, the tab beside it: that one is looked at as much, whichever of
   * the two has the keyboard. The browser keeps the time with the tab.
   */
  private followFront(): void {
    const shown = visibleTabIds(this.store.state, WINDOW_ID);
    const was = this.lookedAt;
    if (shown.length === was.length && shown.every((id, index) => id === was[index])) return;
    this.lookedAt = shown;
    const now = Date.now();
    // Those that came onto the screen, and those that left it.
    const seen = [...new Set([...was, ...shown])].filter(
      (id) => was.includes(id) !== shown.includes(id) && this.store.state.tabs[id] !== undefined,
    );
    if (seen.length === 0) return;
    this.store.update((draft) => {
      for (const id of seen) {
        const record = draft.tabs[id];
        if (record) record.lastActiveAt = now;
      }
    });
    for (const id of seen) this.tell(id);
  }

  /**
   * Has the browser keep what is to be kept about a tab, if that is not what
   * it has: the tab's own id, when it was last looked at, and for an
   * ordinary tab where it is in the sidebar.
   */
  private tell(tabId: TabId): void {
    const record = this.store.state.tabs[tabId];
    const chromium = this.live.get(tabId);
    if (!record || !chromium) return;
    // On its way to another window, which may take the browser a while:
    // where it is here until then is not what the other window is to read.
    if (this.sentOff.has(tabId)) return;
    const text = keptText({
      id: tabId,
      seen: record.lastActiveAt,
      ...(record.placement === 'tab' && record.spaceId
        ? { space: record.spaceId, at: this.keys.get(tabId) ?? 0 }
        : {}),
    });
    if (this.told.get(tabId) === text) return;
    this.told.set(tabId, text);
    this.deeds.remember(chromium, text);
  }

  /**
   * Keeps the browser told where each ordinary tab is: when a list changes,
   * the tabs are numbered down it, changing as few numbers as can be, and
   * the browser is told of those that changed.
   */
  private followPlaces(): void {
    const { state } = this.store;
    let changed = false;
    for (const space of Object.values(state.spaces)) {
      if (this.lists.get(space.id) === space.tabs) continue;
      this.lists.set(space.id, space.tabs);
      changed = true;
    }
    for (const id of [...this.lists.keys()]) {
      if (state.spaces[id]) continue;
      this.lists.delete(id);
      changed = true;
    }
    if (!changed) return;
    for (const space of Object.values(state.spaces)) orderKeys(space.tabs, this.keys);
    for (const id of [...this.keys.keys()]) {
      if (state.tabs[id]) continue;
      this.keys.delete(id);
      this.told.delete(id);
    }
    for (const id of [...this.sentOff]) if (!state.tabs[id]) this.sentOff.delete(id);
    for (const id of this.live.keys()) this.tell(id);
  }

  /**
   * At a window's start: if it has no tab in front where it is, and the tab
   * Chromium has in front is one of Yozora's in another space, the window
   * goes to that space. Not to a space it cannot show, one that has been
   * given to another profile since.
   */
  private goToFront(): void {
    const frontId = this.front ? (this.owner.get(this.front) ?? null) : null;
    const { state } = this.store;
    const window = state.windows[WINDOW_ID];
    const tab = frontId ? state.tabs[frontId] : undefined;
    if (window?.kind !== 'normal' || window.activeTabId !== null) return;
    if (!tab?.spaceId || tab.spaceId === window.spaceId) return;
    if (!showsSpace(state, WINDOW_ID, tab.spaceId)) return;
    this.store.update((draft) => {
      const target = draft.windows[WINDOW_ID];
      if (!target || !tab.spaceId) return;
      target.spaceId = tab.spaceId;
      target.activeTabId = tab.id;
    });
  }

  /**
   * Closes the Chromium tabs of these tabs outright, whatever kind of tab
   * each is: for tabs whose records are being taken away (their space was
   * deleted in another window). A tab on nothing is opened first if these
   * are all the tabs Chromium has, so that the window stays.
   *
   * One lot after the other, and `dropped` says when all that were asked
   * for are done: a window that is to close afterwards waits for that, or
   * it would close with the pages still in it, and the browser would bring
   * them back with the window.
   */
  drop(tabIds: TabId[]): Promise<void> {
    // Named now: the records these go by may be gone a moment later.
    const removing = tabIds
      .map((id) => this.live.get(id))
      .filter((id): id is string => id !== undefined);
    const done = this.dropping.then(() => this.dropNow(removing)).catch(() => {});
    this.dropping = done;
    return done;
  }

  /** Resolves when every tab that was dropped up to now has been closed. */
  dropped(): Promise<void> {
    return this.dropping;
  }

  private dropping: Promise<void> = Promise.resolve();

  private async dropNow(removing: string[]): Promise<void> {
    const connection = this.following?.connection;
    if (!connection || removing.length === 0) return;
    const going = new Set(removing);
    const left = [...this.owner.keys()].some((id) => !going.has(id));
    if (!left && this.spare === null && !this.spareWanted) {
      this.spareWanted = true;
      await connection.createTabAt(null, NOTHING);
    }
    await connection.closeNodes(removing);
  }

  /**
   * Has the browser keep, with a tab that is about to be moved to another
   * window, the space it is to be in there, at the top: the shell of that
   * window reads it when the tab arrives. With no space the tab goes where
   * that window is. Returns Chromium's id for the tab.
   */
  sendOff(tabId: TabId, spaceId: string | null): string | null {
    const chromium = this.live.get(tabId);
    if (!chromium || !this.store.state.tabs[tabId]) return null;
    // The space without a number for a place: that is the top.
    const text = keptText({ id: tabId, seen: Date.now(), ...(spaceId ? { space: spaceId } : {}) });
    this.told.set(tabId, text);
    this.sentOff.add(tabId);
    this.deeds.remember(chromium, text);
    return chromium;
  }

  /** Chromium's id for a tab, or `null` for one that has no tab there now. */
  chromiumId(tabId: TabId): string | null {
    return this.live.get(tabId) ?? null;
  }

  /** Yozora's tab for one of Chromium's, or `null` for one that is not Yozora's. */
  tabIdOf(chromiumId: string): TabId | null {
    return this.owner.get(chromiumId) ?? null;
  }

  /**
   * Opens an address in a tab of Chromium's that is not brought forward, for
   * the tab `tabId`, whose record is there already: a page for a peek. The
   * browser keeps the id with the tab from the start, so when word of the
   * tab comes it is known for that record and not taken for a new one.
   */
  async openBehind(tabId: TabId, url: string): Promise<boolean> {
    if (!this.store.state.tabs[tabId] || this.live.has(tabId)) return false;
    const opened = await this.deeds.openBehind(
      url,
      JSON.stringify({ id: tabId } satisfies Remembered),
    );
    return opened !== null;
  }

  /**
   * Pauses what a tab is playing, or lets what was paused play on: the
   * button of the sidebar's player. The browser's sound mark for a tab lags
   * a second or two behind what the tab does, so for that long the state is
   * what was asked for, not what the mark says.
   */
  toggleMedia(tabId: TabId): void {
    const tab = this.store.state.tabs[tabId];
    const chromium = this.live.get(tabId);
    if (!tab || !chromium || tab.media === null) return;
    const playing = tab.media !== 'playing';
    this.settling.set(tabId, Date.now() + SETTLING_MS);
    this.deeds.setPlaying(chromium, playing);
    this.store.update((draft) => {
      const record = draft.tabs[tabId];
      if (record) record.media = playing ? 'playing' : 'paused';
    });
  }

  /**
   * Shows a tab's page as its article alone, or goes back to the page as it
   * was. Says what happened: `none` if the page has no article to show.
   */
  async toggleReader(tabId: TabId): Promise<'entered' | 'left' | 'none'> {
    const chromium = this.live.get(tabId);
    const url = this.store.state.tabs[tabId]?.url;
    if (!chromium || !url || !isWebUrl(url)) return 'none';
    const outcome = await this.deeds.pageScript(chromium, 'reader').catch(() => 'none');
    if (outcome !== 'entered' && outcome !== 'left') return 'none';
    this.store.update((draft) => {
      const record = draft.tabs[tabId];
      // Leaving reloads the page, which is told of like any other loading.
      if (record && record.url === url) record.reading = outcome === 'entered';
    });
    return outcome;
  }

  /** Puts a tab's video in a window that floats over everything, or brings it back. Says whether there was one. */
  async pictureInPicture(tabId: TabId): Promise<boolean> {
    const chromium = this.live.get(tabId);
    if (!chromium) return false;
    return (await this.deeds.pageScript(chromium, 'pictureInPicture').catch(() => '')) === 'true';
  }

  /** Asks a page that has just loaded whether it is an article, to offer the reader view for. */
  private async judge(tabId: TabId, chromium: string, url: string): Promise<void> {
    const readable = (await this.deeds.pageScript(chromium, 'readable').catch(() => '')) === 'true';
    this.store.update((draft) => {
      const record = draft.tabs[tabId];
      // Only if it is still the page that was asked.
      if (record && record.url === url) record.readable = readable;
    });
  }

  /** Takes a tab to an address, if it has a page. */
  navigate(tabId: TabId, url: string): void {
    const chromium = this.live.get(tabId);
    if (chromium) this.deeds.navigate(chromium, url);
  }

  /**
   * Shows `addId` beside `anchorId`, on the side named. Both must be ordinary
   * tabs of one space, and neither beside another already: two pages can be
   * side by side here. Answers whether Chromium did it; the state follows.
   */
  async split(anchorId: TabId, addId: TabId, side: 'left' | 'right' = 'right'): Promise<boolean> {
    const { tabs } = this.store.state;
    const anchor = tabs[anchorId];
    const added = tabs[addId];
    if (!anchor || !added || anchorId === addId) return false;
    if (anchor.placement !== 'tab' || added.placement !== 'tab') return false;
    if (!anchor.spaceId || anchor.spaceId !== added.spaceId) return false;
    if (anchor.splitId || added.splitId) return false;
    const [first, second] = side === 'right' ? [anchorId, addId] : [addId, anchorId];
    const chromiumFirst = this.live.get(first);
    const chromiumSecond = this.live.get(second);
    if (!chromiumFirst || !chromiumSecond) return false;
    return this.deeds.split(chromiumFirst, chromiumSecond);
  }

  /** Opens an address in a new tab beside `anchorId`. Answers whether it is beside it. */
  async splitWithNew(anchorId: TabId, url: string): Promise<boolean> {
    const connection = this.following?.connection;
    const anchor = this.store.state.tabs[anchorId];
    const chromiumAnchor = this.live.get(anchorId);
    if (!connection || !anchor || !chromiumAnchor) return false;
    const opened = await connection.createTabAt(null, url);
    // A pinned tab, a favorite or a tab that is beside another already keeps
    // to itself: the page is opened all the same, as a tab of its own.
    if (anchor.placement !== 'tab' || anchor.splitId) return false;
    return this.deeds.split(chromiumAnchor, opened.id);
  }

  /** Ends the split a tab is in; the pages become separate tabs again. */
  unsplit(tabId: TabId): void {
    const chromium = this.live.get(tabId);
    if (chromium && this.store.state.tabs[tabId]?.splitId) this.deeds.unsplit(chromium);
  }

  /** Shares the width of a tab's split anew: the parts its panes take. */
  resizeSplit(tabId: TabId, sizes: readonly number[]): void {
    const splitId = this.store.state.tabs[tabId]?.splitId;
    const split = splitId ? this.store.state.splits[splitId] : undefined;
    const first = split?.tabIds[0];
    const chromium = first ? this.live.get(first) : undefined;
    if (!split || !chromium || sizes.length !== 2) return;
    if (sizes.some((size) => !Number.isFinite(size) || size <= 0)) return;
    const [ratio] = sizesFor((sizes[0] ?? 1) / ((sizes[0] ?? 1) + (sizes[1] ?? 1)));
    // Drawn at once; Chromium's word for it follows and agrees.
    this.store.update((draft) => {
      const drawn = draft.splits[split.id];
      if (drawn) drawn.sizes = [ratio, 1 - ratio];
    });
    this.deeds.setSplitRatio(chromium, ratio);
  }

  /** Brings a tab to the front, giving it a page first if it has none. */
  async activate(tabId: TabId): Promise<void> {
    const connection = this.following?.connection;
    const tab = this.store.state.tabs[tabId];
    if (!connection || !tab) return;
    const chromium = this.live.get(tabId);
    if (chromium) {
      // Already Chromium's tab in front, though not shown here (it was
      // moved to another space while it was in front, say): asked for
      // again, Chromium says nothing, so the window takes it in now, going
      // to its space if it has to.
      if (chromium === this.front) {
        this.activated(chromium, null, new Set([tabId]));
        return;
      }
      await connection.activateTab(chromium);
      return;
    }
    // A pinned tab or favorite that Chromium no longer has: it gets a tab.
    this.waking = tabId;
    await connection.createTabAt(null, tab.home?.url || tab.url || NOTHING);
  }

  /**
   * Closes tabs. A pinned tab or a favorite is not removed: it goes back to
   * its page and is unloaded. And if the tabs to remove are all the tabs
   * Chromium has, a tab on nothing is opened first, so that the window stays.
   */
  async close(tabIds: TabId[]): Promise<void> {
    const connection = this.following?.connection;
    if (!connection) return;
    const { state } = this.store;
    const kept = tabIds.filter((id) => isKept(state.tabs[id]));
    // A tab whose page has been asked for and has not turned up yet is
    // closed when it does.
    for (const id of tabIds) {
      if (state.tabs[id] && !isKept(state.tabs[id]) && !this.live.has(id)) this.doomed.add(id);
    }
    const removing = tabIds
      .filter((id) => state.tabs[id] && !isKept(state.tabs[id]))
      .map((id) => this.live.get(id))
      .filter((id): id is string => id !== undefined);

    for (const id of kept) await this.reset(id);
    if (removing.length === 0) return;
    const going = new Set(removing);
    const left = [...this.owner.keys()].some((id) => !going.has(id));
    if (!left && this.spare === null && !this.spareWanted) {
      this.spareWanted = true;
      await connection.createTabAt(null, NOTHING);
    }
    await connection.closeNodes(removing);
  }

  /** Lets a tab's page go, to free what it uses. The tab stays where it is in the sidebar. */
  async unload(tabId: TabId): Promise<void> {
    const chromium = this.live.get(tabId);
    if (!chromium) return;
    await this.leave(tabId);
    if (await this.deeds.unload(chromium)) this.sleeps(tabId);
  }

  /** Takes a pinned tab or favorite back to its page, out of view, and unloads it. */
  private async reset(tabId: TabId): Promise<void> {
    const tab = this.store.state.tabs[tabId];
    const home = tab?.home;
    if (!tab || !home) return;
    const chromium = this.live.get(tabId);
    await this.leave(tabId);
    if (chromium && tab.url !== home.url) this.deeds.navigate(chromium, home.url);
    this.store.update((draft) => {
      const record = draft.tabs[tabId];
      if (!record) return;
      record.url = home.url;
      record.title = home.pageTitle || titleFromUrl(home.url);
      record.favicon = home.favicon;
    });
    if (chromium && (await this.deeds.unload(chromium))) this.sleeps(tabId);
  }

  /**
   * Takes a tab out of view if it is the one in front: the window shows what
   * stood next to it, or nothing, and Chromium is made to bring something
   * else forward, since it lets go of no page that it has in front.
   */
  private async leave(tabId: TabId): Promise<void> {
    const connection = this.following?.connection;
    const chromium = this.live.get(tabId);
    if (!connection) return;

    let next: TabId | null = null;
    this.store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window?.activeTabId !== tabId) return;
      next = pickSuccessor(draft, WINDOW_ID, tabId);
      window.activeTabId = next;
    });
    if (next !== null && this.live.has(next)) {
      await this.activate(next);
      return;
    }
    if (this.front !== chromium) return;

    // Nothing of this space to show instead. Chromium is given any other tab
    // to have in front (it is not shown: the window has no tab in front), or
    // the spare.
    this.parking = true;
    const other = [...this.owner.keys()].find((id) => id !== chromium) ?? this.spare;
    if (other) {
      await connection.activateTab(other);
    } else if (!this.spareWanted) {
      this.spareWanted = true;
      await connection.createTabAt(null, NOTHING);
    }
  }

  /**
   * Takes in which tabs the browser has let go of by itself. It does that to
   * tabs that have not been looked at for a long while, to free what they
   * use, and says nothing of it: so it is asked, now and then.
   */
  async noteUnloaded(): Promise<void> {
    const candidates = [...this.owner].filter(
      ([chromium, id]) => chromium !== this.front && !this.asleep.has(id),
    );
    if (candidates.length === 0) return;
    const unloaded = new Set(await this.deeds.unloaded(candidates.map(([chromium]) => chromium)));
    for (const [chromium, id] of candidates) {
      // Still that tab, and still not the one in front.
      if (unloaded.has(chromium) && this.owner.get(chromium) === id && chromium !== this.front) {
        this.sleeps(id);
      }
    }
  }

  private sleeps(tabId: TabId): void {
    this.asleep.add(tabId);
    this.store.update((draft) => {
      const record = draft.tabs[tabId];
      if (record) record.status = 'asleep';
    });
  }

  private async read(): Promise<void> {
    // One reading at a time; a change during one means one more after it.
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.again = false;
        const connection = this.connect();
        const snapshot = await connection.getTabs();
        const stream = new TabsObserverReceiver({
          onTabEvents: (events) => this.onEvents(events),
        });
        this.following?.stream.$.close();
        this.following?.connection.$.close();
        this.following = { connection, stream };
        const tabs = tabsIn(snapshot.tabStrip);
        // What the browser kept about the tabs that are new here: one that
        // came back with a restart says which of Yozora's it is.
        const fresh = tabs
          .map((tab) => tab.id)
          .filter((id) => !this.owner.has(id) && id !== this.spare);
        const [remembered, unloaded]: [Record<string, string>, string[]] =
          fresh.length > 0
            ? await Promise.all([this.deeds.remembered(fresh), this.deeds.unloaded(fresh)])
            : [{}, []];
        this.replace(tabs, remembered, new Set(unloaded));
        this.takeSplits(splitsIn(snapshot.tabStrip));
        stream.$.bindHandle(snapshot.stream.handle);
      } while (this.again);
    } finally {
      this.reading = false;
    }
  }

  private onEvents(events: TabsEvent[]): void {
    let structure = false;
    for (const event of events) {
      const changed = event.dataChangedEvent?.tab?.data;
      const split = event.dataChangedEvent?.splitTab?.data;
      if (changed) this.apply(changed);
      else if (split) this.resized(split.id, split.data.splitRatio);
      else if (!event.dataChangedEvent) structure = true;
    }
    if (structure) void this.read();
  }

  /** Chromium shares the width of a split anew: its divider was dragged. */
  private resized(chromiumSplitId: string, ratio: number): void {
    const id = splitIdOf(chromiumSplitId);
    if (!this.store.state.splits[id]) return;
    this.store.update((draft) => {
      const split = draft.splits[id];
      if (split) split.sizes = sizesFor(ratio);
    });
  }

  /** Makes the state's splits those Chromium has: see `syncSplits`. */
  private takeSplits(found: ChromiumSplit[]): void {
    const known: FoundSplit[] = [];
    const first = new Map<SplitId, string>();
    for (const split of found) {
      const tabIds = split.tabs.map((chromium) => this.owner.get(chromium));
      // A split with the spare in it, or a tab not taken in yet, is none here.
      if (tabIds.some((tabId) => tabId === undefined)) continue;
      const id = splitIdOf(split.id);
      known.push({ id, tabIds: tabIds as TabId[], ratio: split.ratio });
      if (split.tabs[0]) first.set(id, split.tabs[0]);
    }
    let refused: TabId[] = [];
    this.store.update((draft) => {
      refused = syncSplits(draft, known);
    });
    this.splits.clear();
    for (const [id, chromium] of first) {
      if (this.store.state.splits[id]) this.splits.set(id, chromium);
    }
    for (const tabId of refused) {
      const chromium = this.live.get(tabId);
      if (chromium) this.deeds.unsplit(chromium);
    }
  }

  /** Ends, in Chromium, the splits it has that the state no longer does. */
  private endSplitsTakenApart(): void {
    for (const [id, chromium] of [...this.splits]) {
      if (this.store.state.splits[id]) continue;
      this.splits.delete(id);
      // If the tab is gone the split went with it, and there is none to end.
      if (this.owner.has(chromium)) this.deeds.unsplit(chromium);
    }
  }

  /** Makes the state's account of which tabs have a page agree with Chromium's. */
  private replace(
    all: ChromiumTab[],
    remembered: Record<string, string>,
    unloaded: Set<string>,
  ): void {
    const now = Date.now();
    const { state } = this.store;

    // The spare is the window's, not Yozora's: it is no tab as far as the
    // state goes. It is known by having been asked for, or by what the
    // browser kept about it.
    if (this.spare !== null && !all.some((tab) => tab.id === this.spare)) this.spare = null;
    for (const tab of all) {
      if (this.spare !== null || this.owner.has(tab.id)) continue;
      const kept = readRemembered(remembered[tab.id]);
      if (
        // One that has been taken somewhere since is a spare no longer.
        (kept.spare && isNowhere(tab.url)) ||
        (this.spareWanted && tab.url === NOTHING && !kept.id) ||
        // The tab a new window comes with is the window's, not one of Yozora's:
        // it does what the spare is for, and is taken for it.
        (!kept.id && BROWSERS_NEW_TAB.test(tab.url)) ||
        // A tab on nothing that a window begins with and Yozora never gave
        // an id: a spare that was asked for as its window closed, before
        // anything could be kept about it, and has come back with the
        // window. It is a spare still, not a tab called "about:blank".
        (!this.started && !kept.id && tab.url === NOTHING)
      ) {
        this.spare = tab.id;
        this.spareWanted = false;
        if (!kept.spare) {
          this.deeds.remember(tab.id, JSON.stringify({ spare: true } satisfies Remembered));
        }
      }
    }
    const tabs = all.filter((tab) => tab.id !== this.spare);
    const present = new Set(tabs.map((tab) => tab.id));

    // Tabs Chromium no longer has.
    const gone: TabId[] = [];
    for (const [chromium, id] of [...this.owner]) {
      if (present.has(chromium)) continue;
      this.owner.delete(chromium);
      this.live.delete(id);
      this.asleep.delete(id);
      gone.push(id);
    }

    // Tabs it has that are not yet bound to one of Yozora's.
    const made: TabId[] = [];
    // Ordinary tabs that came back with a restart, each with where it was.
    const back: { id: TabId; space: string; at: number | null }[] = [];
    // When each was last looked at, for those the browser kept that about.
    const seen = new Map<TabId, number>();
    // Pages that came back for a pinned tab of a space this window cannot
    // show: the space was given to another profile while this one had no
    // window open to close them (`adoptKept` does it for those that are).
    const foreign: TabId[] = [];
    for (const tab of tabs) {
      if (this.owner.has(tab.id)) continue;
      const kept = readRemembered(remembered[tab.id]);
      const before = kept.id;
      let id: TabId;
      if (before && state.tabs[before] && !this.live.has(before)) {
        // One of Yozora's, back with a restart.
        id = before;
        const record = state.tabs[before];
        if (
          record.placement === 'pinned' &&
          record.spaceId &&
          !showsSpace(state, WINDOW_ID, record.spaceId)
        ) {
          foreign.push(id);
        }
      } else if (
        typeof before === 'string' &&
        /^[\w-]{1,64}$/.test(before) &&
        !Object.hasOwn(state.tabs, before) &&
        !this.live.has(before)
      ) {
        // One of Yozora's whose record is gone: a tab back with a restart,
        // or a closed tab the browser has opened again. It is the tab it
        // was, under the id it had and with the time kept with it: so that
        // an archived tab that is opened again is known for the same tab,
        // and a tab's time does not begin again.
        id = before;
        if (typeof kept.space === 'string') {
          // An ordinary tab: where it was came with it.
          back.push({
            id,
            space: kept.space,
            // With no number it was sent here from another window, to be at
            // the top of its space: see `sendOff`.
            at: typeof kept.at === 'number' && Number.isFinite(kept.at) ? kept.at : null,
          });
        } else {
          // Nothing says where it was (an earlier build kept no place, or it
          // was sent from another window to wherever this one is): at the
          // top of the space the window is on.
          made.push(id);
        }
      } else if (this.waking && state.tabs[this.waking] && !this.live.has(this.waking)) {
        // The tab that was opened for a pinned tab or favorite that had none.
        id = this.waking;
        this.waking = null;
      } else {
        id = this.deeds.newId?.(tab.id) ?? randomId();
        made.push(id);
      }
      if (id !== before || typeof kept.seen !== 'number') {
        // With the time from the start: a tab opened behind the others and
        // never looked at would otherwise begin its time again with every
        // start of the browser. Also for a tab that has its id from an
        // earlier build, which kept no time.
        const text = JSON.stringify({ id, seen: now } satisfies Remembered);
        this.told.set(id, text);
        this.deeds.remember(tab.id, text);
      } else {
        // What the browser has about it: it is not told the same again.
        this.told.set(id, keptText(kept));
      }
      this.owner.set(tab.id, id);
      this.live.set(id, tab.id);
      if (unloaded.has(tab.id)) this.asleep.add(id);
      // Only for the tab it was kept about, and never a time yet to come.
      if (id === before && typeof kept.seen === 'number' && Number.isFinite(kept.seen)) {
        seen.set(id, Math.min(kept.seen, now));
      }
    }
    // Those that were closed while they were on their way.
    const late = [...this.doomed].filter((id) => this.live.has(id));
    for (const id of late) this.doomed.delete(id);
    if (late.length > 0) void this.close(late);

    // If the tab in front here is among those that went for good, what stood
    // next to it in its space takes its place.
    let closed: { successor: TabId | null } | null = null;
    this.store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      const was = window?.activeTabId ?? null;
      if (was !== null && gone.includes(was) && !isKept(draft.tabs[was])) {
        closed = { successor: pickSuccessor(draft, WINDOW_ID, was) };
      }
      for (const id of gone) {
        const record = draft.tabs[id];
        // A pinned tab or favorite stays in the sidebar, without a page.
        if (record && isKept(record)) {
          record.status = 'asleep';
          if (window?.activeTabId === id) window.activeTabId = null;
        } else {
          deleteTab(draft, id);
        }
      }
      const home =
        draft.spaces[window?.spaceId ?? ''] ?? draft.spaces[draft.spaceOrder[0] ?? SPACE_ID];
      // New tabs go to the top of the space the window is on; several that
      // turn up together keep the order Chromium has them in. In a private
      // window, whose tabs are a row across the top, they go to its end:
      // a new tab is the last in the row, next to the button that opens one.
      const atEnd = window?.kind === 'private';
      for (const id of atEnd ? made : [...made].reverse()) {
        if (!home) continue;
        draft.tabs[id] = {
          ...createTabRecord(id, now),
          profileId: home.profileId,
          spaceId: home.id,
        };
        if (atEnd) home.tabs.push(id);
        else insertTab(draft, id, home.id, null);
      }
      // Those that came back go where they were: into their space if it is
      // still there, in the order their numbers say.
      const byPlace = (a: { at: number | null }, b: { at: number | null }) =>
        (a.at ?? Number.NEGATIVE_INFINITY) - (b.at ?? Number.NEGATIVE_INFINITY);
      for (const { id, space, at: given } of back.sort(byPlace)) {
        const kept = draft.spaces[space];
        // Not into a space that has since been given to another profile:
        // the page is one of this window's profile.
        const target =
          kept && !kept.ephemeral && kept.profileId === window?.profileId ? kept : home;
        if (!target) continue;
        draft.tabs[id] = {
          ...createTabRecord(id, now),
          profileId: target.profileId,
          spaceId: target.id,
        };
        // The top is a number before every number the list has.
        const first = Math.min(0, ...target.tabs.map((other) => this.keys.get(other) ?? 0));
        const at = given ?? first - 1;
        target.tabs.splice(placeFor(target.tabs, this.keys, at), 0, id);
        this.keys.set(id, at);
      }
      for (const [id, at] of seen) {
        const record = draft.tabs[id];
        if (record) record.lastActiveAt = at;
      }
    });

    for (const tab of tabs) this.describe(tab);
    this.activated(
      all.find((tab) => tab.isActive)?.id ?? null,
      closed,
      new Set(back.map((one) => one.id)),
    );
    // A page of this window's profile is not left open for a tab that is
    // another profile's now. The tab stays where it is pinned, without one.
    if (foreign.length > 0) void this.drop(foreign);
  }

  /** Takes in what Chromium says of one tab, as an event brings it. */
  private apply(tab: ChromiumTab): void {
    if (tab.id === this.spare && !isNowhere(tab.url)) {
      // The browser took the spare somewhere itself: its settings, its
      // history and the like open in the tab in front when that tab is on
      // nothing, and with no tab of Yozora's that is the spare. It is a tab
      // like any other from then on, and a reading takes it in as one.
      this.spare = null;
      void this.read();
      return;
    }
    this.describe(tab);
    // A tab coming to the front is acted on; one leaving it is not: the one
    // that takes its place says so itself, and until it has there is nothing
    // to conclude.
    if (!tab.isActive || tab.id === this.front) return;
    const id = this.owner.get(tab.id);
    if (id && this.belongsHere(this.store.state, id)) {
      this.activated(tab.id, null);
    } else {
      // A tab that does not belong where the window is. Whether it was asked
      // for, or Chromium only moved on to it because the tab in front here
      // was closed, cannot be told from this: word of the closing may not
      // have come yet. A reading of all the tabs can tell, and decides.
      void this.read();
    }
  }

  /** Whether a tab is one the window can have in front where it is: a favorite, or of its space. */
  private belongsHere(state: BrowserState, tabId: TabId): boolean {
    const tab = state.tabs[tabId];
    if (!tab) return false;
    return tab.placement === 'favorite' || tab.spaceId === state.windows[WINDOW_ID]?.spaceId;
  }

  /**
   * A tab that was taken for one of Yozora's before it had an address, and
   * turns out to be on the browser's new tab page: the tab a new window came
   * with. It is the window's spare after all, and leaves the sidebar.
   */
  private isSpareAfterAll(tab: ChromiumTab, id: TabId): boolean {
    if (this.spare !== null || !BROWSERS_NEW_TAB.test(tab.url)) return false;
    const record = this.store.state.tabs[id];
    // Only a tab that has been nowhere (a new window's tab is on nothing for
    // a moment before it is on that page): one that was somewhere is the user's.
    if (record?.placement !== 'tab' || (record.url !== '' && record.url !== NOTHING)) return false;
    this.owner.delete(tab.id);
    this.live.delete(id);
    this.asleep.delete(id);
    this.spare = tab.id;
    this.deeds.remember(tab.id, JSON.stringify({ spare: true } satisfies Remembered));
    this.store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window?.activeTabId === id) window.activeTabId = null;
      deleteTab(draft, id);
    });
    return true;
  }

  /** Writes what Chromium says of one tab into its record. */
  private describe(tab: ChromiumTab): void {
    const id = this.owner.get(tab.id);
    if (!id) return;
    if (this.isSpareAfterAll(tab, id)) return;
    const loading = tab.networkState === WAITING || tab.networkState === LOADING;
    // A page that loads, or is looked at, is not let go any more.
    if (loading || tab.isActive) this.asleep.delete(id);
    // Sounding, or it would be were it not muted.
    const sounding =
      tab.alertStates.includes(AUDIO_PLAYING) || tab.alertStates.includes(AUDIO_MUTING);
    const settled = (this.settling.get(id) ?? 0) <= Date.now();
    if (settled) this.settling.delete(id);
    const sounded = this.sounding.has(id);
    if (sounding) this.sounding.add(id);
    else this.sounding.delete(id);
    // A page that begins to load is not an article until it is seen to be,
    // and shows no reader view; one that is all there is asked, once.
    const began = loading && !this.loading.has(id);
    if (loading) {
      this.loading.add(id);
      this.judged.delete(id);
    } else {
      this.loading.delete(id);
    }
    const ask = !loading && !this.judged.has(id) && !this.asleep.has(id) && isWebUrl(tab.url);
    if (ask) this.judged.add(id);
    this.store.update((draft) => {
      const record = draft.tabs[id];
      if (!record) return;
      if (settled) {
        record.media = mediaAfter(
          { media: record.media, url: record.url, sounding: sounded },
          { url: tab.url, sounding },
        );
      }
      if (began) {
        record.readable = false;
        record.reading = false;
      }
      record.url = tab.url;
      record.title = tab.title;
      record.favicon = tab.favicon.dataUrl || null;
      record.status = loading ? 'loading' : this.asleep.has(id) ? 'asleep' : 'ready';
      record.audible = tab.alertStates.includes(AUDIO_PLAYING);
      record.muted = tab.alertStates.includes(AUDIO_MUTING);
      // Every other alert is a use of the page that closing it would end:
      // see `Tab.inUse`.
      record.inUse = tab.alertStates.some(
        (state) => state !== AUDIO_PLAYING && state !== AUDIO_MUTING,
      );
    });
    if (ask) void this.judge(id, tab.id, tab.url);
  }

  /**
   * Chromium has a tab in front (or, for a moment, none). What that means
   * for the window:
   *
   * - a tab that belongs where the window is (of its space, or a favorite):
   *   that is the tab in front;
   * - a tab of another space, while the tab in front here is still there:
   *   something asked for that tab by name, and the window goes to its space;
   * - a tab of another space, because the tab in front here was closed and
   *   Chromium moved on to its neighbour: the window stays where it is, and
   *   the tab that stood next to the closed one comes to the front, or none
   *   if there is none;
   * - a tab of another space that has only just arrived in this window, in
   *   front (kept from a little window, or a closed tab opened again): the
   *   window goes to its space, whether or not it had a tab in front;
   * - a tab of another space, with none in front here: nothing. The window
   *   is showing a space without a tab in front, and goes on doing so. The
   *   same when Chromium was only made to move on so that a page could be
   *   let go (`leave`), and when it is the spare.
   *
   * The window never goes to a space it cannot show, one of another profile:
   * a page that is in front for a tab there is on its way out (`replace`).
   */
  private activated(
    front: string | null,
    closed: { successor: TabId | null } | null,
    arrived: ReadonlySet<TabId> = new Set(),
  ): void {
    this.front = front;
    const frontId = front ? (this.owner.get(front) ?? null) : null;
    const parked = this.parking;
    this.parking = false;
    let wanted: TabId | null = null;

    this.store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (!window) return;
      const show = (tabId: TabId | null) => {
        window.activeTabId = tabId;
        const record = tabId ? draft.tabs[tabId] : undefined;
        if (record) record.lastActiveAt = Date.now();
      };

      if (frontId === null) {
        // None, or the spare: no tab of Yozora's is in front.
        if (closed) {
          show(closed.successor);
          wanted = closed.successor;
        } else if (!parked && (front === null || front === this.spare)) {
          show(null);
        }
        return;
      }
      if (this.belongsHere(draft, frontId)) {
        if (!parked) show(frontId);
        return;
      }
      const was = window.activeTabId;
      const space = draft.tabs[frontId]?.spaceId;
      if (closed) {
        show(closed.successor);
        wanted = closed.successor;
      } else if (
        !parked &&
        space &&
        showsSpace(draft, WINDOW_ID, space) &&
        ((was !== null && draft.tabs[was]) || arrived.has(frontId))
      ) {
        if (was !== null && draft.tabs[was]) window.lastActiveBySpace[window.spaceId] = was;
        window.spaceId = space;
        show(frontId);
      }
    });

    // The window's choice, where it differs from Chromium's, is made
    // Chromium's too: the page shown is the page in front.
    if (wanted !== null && wanted !== frontId) void this.activate(wanted);
    // With a real tab in front, the spare has done its work.
    if (frontId !== null && this.spare !== null && this.started && !parked) {
      const spare = this.spare;
      this.spare = null;
      void this.following?.connection.closeNodes([spare]);
    }
  }
}
