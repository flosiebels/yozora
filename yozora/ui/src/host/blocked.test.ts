import type { ShellConnection } from 'chromium:shell';
import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord } = await import('./state');
const { followBlocked } = await import('./blocked');

describe('followBlocked', () => {
  it("takes the content blocker's count for a tab of Yozora's, and for no other", () => {
    const store = new Store(createStartingState());
    store.update((draft) => {
      draft.tabs.t_a = createTabRecord('t_a', 0);
    });
    let tell: (tabId: string, count: number, blocking: boolean) => void = () => {};
    const page = {
      onBlockedCountChanged: {
        addListener: (listener: typeof tell) => {
          tell = listener;
          return 0;
        },
      },
    } as unknown as ShellConnection['page'];
    followBlocked(store, { page }, (chromium) => (chromium === 'a' ? 't_a' : null));

    tell('a', 12, true);
    expect(store.state.tabs.t_a?.blockedCount).toBe(12);
    tell('spare', 3, true);
    expect(store.state.tabs.t_a?.blockedCount).toBe(12);
    // Back to nothing on a new page.
    tell('a', 0, true);
    expect(store.state.tabs.t_a?.blockedCount).toBe(0);
  });

  it('takes whether the content blocker is at work on the page', () => {
    const store = new Store(createStartingState());
    store.update((draft) => {
      draft.tabs.t_a = createTabRecord('t_a', 0);
    });
    let tell: (tabId: string, count: number, blocking: boolean) => void = () => {};
    const page = {
      onBlockedCountChanged: {
        addListener: (listener: typeof tell) => {
          tell = listener;
          return 0;
        },
      },
    } as unknown as ShellConnection['page'];
    followBlocked(store, { page }, (chromium) => (chromium === 'a' ? 't_a' : null));

    // At work until the blocker says otherwise.
    expect(store.state.tabs.t_a?.blocking).toBe(true);
    tell('a', 0, false);
    expect(store.state.tabs.t_a?.blocking).toBe(false);
    tell('a', 3, true);
    expect(store.state.tabs.t_a).toMatchObject({ blocking: true, blockedCount: 3 });
  });
});
