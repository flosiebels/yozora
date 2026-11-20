import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { closeCommandBar, openCommandBar } = await import('./command-bar');

describe('opening and closing the command bar', () => {
  let store: Store;
  const bar = () => store.state.windows[WINDOW_ID]?.commandBar;
  const openTab = (url: string) => {
    store.update((draft) => {
      draft.tabs.t_front = { ...createTabRecord('t_front', 0), url };
      draft.spaces[SPACE_ID]?.tabs.push('t_front');
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_front';
    });
  };

  beforeEach(() => {
    store = new Store(createStartingState());
  });

  it('opens empty for a new tab', () => {
    openTab('https://example.com/some/page');
    openCommandBar(store, 'new-tab');
    expect(bar()).toEqual({ mode: 'new-tab', initialText: '' });
  });

  it("opens with the active tab's address so it can be edited", () => {
    openTab('https://example.com/some/page');
    openCommandBar(store, 'edit-url');
    expect(bar()).toEqual({ mode: 'edit-url', initialText: 'example.com/some/page' });
  });

  it('opens as a new tab when there is no tab address to edit', () => {
    openCommandBar(store, 'edit-url');
    expect(bar()).toEqual({ mode: 'new-tab', initialText: '' });
  });

  it('closes when the same command is used again, and switches mode when the other one is used', () => {
    openTab('https://example.com/');
    openCommandBar(store, 'new-tab');
    openCommandBar(store, 'new-tab');
    expect(bar()).toBeNull();

    openCommandBar(store, 'new-tab');
    openCommandBar(store, 'edit-url');
    expect(bar()?.mode).toBe('edit-url');

    closeCommandBar(store);
    expect(bar()).toBeNull();
  });

  it('replaces the theme editor', () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.themeEditor = SPACE_ID;
    });
    openCommandBar(store, 'new-tab');
    expect(store.state.windows[WINDOW_ID]?.themeEditor).toBeNull();
  });
});
