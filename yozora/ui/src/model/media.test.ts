import { describe, expect, it } from 'vitest';
import { backgroundMediaTab } from './media';
import { addTab, addWindow, makeState } from './state/fixtures';

describe('the tab for the sidebar media player', () => {
  it('is a playing tab that no window is showing', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'music', { media: 'playing' });
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')?.id).toBe('music');
  });

  it('is none when the playing tab is visible, here or in another window', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'music', { media: 'playing' });
    addWindow(state, 'w', 'music');
    expect(backgroundMediaTab(state, 'w')).toBeUndefined();
    addWindow(state, 'other', 'reading');
    expect(backgroundMediaTab(state, 'other')).toBeUndefined();
  });

  it('is none when no tab has played sound', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'silent');
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')).toBeUndefined();
  });

  it('prefers playing over paused, then the most recently viewed', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'paused', { media: 'paused', lastActiveAt: 30 });
    addTab(state, 'older', { media: 'playing', lastActiveAt: 10 });
    addTab(state, 'newer', { media: 'playing', lastActiveAt: 20 });
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')?.id).toBe('newer');
    (state.tabs.newer as { media: unknown }).media = null;
    (state.tabs.older as { media: unknown }).media = null;
    expect(backgroundMediaTab(state, 'w')?.id).toBe('paused');
  });

  it('never shows media from a private window', () => {
    const state = makeState();
    addTab(state, 'reading');
    state.profiles.secret = {
      ...structuredClone(state.profiles.default),
      id: 'secret',
      ephemeral: true,
    } as never;
    addTab(state, 'private', { media: 'playing', profileId: 'secret' });
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')).toBeUndefined();
  });
});
