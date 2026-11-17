import { describe, expect, it } from 'vitest';
import { addTab, addWindow, makeState } from '../state/fixtures';
import {
  deleteTab,
  detachNode,
  dissolveFolder,
  dissolveSplit,
  insertTab,
  leaveSplit,
  moveNode,
  splitTabs,
} from './tree';

const spaceOf = (state: ReturnType<typeof makeState>) => {
  const space = state.spaces[state.spaceOrder[0] as string];
  if (!space) throw new Error('no space');
  return space;
};

describe('insertTab', () => {
  it('puts new tabs at the top', () => {
    const state = makeState();
    addTab(state, 'a');
    state.tabs.b = { ...addTab(state, 'tmp'), id: 'b' };
    detachNode(state, 'tmp');
    insertTab(state, 'b', spaceOf(state).id, null);
    expect(spaceOf(state).tabs).toEqual(['b', 'a']);
  });

  it('puts a tab opened from another right below it', () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c']) addTab(state, id);
    insertTab(state, 'child', spaceOf(state).id, 'b');
    expect(spaceOf(state).tabs).toEqual(['a', 'b', 'child', 'c']);
  });

  it('falls back to the top when the opener is not in the list', () => {
    const state = makeState();
    addTab(state, 'a');
    addTab(state, 'pin', { placement: 'pinned' });
    insertTab(state, 'child', spaceOf(state).id, 'pin');
    expect(spaceOf(state).tabs).toEqual(['child', 'a']);
  });
});

describe('deleteTab', () => {
  it('removes the record and every reference', () => {
    const state = makeState();
    addTab(state, 'a');
    addTab(state, 'b', { openerId: 'a' });
    const window = addWindow(state, 'w', 'a');
    window.lastActiveBySpace[spaceOf(state).id] = 'a';

    deleteTab(state, 'a');

    expect(state.tabs.a).toBeUndefined();
    expect(spaceOf(state).tabs).toEqual(['b']);
    expect(window.activeTabId).toBeNull();
    expect(window.lastActiveBySpace).toEqual({});
    expect(state.tabs.b?.openerId).toBeNull();
  });

  it('removes favorites and pinned tabs from their lists', () => {
    const state = makeState();
    addTab(state, 'fav', { placement: 'favorite' });
    addTab(state, 'pin', { placement: 'pinned' });
    deleteTab(state, 'fav');
    deleteTab(state, 'pin');
    expect(state.profiles.default?.favorites).toEqual([]);
    expect(spaceOf(state).pinned).toEqual([]);
  });
});

describe('leaveSplit', () => {
  it('dissolves a split of two', () => {
    const state = makeState();
    addTab(state, 'a', { splitId: 'x' });
    addTab(state, 'b', { splitId: 'x' });
    state.splits.x = { id: 'x', tabIds: ['a', 'b'], sizes: [0.5, 0.5] };

    leaveSplit(state, 'a');

    expect(state.splits.x).toBeUndefined();
    expect(state.tabs.a?.splitId).toBeNull();
    expect(state.tabs.b?.splitId).toBeNull();
  });

  it('redistributes width among the remaining panes', () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c']) addTab(state, id, { splitId: 'x' });
    state.splits.x = { id: 'x', tabIds: ['a', 'b', 'c'], sizes: [0.5, 0.25, 0.25] };

    leaveSplit(state, 'a');

    expect(state.splits.x?.tabIds).toEqual(['b', 'c']);
    expect(state.splits.x?.sizes).toEqual([0.5, 0.5]);
  });
});

describe('moveNode', () => {
  const setup = () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c']) addTab(state, id);
    return { state, space: spaceOf(state) };
  };

  it('reorders within the tab list', () => {
    const { state, space } = setup();
    expect(moveNode(state, 'c', { list: 'tabs', spaceId: space.id, index: 0 })).toBe(true);
    expect(space.tabs).toEqual(['c', 'a', 'b']);
    // The index counts positions with the moved tab already taken out.
    moveNode(state, 'c', { list: 'tabs', spaceId: space.id, index: 2 });
    expect(space.tabs).toEqual(['a', 'b', 'c']);
  });

  it('pins a tab and remembers its home', () => {
    const { state, space } = setup();
    moveNode(state, 'b', { list: 'pinned', spaceId: space.id });
    expect(space.tabs).toEqual(['a', 'c']);
    expect(space.pinned).toEqual(['b']);
    expect(state.tabs.b).toMatchObject({
      placement: 'pinned',
      home: { url: 'https://example.com/b', title: null, pageTitle: 'b', favicon: null },
    });
  });

  it('unpins back into the tab list and forgets the home', () => {
    const { state, space } = setup();
    moveNode(state, 'b', { list: 'pinned', spaceId: space.id });
    moveNode(state, 'b', { list: 'tabs', spaceId: space.id, index: 0 });
    expect(space.pinned).toEqual([]);
    expect(space.tabs).toEqual(['b', 'a', 'c']);
    expect(state.tabs.b).toMatchObject({ placement: 'tab', home: null });
  });

  it('makes a favorite, which belongs to no space', () => {
    const { state, space } = setup();
    moveNode(state, 'a', { list: 'favorites' });
    expect(state.profiles.default?.favorites).toEqual(['a']);
    expect(space.tabs).toEqual(['b', 'c']);
    expect(state.tabs.a).toMatchObject({ placement: 'favorite', spaceId: null });
    expect(state.tabs.a?.home?.url).toBe('https://example.com/a');
  });

  it('keeps an existing home when moving between pinned and favorites', () => {
    const { state, space } = setup();
    moveNode(state, 'a', { list: 'pinned', spaceId: space.id });
    (state.tabs.a as { url: string }).url = 'https://example.com/elsewhere';
    moveNode(state, 'a', { list: 'favorites' });
    expect(state.tabs.a?.home?.url).toBe('https://example.com/a');
  });

  it('refuses a thirteenth favorite but still reorders existing ones', () => {
    const { state } = setup();
    for (let index = 0; index < 12; index++) addTab(state, `f${index}`, { placement: 'favorite' });
    expect(moveNode(state, 'a', { list: 'favorites' })).toBe(false);
    expect(state.tabs.a?.placement).toBe('tab');
    expect(moveNode(state, 'f11', { list: 'favorites', index: 0 })).toBe(true);
    expect(state.profiles.default?.favorites[0]).toBe('f11');
  });

  it('moves tabs into and out of folders', () => {
    const { state, space } = setup();
    state.folders.f_1 = {
      id: 'f_1',
      spaceId: space.id,
      name: 'Docs',
      children: [],
      collapsed: false,
    };
    space.pinned.push('f_1');

    moveNode(state, 'a', { list: 'pinned', spaceId: space.id, folderId: 'f_1' });
    moveNode(state, 'b', { list: 'pinned', spaceId: space.id, folderId: 'f_1', index: 0 });
    expect(state.folders.f_1?.children).toEqual(['b', 'a']);
    expect(space.pinned).toEqual(['f_1']);

    moveNode(state, 'a', { list: 'pinned', spaceId: space.id, index: 0 });
    expect(space.pinned).toEqual(['a', 'f_1']);
    expect(state.folders.f_1?.children).toEqual(['b']);
  });

  it('will not put a folder inside itself or among ordinary tabs', () => {
    const { state, space } = setup();
    state.folders.f_1 = {
      id: 'f_1',
      spaceId: space.id,
      name: 'Outer',
      children: ['f_2'],
      collapsed: false,
    };
    state.folders.f_2 = {
      id: 'f_2',
      spaceId: space.id,
      name: 'Inner',
      children: [],
      collapsed: false,
    };
    space.pinned.push('f_1');

    expect(moveNode(state, 'f_1', { list: 'pinned', spaceId: space.id, folderId: 'f_2' })).toBe(
      false,
    );
    expect(moveNode(state, 'f_1', { list: 'tabs', spaceId: space.id })).toBe(false);
    expect(moveNode(state, 'f_1', { list: 'favorites' })).toBe(false);
    expect(space.pinned).toEqual(['f_1']);
  });

  it('takes a tab out of its split when it changes kind', () => {
    const { state, space } = setup();
    for (const id of ['a', 'b']) (state.tabs[id] as { splitId: string }).splitId = 'x';
    state.splits.x = { id: 'x', tabIds: ['a', 'b'], sizes: [0.5, 0.5] };

    moveNode(state, 'a', { list: 'pinned', spaceId: space.id });

    expect(state.splits.x).toBeUndefined();
    expect(state.tabs.b?.splitId).toBeNull();
  });

  it('refuses unknown nodes and spaces', () => {
    const { state, space } = setup();
    expect(moveNode(state, 'ghost', { list: 'tabs', spaceId: space.id })).toBe(false);
    expect(moveNode(state, 'a', { list: 'tabs', spaceId: 'nowhere' })).toBe(false);
    expect(space.tabs).toEqual(['a', 'b', 'c']);
  });
});

describe('dissolveFolder', () => {
  it('leaves the contents where the folder was', () => {
    const state = makeState();
    const space = spaceOf(state);
    for (const id of ['x', 'y', 'z']) addTab(state, id, { placement: 'pinned' });
    state.folders.f_1 = {
      id: 'f_1',
      spaceId: space.id,
      name: 'F',
      children: ['y'],
      collapsed: true,
    };
    space.pinned = ['x', 'f_1', 'z'];

    dissolveFolder(state, 'f_1');

    expect(space.pinned).toEqual(['x', 'y', 'z']);
    expect(state.folders.f_1).toBeUndefined();
  });
});

describe('splitTabs', () => {
  const setup = () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c', 'd', 'e']) addTab(state, id);
    return { state, space: spaceOf(state) };
  };

  it('creates a split of two with equal halves', () => {
    const { state } = setup();
    expect(splitTabs(state, 'a', 'c', 'right', 'x')).toBe(true);
    expect(state.splits.x).toEqual({ id: 'x', tabIds: ['a', 'c'], sizes: [0.5, 0.5] });
    expect(state.tabs.a?.splitId).toBe('x');
    expect(state.tabs.c?.splitId).toBe('x');
  });

  it('moves the members together in the sidebar', () => {
    const { state, space } = setup();
    splitTabs(state, 'd', 'a', 'right', 'x');
    expect(space.tabs).toEqual(['b', 'c', 'd', 'a', 'e']);
    splitTabs(state, 'b', 'e', 'left', 'y');
    expect(space.tabs).toEqual(['e', 'b', 'c', 'd', 'a']);
  });

  it('grows an existing split and rebalances it', () => {
    const { state, space } = setup();
    splitTabs(state, 'a', 'b', 'right', 'x');
    expect(splitTabs(state, 'a', 'e', 'right', 'unused')).toBe(true);
    expect(state.splits.x?.tabIds).toEqual(['a', 'e', 'b']);
    expect(state.splits.x?.sizes).toEqual([1 / 3, 1 / 3, 1 / 3]);
    expect(state.splits.unused).toBeUndefined();
    expect(space.tabs).toEqual(['a', 'e', 'b', 'c', 'd']);
  });

  it('takes the added tab out of any split it was in', () => {
    const { state } = setup();
    splitTabs(state, 'a', 'b', 'right', 'x');
    splitTabs(state, 'c', 'b', 'right', 'y');
    expect(state.splits.x).toBeUndefined();
    expect(state.tabs.a?.splitId).toBeNull();
    expect(state.splits.y?.tabIds).toEqual(['c', 'b']);
  });

  it('stops at four panes', () => {
    const { state } = setup();
    splitTabs(state, 'a', 'b', 'right', 'x');
    splitTabs(state, 'a', 'c', 'right', 'x');
    splitTabs(state, 'a', 'd', 'right', 'x');
    expect(splitTabs(state, 'a', 'e', 'right', 'x')).toBe(false);
    expect(state.splits.x?.tabIds).toHaveLength(4);
  });

  it('refuses pinned tabs, other spaces and a tab with itself', () => {
    const { state } = setup();
    addTab(state, 'pin', { placement: 'pinned' });
    expect(splitTabs(state, 'a', 'pin', 'right', 'x')).toBe(false);
    expect(splitTabs(state, 'a', 'a', 'right', 'x')).toBe(false);
    (state.tabs.b as { spaceId: string }).spaceId = 'elsewhere';
    expect(splitTabs(state, 'a', 'b', 'right', 'x')).toBe(false);
    expect(state.splits).toEqual({});
  });

  it('dissolves, leaving the tabs in place', () => {
    const { state, space } = setup();
    splitTabs(state, 'a', 'b', 'right', 'x');
    dissolveSplit(state, 'x');
    expect(state.splits).toEqual({});
    expect(state.tabs.a?.splitId).toBeNull();
    expect(space.tabs.slice(0, 2)).toEqual(['a', 'b']);
  });

  it('moving a member in the sidebar takes it out of the split', () => {
    const { state, space } = setup();
    splitTabs(state, 'a', 'b', 'right', 'x');
    moveNode(state, 'b', { list: 'tabs', spaceId: space.id, index: 4 });
    expect(state.splits.x).toBeUndefined();
    expect(state.tabs.a?.splitId).toBeNull();
  });
});
