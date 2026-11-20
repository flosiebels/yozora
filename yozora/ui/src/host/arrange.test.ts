import { Store } from '@model/state/store';
import { DEFAULT_PROFILE_ID } from '@model/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const {
  createFolder,
  moveInSidebar,
  removeFolder,
  renameTab,
  toggleFavorite,
  togglePin,
  updateFolder,
} = await import('./arrange');
const { createSpace } = await import('./spaces');

describe('arranging the sidebar', () => {
  let store: Store;
  const space = () => store.state.spaces[SPACE_ID];
  const addTab = (id: string) => {
    store.update((draft) => {
      draft.tabs[id] = { ...createTabRecord(id, 0), url: `https://${id}.example/`, title: id };
      draft.spaces[SPACE_ID]?.tabs.push(id);
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId ??= id;
    });
  };

  beforeEach(() => {
    store = new Store(createStartingState());
    for (const id of ['a', 'b', 'c']) addTab(id);
  });

  it('pins a tab to its current page, and unpinning moves it to the top of the tabs', () => {
    togglePin(store, 'b');
    expect(space()).toMatchObject({ pinned: ['b'], tabs: ['a', 'c'] });
    expect(store.state.tabs.b).toMatchObject({
      placement: 'pinned',
      home: { url: 'https://b.example/', pageTitle: 'b', title: null },
    });
    togglePin(store, 'b');
    expect(space()).toMatchObject({ pinned: [], tabs: ['b', 'a', 'c'] });
    expect(store.state.tabs.b).toMatchObject({ placement: 'tab', home: null });
  });

  it('makes a tab a favorite that belongs to no space, and removes it again', () => {
    toggleFavorite(store, 'c');
    expect(store.state.profiles[DEFAULT_PROFILE_ID]?.favorites).toEqual(['c']);
    expect(store.state.tabs.c).toMatchObject({ placement: 'favorite', spaceId: null });
    expect(space()?.tabs).toEqual(['a', 'b']);
    toggleFavorite(store, 'c');
    expect(store.state.tabs.c).toMatchObject({ placement: 'tab', spaceId: SPACE_ID });
    expect(space()?.tabs).toEqual(['c', 'a', 'b']);
  });

  it('renames a pinned tab and clears the custom name', () => {
    togglePin(store, 'a');
    renameTab(store, 'a', '  Mail ');
    expect(store.state.tabs.a?.home?.title).toBe('Mail');
    renameTab(store, 'a', null);
    expect(store.state.tabs.a?.home?.title).toBeNull();
    // An ordinary tab is called what its page is called.
    renameTab(store, 'b', 'Nope');
    expect(store.state.tabs.b?.home).toBeNull();
  });

  it('reorders tabs without reporting a new active tab when the active tab stays put', () => {
    expect(moveInSidebar(store, 'c', { list: 'tabs', spaceId: SPACE_ID, index: 0 })).toBeNull();
    expect(space()?.tabs).toEqual(['c', 'a', 'b']);
    expect(moveInSidebar(store, 'nowhere', { list: 'tabs', spaceId: SPACE_ID })).toBeNull();
  });

  it('reports the new active tab after the active tab moves to another space', () => {
    const work = createSpace(store);
    expect(moveInSidebar(store, 'a', { list: 'tabs', spaceId: work, index: 0 })).toEqual({
      front: 'b',
    });
    expect(store.state.spaces[work]?.tabs).toEqual(['a']);
    expect(store.state.windows[WINDOW_ID]?.activeTabId).toBe('b');
    // One that was not in front leaves without a word.
    expect(moveInSidebar(store, 'c', { list: 'tabs', spaceId: work })).toBeNull();
  });

  it('creates a folder, adds pinned tabs, collapses it, and removes it while keeping the tabs', () => {
    const folderId = createFolder(store, SPACE_ID) ?? '';
    expect(store.state.folders[folderId]).toMatchObject({ name: 'New Folder', children: [] });
    expect(createFolder(store, 's_nowhere')).toBeNull();

    moveInSidebar(store, 'a', { list: 'pinned', spaceId: SPACE_ID, folderId });
    moveInSidebar(store, 'b', { list: 'pinned', spaceId: SPACE_ID, folderId });
    expect(store.state.folders[folderId]?.children).toEqual(['a', 'b']);
    expect(store.state.tabs.a?.placement).toBe('pinned');

    updateFolder(store, folderId, { name: ' Docs ', collapsed: true });
    expect(store.state.folders[folderId]).toMatchObject({ name: 'Docs', collapsed: true });
    updateFolder(store, folderId, { name: '  ' });
    expect(store.state.folders[folderId]?.name).toBe('Docs');

    removeFolder(store, folderId);
    expect(store.state.folders[folderId]).toBeUndefined();
    expect(space()?.pinned).toEqual(['a', 'b']);
  });
});
