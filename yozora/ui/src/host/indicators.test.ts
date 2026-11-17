import { Store } from '@model/state/store';
import { NO_INDICATORS } from '@model/types';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserIndicators } from './indicators';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, WINDOW_ID } = await import('./state');
const { followIndicators, readIndicators } = await import('./indicators');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const plain: BrowserIndicators = {
  popupsBlocked: false,
  camera: false,
  microphone: false,
  zoomPercent: 100,
  zoomed: false,
};

describe('readIndicators', () => {
  it('takes what the browser says', () => {
    expect(
      readIndicators({ ...plain, popupsBlocked: true, zoomPercent: 125, zoomed: true }),
    ).toEqual({
      popupsBlocked: true,
      camera: false,
      microphone: false,
      zoom: 125,
      zoomed: true,
    });
  });

  it('goes by the usual size, which need not be the size the site made', () => {
    // Pages are usually shown at 110 percent here: that is not zoomed.
    expect(readIndicators({ ...plain, zoomPercent: 110, zoomed: false })).toMatchObject({
      zoom: 110,
      zoomed: false,
    });
    // And one put back to 100 percent is.
    expect(readIndicators({ ...plain, zoomPercent: 100, zoomed: true }).zoomed).toBe(true);
  });

  it('takes a size that cannot be for the size a site made', () => {
    expect(readIndicators({ ...plain, zoomPercent: 0 }).zoom).toBe(100);
    expect(readIndicators({ ...plain, zoomPercent: Number.NaN }).zoom).toBe(100);
    expect(readIndicators(undefined)).toEqual(NO_INDICATORS);
  });
});

describe('followIndicators', () => {
  const setUp = (pages: Record<string, BrowserIndicators>) => {
    const store = new Store(createStartingState());
    store.update((draft) => {
      draft.tabs.t_a = createTabRecord('t_a', 0);
      draft.tabs.t_b = createTabRecord('t_b', 0);
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_a';
    });
    let changed: () => void = () => {};
    followIndicators(store, {
      chromiumId: (tabId) => (tabId === 't_a' ? 'a' : tabId === 't_b' ? 'b' : null),
      read: async (chromiumId) => pages[chromiumId] ?? plain,
      onChanged: (listener) => {
        changed = listener;
      },
    });
    return {
      store,
      shown: () => store.state.windows[WINDOW_ID]?.indicators,
      changed: () => changed(),
    };
  };

  it('shows what the browser says about the tab in front, and follows the tab in front', async () => {
    const { store, shown } = setUp({ a: { ...plain, camera: true }, b: plain });
    await settle();
    expect(shown()).toMatchObject({ camera: true });
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_b';
    });
    await settle();
    expect(shown()).toEqual(NO_INDICATORS);
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    await settle();
    expect(shown()).toEqual(NO_INDICATORS);
  });

  it('asks again when the browser says something changed', async () => {
    const pages = { a: { ...plain } };
    const { shown, changed } = setUp(pages);
    await settle();
    expect(shown()?.zoom).toBe(100);
    pages.a.zoomPercent = 150;
    changed();
    await settle();
    expect(shown()?.zoom).toBe(150);
  });
});
