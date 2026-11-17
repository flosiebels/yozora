import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { barSummary, followBlockerUpdates, MAX_PINNED_FROM_BAR, pinBookmarks, shouldWelcome } =
  await import('./welcome');
const { restoreKept, serializeKept } = await import('./kept');

const bookmark = (title: string, url: string) => ({ title, url, children: [] });
const folder = (title: string, ...children: ReturnType<typeof bookmark>[]) => ({
  title,
  url: null,
  children,
});

describe('a first start', () => {
  let store: Store;
  beforeEach(() => {
    store = new Store(createStartingState());
  });

  it('opens the welcome page in a window that begins with nothing, once', () => {
    expect(shouldWelcome(store.state)).toBe(true);
    store.update((draft) => {
      draft.settings.welcomed = true;
    });
    expect(shouldWelcome(store.state)).toBe(false);
  });

  it('leaves a window that begins with a page to show that page', () => {
    store.update((draft) => {
      draft.tabs.t_a = { ...createTabRecord('t_a', 0), url: 'https://a.example/' };
      draft.spaces[SPACE_ID]?.tabs.push('t_a');
    });
    expect(shouldWelcome(store.state)).toBe(false);
    // What is pinned and has no page is nothing to show.
    store.update((draft) => {
      const tab = draft.tabs.t_a;
      if (tab) tab.status = 'asleep';
    });
    expect(shouldWelcome(store.state)).toBe(true);
  });

  it('is not for a private window or a little one', () => {
    for (const kind of ['private', 'little'] as const) {
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.kind = kind;
      });
      expect(shouldWelcome(store.state)).toBe(false);
    }
  });

  it('is kept as shown, and another window does not bring it back', () => {
    expect(JSON.parse(serializeKept(store.state)).settings.welcomed).toBeUndefined();
    const fresh = serializeKept(store.state);
    store.update((draft) => {
      draft.settings.welcomed = true;
    });
    const shown = serializeKept(store.state);
    expect(JSON.parse(shown).settings.welcomed).toBe(true);

    const other = new Store(createStartingState());
    restoreKept(other, shown, { spaceId: null });
    expect(other.state.settings.welcomed).toBe(true);
    // A text from before it was shown does not make it unshown.
    restoreKept(other, fresh);
    expect(other.state.settings.welcomed).toBe(true);
  });
});

describe('pinning what is on the bookmarks bar', () => {
  let store: Store;
  let next = 0;
  const newId = () => {
    next += 1;
    return `t_${next}`;
  };
  beforeEach(() => {
    next = 0;
    store = new Store(createStartingState());
  });
  const pinnedNames = () => {
    const { state } = store;
    const name = (id: string): string => {
      const group = state.folders[id];
      if (group) return `[${group.name}: ${group.children.map(name).join(', ')}]`;
      return state.tabs[id]?.title ?? '?';
    };
    return state.spaces[SPACE_ID]?.pinned.map(name);
  };

  it('makes a pinned tab of a bookmark and a folder of a folder, nested ones flattened', () => {
    const count = pinBookmarks(
      store,
      [
        bookmark('Mail', 'https://mail.example/'),
        {
          title: 'Work',
          url: null,
          children: [
            bookmark('Tracker', 'https://tracker.example/'),
            folder('Docs', bookmark('Handbook', 'https://docs.example/handbook')),
          ],
        },
        folder('Empty'),
      ],
      newId,
    );
    expect(count).toBe(3);
    expect(pinnedNames()).toEqual(['Mail', '[Work: Tracker, Handbook]']);
    expect(store.state.tabs.t_1).toMatchObject({
      placement: 'pinned',
      status: 'asleep',
      spaceId: SPACE_ID,
      url: 'https://mail.example/',
      home: { url: 'https://mail.example/', pageTitle: 'Mail', title: null },
    });
    expect(Object.values(store.state.folders)[0]).toMatchObject({ collapsed: true });
    // It is part of what is kept.
    expect(JSON.parse(serializeKept(store.state)).spaces[0].pinned).toHaveLength(2);
  });

  it('leaves out what is pinned already, what is not a web page, and the same page twice', () => {
    pinBookmarks(store, [bookmark('Mail', 'https://mail.example/')], newId);
    const count = pinBookmarks(
      store,
      [
        bookmark('Mail again', 'https://mail.example/'),
        bookmark('A script', 'javascript:alert(1)'),
        bookmark('A file', 'file:///etc/hosts'),
        bookmark('News', 'https://news.example/'),
        bookmark('News once more', 'https://news.example/'),
        bookmark('', 'https://untitled.example/page'),
      ],
      newId,
    );
    expect(count).toBe(2);
    expect(pinnedNames()).toEqual(['Mail', 'News', 'untitled.example']);
  });

  it('pins no more than a sidebar can hold', () => {
    const many = Array.from({ length: MAX_PINNED_FROM_BAR + 20 }, (_, index) =>
      bookmark(`Page ${index}`, `https://site${index}.example/`),
    );
    expect(pinBookmarks(store, many, newId)).toBe(MAX_PINNED_FROM_BAR);
    expect(store.state.spaces[SPACE_ID]?.pinned).toHaveLength(MAX_PINNED_FROM_BAR);
  });

  it('says what is on the bar before pinning, and pins only the folders that are wanted', () => {
    // What an import leaves: the other browser's bar on the bar, and all
    // the rest in a folder of the import's own.
    const bar = [
      bookmark('Mail', 'https://mail.example/'),
      folder('Work', bookmark('Tracker', 'https://tracker.example/')),
      folder(
        'Imported',
        bookmark('Old one', 'https://old.example/1'),
        bookmark('Old two', 'https://old.example/2'),
        bookmark('A script', 'javascript:alert(1)'),
      ),
      folder('Empty'),
    ];
    expect(barSummary(store.state, bar)).toEqual({
      pages: 1,
      folders: [
        { name: 'Work', pages: 1 },
        { name: 'Imported', pages: 2 },
        { name: 'Empty', pages: 0 },
      ],
    });

    // The first folder is wanted, the import's is not.
    expect(pinBookmarks(store, bar, newId, [0])).toBe(2);
    expect(pinnedNames()).toEqual(['Mail', '[Work: Tracker]']);
    // What is pinned now is no longer counted.
    expect(barSummary(store.state, bar)).toMatchObject({
      pages: 0,
      folders: [{ pages: 0 }, { pages: 2 }, { pages: 0 }],
    });
    // Neither the pages of the bar itself nor a folder: nothing.
    expect(
      pinBookmarks(store, [...bar, bookmark('News', 'https://news.example/')], newId, [], false),
    ).toBe(0);
    // No folder wanted: the pages of the bar itself only.
    expect(
      pinBookmarks(store, [...bar, bookmark('News', 'https://news.example/')], newId, []),
    ).toBe(1);
    expect(pinnedNames()).toEqual(['Mail', '[Work: Tracker]', 'News']);
  });

  it('pins nothing in a private window', () => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'private';
    });
    expect(pinBookmarks(store, [bookmark('Mail', 'https://mail.example/')], newId)).toBe(0);
    expect(store.state.spaces[SPACE_ID]?.pinned).toEqual([]);
  });
});

describe("the blocker's own setting for newer lists", () => {
  it('is read, asking again while the blocker is still starting', async () => {
    const store = new Store(createStartingState());
    const answers = [
      { known: false, on: false },
      { known: false, on: false },
      { known: true, on: false },
    ];
    const get = vi.fn(async () => answers.shift() ?? { known: true, on: false });
    followBlockerUpdates(store, { get, set: async () => true }, async () => {});
    // Until the blocker has said, the state says that it is not known.
    expect(store.state.settings.shields.known).toBe(false);
    await vi.waitFor(() => expect(store.state.settings.shields.updateLists).toBe(false));
    expect(store.state.settings.shields.known).toBe(true);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('is known once the blocker has said, also when it is as was thought', async () => {
    const store = new Store(createStartingState());
    followBlockerUpdates(
      store,
      { get: async () => ({ known: true, on: true }), set: async () => true },
      async () => {},
    );
    await vi.waitFor(() => expect(store.state.settings.shields.known).toBe(true));
    expect(store.state.settings.shields.updateLists).toBe(true);
  });

  it('is switched by the blocker, and the state follows only if it was', async () => {
    const store = new Store(createStartingState());
    // A blocker that can be switched off, and not on again.
    let has = true;
    const set = vi.fn(async (on: boolean) => {
      if (on) return false;
      has = on;
      return true;
    });
    const updates = followBlockerUpdates(
      store,
      { get: async () => ({ known: true, on: has }), set },
      async () => {},
    );
    await vi.waitFor(() => expect(store.state.settings.shields.known).toBe(true));
    expect(await updates.set(false)).toBe(true);
    expect(store.state.settings.shields.updateLists).toBe(false);
    // The blocker would not: the state stays as the blocker has it, and
    // whoever asked hears that it was not done.
    expect(await updates.set(true)).toBe(false);
    expect(set).toHaveBeenLastCalledWith(true);
    expect(store.state.settings.shields.updateLists).toBe(false);
  });

  it('is not switched while the blocker is still starting, and is read again after', async () => {
    const store = new Store(createStartingState());
    let ready = false;
    const get = vi.fn(async () => ({ known: ready, on: false }));
    const waits: (() => void)[] = [];
    const updates = followBlockerUpdates(
      store,
      { get, set: async () => ready },
      () => new Promise<void>((done) => waits.push(done)),
    );
    expect(await updates.set(false)).toBe(false);
    expect(store.state.settings.shields).toMatchObject({ updateLists: true, known: false });
    ready = true;
    await vi.waitFor(() => expect(waits.length).toBeGreaterThan(0));
    for (const done of waits) done();
    await vi.waitFor(() => expect(store.state.settings.shields.known).toBe(true));
    expect(store.state.settings.shields.updateLists).toBe(false);
  });

  it('is asked for again when a page wants it: it may have been switched elsewhere', async () => {
    const store = new Store(createStartingState());
    let has = true;
    const get = vi.fn(async () => ({ known: true, on: has }));
    const updates = followBlockerUpdates(store, { get, set: async () => true }, async () => {});
    await vi.waitFor(() => expect(store.state.settings.shields.known).toBe(true));
    // Another window, or the blocker's own settings.
    has = false;
    updates.ask();
    await vi.waitFor(() => expect(store.state.settings.shields.updateLists).toBe(false));
  });

  it('is asked for again after the blocker took longer than is waited for', async () => {
    const store = new Store(createStartingState());
    let ready = false;
    const get = vi.fn(async () => ({ known: ready, on: false }));
    const updates = followBlockerUpdates(store, { get, set: async () => true }, async () => {});
    // The first round of asking gives up.
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(15));
    await new Promise((done) => setTimeout(done, 0));
    expect(store.state.settings.shields.known).toBe(false);
    ready = true;
    updates.ask();
    await vi.waitFor(() => expect(store.state.settings.shields.known).toBe(true));
    expect(store.state.settings.shields.updateLists).toBe(false);
  });
});
