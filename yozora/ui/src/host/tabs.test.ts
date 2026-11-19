import type { ChromiumTab, Container, TabStripServiceRemote, TabsEvent } from 'chromium:tabs';
import { Store } from '@model/state/store';
import { DEFAULT_PROFILE_ID, DEFAULT_THEME } from '@model/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } from './state';

/** What stands in for Chromium's stream of tab events: the last one bound can be fed by hand. */
const streams: { events: (events: TabsEvent[]) => void; closed: boolean }[] = [];

vi.mock('chromium:tabs', () => ({
  TabsObserverReceiver: class {
    private readonly entry: (typeof streams)[number];
    constructor(observer: { onTabEvents(events: TabsEvent[]): void }) {
      this.entry = { events: (events) => observer.onTabEvents(events), closed: false };
    }
    $ = {
      bindHandle: () => {
        streams.push(this.entry);
      },
      close: () => {
        this.entry.closed = true;
      },
    };
  },
}));

// The page's size and colour scheme are asked for when the state is made.
vi.stubGlobal('innerWidth', 240);
vi.stubGlobal('innerHeight', 800);
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));

const { ChromiumTabs, splitsIn, tabsIn } = await import('./tabs');

function tab(id: string, overrides: Partial<ChromiumTab> = {}): ChromiumTab {
  return {
    id,
    title: `Tab ${id}`,
    url: `https://${id}.example/`,
    favicon: { dataUrl: '' },
    alertStates: [],
    networkState: 0,
    isActive: false,
    isSelected: false,
    isBlocked: false,
    ...overrides,
  };
}

/** A tab strip as Chromium describes it: pinned tabs, then the rest, some in a group. */
function strip(pinned: ChromiumTab[], rest: ChromiumTab[], grouped: ChromiumTab[] = []): Container {
  const leaf = (data: ChromiumTab): Container => ({ data: { tab: data }, children: [] });
  return {
    data: { tabStrip: { id: 'strip' } },
    children: [
      { data: { pinnedTabs: { id: 'pinned' } }, children: pinned.map(leaf) },
      {
        data: { unpinnedTabs: { id: 'unpinned' } },
        children: [
          ...rest.map(leaf),
          ...(grouped.length > 0
            ? [{ data: { tabGroup: { id: 'group' } }, children: grouped.map(leaf) }]
            : []),
        ],
      },
    ],
  };
}

/** A tab strip with these tabs, two of them side by side. */
function stripWithSplit(
  rest: ChromiumTab[],
  pair: [ChromiumTab, ChromiumTab],
  splitRatio = 0.5,
  id = '7',
): Container {
  const tree = strip([], rest);
  tree.children[1]?.children.push({
    data: { splitTab: { id, data: { splitRatio } } },
    children: pair.map((data) => ({ data: { tab: data }, children: [] })),
  });
  return tree;
}

/** A browser whose tabs are whatever `now` is at the time of asking. */
function browser(initial: Container) {
  const state = {
    now: initial,
    connections: 0,
    closed: 0,
    activated: [] as string[],
    /** Addresses tabs were opened on, and the tabs that were asked to be closed. */
    opened: [] as string[],
    closedTabs: [] as string[][],
  };
  const connect = (): TabStripServiceRemote => {
    state.connections += 1;
    let asked = false;
    return {
      $: {
        close: () => {
          state.closed += 1;
        },
      },
      getTabs: () => {
        // As the real one: a connection answers once.
        if (asked) return new Promise(() => {});
        asked = true;
        return Promise.resolve({ tabStrip: state.now, stream: { handle: {} } });
      },
      createTabAt: (_position: unknown, url: string | null) => {
        state.opened.push(url ?? '');
        return Promise.resolve(tab('new'));
      },
      closeNodes: (ids: string[]) => {
        state.closedTabs.push(ids);
        return Promise.resolve();
      },
      activateTab: (id: string) => {
        state.activated.push(id);
        return Promise.resolve();
      },
      moveNode: () => Promise.resolve(),
    };
  };
  return { state, connect };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

/** What the tabs ask of the browser beyond its tab strip, and what was asked. */
const deeds = {
  kept: {} as Record<string, string>,
  told: [] as { id: string; data: unknown }[],
  noPage: new Set<string>(),
  unloads: [] as string[],
  went: [] as { id: string; url: string }[],
  remembered: (ids: string[]) =>
    Promise.resolve(
      Object.fromEntries(
        ids.filter((id) => deeds.kept[id]).map((id) => [id, deeds.kept[id] ?? '']),
      ),
    ),
  remember: (id: string, data: string) => {
    deeds.kept[id] = data;
    deeds.told.push({ id, data: JSON.parse(data) });
  },
  unloaded: (ids: string[]) => Promise.resolve(ids.filter((id) => deeds.noPage.has(id))),
  unload: (id: string) => {
    deeds.unloads.push(id);
    return Promise.resolve(true);
  },
  navigate: (id: string, url: string) => void deeds.went.push({ id, url }),
  /** What each page script comes to, and which were run in which tab. */
  answers: { readable: 'false', reader: 'none', pictureInPicture: 'false' } as Record<
    string,
    string
  >,
  ran: [] as { id: string; script: string }[],
  pageScript: (id: string, script: 'readable' | 'reader' | 'pictureInPicture') => {
    deeds.ran.push({ id, script });
    return Promise.resolve(deeds.answers[script] ?? '');
  },
  /** Tabs told to pause or to play on. */
  played: [] as { id: string; playing: boolean }[],
  setPlaying: (id: string, playing: boolean) => void deeds.played.push({ id, playing }),
  /** The pairs asked to be shown side by side, the tabs whose split was ended, the widths asked for. */
  splits: [] as [string, string][],
  unsplits: [] as string[],
  ratios: [] as { id: string; ratio: number }[],
  /** Addresses opened in a tab that was not brought forward, with what was kept about each. */
  behind: [] as { url: string; data: unknown }[],
  openBehind: (url: string, data: string) => {
    deeds.behind.push({ url, data: JSON.parse(data) });
    deeds.kept.peeked = data;
    return Promise.resolve('peeked' as string | null);
  },
  split: (first: string, second: string) => {
    deeds.splits.push([first, second]);
    return Promise.resolve(true);
  },
  unsplit: (id: string) => void deeds.unsplits.push(id),
  setSplitRatio: (id: string, ratio: number) => void deeds.ratios.push({ id, ratio }),
  // A tab Chromium calls `a` is `y_a` to Yozora, so the two cannot be mistaken.
  newId: (chromiumId: string) => `y_${chromiumId}`,
};

const WORK = 's_work';

describe('tabsIn', () => {
  it('lists the tabs top to bottom, whatever they are grouped in', () => {
    const tree = strip([tab('p')], [tab('a'), tab('b')], [tab('g1'), tab('g2')]);
    expect(tabsIn(tree).map((entry) => entry.id)).toEqual(['p', 'a', 'b', 'g1', 'g2']);
  });
});

describe('ChromiumTabs', () => {
  let store: Store;

  beforeEach(() => {
    streams.length = 0;
    deeds.kept = {};
    deeds.told = [];
    deeds.noPage = new Set();
    deeds.unloads = [];
    deeds.went = [];
    deeds.behind = [];
    deeds.played = [];
    deeds.ran = [];
    deeds.answers = { readable: 'false', reader: 'none', pictureInPicture: 'false' };
    deeds.splits = [];
    deeds.unsplits = [];
    deeds.ratios = [];
    store = new Store(createStartingState());
  });

  const window = () => store.state.windows[WINDOW_ID];
  const tabsOf = (spaceId: string) => store.state.spaces[spaceId]?.tabs;
  const spaceTabs = () => tabsOf(SPACE_ID);
  const active = () => window()?.activeTabId;
  const events = (...list: TabsEvent[]) => streams.at(-1)?.events(list);
  const changed = (data: ChromiumTab): TabsEvent => ({ dataChangedEvent: { tab: { data } } });
  const created: TabsEvent = { tabsCreatedEvent: { tabs: [] } };
  const closedEvent = (...nodeIds: string[]): TabsEvent => ({ nodesClosedEvent: { nodeIds } });
  /** A second space, and the window put on it with no tab in front. */
  const addWork = (goThere = true) => {
    store.update((draft) => {
      draft.spaces[WORK] = {
        id: WORK,
        name: 'Work',
        icon: '🪐',
        profileId: DEFAULT_PROFILE_ID,
        theme: DEFAULT_THEME,
        pinned: [],
        tabs: [],
        ephemeral: false,
      };
      draft.spaceOrder.push(WORK);
      const state = draft.windows[WINDOW_ID];
      if (!state || !goThere) return;
      if (state.activeTabId) state.lastActiveBySpace[state.spaceId] = state.activeTabId;
      state.spaceId = WORK;
      state.activeTabId = null;
    });
  };
  /** Pins a tab, as the sidebar would. */
  const pin = (id: string, url = 'https://pinned.example/') => {
    store.update((draft) => {
      const record = draft.tabs[id];
      const space = draft.spaces[record?.spaceId ?? ''];
      if (!record || !space) return;
      space.tabs = space.tabs.filter((other) => other !== id);
      space.pinned.push(id);
      record.placement = 'pinned';
      record.home = { url, title: null, pageTitle: 'Pinned', favicon: null };
    });
  };

  it('fills the state with the tabs of the window, in order, and says which is in front', async () => {
    const { connect } = browser(
      strip([], [tab('a'), tab('b', { isActive: true, title: 'Second' })]),
    );
    await new ChromiumTabs(store, connect, deeds).start();

    expect(spaceTabs()).toEqual(['y_a', 'y_b']);
    expect(active()).toBe('y_b');
    expect(store.state.tabs.y_b).toMatchObject({
      title: 'Second',
      url: 'https://b.example/',
      status: 'ready',
      favicon: null,
      spaceId: SPACE_ID,
    });
  });

  it('puts a new tab at the end in a private window, whose tabs are a row across the top', async () => {
    const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
    await new ChromiumTabs(store, connect, deeds).start();
    // In an ordinary window a new tab goes to the top of the sidebar.
    state.now = strip([], [tab('a'), tab('b'), tab('c', { isActive: true })]);
    events(created);
    await settle();
    expect(spaceTabs()).toEqual(['y_c', 'y_a', 'y_b']);

    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.kind = 'private';
    });
    // Several that turn up together keep the order Chromium has them in.
    state.now = strip([], [tab('a'), tab('b'), tab('c'), tab('d'), tab('e', { isActive: true })]);
    events(created);
    await settle();
    expect(spaceTabs()).toEqual(['y_c', 'y_a', 'y_b', 'y_d', 'y_e']);
    expect(active()).toBe('y_e');
  });

  it('gives every tab an id of its own and has the browser keep it with the tab', async () => {
    const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
    const tabs = new ChromiumTabs(store, connect, deeds);
    await tabs.start();
    expect(deeds.told.slice(0, 2)).toMatchObject([
      { id: 'a', data: { id: 'y_a' } },
      { id: 'b', data: { id: 'y_b' } },
    ]);
    // And where each is in the sidebar: its space, and a number that grows down the list.
    const kept = (id: string) => JSON.parse(deeds.kept[id] ?? '{}');
    expect(kept('a')).toMatchObject({ id: 'y_a', space: SPACE_ID });
    expect(kept('b')).toMatchObject({ id: 'y_b', space: SPACE_ID });
    expect(kept('b').at).toBeGreaterThan(kept('a').at);
    expect(tabs.chromiumId('y_b')).toBe('b');
    expect(tabs.chromiumId('y_nowhere')).toBeNull();
  });

  it('applies a change to one tab as it comes, without reading everything again', async () => {
    const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
    await new ChromiumTabs(store, connect, deeds).start();

    events(
      changed(
        tab('a', {
          isActive: true,
          title: 'Loading…',
          networkState: 2,
          alertStates: [3],
          favicon: { dataUrl: 'data:image/png;base64,AAAA' },
        }),
      ),
    );

    expect(store.state.tabs.y_a).toMatchObject({
      title: 'Loading…',
      status: 'loading',
      audible: true,
      muted: false,
      favicon: 'data:image/png;base64,AAAA',
    });
    expect(state.connections).toBe(1);
  });

  it('follows the tab in front as it changes', async () => {
    const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
    await new ChromiumTabs(store, connect, deeds).start();

    events(changed(tab('a', { isActive: false })), changed(tab('b', { isActive: true })));
    expect(active()).toBe('y_b');
  });

  it('reads the tabs again when one is opened or closed, on a connection of its own', async () => {
    const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
    await new ChromiumTabs(store, connect, deeds).start();
    const first = streams.at(-1);

    state.now = strip([], [tab('a'), tab('c', { isActive: true })]);
    first?.events([created]);
    await settle();

    // A new tab goes to the top of the space the window is on.
    expect(spaceTabs()).toEqual(['y_c', 'y_a']);
    expect(active()).toBe('y_c');
    // The connection and the stream of the first reading are let go.
    expect(state.connections).toBe(2);
    expect(state.closed).toBe(1);
    expect(first?.closed).toBe(true);

    state.now = strip([], [tab('c', { isActive: true })]);
    events(closedEvent('a'));
    await settle();
    expect(spaceTabs()).toEqual(['y_c']);
    expect(store.state.tabs.y_a).toBeUndefined();
  });

  it('reads once more, not once per event, when several things change at once', async () => {
    const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
    await new ChromiumTabs(store, connect, deeds).start();

    state.now = strip([], [tab('a', { isActive: true }), tab('b'), tab('c')]);
    events(created, created, created);
    await settle();
    expect(spaceTabs()).toEqual(['y_b', 'y_c', 'y_a']);
    expect(state.connections).toBeLessThanOrEqual(3);
  });

  it('takes an archived tab off the archive when the browser opens that very tab again', async () => {
    const { Archive } = await import('./archive');
    const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
    const tabs = new ChromiumTabs(store, connect, deeds);
    await tabs.start();
    const archive = new Archive(store, {
      close: (ids) => void tabs.close(ids),
      open: () => {},
      goToSpace: () => {},
    });
    archive.start();

    // Archived by hand: it is on the list, and the browser is asked to close it.
    archive.archive('y_b');
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['y_b']);
    await settle();
    expect(state.closedTabs).toEqual([['b']]);
    state.now = strip([], [tab('a', { isActive: true })]);
    events(closedEvent('b'));
    await settle();
    expect(store.state.tabs.y_b).toBeUndefined();
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['y_b']);

    // ⇧⌘T: the browser brings the tab back, as another tab of its own, with
    // what was kept about it.
    deeds.kept = { b2: JSON.stringify({ id: 'y_b', seen: 5 }) };
    state.now = strip([], [tab('a'), tab('b2', { isActive: true })]);
    events(created);
    await settle();
    expect(tabs.chromiumId('y_b')).toBe('b2');
    expect(store.state.tabs.y_b).toBeDefined();
    expect(store.state.archived).toEqual([]);
  });

  describe('with more than one space', () => {
    it('puts a new tab into the space the window is on, and leaves every other where it is', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      await new ChromiumTabs(store, connect, deeds).start();
      addWork();

      state.now = strip([], [tab('a'), tab('b'), tab('w', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(SPACE_ID)).toEqual(['y_a', 'y_b']);
      expect(tabsOf(WORK)).toEqual(['y_w']);
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: 'y_w' });

      // Whatever order Chromium has them in, the sidebar's is its own.
      state.now = strip([], [tab('b'), tab('a'), tab('w', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(SPACE_ID)).toEqual(['y_a', 'y_b']);
    });

    it('shows no tab in front on a space that has none, whatever Chromium has in front', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      await new ChromiumTabs(store, connect, deeds).start();
      addWork();

      // Chromium's own tab in front changes, in the other space.
      state.now = strip([], [tab('a'), tab('b', { isActive: true })]);
      events(changed(tab('a', { isActive: false })), changed(tab('b', { isActive: true })));
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });
    });

    it('shows a tab that is asked for while Chromium already has it in front, out of sight', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      // The window went to a space with no tab in front: Chromium still has
      // `a` in front, and nothing of it is shown.
      addWork();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });

      // Asked for by name: Chromium has nothing to say, it is in front
      // already. The window takes it in itself, and goes to its space.
      state.activated.length = 0;
      await tabs.activate('y_a');
      expect(state.activated).toEqual([]);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'y_a' });
    });

    it('is not taken to a space it cannot show by a tab there that is asked for', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      addWork();
      // The space the window left is another profile's now.
      store.update((draft) => {
        const space = draft.spaces[SPACE_ID];
        if (space) space.profileId = 'Profile 1';
      });
      await tabs.activate('y_a');
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });
    });

    it('shows a closed tab that is opened again, in its space, also from a space with no tab in front', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      addWork();
      // The window is on a space with no tab in front.
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });

      // The browser opens a closed tab again, in front, with what was kept
      // about it: the space it was closed in.
      deeds.kept = { r: JSON.stringify({ id: 'y_back', seen: 5, space: SPACE_ID, at: -1 }) };
      state.now = strip([], [tab('a'), tab('b'), tab('r', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(SPACE_ID)).toContain('y_back');
      expect(tabsOf(WORK)).toEqual([]);
      // The window goes there: the tab that was asked for is what is shown.
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'y_back' });
    });

    it('takes a tab sent from another window into its space, at the top, and goes there', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      addWork();
      // The window is on a space with no tab in front.
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });

      // A page kept from a little window arrives, in front, with where it is to go.
      deeds.kept = { k: JSON.stringify({ id: 'y_kept', seen: 5, space: SPACE_ID }) };
      state.now = strip([], [tab('a'), tab('b'), tab('k', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(SPACE_ID)).toEqual(['y_kept', 'y_a', 'y_b']);
      expect(tabsOf(WORK)).toEqual([]);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'y_kept' });

      // And one more, later: at the top again, above the one before.
      deeds.kept = { ...deeds.kept, m: JSON.stringify({ id: 'y_more', seen: 6, space: SPACE_ID }) };
      state.now = strip([], [tab('a'), tab('b'), tab('k'), tab('m', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(SPACE_ID)).toEqual(['y_more', 'y_kept', 'y_a', 'y_b']);
    });

    it('has the browser keep with a tab that is sent off the space it is to be in', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      deeds.told = [];
      expect(tabs.sendOff('y_a', 's_origin')).toBe('a');
      expect(deeds.told.at(-1)).toMatchObject({ id: 'a', data: { id: 'y_a', space: 's_origin' } });
      expect(deeds.told.at(-1)?.data).not.toHaveProperty('at');
      // With no space it goes where the other window is.
      expect(tabs.sendOff('y_a', null)).toBe('a');
      expect(deeds.told.at(-1)?.data).not.toHaveProperty('space');
      expect(tabs.sendOff('y_nowhere', 's_origin')).toBeNull();
    });

    it('does not write over what was sent with a tab while it is still here', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      // A second tab, which is sent off: moving it can take the browser a
      // while, when a window has to be opened for it first.
      state.now = strip([], [tab('a'), tab('b', { isActive: true })]);
      events(created);
      await settle();
      const sent = Object.keys(store.state.tabs).find((id) => tabs.chromiumId(id) === 'b') ?? '';
      deeds.told = [];
      expect(tabs.sendOff(sent, 's_origin')).toBe('b');
      expect(deeds.told).toHaveLength(1);
      // The lists change (another tab arrives), and the tab is looked at:
      // neither tells the browser where the tab is here.
      state.now = strip([], [tab('a'), tab('b', { isActive: true }), tab('c')]);
      events(created);
      await settle();
      store.update((draft) => {
        const record = draft.tabs[sent];
        if (record) record.lastActiveAt += 1000;
      });
      await settle();
      expect(deeds.told.filter((one) => one.id === 'b')).toHaveLength(1);
      expect(deeds.told.find((one) => one.id === 'b')?.data).toMatchObject({ space: 's_origin' });
      expect(deeds.told.find((one) => one.id === 'b')?.data).not.toHaveProperty('at');
    });

    it('goes to the space of a tab that is asked for by name', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      await new ChromiumTabs(store, connect, deeds).start();
      addWork();
      state.now = strip([], [tab('a'), tab('b'), tab('w', { isActive: true })]);
      events(created);
      await settle();

      // With a tab in front here, another space's tab comes to the front.
      state.now = strip([], [tab('a'), tab('b', { isActive: true }), tab('w')]);
      events(changed(tab('w', { isActive: false })), changed(tab('b', { isActive: true })));
      await settle();
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'y_b' });
      expect(window()?.lastActiveBySpace[WORK]).toBe('y_w');
    });

    it('stays in its space when the tab in front is closed, and brings its neighbour forward', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      await new ChromiumTabs(store, connect, deeds).start();
      addWork();
      state.now = strip([], [tab('a'), tab('w1'), tab('w2'), tab('w3', { isActive: true })]);
      events(created);
      await settle();
      expect(tabsOf(WORK)).toEqual(['y_w1', 'y_w2', 'y_w3']);
      events(changed(tab('w3', { isActive: false })), changed(tab('w2', { isActive: true })));
      expect(active()).toBe('y_w2');

      // Closed, and Chromium moves on to a tab of the other space.
      state.now = strip([], [tab('a', { isActive: true }), tab('w1'), tab('w3')]);
      events(closedEvent('w2'));
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: 'y_w3' });
      expect(state.activated).toEqual(['w3']);

      // The last of the space closed the same way: no tab in front, same space.
      state.now = strip([], [tab('a', { isActive: true }), tab('w1')]);
      events(closedEvent('w3'));
      await settle();
      expect(active()).toBe('y_w1');
      state.now = strip([], [tab('a', { isActive: true })]);
      events(closedEvent('w1'));
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });
      expect(tabsOf(WORK)).toEqual([]);
      expect(state.activated).toEqual(['w3', 'w1']);
    });

    it("takes Chromium's own choice when that is a tab of the same space", async () => {
      const { connect, state } = browser(
        strip([], [tab('a'), tab('b', { isActive: true }), tab('c')]),
      );
      await new ChromiumTabs(store, connect, deeds).start();

      state.now = strip([], [tab('a', { isActive: true }), tab('c')]);
      events(closedEvent('b'));
      await settle();
      expect(active()).toBe('y_a');
      expect(state.activated).toEqual([]);
    });

    it('is not taken to another space by word of its tab in front that comes before word of the closing', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      await new ChromiumTabs(store, connect, deeds).start();
      addWork();
      state.now = strip([], [tab('a'), tab('w', { isActive: true })]);
      events(created);
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: 'y_w' });

      // The only tab here is closed. Chromium says first that the other
      // space's tab is in front now, and only then that one was closed.
      state.now = strip([], [tab('a', { isActive: true })]);
      events(changed(tab('a', { isActive: true })));
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });
      events(closedEvent('w'));
      await settle();
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: null });
      expect(store.state.tabs.y_w).toBeUndefined();
    });
  });

  describe('after a restart', () => {
    /** The sidebar as it was kept: records without a page, in their lists. */
    const keptSidebar = () => {
      addWork(false);
      store.update((draft) => {
        const asleep = (id: string, spaceId: string) => {
          draft.tabs[id] = { ...createTabRecord(id, 0), spaceId, status: 'asleep' };
        };
        asleep('y_a', SPACE_ID);
        asleep('y_b', SPACE_ID);
        asleep('y_lost', SPACE_ID);
        asleep('y_w', WORK);
        const home = draft.spaces[SPACE_ID];
        const work = draft.spaces[WORK];
        if (home) home.tabs = ['y_b', 'y_lost', 'y_a'];
        if (work) work.tabs = ['y_w'];
      });
    };

    it('fits the tabs that come back to the sidebar that was kept, each in its place', async () => {
      keptSidebar();
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 5 }),
        2: JSON.stringify({ id: 'y_b', seen: 6 }),
        3: JSON.stringify({ id: 'y_w', seen: 7 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2'), tab('3')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      // The order is the sidebar's; a tab that did not come back is gone.
      expect(tabsOf(SPACE_ID)).toEqual(['y_b', 'y_a']);
      expect(tabsOf(WORK)).toEqual(['y_w']);
      expect(store.state.tabs.y_lost).toBeUndefined();
      expect(active()).toBe('y_a');
      expect(store.state.tabs.y_a).toMatchObject({ url: 'https://1.example/', status: 'ready' });
      expect(tabs.chromiumId('y_w')).toBe('3');
      // What was kept by a Yozora that had the lists with the sidebar did
      // not say where a tab is; now each tab is told its place, once.
      expect(deeds.told.map((entry) => entry.id).sort()).toEqual(['1', '2', '3']);
      expect(JSON.parse(deeds.kept['3'] ?? '{}')).toMatchObject({ id: 'y_w', space: WORK });
    });

    it('puts an ordinary tab back where it was, by what the browser kept with it', async () => {
      addWork(false);
      // No list of the sidebar names these: where each was came with the tab.
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', space: SPACE_ID, at: 2, seen: 5 }),
        2: JSON.stringify({ id: 'y_b', space: SPACE_ID, at: 1, seen: 6 }),
        3: JSON.stringify({ id: 'y_w', space: WORK, at: 0, seen: 7 }),
        4: JSON.stringify({ id: 'y_gone', space: 's_deleted', at: 0, seen: 8 }),
      };
      const { connect } = browser(
        strip([], [tab('1', { isActive: true }), tab('2'), tab('3'), tab('4')]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      // In the order their numbers say; one whose space is gone, where the window is.
      expect(tabsOf(SPACE_ID)).toEqual(['y_gone', 'y_b', 'y_a']);
      expect(tabsOf(WORK)).toEqual(['y_w']);
      expect(store.state.tabs.y_w).toMatchObject({ spaceId: WORK, lastActiveAt: 7 });
      expect(tabs.chromiumId('y_a')).toBe('1');
      // Only the tab that is somewhere else now is told so, and the tab in
      // front, which is being looked at now.
      expect(deeds.told.map((entry) => entry.id).sort()).toEqual(['1', '4']);
    });

    it('tells the browser of one tab when one tab is moved', async () => {
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', space: SPACE_ID, at: 0, seen: 5 }),
        2: JSON.stringify({ id: 'y_b', space: SPACE_ID, at: 1, seen: 6 }),
        3: JSON.stringify({ id: 'y_c', space: SPACE_ID, at: 2, seen: 7 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2'), tab('3')]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(tabsOf(SPACE_ID)).toEqual(['y_a', 'y_b', 'y_c']);
      deeds.told = [];

      store.update((draft) => {
        const space = draft.spaces[SPACE_ID];
        if (space) space.tabs = ['y_c', 'y_a', 'y_b'];
      });
      await settle();
      expect(deeds.told.map((entry) => entry.id)).toEqual(['3']);
      expect((deeds.told[0]?.data as { at: number } | undefined)?.at).toBeLessThan(0);
    });

    it('goes to the space of its own tab in front when it has none where it begins', async () => {
      addWork(false);
      deeds.kept = {
        1: JSON.stringify({ id: 'y_w', space: WORK, at: 0, seen: 5 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true })]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(window()?.spaceId).toBe(WORK);
      expect(active()).toBe('y_w');
    });

    it('closes the page that comes back for a pinned tab of a space given to another profile, and stays where it is', async () => {
      keptSidebar();
      pin('y_w', 'https://docs.example/');
      // While this profile had no window open, the space was given away.
      store.update((draft) => {
        const work = draft.spaces[WORK];
        const record = draft.tabs.y_w;
        if (work) work.profileId = 'Profile 1';
        if (record) record.profileId = 'Profile 1';
      });
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 5 }),
        3: JSON.stringify({ id: 'y_w', seen: 7 }),
      };
      // The pinned tab's page was in front when the window was closed.
      const { connect, state } = browser(strip([], [tab('1'), tab('3', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      await tabs.dropped();

      // The page is one of this window's profile, and goes.
      expect(state.closedTabs).toEqual([['3']]);
      // The window is not taken to a space it cannot show.
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: null });
      // The tab is still pinned there, for the windows of its profile.
      expect(store.state.spaces[WORK]?.pinned).toEqual(['y_w']);
      expect(store.state.tabs.y_w).toMatchObject({ placement: 'pinned', profileId: 'Profile 1' });
    });

    it('leaves the page of a pinned tab of a space it can show', async () => {
      keptSidebar();
      pin('y_w', 'https://docs.example/');
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 5 }),
        3: JSON.stringify({ id: 'y_w', seen: 7 }),
      };
      const { connect, state } = browser(strip([], [tab('1'), tab('3', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      await tabs.dropped();
      expect(state.closedTabs).toEqual([]);
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: 'y_w' });
    });

    it('closes the pages of tabs whose place is gone, whatever kind of tab each was', async () => {
      keptSidebar();
      pin('y_a', 'https://docs.example/');
      deeds.kept = { 1: JSON.stringify({ id: 'y_a' }), 2: JSON.stringify({ id: 'y_b' }) };
      const { connect, state } = browser(strip([], [tab('1'), tab('2', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      await tabs.drop(['y_a', 'y_nowhere']);
      expect(state.closedTabs).toEqual([['1']]);
    });

    it('knows when a tab was last looked at, which the browser kept with it', async () => {
      keptSidebar();
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 1000 }),
        // A time yet to come is no time to go by.
        2: JSON.stringify({ id: 'y_b', seen: Date.now() + 86_400_000 }),
        3: JSON.stringify({ id: 'y_w' }),
      };
      const before = Date.now();
      const { connect } = browser(strip([], [tab('1'), tab('2'), tab('3', { isActive: true })]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(store.state.tabs.y_a?.lastActiveAt).toBe(1000);
      expect(store.state.tabs.y_b?.lastActiveAt).toBeLessThanOrEqual(Date.now());
      expect(store.state.tabs.y_b?.lastActiveAt).toBeGreaterThanOrEqual(before);
    });

    it('notes when a tab comes to the front and when it leaves it, and has the browser keep that', async () => {
      keptSidebar();
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 1000 }),
        2: JSON.stringify({ id: 'y_b', seen: 2000 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      deeds.told = [];

      // A moment later, so that the time is another.
      await new Promise((done) => setTimeout(done, 5));
      const before = Date.now();
      // As when the browser says another tab is in front.
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = 'y_b';
      });
      await settle();
      // The tab that was left was looked at until now; the one come to is looked at from now.
      for (const id of ['y_a', 'y_b']) {
        expect(store.state.tabs[id]?.lastActiveAt).toBeGreaterThanOrEqual(before);
      }
      const told = Object.fromEntries(deeds.told.map((entry) => [entry.id, entry.data]));
      expect(told['1']).toMatchObject({ id: 'y_a' });
      expect(told['2']).toMatchObject({ id: 'y_b' });
      expect((told['1'] as { seen: number }).seen).toBeGreaterThanOrEqual(before);
    });

    it('takes a tab on nothing that it knows nothing about for the spare, not for a tab', async () => {
      keptSidebar();
      // As when a window closed just as its spare was asked for, and is opened again.
      deeds.kept = { 1: JSON.stringify({ id: 'y_a', seen: 1000 }) };
      const { connect } = browser(
        strip([], [tab('1', { isActive: true }), tab('2', { url: 'about:blank' })]),
      );
      await new ChromiumTabs(store, connect, deeds).start();
      expect(
        Object.keys(store.state.tabs).filter((id) => store.state.tabs[id]?.url === 'about:blank'),
      ).toEqual([]);
      expect(deeds.told.find((entry) => entry.id === '2')?.data).toEqual({ spare: true });
    });

    it('takes a tab it is told nothing true about for a new one', async () => {
      keptSidebar();
      deeds.kept = { 1: 'not json', 2: JSON.stringify({ id: 'not an id!' }), 3: '[]' };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2'), tab('3')]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(tabsOf(SPACE_ID)).toEqual(['y_1', 'y_2', 'y_3']);
      expect(deeds.told.slice(0, 3).map((entry) => entry.data)).toMatchObject([
        { id: 'y_1' },
        { id: 'y_2' },
        { id: 'y_3' },
      ]);
    });

    it('knows a tab whose record is gone for the tab it was: its id, and its time', async () => {
      keptSidebar();
      // As a tab of another window after a restart, which the sidebar that
      // was kept does not list; or a closed tab the browser opened again.
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 1000 }),
        2: JSON.stringify({ id: 'y_other', seen: 2000 }),
        // Two tabs cannot be the same tab: the second is a new one.
        3: JSON.stringify({ id: 'y_other', seen: 3000 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2'), tab('3')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(tabs.chromiumId('y_other')).toBe('2');
      expect(store.state.tabs.y_other).toMatchObject({ spaceId: SPACE_ID, lastActiveAt: 2000 });
      expect(store.state.tabs.y_3).toBeDefined();
      // The one that is new is told who it is; the other is who it was.
      expect(deeds.told[0]).toMatchObject({ id: '3', data: { id: 'y_3' } });
      for (const entry of deeds.told.filter((one) => one.id === '2')) {
        expect(entry.data).toMatchObject({ id: 'y_other' });
      }
    });

    it('keeps a time with a tab that has its id from before times were kept', async () => {
      keptSidebar();
      deeds.kept = { 1: JSON.stringify({ id: 'y_a' }), 2: JSON.stringify({ id: 'y_b', seen: 6 }) };
      const before = Date.now();
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2')]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(deeds.told[0]?.id).toBe('1');
      expect((deeds.told[0]?.data as { seen: number } | undefined)?.seen).toBeGreaterThanOrEqual(
        before,
      );
    });

    it('has the browser keep the time with a new tab from the start, looked at or not', async () => {
      keptSidebar();
      const before = Date.now();
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2')]));
      await new ChromiumTabs(store, connect, deeds).start();
      // The second was never in front: without a time kept with it, its
      // time would begin again with every start of the browser.
      const behind = deeds.told.find((entry) => entry.id === '2')?.data as { seen?: number };
      expect(behind.seen).toBeGreaterThanOrEqual(before);
    });

    it('counts the tab beside the one in front in a split as looked at too', async () => {
      keptSidebar();
      deeds.kept = {
        1: JSON.stringify({ id: 'y_a', seen: 1000 }),
        2: JSON.stringify({ id: 'y_b', seen: 2000 }),
      };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2'), tab('3')]));
      await new ChromiumTabs(store, connect, deeds).start();
      // The first two side by side, the first with the keyboard.
      store.update((draft) => {
        draft.splits.sp = { id: 'sp', tabIds: ['y_a', 'y_b'], sizes: [0.5, 0.5] };
        for (const id of ['y_a', 'y_b']) {
          const record = draft.tabs[id];
          if (record) record.splitId = 'sp';
        }
      });
      await settle();
      await new Promise((done) => setTimeout(done, 5));
      deeds.told = [];
      const before = Date.now();
      // The keyboard goes to the other half: both are on screen as before.
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = 'y_b';
      });
      await settle();
      expect(deeds.told).toEqual([]);

      // Away to the third: both halves were looked at until now.
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = 'y_3';
      });
      await settle();
      for (const id of ['y_a', 'y_b', 'y_3']) {
        expect(store.state.tabs[id]?.lastActiveAt).toBeGreaterThanOrEqual(before);
      }
      expect(deeds.told.map((entry) => entry.id).sort()).toEqual(['1', '2', '3']);
    });

    it("does not give one of its tabs to two of Chromium's", async () => {
      keptSidebar();
      deeds.kept = { 1: JSON.stringify({ id: 'y_a' }), 2: JSON.stringify({ id: 'y_a' }) };
      const { connect } = browser(strip([], [tab('1', { isActive: true }), tab('2')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(tabs.chromiumId('y_a')).toBe('1');
      expect(tabs.chromiumId('y_2')).toBe('2');
    });

    it('keeps a pinned tab that did not come back, and gives it a tab when it is wanted', async () => {
      keptSidebar();
      pin('y_lost', 'https://docs.example/');
      const { connect, state } = browser(strip([], [tab('1', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(store.state.tabs.y_lost).toMatchObject({ placement: 'pinned', status: 'asleep' });
      expect(tabs.chromiumId('y_lost')).toBeNull();

      await tabs.activate('y_lost');
      expect(state.opened).toEqual(['https://docs.example/']);
      state.now = strip([], [tab('1'), tab('9', { isActive: true, url: 'https://docs.example/' })]);
      events(created);
      await settle();
      expect(tabs.chromiumId('y_lost')).toBe('9');
      expect(active()).toBe('y_lost');
      expect(store.state.tabs.y_lost?.status).toBe('ready');
      expect(JSON.parse(deeds.kept['9'] ?? '')).toMatchObject({ id: 'y_lost' });
    });

    it('knows a tab that has no page loaded', async () => {
      deeds.noPage = new Set(['b']);
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(store.state.tabs.y_b?.status).toBe('asleep');
      // It loads again when it comes to the front.
      events(changed(tab('b', { isActive: true, networkState: 2 })));
      expect(store.state.tabs.y_b?.status).toBe('loading');
    });
  });

  describe('a pinned tab', () => {
    it('is not removed by closing it: it goes back to its page and is unloaded', async () => {
      const { connect, state } = browser(
        strip([], [tab('a', { isActive: true }), tab('p', { url: 'https://elsewhere.example/' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      pin('y_p');

      await tabs.close(['y_p']);
      expect(state.closedTabs).toEqual([]);
      expect(deeds.went).toEqual([{ id: 'p', url: 'https://pinned.example/' }]);
      expect(deeds.unloads).toEqual(['p']);
      expect(store.state.tabs.y_p).toMatchObject({
        placement: 'pinned',
        status: 'asleep',
        url: 'https://pinned.example/',
        title: 'Pinned',
      });
      expect(store.state.spaces[SPACE_ID]?.pinned).toEqual(['y_p']);
      expect(active()).toBe('y_a');
    });

    it('leaves the view when it is closed in front, for the tab next to it', async () => {
      const { connect, state } = browser(
        strip([], [tab('a'), tab('p', { isActive: true, url: 'https://pinned.example/' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      pin('y_p');

      await tabs.close(['y_p']);
      expect(active()).toBe('y_a');
      expect(state.activated).toEqual(['a']);
      // At its page already: not sent there again.
      expect(deeds.went).toEqual([]);
      expect(deeds.unloads).toEqual(['p']);
    });

    it('has Chromium bring a blank tab forward when there is nothing else to show', async () => {
      const { connect, state } = browser(
        strip([], [tab('p', { isActive: true, url: 'https://pinned.example/' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      pin('y_p');

      await tabs.close(['y_p']);
      expect(active()).toBeNull();
      expect(state.opened).toEqual(['about:blank']);

      // Chromium: the blank tab is in front now. The pinned tab is still a tab.
      state.now = strip(
        [],
        [
          tab('p', { url: 'https://pinned.example/' }),
          tab('blank', { isActive: true, url: 'about:blank' }),
        ],
      );
      events(created);
      await settle();
      expect(active()).toBeNull();
      expect(Object.keys(store.state.tabs)).toEqual(['y_p']);
      expect(state.closedTabs).toEqual([]);

      // Wanted again, it comes to the front and the blank tab goes.
      await tabs.activate('y_p');
      expect(state.activated).toEqual(['p']);
      state.now = strip(
        [],
        [
          tab('p', { isActive: true, url: 'https://pinned.example/' }),
          tab('blank', { url: 'about:blank' }),
        ],
      );
      events(changed(tab('blank', { url: 'about:blank' })), changed(tab('p', { isActive: true })));
      await settle();
      expect(active()).toBe('y_p');
      expect(state.closedTabs).toEqual([['blank']]);
    });

    it('can be had in front from any space when it is a favorite', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('f')]));
      await new ChromiumTabs(store, connect, deeds).start();
      store.update((draft) => {
        const record = draft.tabs.y_f;
        const home = draft.spaces[SPACE_ID];
        if (!record || !home) return;
        home.tabs = home.tabs.filter((id) => id !== 'y_f');
        draft.profiles[DEFAULT_PROFILE_ID]?.favorites.push('y_f');
        record.placement = 'favorite';
        record.spaceId = null;
        record.home = { url: record.url, title: null, pageTitle: 'Fav', favicon: null };
      });
      addWork();

      state.now = strip([], [tab('a'), tab('f', { isActive: true })]);
      events(changed(tab('f', { isActive: true })));
      await settle();
      // In front, and the window is still on the space it was on.
      expect(window()).toMatchObject({ spaceId: WORK, activeTabId: 'y_f' });
    });
  });

  describe('unloading', () => {
    it("lets a tab's page go and says so, until it loads again", async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      await tabs.unload('y_b');
      expect(deeds.unloads).toEqual(['b']);
      expect(store.state.tabs.y_b?.status).toBe('asleep');
      expect(active()).toBe('y_a');

      events(changed(tab('b', { networkState: 2 })));
      expect(store.state.tabs.y_b?.status).toBe('loading');
    });
  });

  describe('a window that keeps no tab', () => {
    it('opens a tab on nothing before closing its last, and keeps that tab out of sight', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      await tabs.close(['y_a']);
      expect(state.opened).toEqual(['about:blank']);
      expect(state.closedTabs).toEqual([['a']]);

      // Chromium: the blank tab is there and in front, the other is gone.
      state.now = strip([], [tab('blank', { isActive: true, url: 'about:blank', title: '' })]);
      events(created);
      await settle();
      expect(store.state.tabs).toEqual({});
      expect(spaceTabs()).toEqual([]);
      expect(active()).toBeNull();
      // The browser is told what that tab is, to know it again after a restart.
      expect(deeds.told.at(-1)).toEqual({ id: 'blank', data: { spare: true } });
    });

    it('closes other tabs as they are, while one is left', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      await tabs.close(['y_b']);
      expect(state.opened).toEqual([]);
      expect(state.closedTabs).toEqual([['b']]);
    });

    it('lets the blank tab go once a real tab is in front again', async () => {
      deeds.kept = { blank: JSON.stringify({ spare: true }) };
      const { connect, state } = browser(
        strip([], [tab('blank', { isActive: true, url: 'about:blank', title: '' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      // Known from what the browser kept, as after a restart: not a tab.
      expect(store.state.tabs).toEqual({});
      expect(active()).toBeNull();

      state.now = strip([], [tab('blank', { url: 'about:blank' }), tab('n', { isActive: true })]);
      events(created);
      await settle();
      expect(spaceTabs()).toEqual(['y_n']);
      expect(active()).toBe('y_n');
      expect(state.closedTabs).toEqual([['blank']]);

      // And with the last real tab closed later, another is opened.
      state.now = strip([], [tab('n', { isActive: true })]);
      events(closedEvent('blank'));
      await settle();
      await tabs.close(['y_n']);
      expect(state.opened).toEqual(['about:blank']);
    });

    it("takes the tab a new window comes with, on the browser's new tab page, for the spare", async () => {
      const { connect, state } = browser(
        strip([], [tab('ntp', { isActive: true, url: 'chrome://newtab/', title: 'New Tab' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      // No tab of Yozora's: the window shows that it has none.
      expect(store.state.tabs).toEqual({});
      expect(active()).toBeNull();
      expect(deeds.told).toEqual([{ id: 'ntp', data: { spare: true } }]);

      // And goes when a real tab is in front, like any spare.
      state.now = strip(
        [],
        [tab('ntp', { url: 'chrome://newtab/' }), tab('n', { isActive: true })],
      );
      events(created);
      await settle();
      expect(spaceTabs()).toEqual(['y_n']);
      expect(state.closedTabs).toEqual([['ntp']]);
    });

    it('makes the spare a tab when the browser takes it somewhere itself', async () => {
      // An empty window: its one tab is the spare, out of sight.
      const { connect, state } = browser(
        strip([], [tab('ntp', { isActive: true, url: 'chrome://newtab/', title: 'New Tab' })]),
      );
      await new ChromiumTabs(store, connect, deeds).start();
      expect(store.state.tabs).toEqual({});

      // The browser's settings open in the tab in front when it is on nothing.
      const settings = tab('ntp', { isActive: true, url: 'chrome://settings/', title: 'Settings' });
      state.now = strip([], [settings]);
      events(changed(settings));
      await settle();
      expect(spaceTabs()).toEqual(['y_ntp']);
      expect(active()).toBe('y_ntp');
      expect(store.state.tabs.y_ntp?.url).toBe('chrome://settings/');
      // The browser is told it is one of Yozora's tabs now, not the spare.
      expect(deeds.told.at(-1)).toMatchObject({ id: 'ntp', data: { id: 'y_ntp' } });
      // It is not closed as a spare that has done its work.
      expect(state.closedTabs).toEqual([]);
    });

    it('does not take a tab kept as the spare for one when it comes back somewhere', async () => {
      // Kept as the spare, and then taken somewhere before the browser was quit.
      deeds.kept = { old: JSON.stringify({ spare: true }) };
      const { connect } = browser(
        strip([], [tab('old', { isActive: true, url: 'chrome://history/', title: 'History' })]),
      );
      await new ChromiumTabs(store, connect, deeds).start();
      expect(spaceTabs()).toEqual(['y_old']);
      expect(active()).toBe('y_old');
    });

    it('takes it for the spare also when its address is only known later', async () => {
      // As a new window starts: its one tab is there before it is anywhere.
      const { connect } = browser(
        strip([], [tab('ntp', { isActive: true, url: 'about:blank', title: '' })]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      // On nothing, and nothing known of it: the window's own from the start.
      expect(spaceTabs()).toEqual([]);

      events(changed(tab('ntp', { isActive: true, url: 'chrome://newtab/', title: 'New Tab' })));
      await settle();
      expect(store.state.tabs).toEqual({});
      expect(spaceTabs()).toEqual([]);
      expect(active()).toBeNull();
      expect(deeds.told.at(-1)).toEqual({ id: 'ntp', data: { spare: true } });

      // A tab that has been somewhere and goes to that page stays the user's tab.
      const other = browser(strip([], [tab('a', { isActive: true })]));
      const store2 = new Store(createStartingState());
      const tabs2 = new ChromiumTabs(store2, other.connect, deeds);
      await tabs2.start();
      events(changed(tab('a', { isActive: true, url: 'chrome://newtab/' })));
      await settle();
      expect(Object.keys(store2.state.tabs)).toEqual(['y_a']);
    });

    it('does not take a page the user opened on nothing for its own', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      await new ChromiumTabs(store, connect, deeds).start();
      state.now = strip([], [tab('a'), tab('u', { isActive: true, url: 'about:blank' })]);
      events(created);
      await settle();
      expect(spaceTabs()).toEqual(['y_u', 'y_a']);
    });
  });

  describe('two pages side by side', () => {
    it('reads a split Chromium has, as one row of the sidebar', async () => {
      const { connect } = browser(
        stripWithSplit([tab('a'), tab('b')], [tab('c', { isActive: true }), tab('d')], 0.3),
      );
      await new ChromiumTabs(store, connect, deeds).start();
      expect(splitsIn(stripWithSplit([], [tab('c'), tab('d')])).map((split) => split.tabs)).toEqual(
        [['c', 'd']],
      );
      expect(store.state.splits.x_7).toEqual({
        id: 'x_7',
        tabIds: ['y_c', 'y_d'],
        sizes: [0.3, 0.7],
      });
      expect(store.state.tabs.y_c?.splitId).toBe('x_7');
      expect(store.state.tabs.y_a?.splitId).toBeNull();
    });

    it('asks Chromium for a split, on the side named, and takes it on when it is there', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      expect(await tabs.split('y_a', 'y_b')).toBe(true);
      expect(await tabs.split('y_a', 'y_b', 'left')).toBe(true);
      expect(deeds.splits).toEqual([
        ['a', 'b'],
        ['b', 'a'],
      ]);
      // Not the state's yet: it is when Chromium has it.
      expect(store.state.splits).toEqual({});

      state.now = stripWithSplit([], [tab('a', { isActive: true }), tab('b')]);
      events({
        collectionCreatedEvent: {
          position: { path: { components: [] }, index: 0 },
          collection: state.now,
        },
      });
      await settle();
      expect(store.state.splits.x_7?.tabIds).toEqual(['y_a', 'y_b']);
    });

    it('does not ask for what cannot be: a tab beside itself, a pinned tab, a third page', async () => {
      const { connect } = browser(
        stripWithSplit([tab('a'), tab('p')], [tab('c', { isActive: true }), tab('d')]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      pin('y_p');
      expect(await tabs.split('y_a', 'y_a')).toBe(false);
      expect(await tabs.split('y_a', 'y_p')).toBe(false);
      expect(await tabs.split('y_c', 'y_a')).toBe(false);
      expect(await tabs.split('y_a', 'y_c')).toBe(false);
      expect(await tabs.split('y_a', 'y_gone')).toBe(false);
      expect(deeds.splits).toEqual([]);
    });

    it('follows the divider being dragged in Chromium, and asks for a width itself', async () => {
      const { connect } = browser(stripWithSplit([], [tab('c', { isActive: true }), tab('d')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      events({ dataChangedEvent: { splitTab: { data: { id: '7', data: { splitRatio: 0.6 } } } } });
      expect(store.state.splits.x_7?.sizes).toEqual([0.6, 0.4]);

      // Asked of either tab of the two, it is the first one's part that is said.
      tabs.resizeSplit('y_d', [1, 3]);
      expect(store.state.splits.x_7?.sizes).toEqual([0.25, 0.75]);
      expect(deeds.ratios).toEqual([{ id: 'c', ratio: 0.25 }]);
      tabs.resizeSplit('y_d', [1, 0]);
      tabs.resizeSplit('y_d', [1, 1, 1]);
      expect(deeds.ratios).toHaveLength(1);
    });

    it('ends a split in Chromium when asked, and when the sidebar takes it apart', async () => {
      const { connect, state } = browser(
        stripWithSplit([tab('a')], [tab('c', { isActive: true }), tab('d')]),
      );
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();

      tabs.unsplit('y_a');
      expect(deeds.unsplits).toEqual([]);
      tabs.unsplit('y_d');
      expect(deeds.unsplits).toEqual(['d']);

      // Pinned out of its row: the state has no split any more, Chromium still has.
      deeds.unsplits = [];
      store.update((draft) => {
        delete draft.splits.x_7;
        for (const id of ['y_c', 'y_d']) {
          const record = draft.tabs[id];
          if (record) record.splitId = null;
        }
      });
      await settle();
      expect(deeds.unsplits).toEqual(['c']);

      // And once Chromium has ended it, nothing more is asked.
      deeds.unsplits = [];
      state.now = strip([], [tab('a'), tab('c', { isActive: true }), tab('d')]);
      events(closedEvent('split'));
      await settle();
      expect(store.state.splits).toEqual({});
      expect(deeds.unsplits).toEqual([]);
    });

    it('ends a split Chromium brings back that is no row of the sidebar', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      pin('y_b');
      // As after a restart: Chromium still has the two side by side.
      const again = browser(stripWithSplit([], [tab('a', { isActive: true }), tab('b')]));
      deeds.kept = { a: JSON.stringify({ id: 'y_a' }), b: JSON.stringify({ id: 'y_b' }) };
      await new ChromiumTabs(store, again.connect, deeds).start();
      expect(store.state.splits).toEqual({});
      expect(deeds.unsplits).toEqual(['a']);
    });

    it('opens an address beside a tab', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(await tabs.splitWithNew('y_a', 'https://beside.example/')).toBe(true);
      expect(state.opened).toEqual(['https://beside.example/']);
      expect(deeds.splits).toEqual([['a', 'new']]);
    });
  });

  describe('a page for a peek', () => {
    /** A record for a page being peeked at, as `openPeek` makes it. */
    const peekRecord = (id: string) => {
      store.update((draft) => {
        draft.tabs[id] = {
          ...createTabRecord(id, 0),
          placement: 'peek',
          url: 'https://p.example/',
        };
      });
    };

    it('opens it behind, known for its record when it turns up, and in no list', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      peekRecord('y_peek');

      expect(await tabs.openBehind('y_peek', 'https://p.example/')).toBe(true);
      expect(deeds.behind).toEqual([{ url: 'https://p.example/', data: { id: 'y_peek' } }]);
      // Not for a tab there is no record of, nor twice.
      expect(await tabs.openBehind('y_none', 'https://p.example/')).toBe(false);

      state.now = strip([], [tab('a', { isActive: true }), tab('peeked', { title: 'Peeked' })]);
      events(created);
      await settle();
      expect(tabs.chromiumId('y_peek')).toBe('peeked');
      expect(tabs.tabIdOf('peeked')).toBe('y_peek');
      expect(store.state.tabs.y_peek).toMatchObject({ placement: 'peek', title: 'Peeked' });
      expect(spaceTabs()).toEqual(['y_a']);
      expect(active()).toBe('y_a');
      expect(await tabs.openBehind('y_peek', 'https://p.example/')).toBe(false);

      tabs.navigate('y_peek', 'https://elsewhere.example/');
      expect(deeds.went).toEqual([{ id: 'peeked', url: 'https://elsewhere.example/' }]);
    });

    it('closes one that was put away before its tab had turned up', async () => {
      const { connect, state } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      peekRecord('y_peek');
      await tabs.openBehind('y_peek', 'https://p.example/');
      await tabs.close(['y_peek']);
      expect(state.closedTabs).toEqual([]);

      state.now = strip([], [tab('a', { isActive: true }), tab('peeked')]);
      events(created);
      await settle();
      expect(state.closedTabs).toEqual([['peeked']]);
    });
  });

  describe('a tab that plays', () => {
    const SOUND = 3;

    it('is a media tab once it sounds, paused when it stops, and none on another page', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('m')]));
      await new ChromiumTabs(store, connect, deeds).start();
      expect(store.state.tabs.y_m?.media).toBeNull();

      events(changed(tab('m', { alertStates: [SOUND] })));
      expect(store.state.tabs.y_m?.media).toBe('playing');
      // Sounding alone is not a use that closing the tab would end.
      expect(store.state.tabs.y_m?.inUse).toBe(false);
      // Any other alert of the browser's is: a recording, say.
      events(changed(tab('m', { alertStates: [SOUND, 0] })));
      expect(store.state.tabs.y_m?.inUse).toBe(true);
      events(changed(tab('m')));
      expect(store.state.tabs.y_m?.media).toBe('paused');
      expect(store.state.tabs.y_m?.inUse).toBe(false);
      events(changed(tab('m', { url: 'https://elsewhere.example/' })));
      expect(store.state.tabs.y_m?.media).toBeNull();
    });

    it('pauses and plays on from the player, and is not thrown by the sound mark lagging', async () => {
      vi.useFakeTimers();
      try {
        const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('m')]));
        const tabs = new ChromiumTabs(store, connect, deeds);
        await tabs.start();
        // Nothing to pause in a tab that has made no sound.
        tabs.toggleMedia('y_m');
        expect(deeds.played).toEqual([]);

        events(changed(tab('m', { alertStates: [SOUND] })));
        tabs.toggleMedia('y_m');
        expect(deeds.played).toEqual([{ id: 'm', playing: false }]);
        expect(store.state.tabs.y_m?.media).toBe('paused');
        // The browser still marks it as sounding for a moment: it stays paused.
        events(changed(tab('m', { alertStates: [SOUND] })));
        expect(store.state.tabs.y_m?.media).toBe('paused');

        await vi.advanceTimersByTimeAsync(3100);
        tabs.toggleMedia('y_m');
        expect(deeds.played.at(-1)).toEqual({ id: 'm', playing: true });
        expect(store.state.tabs.y_m?.media).toBe('playing');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('a tab the browser lets go of by itself', () => {
    it('is shown as asleep once the browser is asked, and awake again when it loads', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true }), tab('b'), tab('c')]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(store.state.tabs.y_b?.status).toBe('ready');

      // The browser has let go of b, and (it would say) of the one in front,
      // which is never taken to be asleep.
      deeds.noPage = new Set(['a', 'b']);
      await tabs.noteUnloaded();
      expect(store.state.tabs.y_b?.status).toBe('asleep');
      expect(store.state.tabs.y_a?.status).toBe('ready');
      expect(store.state.tabs.y_c?.status).toBe('ready');

      events(changed(tab('b', { networkState: 2 })));
      expect(store.state.tabs.y_b?.status).toBe('loading');
    });
  });

  describe('a page as its article alone', () => {
    const LOADING = 2;

    it('asks a page that is all there whether it is an article, once, and again for the next page', async () => {
      deeds.answers.readable = 'true';
      const { connect } = browser(
        strip([], [tab('a', { isActive: true }), tab('s', { url: 'chrome://settings/' })]),
      );
      await new ChromiumTabs(store, connect, deeds).start();
      await settle();
      // Only a page of the web is asked.
      expect(deeds.ran).toEqual([{ id: 'a', script: 'readable' }]);
      expect(store.state.tabs.y_a?.readable).toBe(true);

      events(changed(tab('a', { isActive: true, title: 'Renamed' })));
      await settle();
      expect(deeds.ran).toHaveLength(1);

      // Another page: not an article until it is seen to be.
      deeds.answers.readable = 'false';
      events(
        changed(tab('a', { isActive: true, url: 'https://next.example/', networkState: LOADING })),
      );
      expect(store.state.tabs.y_a?.readable).toBe(false);
      events(changed(tab('a', { isActive: true, url: 'https://next.example/' })));
      await settle();
      expect(deeds.ran).toHaveLength(2);
      expect(store.state.tabs.y_a?.readable).toBe(false);
    });

    it('enters the view and leaves it, and says when a page has no article', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(await tabs.toggleReader('y_a')).toBe('none');
      expect(store.state.tabs.y_a?.reading).toBe(false);

      deeds.answers.reader = 'entered';
      expect(await tabs.toggleReader('y_a')).toBe('entered');
      expect(store.state.tabs.y_a?.reading).toBe(true);

      deeds.answers.reader = 'left';
      expect(await tabs.toggleReader('y_a')).toBe('left');
      expect(store.state.tabs.y_a?.reading).toBe(false);

      // A page that loads anew shows no view, whatever it showed.
      deeds.answers.reader = 'entered';
      await tabs.toggleReader('y_a');
      events(changed(tab('a', { isActive: true, networkState: LOADING })));
      expect(store.state.tabs.y_a?.reading).toBe(false);
    });

    it('floats a video, and says when there is none', async () => {
      const { connect } = browser(strip([], [tab('a', { isActive: true })]));
      const tabs = new ChromiumTabs(store, connect, deeds);
      await tabs.start();
      expect(await tabs.pictureInPicture('y_a')).toBe(false);
      deeds.answers.pictureInPicture = 'true';
      expect(await tabs.pictureInPicture('y_a')).toBe(true);
      expect(await tabs.pictureInPicture('y_none')).toBe(false);
    });
  });
});
