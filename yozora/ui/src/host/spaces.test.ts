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

  it('gives a space another name, icon and theme, and ignores a space that is not there', () => {
    const theme = { colors: ['#3f9b6c', '#a3d977'], opacity: 0.6, grain: 0.1 };
    updateSpace(store, SPACE_ID, { name: 'Garden', icon: '🌿', theme });
    expect(store.state.spaces[SPACE_ID]).toMatchObject({ name: 'Garden', icon: '🌿', theme });

    const before = store.state;
    updateSpace(store, 's_nowhere', { name: 'Ghost' });
    expect(store.state.spaces).toEqual(before.spaces);
  });

  it('opens the theme editor on a space that exists, and closes it', () => {
    editTheme(store, 's_nowhere');
    expect(window()?.themeEditor).toBeNull();

    editTheme(store, SPACE_ID);
    expect(window()?.themeEditor).toBe(SPACE_ID);
    editTheme(store, null);
    expect(window()?.themeEditor).toBeNull();
  });

  it('makes spaces with no colour and an icon each, after those there are', () => {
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

  it('shows a space with no tab in front when it has none to return to', () => {
    openTab('a');
    const work = createSpace(store);
    switchSpace(store, deeds, work);

    expect(window()).toMatchObject({ spaceId: work, activeTabId: null });
    expect(window()?.lastActiveBySpace[SPACE_ID]).toBe('a');
    // Chromium's tab in front is left as it is: there is no other to show.
    expect(deeds.activate).not.toHaveBeenCalled();
  });

  it('returns to the tab that was in front in a space, in Chromium too', () => {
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

  it('forgets a remembered tab that has gone, and closes what belonged to the space left', () => {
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

  it('does nothing for the space the window is on, or one that is not there', () => {
    openTab('a');
    switchSpace(store, deeds, SPACE_ID);
    switchSpace(store, deeds, 's_nowhere');
    expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 'a' });
  });

  it('steps round the spaces, and goes to one by its place', () => {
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

  it('deletes a space: the window moves next door and its tabs are closed', () => {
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

  it('takes what is pinned in a deleted space with it: the pages, the records and the folders', () => {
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
