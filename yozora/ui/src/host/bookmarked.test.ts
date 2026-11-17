import type { ShellConnection } from 'chromium:shell';
import { Store } from '@model/state/store';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID } = await import('./state');
const { followBookmarks } = await import('./bookmarked');

const settle = () => new Promise((done) => setTimeout(done, 0));

/** A browser with these pages bookmarked; it notes what it is asked. */
function browser(bookmarks: Set<string>) {
  const asked: string[][] = [];
  let changed: () => void = () => {};
  const connection = {
    handler: {
      getBookmarked: async (urls: string[]) => {
        asked.push(urls);
        return { bookmarked: urls.filter((url) => bookmarks.has(url)) };
      },
    },
    page: {
      onBookmarksChanged: {
        addListener: (listener: () => void) => {
          changed = listener;
          return 0;
        },
      },
    },
  } as unknown as ShellConnection;
  return { connection, asked, changed: () => changed() };
}

function storeWith(...urls: string[]) {
  const store = new Store(createStartingState());
  store.update((draft) => {
    urls.forEach((url, index) => {
      const id = `t_${index}`;
      draft.tabs[id] = { ...createTabRecord(id, 0), url };
      draft.spaces[SPACE_ID]?.tabs.push(id);
    });
  });
  return store;
}

describe('followBookmarks', () => {
  it('says which tabs are on a bookmarked page', async () => {
    const store = storeWith(
      'https://kept.example/',
      'https://other.example/',
      'chrome://settings/',
    );
    const { connection, asked } = browser(new Set(['https://kept.example/']));
    followBookmarks(store, connection);
    await settle();
    expect(store.state.tabs.t_0?.bookmarked).toBe(true);
    expect(store.state.tabs.t_1?.bookmarked).toBe(false);
    // Only pages of the web are asked about, and all at once.
    expect(asked).toEqual([['https://kept.example/', 'https://other.example/']]);
  });

  it('asks again about a tab that goes to another address, and only about that one', async () => {
    const store = storeWith('https://kept.example/', 'https://other.example/');
    const { connection, asked } = browser(new Set(['https://kept.example/']));
    followBookmarks(store, connection);
    await settle();
    store.update((draft) => {
      const tab = draft.tabs.t_0;
      if (tab) tab.url = 'https://elsewhere.example/';
    });
    await settle();
    expect(asked.at(-1)).toEqual(['https://elsewhere.example/']);
    expect(store.state.tabs.t_0?.bookmarked).toBe(false);
    // A change that is not of an address asks nothing.
    const before = asked.length;
    store.update((draft) => {
      const tab = draft.tabs.t_1;
      if (tab) tab.title = 'Other';
    });
    await settle();
    expect(asked).toHaveLength(before);
  });

  it('asks about every tab when the bookmarks change', async () => {
    const bookmarks = new Set<string>();
    const store = storeWith('https://a.example/', 'https://b.example/');
    const { connection, changed } = browser(bookmarks);
    followBookmarks(store, connection);
    await settle();
    expect(store.state.tabs.t_1?.bookmarked).toBe(false);
    bookmarks.add('https://b.example/');
    changed();
    await settle();
    expect(store.state.tabs.t_1?.bookmarked).toBe(true);
  });
});
