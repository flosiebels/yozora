import { describe, expect, it } from 'vitest';
import { addTab, addWindow, makeState } from '../state/fixtures';
import { pickSuccessor } from './successor';

describe('pickSuccessor', () => {
  it('prefers the tab below, then the tab above', () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c']) addTab(state, id);
    addWindow(state, 'w', 'b');

    expect(pickSuccessor(state, 'w', 'b')).toBe('c');
    expect(pickSuccessor(state, 'w', 'c')).toBe('b');
    expect(pickSuccessor(state, 'w', 'a')).toBe('b');
  });

  it('falls back to the most recently used loaded tab', () => {
    const state = makeState();
    addTab(state, 'only');
    addTab(state, 'old-pin', { placement: 'pinned', lastActiveAt: 1 });
    addTab(state, 'recent-pin', { placement: 'pinned', lastActiveAt: 9 });
    addTab(state, 'favorite', { placement: 'favorite', lastActiveAt: 5 });
    addWindow(state, 'w', 'only');

    expect(pickSuccessor(state, 'w', 'only')).toBe('recent-pin');
  });

  it('never wakes a sleeping tab as a fallback', () => {
    const state = makeState();
    addTab(state, 'only');
    addTab(state, 'pin', { placement: 'pinned', status: 'asleep', lastActiveAt: 9 });
    addWindow(state, 'w', 'only');

    expect(pickSuccessor(state, 'w', 'only')).toBeNull();
  });

  it('skips tabs another window is showing', () => {
    const state = makeState();
    for (const id of ['a', 'b', 'c']) addTab(state, id);
    addWindow(state, 'w1', 'a');
    addWindow(state, 'w2', 'b');

    expect(pickSuccessor(state, 'w1', 'a')).toBe('c');
  });

  it('returns null when nothing is left', () => {
    const state = makeState();
    addTab(state, 'only');
    addWindow(state, 'w', 'only');
    expect(pickSuccessor(state, 'w', 'only')).toBeNull();
  });
});
