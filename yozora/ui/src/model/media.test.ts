import { describe, expect, it } from 'vitest';
import { backgroundMediaTab } from './media';
import { addTab, addWindow, makeState } from './state/fixtures';

describe('the tab the sidebar player is for', () => {
  it('is a tab that is playing and that no window is showing', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'music', { media: 'playing' });
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')?.id).toBe('music');
  });

  it('is nothing when the tab that plays is the one on screen, here or in another window', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'music', { media: 'playing' });
    addWindow(state, 'w', 'music');
    expect(backgroundMediaTab(state, 'w')).toBeUndefined();
    addWindow(state, 'other', 'reading');
    expect(backgroundMediaTab(state, 'other')).toBeUndefined();
  });

  it('is nothing when no tab has made a sound', () => {
    const state = makeState();
    addTab(state, 'reading');
    addTab(state, 'silent');
    addWindow(state, 'w', 'reading');
    expect(backgroundMediaTab(state, 'w')).toBeUndefined();
  });

  it('prefers what is playing to what is paused, and then what was looked at last', () => {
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

  it('never shows what a private window is playing', () => {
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
