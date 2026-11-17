import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../types';
import { createEmptyState } from './initial';
import { Store } from './store';

const system = {
  platform: 'darwin',
  dark: false,
  accentColor: null,
  appVersion: '0',
  chromeVersion: '0',
  builtAt: null,
} as const;
const makeStore = () => new Store(createEmptyState(system, DEFAULT_SETTINGS));

describe('Store', () => {
  it('applies updates immediately', () => {
    const store = makeStore();
    store.update((draft) => {
      draft.system.dark = true;
    });
    expect(store.state.system.dark).toBe(true);
  });

  it('notifies once per tick with all patches', async () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.update((draft) => {
      draft.system.dark = true;
    });
    store.update((draft) => {
      draft.settings.searchEngine = 'kagi';
    });
    expect(listener).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
    const [state, previous, patches] = listener.mock.calls[0] ?? [];
    expect(state.system.dark).toBe(true);
    expect(previous.system.dark).toBe(false);
    expect(patches).toHaveLength(2);
  });

  it('does not notify for updates that change nothing', async () => {
    const store = makeStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.update((draft) => {
      draft.system.dark = false;
    });
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps untouched branches identical', () => {
    const store = makeStore();
    const before = store.state;
    store.update((draft) => {
      draft.system.dark = true;
    });
    expect(store.state.settings).toBe(before.settings);
    expect(store.state.system).not.toBe(before.system);
  });

  it('stops notifying after unsubscribe', () => {
    const store = makeStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.update((draft) => {
      draft.system.dark = true;
    });
    store.flush();
    expect(listener).not.toHaveBeenCalled();
  });
});
