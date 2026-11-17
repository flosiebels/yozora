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
  it('starts with suggestions off, and takes what the browser has', async () => {
    const { store } = setUp({ suggestions: true, isDefault: false });
    expect(store.state.settings.searchSuggestions).toBe(false);
    await settle();
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it("follows a switch made in the browser's own settings", async () => {
    const { store, changed } = setUp({ suggestions: false, isDefault: false });
    await settle();
    changed(true);
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it('switches by telling the browser, and shows what the browser then says', async () => {
    const { store, deeds, set } = setUp({ suggestions: false, isDefault: false });
    await settle();
    set({ searchSuggestions: true });
    expect(deeds.set).toHaveBeenCalledWith('searchSuggestions', true);
    expect(store.state.settings.searchSuggestions).toBe(true);
  });

  it('tells the browser nothing for what is not a switch', async () => {
    const { deeds, set } = setUp({ suggestions: false, isDefault: false });
    await settle();
    set({ searchSuggestions: 'yes' as unknown as boolean });
    set({});
    expect(deeds.set).not.toHaveBeenCalled();
  });

  it('asks whether the browser is the default one, and again when the window is come back to', async () => {
    const browser = { suggestions: false, isDefault: false };
    const { store } = setUp(browser);
    await settle();
    expect(store.state.system.defaultBrowser).toBe(false);
    browser.isDefault = true;
    for (const listener of focusListeners) listener();
    await settle();
    expect(store.state.system.defaultBrowser).toBe(true);
  });

  it('asks again when the window becomes the one in use, with a page of its own in front', async () => {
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
