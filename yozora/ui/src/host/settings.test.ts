import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';
import type { SettingDeeds, SwitchedSetting } from './settings';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});
const focusListeners: (() => void)[] = [];
vi.stubGlobal('addEventListener', (name: string, listener: () => void) => {
  if (name === 'focus') focusListeners.push(listener);
});

const { createStartingState } = await import('./state');
const { followSettings } = await import('./settings');

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setUp(browser: { suggestions: boolean; isDefault: boolean }) {
  const store = new Store(createStartingState());
  let changed: (setting: SwitchedSetting, on: boolean) => void = () => {};
  let active: () => void = () => {};
  const deeds: SettingDeeds = {
    get: vi.fn(async () => browser.suggestions),
    set: vi.fn((_setting, on) => {
      browser.suggestions = on;
      // The browser says so when a setting is switched.
      changed('searchSuggestions', on);
    }),
    onChanged: (listener) => {
      changed = listener;
    },
    isDefaultBrowser: vi.fn(async () => browser.isDefault),
    onWindowActive: (listener) => {
      active = listener;
    },
  };
  const set = followSettings(store, deeds);
  return {
    store,
    deeds,
    set,
    changed: (on: boolean) => changed('searchSuggestions', on),
    active: () => active(),
  };
}

describe('followSettings', () => {
  it("starts with suggestions off and reads the browser's values", async () => {
    const { store } = setUp({ suggestions: true, isDefault: false });
    expect(store.state.settings.searchSuggestions).toBe(false);
    await settle();
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it("follows a toggle changed in the browser's own settings", async () => {
    const { store, changed } = setUp({ suggestions: false, isDefault: false });
    await settle();
    changed(true);
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it('toggles by telling the browser, then shows what the browser reports', async () => {
    const { store, deeds, set } = setUp({ suggestions: false, isDefault: false });
    await settle();
    set({ searchSuggestions: true });
    expect(deeds.set).toHaveBeenCalledWith('searchSuggestions', true);
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it('tells the browser nothing for a setting that is not a toggle', async () => {
    const { deeds, set } = setUp({ suggestions: false, isDefault: false });
    await settle();
    set({ searchSuggestions: 'yes' as unknown as boolean });
    set({});
    expect(deeds.set).not.toHaveBeenCalled();
  });

  it('checks whether this is the default browser, and again when the window regains focus', async () => {
    const browser = { suggestions: false, isDefault: false };
    const { store } = setUp(browser);
    await settle();
    expect(store.state.system.defaultBrowser).toBe(false);
    browser.isDefault = true;
    for (const listener of focusListeners) listener();
    await settle();
    expect(store.state.system.defaultBrowser).toBe(true);
  });

  it('checks again when the window gains focus with a page of its own active', async () => {
    const browser = { suggestions: false, isDefault: false };
    const { store, active } = setUp(browser);
    await settle();
    // Made the default from the settings page, in the system's own dialog:
    // the shell's page is not what is come back to.
    browser.isDefault = true;
    active();
    await settle();
    expect(store.state.system.defaultBrowser).toBe(true);
  });
});
