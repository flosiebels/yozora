import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const {
  createSpace,
  editTheme,
  removeSpace,
  stepSpace,
  switchSpace,
  switchToSpaceAt,
  updateSpace,
} = await import('./spaces');

describe('spaces', () => {
  let store: Store;
  const deeds = { activate: vi.fn(), close: vi.fn() };
  const window = () => store.state.windows[WINDOW_ID];

  /** Opens a tab in a space, in front if the window is on that space and has none. */
  const openTab = (id: string, spaceId: string = SPACE_ID) => {
    store.update((draft) => {
      draft.tabs[id] = { ...createTabRecord(id, 0), url: `https://${id}.example/`, spaceId };
      draft.spaces[spaceId]?.tabs.push(id);
      const state = draft.windows[WINDOW_ID];
      if (state && state.spaceId === spaceId) state.activeTabId ??= id;
    });
  };

  beforeEach(() => {
    for (const deed of Object.values(deeds)) deed.mockClear();
    store = new Store(createStartingState());
  });

  it('renames a space, changes its icon and theme, and ignores a missing space', () => {
    const theme = { colors: ['#3f9b6c', '#a3d977'], opacity: 0.6, grain: 0.1 };
    updateSpace(store, SPACE_ID, { name: 'Garden', icon: '🌿', theme });
    expect(store.state.spaces[SPACE_ID]).toMatchObject({ name: 'Garden', icon: '🌿', theme });

    const before = store.state;
    updateSpace(store, 's_nowhere', { name: 'Ghost' });
    expect(store.state.spaces).toEqual(before.spaces);
  });

  it('opens the theme editor for an existing space and closes it', () => {
    editTheme(store, 's_nowhere');
    expect(window()?.themeEditor).toBeNull();

    editTheme(store, SPACE_ID);
    expect(window()?.themeEditor).toBe(SPACE_ID);
    editTheme(store, null);
    expect(window()?.themeEditor).toBeNull();
  });

  it('creates spaces without colour and with a new icon each, after the existing ones', () => {
    const second = createSpace(store);
    const third = createSpace(store);
    expect(store.state.spaceOrder).toEqual([SPACE_ID, second, third]);
    expect(second).not.toBe(third);
    expect(store.state.spaces[second]).toMatchObject({
      name: 'New Space',
      theme: { colors: [], opacity: 0.5, grain: 0 },
      tabs: [],
      ephemeral: false,
    });
    expect(store.state.spaces[second]?.icon).not.toBe(store.state.spaces[third]?.icon);
  });

  it('shows no active tab in a space with no tab to return to', () => {
    openTab('a');
    const work = createSpace(store);
    switchSpace(store, deeds, work);

    expect(window()).toMatchObject({ spaceId: work, activeTabId: null });
    expect(window()?.lastActiveBySpace[SPACE_ID]).toBe('a');
    // Chromium's tab in front is left as it is: there is no other to show.
    expect(deeds.activate).not.toHaveBeenCalled();
  });

  it("returns to a space's last active tab, in Chromium too", () => {
    openTab('a');
    openTab('b');
    const work = createSpace(store);
    switchSpace(store, deeds, work);
    openTab('w', work);

    switchSpace(store, deeds, SPACE_ID);
    expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'a' });
    expect(deeds.activate).toHaveBeenLastCalledWith('a');

    switchSpace(store, deeds, work);
    expect(window()?.activeTabId).toBe('w');
    expect(deeds.activate).toHaveBeenLastCalledWith('w');
  });

  it('forgets a remembered tab that is gone and closes the tabs of the space it left', () => {
    openTab('a');
    const work = createSpace(store);
    editTheme(store, SPACE_ID);
    switchSpace(store, deeds, work);
    expect(window()?.themeEditor).toBeNull();

    // Closed while the window was elsewhere.
    store.update((draft) => {
      delete draft.tabs.a;
      const home = draft.spaces[SPACE_ID];
      if (home) home.tabs = [];
    });
    switchSpace(store, deeds, SPACE_ID);
    expect(window()?.activeTabId).toBeNull();
  });

  it('does nothing for the current space or one that does not exist', () => {
    openTab('a');
    switchSpace(store, deeds, SPACE_ID);
    switchSpace(store, deeds, 's_nowhere');
    expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'a' });
  });

  it('cycles through spaces and switches to one by position', () => {
    const second = createSpace(store);
    const third = createSpace(store);
    stepSpace(store, deeds, 1);
    expect(window()?.spaceId).toBe(second);
    stepSpace(store, deeds, 1);
    stepSpace(store, deeds, 1);
    expect(window()?.spaceId).toBe(SPACE_ID);
    stepSpace(store, deeds, -1);
    expect(window()?.spaceId).toBe(third);

    switchToSpaceAt(store, deeds, 1);
    expect(window()?.spaceId).toBe(second);
    switchToSpaceAt(store, deeds, 9);
    expect(window()?.spaceId).toBe(second);
  });

  it("deletes a space: the window moves to a neighbour and the space's tabs are closed", () => {
    openTab('a');
    const work = createSpace(store);
    switchSpace(store, deeds, work);
    openTab('w1', work);
    openTab('w2', work);

    removeSpace(store, deeds, work);
    expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    expect(store.state.spaces[work]).toBeUndefined();
    expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'a' });
    expect(deeds.close).toHaveBeenCalledWith(['w1', 'w2']);
  });

  it("removes a deleted space's pinned pages, records and folders along with it", () => {
    const drop = vi.fn();
    const work = createSpace(store);
    store.update((draft) => {
      draft.tabs.p = {
        ...createTabRecord('p', 0),
        url: 'https://p.example/',
        spaceId: work,
        placement: 'pinned',
        home: { url: 'https://p.example/', title: null, pageTitle: 'P', favicon: null },
      };
      draft.folders.f_docs = {
        id: 'f_docs',
        spaceId: work,
        name: 'Docs',
        children: ['p'],
        collapsed: false,
      };
      const space = draft.spaces[work];
      if (space) space.pinned = ['f_docs'];
    });

    openTab('w1', work);
    removeSpace(store, { ...deeds, drop }, work);
    // Closing in the ordinary way would only send a pinned tab back to its
    // page. And all in one asking: asked for in two lots, each would count
    // the other's tabs as staying, and the window would lose its last tab.
    expect(drop).toHaveBeenCalledTimes(1);
    expect(drop).toHaveBeenCalledWith(['w1', 'p']);
    expect(deeds.close).not.toHaveBeenCalled();
    expect(store.state.tabs.p).toBeUndefined();
    expect(store.state.folders.f_docs).toBeUndefined();
  });

  it('never deletes the last space', () => {
    removeSpace(store, deeds, SPACE_ID);
    expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    expect(deeds.close).not.toHaveBeenCalled();
  });
});
