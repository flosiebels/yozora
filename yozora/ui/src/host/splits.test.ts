import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID } = await import('./state');
const { sizesFor, syncSplits } = await import('./splits');

/** A state with these ordinary tabs in its one space, in this order. */
function stateWith(...ids: string[]) {
  const state = createStartingState();
  for (const id of ids) {
    state.tabs[id] = { ...createTabRecord(id, 0), spaceId: SPACE_ID };
    state.spaces[SPACE_ID]?.tabs.push(id);
  }
  return state;
}

describe('syncSplits', () => {
  it('takes on a split Chromium has, and brings the two together in the sidebar', () => {
    const state = stateWith('a', 'b', 'c', 'd');
    expect(syncSplits(state, [{ id: 'x_1', tabIds: ['a', 'd'], ratio: 0.3 }])).toEqual([]);
    expect(state.splits.x_1).toEqual({ id: 'x_1', tabIds: ['a', 'd'], sizes: [0.3, 0.7] });
    expect(state.tabs.a?.splitId).toBe('x_1');
    expect(state.tabs.d?.splitId).toBe('x_1');
    expect(state.spaces[SPACE_ID]?.tabs).toEqual(['a', 'd', 'b', 'c']);
  });

  it('puts the second after the first, wherever it was', () => {
    const state = stateWith('a', 'b', 'c', 'd');
    syncSplits(state, [{ id: 'x_1', tabIds: ['c', 'a'], ratio: 0.5 }]);
    expect(state.spaces[SPACE_ID]?.tabs).toEqual(['b', 'c', 'a', 'd']);
  });

  it('follows the width being shared anew', () => {
    const state = stateWith('a', 'b');
    syncSplits(state, [{ id: 'x_1', tabIds: ['a', 'b'], ratio: 0.5 }]);
    syncSplits(state, [{ id: 'x_1', tabIds: ['a', 'b'], ratio: 0.75 }]);
    expect(state.splits.x_1?.sizes).toEqual([0.75, 0.25]);
  });

  it('ends a split Chromium no longer has', () => {
    const state = stateWith('a', 'b');
    syncSplits(state, [{ id: 'x_1', tabIds: ['a', 'b'], ratio: 0.5 }]);
    syncSplits(state, []);
    expect(state.splits).toEqual({});
    expect(state.tabs.a?.splitId).toBeNull();
    expect(state.tabs.b?.splitId).toBeNull();
  });

  it('leaves out a split that cannot be one row of the sidebar, and says so', () => {
    const state = stateWith('a', 'b', 'c');
    const pinned = state.tabs.b;
    if (pinned) pinned.placement = 'pinned';
    expect(
      syncSplits(state, [
        { id: 'x_1', tabIds: ['a', 'b'], ratio: 0.5 },
        { id: 'x_2', tabIds: ['c', 'gone'], ratio: 0.5 },
      ]),
    ).toEqual(['a', 'c']);
    expect(state.splits).toEqual({});
    expect(state.tabs.a?.splitId).toBeNull();
  });
});

describe('sizesFor', () => {
  it('never lets a pane all but vanish', () => {
    expect(sizesFor(0.5)).toEqual([0.5, 0.5]);
    expect(sizesFor(0.01)).toEqual([0.1, 0.9]);
    expect(sizesFor(0.999)[0]).toBeCloseTo(0.9);
    expect(sizesFor(Number.NaN)).toEqual([0.5, 0.5]);
  });
});
