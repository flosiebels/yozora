import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { OmniboxSuggestions, iconOf } = await import('./omnibox');
type KnownPage = import('./omnibox').KnownPage;

describe('OmniboxSuggestions', () => {
  let store: Store;
  const deeds = {
    activate: vi.fn(),
    navigate: vi.fn(),
    open: vi.fn(),
    beside: vi.fn(),
    openBeside: vi.fn(),
    run: vi.fn(),
    close: vi.fn(),
  };
  let omnibox: InstanceType<typeof OmniboxSuggestions>;
  /** What the browser knows of where the user has been, as it would answer. */
  let known: KnownPage[];
  let most: KnownPage[];
  /** What the search engine would suggest, were it asked. */
  let searches: string[];
  let engine = {
    id: 'chromium',
    name: 'Findit',
    searchUrl: 'https://findit.example/?q=%s',
    suggestUrl: null,
  };
  const pages = {
    matching: vi.fn(async (_text: string) => known),
    most: vi.fn(async () => most),
    searches: vi.fn(async (_text: string) => searches),
    engine: () => engine,
  };

  /** Opens a tab in the window; the first one opened is the one in front. */
  const addTab = (id: string, url: string, title: string) => {
    store.update((draft) => {
      draft.tabs[id] = { ...createTabRecord(id, 0), url, title };
      draft.spaces[SPACE_ID]?.tabs.push(id);
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId ??= id;
    });
  };
  const openBar = (mode: 'new-tab' | 'edit-url' | 'split') => {
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.commandBar = { mode, initialText: '' };
    });
  };

  beforeEach(() => {
    for (const deed of Object.values(deeds)) deed.mockClear();
    pages.matching.mockClear();
    pages.most.mockClear();
    pages.searches.mockClear();
    known = [];
    most = [];
    searches = [];
    engine = {
      id: 'chromium',
      name: 'Findit',
      searchUrl: 'https://findit.example/?q=%s',
      suggestUrl: null,
    };
    store = new Store(createStartingState());
    omnibox = new OmniboxSuggestions(store, deeds, pages);
    addTab('t_front', 'https://example.com/', 'Example Domain');
    addTab('t_git', 'https://github.com/', 'GitHub');
    addTab('t_moon', 'https://en.wikipedia.org/wiki/Moon', 'Moon - Wikipedia');
  });

  it('offers nothing for nothing', async () => {
    expect(await omnibox.query('')).toEqual([]);
    expect(await omnibox.query('   ')).toEqual([]);
    expect(await omnibox.suggest('')).toEqual([]);
    expect(await omnibox.suggest('moon')).toEqual([]);
  });

  it("searches with the browser's search engine, whichever that is now", async () => {
    expect((await omnibox.query('how far is the sun'))[0]).toMatchObject({
      kind: 'search',
      detail: 'Search with Findit',
      url: 'https://findit.example/?q=how+far+is+the+sun',
    });
    openBar('new-tab');
    omnibox.accept({ input: 'how far is the sun' });
    expect(deeds.open).toHaveBeenCalledWith('https://findit.example/?q=how+far+is+the+sun');

    engine = { ...engine, name: 'Other', searchUrl: 'https://other.example/s?query=%s' };
    expect((await omnibox.query('moon'))[0]).toMatchObject({
      detail: 'Search with Other',
      url: 'https://other.example/s?query=moon',
    });
  });

  it('offers what the search engine suggests searching for', async () => {
    searches = ['moon phases', 'Moon', 'moon landing', 'moon phases', 'a', 'b', 'c', 'd'];
    const rows = await omnibox.suggest(' moon ');
    expect(pages.searches).toHaveBeenCalledWith('moon');
    // Not the text itself again, nothing twice, and only a handful.
    expect(rows.map((row) => row.title)).toEqual(['moon phases', 'moon landing', 'a', 'b', 'c']);
    expect(rows[0]).toMatchObject({
      kind: 'suggestion',
      url: 'https://findit.example/?q=moon+phases',
    });
  });

  it('asks the search engine nothing about an address', async () => {
    searches = ['example.org login'];
    expect(await omnibox.suggest('example.org/account')).toEqual([]);
    expect(await omnibox.suggest('https://example.org')).toEqual([]);
    expect(pages.searches).not.toHaveBeenCalled();

    // And offers nothing when the browser does not answer.
    pages.searches.mockRejectedValueOnce(new Error('gone'));
    expect(await omnibox.suggest('moon')).toEqual([]);
  });

  it('offers what was typed, as an address or as a search', async () => {
    expect((await omnibox.query('example.org/page'))[0]).toMatchObject({
      kind: 'url',
      url: 'https://example.org/page',
    });
    expect((await omnibox.query('how far is the sun'))[0]).toMatchObject({
      kind: 'search',
      title: 'how far is the sun',
    });
  });

  it('offers the open tabs that match, but not the one in front', async () => {
    const rows = await omnibox.query('moon');
    expect(rows.filter((row) => row.kind === 'tab').map((row) => row.tabId)).toEqual(['t_moon']);
    expect((await omnibox.query('example')).some((row) => row.kind === 'tab')).toBe(false);
  });

  it('puts an open tab whose address is being typed first, and completes the field', async () => {
    expect((await omnibox.query('git'))[0]).toMatchObject({
      kind: 'tab',
      tabId: 't_git',
      completion: 'github.com',
    });
    // Not while the user is deleting: what they just removed stays removed.
    expect((await omnibox.query('git', { autocomplete: false }))[0]).toMatchObject({
      kind: 'search',
    });
  });

  it("names the browser's own commands, right under the first row", async () => {
    const rows = await omnibox.query('new window');
    expect(rows[0]?.kind).toBe('search');
    expect(rows[1]).toMatchObject({ kind: 'action', actionId: 'window.new' });
  });

  it('offers the pages the browser knows of: bookmarks first, then history', async () => {
    known = [
      { url: 'https://nasa.gov/moon/artemis', title: 'Artemis', bookmarked: false },
      { url: 'https://astro.example/moon-phases', title: 'Phases of the Moon', bookmarked: true },
      { url: 'https://nameless.example/moon', title: '', bookmarked: false },
    ];
    const rows = await omnibox.query('moon');
    expect(pages.matching).toHaveBeenCalledWith('moon');
    expect(rows.map((row) => [row.kind, row.title, row.detail])).toEqual([
      ['search', 'moon', expect.anything()],
      ['tab', 'Moon - Wikipedia', expect.anything()],
      ['bookmark', 'Phases of the Moon', 'astro.example/moon-phases'],
      ['history', 'Artemis', 'nasa.gov/moon/artemis'],
      // A page without a title is named by its address.
      ['history', 'nameless.example', 'nameless.example/moon'],
    ]);
    // Each with the icon the browser has kept for it.
    expect(rows[2]?.favicon).toBe(iconOf('https://astro.example/moon-phases'));
  });

  it('does not offer a page twice that is open in a tab', async () => {
    known = [{ url: 'https://en.wikipedia.org/wiki/Moon', title: 'Moon', bookmarked: false }];
    const rows = await omnibox.query('moon');
    expect(rows.filter((row) => row.url === 'https://en.wikipedia.org/wiki/Moon')).toHaveLength(1);
  });

  it('puts a site the user has been to first when its address is being typed', async () => {
    known = [
      { url: 'https://news.ycombinator.com/item?id=1', title: 'A thread', bookmarked: false },
      { url: 'https://news.ycombinator.com/', title: 'Hacker News', bookmarked: false },
    ];
    const rows = await omnibox.query('news');
    // The site's front page, whichever page of it matched best.
    expect(rows[0]).toMatchObject({
      kind: 'history',
      url: 'https://news.ycombinator.com/',
      title: 'Hacker News',
      detail: 'news.ycombinator.com',
      completion: 'news.ycombinator.com',
    });
    // The front page is that row, and is not listed again below.
    expect(rows.filter((row) => row.url === 'https://news.ycombinator.com/')).toHaveLength(1);
    expect(rows.some((row) => row.url.endsWith('item?id=1'))).toBe(true);

    // An open tab wins over history: the page is not opened twice.
    known = [{ url: 'https://github.blog/', title: 'The GitHub Blog', bookmarked: false }];
    expect((await omnibox.query('git'))[0]).toMatchObject({ kind: 'tab', tabId: 't_git' });

    // Not while the user is deleting, and not for what cannot be a site.
    known = [{ url: 'https://news.ycombinator.com/', title: 'Hacker News', bookmarked: false }];
    expect((await omnibox.query('news', { autocomplete: false }))[0]?.kind).toBe('search');
    expect((await omnibox.query('news of the day'))[0]?.kind).toBe('search');
  });

  it('names a site it knows no title for by its address', async () => {
    known = [
      { url: 'https://news.ycombinator.com/item?id=1', title: 'A thread', bookmarked: false },
    ];
    expect((await omnibox.query('news'))[0]).toMatchObject({
      url: 'https://news.ycombinator.com/',
      title: 'news.ycombinator.com',
      detail: null,
    });
  });

  it('offers the sites used most before anything is typed, in a new tab only', async () => {
    most = [
      { url: 'https://github.com/', title: 'GitHub', bookmarked: false },
      { url: 'chrome://settings/', title: 'Settings', bookmarked: false },
      // A second page of a site already listed: the list is of sites.
      { url: 'https://github.com/explore', title: 'Explore', bookmarked: false },
      ...[1, 2, 3, 4, 5, 6].map((n) => ({
        url: `https://site${n}.example/`,
        title: `Site ${n}`,
        bookmarked: false,
      })),
    ];
    openBar('new-tab');
    const rows = await omnibox.query('');
    expect(rows.map((row) => row.title)).toEqual([
      'GitHub',
      'Site 1',
      'Site 2',
      'Site 3',
      'Site 4',
    ]);
    expect(rows.every((row) => row.kind === 'history')).toBe(true);

    // An emptied address field is waiting for an address, not for ideas.
    openBar('edit-url');
    expect(await omnibox.query('')).toEqual([]);
  });

  it('still offers what the page can, when the browser does not answer', async () => {
    pages.matching.mockRejectedValueOnce(new Error('gone'));
    const rows = await omnibox.query('moon');
    expect(rows.map((row) => row.kind)).toEqual(['search', 'tab']);

    pages.most.mockRejectedValueOnce(new Error('gone'));
    openBar('new-tab');
    expect(await omnibox.query('')).toEqual([]);
  });

  it('asks the browser for the icon it has kept for a page, and nobody else', () => {
    const address = iconOf('https://example.org/a page?q=1&r=2');
    expect(address.startsWith('chrome://favicon2/?')).toBe(true);
    const icon = new URL(address);
    expect(icon.searchParams.get('pageUrl')).toBe('https://example.org/a page?q=1&r=2');
    expect(icon.searchParams.get('allowGoogleServerFallback')).toBe('0');
    expect(icon.searchParams.get('forceEmptyDefaultFavicon')).toBe('1');
  });

  it('switches to a tab that is picked', () => {
    openBar('new-tab');
    omnibox.accept({ tabId: 't_moon' });
    expect(deeds.activate).toHaveBeenCalledWith('t_moon');
    expect(deeds.close).toHaveBeenCalled();
    expect(deeds.open).not.toHaveBeenCalled();
  });

  it('runs a command that is picked', () => {
    openBar('new-tab');
    omnibox.accept({ actionId: 'window.new' });
    expect(deeds.run).toHaveBeenCalledWith('window.new');
    expect(deeds.close).toHaveBeenCalled();
  });

  it('opens what was typed in a tab of its own, when asked for a new tab', () => {
    openBar('new-tab');
    omnibox.accept({ input: 'example.org' });
    expect(deeds.open).toHaveBeenCalledWith('https://example.org');
    expect(deeds.navigate).not.toHaveBeenCalled();
  });

  it('takes the tab in front there, when its address was being edited', () => {
    openBar('edit-url');
    omnibox.accept({ input: 'example.org' });
    expect(deeds.navigate).toHaveBeenCalledWith('https://example.org');
    expect(deeds.open).not.toHaveBeenCalled();

    // Unless a tab of its own was asked for, or there is no tab to take.
    openBar('edit-url');
    omnibox.accept({ input: 'example.net' }, { newTab: true });
    expect(deeds.open).toHaveBeenCalledWith('https://example.net');

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    openBar('edit-url');
    omnibox.accept({ input: 'example.edu' });
    expect(deeds.open).toHaveBeenCalledWith('https://example.edu');
    expect(deeds.navigate).toHaveBeenCalledTimes(1);
  });

  it('puts what is picked beside the tab in front, when asked for from a split', () => {
    openBar('split');
    omnibox.accept({ tabId: 't_moon' });
    expect(deeds.beside).toHaveBeenCalledWith('t_front', 't_moon');
    expect(deeds.activate).not.toHaveBeenCalled();

    openBar('split');
    omnibox.accept({ input: 'example.org' });
    expect(deeds.openBeside).toHaveBeenCalledWith('t_front', 'https://example.org');
    expect(deeds.open).not.toHaveBeenCalled();

    // The tab in front is not put beside itself.
    openBar('split');
    omnibox.accept({ tabId: 't_front' });
    expect(deeds.beside).toHaveBeenCalledTimes(1);
    expect(deeds.activate).toHaveBeenCalledWith('t_front');
  });

  it('searches for what is not an address', () => {
    openBar('new-tab');
    omnibox.accept({ input: 'how far is the sun' });
    expect(deeds.open).toHaveBeenCalledTimes(1);
    expect(String(deeds.open.mock.calls[0]?.[0])).toMatch(/^https:\/\/.+how(%20|\+)far/);
  });
});
