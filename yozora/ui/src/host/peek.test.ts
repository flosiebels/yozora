import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { closePeek, expandPeek, followPeek, openPeek, splitPeek } = await import('./peek');

const settle = () => new Promise((done) => setTimeout(done, 0));

describe('a peek', () => {
  let store: Store;
  /** Chromium's tab for each of Yozora's that has one. */
  let chromium: Record<string, string>;
  let opens: boolean;
  const deeds = {
    newId: vi.fn(() => 't_peek'),
    openBehind: vi.fn(async (_tabId: string, _url: string) => opens),
    navigate: vi.fn(),
    activate: vi.fn(),
    close: vi.fn(),
    split: vi.fn(async () => true),
    chromiumId: (tabId: string) => chromium[tabId] ?? null,
  };
  const handler = { setPeek: vi.fn() };
  const window = () => store.state.windows[WINDOW_ID];

  beforeEach(() => {
    for (const deed of [deeds.newId, deeds.openBehind, deeds.navigate, deeds.activate, deeds.close])
      deed.mockClear();
    deeds.split.mockClear();
    handler.setPeek.mockClear();
    chromium = { t_a: 'a', t_b: 'b' };
    opens = true;
    store = new Store(createStartingState());
    store.update((draft) => {
      for (const id of ['t_a', 't_b']) {
        draft.tabs[id] = { ...createTabRecord(id, 0), url: `https://${id}.example/` };
        draft.spaces[SPACE_ID]?.tabs.push(id);
      }
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = 't_a';
    });
  });

  it('opens over the tab the link was pressed in, as a page that is in no list', async () => {
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    expect(window()?.peek).toEqual({ tabId: 't_peek', parentId: 't_a' });
    expect(store.state.tabs.t_peek).toMatchObject({
      placement: 'peek',
      url: 'https://look.example/',
      spaceId: SPACE_ID,
      openerId: 't_a',
    });
    expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_a', 't_b']);
    expect(deeds.openBehind).toHaveBeenCalledWith('t_peek', 'https://look.example/');
  });

  it('is a tab of the profile the link was pressed in', async () => {
    store.update((draft) => {
      const from = draft.tabs.t_a;
      if (from) from.profileId = 'Profile 1';
    });
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    expect(store.state.tabs.t_peek?.profileId).toBe('Profile 1');
    // And so it is when it is made a tab.
    expandPeek(store, deeds);
    expect(store.state.tabs.t_peek).toMatchObject({ placement: 'tab', profileId: 'Profile 1' });
  });

  it('is only for a page of the web, and only over the page being looked at', async () => {
    await openPeek(store, deeds, 't_a', 'chrome://settings/');
    await openPeek(store, deeds, 't_b', 'https://look.example/');
    await openPeek(store, deeds, 't_gone', 'https://look.example/');
    expect(window()?.peek).toBeNull();
    expect(deeds.openBehind).not.toHaveBeenCalled();
  });

  it('leaves nothing behind when no tab came of it', async () => {
    opens = false;
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    expect(window()?.peek).toBeNull();
    expect(store.state.tabs.t_peek).toBeUndefined();
  });

  it('goes where a link pressed in it leads, and stays one peek', async () => {
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    await openPeek(store, deeds, 't_peek', 'https://further.example/');
    expect(deeds.navigate).toHaveBeenCalledWith('t_peek', 'https://further.example/');
    // A link in the page beneath does nothing while a peek is over it.
    await openPeek(store, deeds, 't_a', 'https://other.example/');
    expect(deeds.openBehind).toHaveBeenCalledTimes(1);
    expect(window()?.peek?.tabId).toBe('t_peek');
  });

  it('becomes a tab right below the one it came from, in front', async () => {
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    expect(expandPeek(store, deeds)).toEqual({ tabId: 't_peek', parentId: 't_a' });
    expect(window()?.peek).toBeNull();
    expect(store.state.tabs.t_peek?.placement).toBe('tab');
    expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_a', 't_peek', 't_b']);
    expect(deeds.activate).toHaveBeenCalledWith('t_peek');
    // With no peek there is nothing to make a tab of.
    expect(expandPeek(store, deeds)).toBeNull();
  });

  it('becomes a tab beside the one it came from', async () => {
    await openPeek(store, deeds, 't_a', 'https://look.example/');
    splitPeek(store, deeds);
    expect(store.state.tabs.t_peek?.placement).toBe('tab');
    expect(deeds.split).toHaveBeenCalledWith('t_a', 't_peek');
  });

  describe('followed', () => {
    it('tells Chromium which tab to show over the page, once it has one, and where', async () => {
      followPeek(store, deeds, handler);
      await openPeek(store, deeds, 't_a', 'https://look.example/');
      await settle();
      // No tab of Chromium's yet: nothing to show.
      expect(handler.setPeek).not.toHaveBeenCalled();

      chromium.t_peek = 'p';
      store.update((draft) => {
        const record = draft.tabs.t_peek;
        if (record) record.title = 'Look';
      });
      await settle();
      expect(handler.setPeek).toHaveBeenCalledTimes(1);
      const [tabId, bounds, radius] = handler.setPeek.mock.calls[0] ?? [];
      expect(tabId).toBe('p');
      // Most of the page's width, all of its height, in the middle of it.
      expect(bounds).toMatchObject({ y: 8, height: 844 });
      expect(bounds.width).toBeGreaterThan(800);
      expect(radius).toBeGreaterThan(0);

      closePeek(store);
      await settle();
      expect(handler.setPeek).toHaveBeenLastCalledWith(null, expect.anything(), 0);
    });

    it('closes the page of a peek that was put away', async () => {
      followPeek(store, deeds, handler);
      await openPeek(store, deeds, 't_a', 'https://look.example/');
      closePeek(store);
      await settle();
      expect(deeds.close).toHaveBeenCalledWith(['t_peek']);
      // Once, however often the state changes before the page is gone.
      store.update((draft) => {
        const record = draft.tabs.t_a;
        if (record) record.title = 'A';
      });
      await settle();
      expect(deeds.close).toHaveBeenCalledTimes(1);
    });

    it('puts the peek away when the window goes to another tab', async () => {
      followPeek(store, deeds, handler);
      await openPeek(store, deeds, 't_a', 'https://look.example/');
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.activeTabId = 't_b';
      });
      await settle();
      expect(window()?.peek).toBeNull();
      await settle();
      expect(deeds.close).toHaveBeenCalledWith(['t_peek']);
    });

    it('does not close a page that was made a tab', async () => {
      followPeek(store, deeds, handler);
      await openPeek(store, deeds, 't_a', 'https://look.example/');
      expandPeek(store, deeds);
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.activeTabId = 't_peek';
      });
      await settle();
      expect(deeds.close).not.toHaveBeenCalled();
    });
  });
});
