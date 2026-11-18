import { Store } from '@model/state/store';
import { DEFAULT_PROFILE_ID } from '@model/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { keepState, restoreKept, serializeKept } = await import('./kept');
const { updateSpace } = await import('./spaces');

const ocean = { colors: ['#2563eb', '#2dd4bf'], opacity: 0.5, grain: 0 };

/** The browser's keeping, with what it holds and what was written to it. */
function keeper(holds = '') {
  const written: string[] = [];
  let tell: (text: string) => void = () => {};
  return {
    written,
    /** Another window of the profile writes. */
    elsewhere: (text: string) => tell(text),
    read: () => Promise.resolve(holds),
    write: (text: string) => void written.push(text),
    onChanged: (listener: (text: string) => void) => {
      tell = listener;
    },
  };
}

describe('what is kept between runs', () => {
  let store: Store;
  const space = () => store.state.spaces[SPACE_ID];

  beforeEach(() => {
    vi.useFakeTimers();
    store = new Store(createStartingState());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes a space as it is, and reads it back the same', () => {
    updateSpace(store, SPACE_ID, { name: 'Work', icon: '🪐', theme: ocean });
    const text = serializeKept(store.state);

    const again = new Store(createStartingState());
    restoreKept(again, text);
    expect(again.state.spaces[SPACE_ID]).toMatchObject({ name: 'Work', icon: '🪐', theme: ocean });
    expect(serializeKept(again.state)).toBe(text);
  });

  it('brings back spaces that are not there yet, in their order', () => {
    restoreKept(
      store,
      JSON.stringify({
        version: 1,
        spaces: [
          { id: 's_work', name: 'Work', icon: '🪐', theme: ocean },
          { id: SPACE_ID, name: 'Home', icon: '🌙', theme: { colors: [], opacity: 0.5, grain: 0 } },
        ],
      }),
    );
    expect(store.state.spaceOrder).toEqual(['s_work', SPACE_ID]);
    expect(store.state.spaces.s_work).toMatchObject({ name: 'Work', theme: ocean, tabs: [] });
    expect(space()?.name).toBe('Home');
  });

  it('changes nothing for text it cannot read, and takes of a damaged file what is sound', () => {
    const before = serializeKept(store.state);
    for (const text of ['', 'not json', '[]', '{"version":2,"spaces":[]}', '{"version":1}']) {
      restoreKept(store, text);
    }
    expect(serializeKept(store.state)).toBe(before);

    restoreKept(
      store,
      JSON.stringify({
        version: 1,
        spaces: [
          null,
          { id: '', name: 'No id', icon: '🌙', theme: ocean },
          { id: 's_nameless', name: '  ', icon: '🌙', theme: ocean },
          { id: 's_themeless', name: 'No theme', icon: '🌙' },
          { id: SPACE_ID, name: 'Home', icon: '🏠', theme: { colors: ['#123456', 'red'] } },
          { id: SPACE_ID, name: 'Twice', icon: '🌙', theme: ocean },
        ],
      }),
    );
    expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    expect(space()).toMatchObject({
      name: 'Home',
      icon: '🏠',
      theme: { colors: ['#123456'], opacity: 0.5, grain: 0 },
    });
  });

  it('begins a window on the space it remembers, or the first, and with the kept spaces only', async () => {
    const text = JSON.stringify({
      version: 1,
      spaces: [
        { id: 's_home', name: 'Home', icon: '🌙', theme: { colors: [], opacity: 0.5, grain: 0 } },
        { id: 's_work', name: 'Work', icon: '🪐', theme: ocean },
      ],
    });
    await keepState(store, keeper(text), { spaceId: 's_work' });
    // The space the state began with was a stand-in for a first run.
    expect(store.state.spaceOrder).toEqual(['s_home', 's_work']);
    expect(store.state.spaces[SPACE_ID]).toBeUndefined();
    expect(store.state.windows[WINDOW_ID]?.spaceId).toBe('s_work');

    // A space that is no longer there is nowhere to begin: the first, then.
    const other = new Store(createStartingState());
    restoreKept(other, text, { spaceId: 's_gone' });
    expect(other.state.windows[WINDOW_ID]?.spaceId).toBe('s_home');
    const fresh = new Store(createStartingState());
    restoreKept(fresh, text, { spaceId: null });
    expect(fresh.state.windows[WINDOW_ID]?.spaceId).toBe('s_home');
  });

  it('later has the spaces another window wrote, and leaves a space that is gone', async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    kept.elsewhere(
      JSON.stringify({
        version: 2,
        spaces: [
          { id: 's_work', name: 'Work', icon: '🪐', theme: ocean },
          { id: SPACE_ID, name: 'Renamed', icon: '🌙', theme: ocean },
        ],
      }),
    );
    expect(store.state.spaceOrder).toEqual(['s_work', SPACE_ID]);
    expect(store.state.spaces[SPACE_ID]?.name).toBe('Renamed');
    expect(store.state.windows[WINDOW_ID]?.spaceId).toBe(SPACE_ID);

    // The space the window is on is deleted in another window.
    kept.elsewhere(
      JSON.stringify({
        version: 2,
        spaces: [{ id: 's_work', name: 'Work', icon: '🪐', theme: ocean }],
      }),
    );
    expect(store.state.spaceOrder).toEqual(['s_work']);
    expect(store.state.spaces[SPACE_ID]).toBeUndefined();
    expect(store.state.windows[WINDOW_ID]?.spaceId).toBe('s_work');
  });

  it('starts from what was kept, and writes nothing while that is what there is', async () => {
    updateSpace(store, SPACE_ID, { name: 'Work', icon: '🪐', theme: ocean });
    const text = serializeKept(store.state);
    const fresh = new Store(createStartingState());
    const kept = keeper(text);
    await keepState(fresh, kept, { spaceId: null });
    expect(fresh.state.spaces[SPACE_ID]).toMatchObject({ name: 'Work', icon: '🪐', theme: ocean });
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toEqual([]);
  });

  it('writes an older kind of text out again in its own, once the tabs are read', async () => {
    const old = JSON.stringify({
      version: 1,
      spaces: [{ id: SPACE_ID, name: 'Work', icon: '🪐', theme: ocean }],
    });
    let tabsRead: () => void = () => {};
    const whenTabsRead = new Promise<void>((done) => {
      tabsRead = done;
    });
    const kept = keeper(old);
    await keepState(store, kept, { spaceId: null }, whenTabsRead);

    // Not before: until the tabs are read the account of the sidebar is not whole.
    updateSpace(store, SPACE_ID, { name: 'Renamed early' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toEqual([]);

    tabsRead();
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toHaveLength(1);
    expect(JSON.parse(kept.written[0] ?? '')).toMatchObject({
      version: 2,
      spaces: [{ id: SPACE_ID, name: 'Renamed early', pinned: [] }],
    });
  });

  it("reads the lists of ordinary tabs that an earlier Yozora kept with the sidebar, at a window's start", () => {
    restoreKept(
      store,
      JSON.stringify({
        version: 2,
        spaces: [
          {
            id: SPACE_ID,
            name: 'Home',
            icon: '🌙',
            theme: ocean,
            pinned: [],
            tabs: ['t_b', 't_a'],
          },
        ],
      }),
      { spaceId: null },
    );
    expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_b', 't_a']);
    expect(store.state.tabs.t_a).toMatchObject({ placement: 'tab', status: 'asleep' });
    // Written again, the lists are not in it: where a tab is, is kept with the tab.
    expect(JSON.parse(serializeKept(store.state)).spaces[0].tabs).toBeUndefined();
  });

  it('keeps the sidebar as it is arranged: folders, favorites, and what is pinned to what', () => {
    const home = (url: string) => ({ url, title: null, pageTitle: 'Page', favicon: null });
    store.update((draft) => {
      const space = draft.spaces[SPACE_ID];
      if (!space) return;
      for (const id of ['t_a', 't_b', 't_p', 't_q', 't_f']) draft.tabs[id] = createTabRecord(id, 0);
      space.tabs = ['t_b', 't_a'];
      draft.folders.f_docs = {
        id: 'f_docs',
        spaceId: SPACE_ID,
        name: 'Docs',
        children: ['t_q'],
        collapsed: true,
      };
      space.pinned = ['t_p', 'f_docs'];
      for (const id of ['t_p', 't_q']) {
        const tab = draft.tabs[id];
        if (tab) Object.assign(tab, { placement: 'pinned', home: home(`https://${id}.example/`) });
      }
      const favorite = draft.tabs.t_f;
      if (favorite) {
        Object.assign(favorite, {
          placement: 'favorite',
          spaceId: null,
          home: { ...home('https://fav.example/'), title: 'Mail' },
        });
      }
      draft.profiles[DEFAULT_PROFILE_ID]?.favorites.push('t_f');
    });
    const text = serializeKept(store.state);

    const again = new Store(createStartingState());
    restoreKept(again, text, { spaceId: null });
    const { state } = again;
    expect(state.spaces[SPACE_ID]).toMatchObject({
      // Ordinary tabs are each window's own, and are not in what is kept.
      tabs: [],
      pinned: ['t_p', 'f_docs'],
    });
    expect(state.folders.f_docs).toMatchObject({
      name: 'Docs',
      children: ['t_q'],
      collapsed: true,
    });
    expect(state.profiles[DEFAULT_PROFILE_ID]?.favorites).toEqual(['t_f']);
    // A pinned tab has a record, without a page, and knows its page.
    expect(state.tabs.t_a).toBeUndefined();
    expect(state.tabs.t_q).toMatchObject({
      placement: 'pinned',
      status: 'asleep',
      url: 'https://t_q.example/',
      title: 'Page',
      home: { url: 'https://t_q.example/' },
    });
    expect(state.tabs.t_f).toMatchObject({
      placement: 'favorite',
      spaceId: null,
      home: { title: 'Mail' },
    });
    // And written again it is the same text.
    expect(serializeKept(state)).toBe(text);
  });

  it('takes of a damaged sidebar what is sound, each thing in one place only', () => {
    const home = { url: 'https://p.example/', title: null, pageTitle: '', favicon: null };
    restoreKept(
      store,
      JSON.stringify({
        version: 2,
        spaces: [
          {
            id: SPACE_ID,
            name: 'Home',
            icon: '🌙',
            theme: { colors: [] },
            pinned: ['t_p', 't_nohome', 'f_gone', 'f_docs', 't_p', 7],
            tabs: ['t_a', 't_p', 't_a', 'f_docs', null],
          },
        ],
        folders: [
          { id: 'f_docs', spaceId: SPACE_ID, name: '', children: ['t_p', 't_q'] },
          { id: 'not-a-folder', spaceId: SPACE_ID, name: 'X', children: [] },
          { id: 'f_elsewhere', spaceId: 's_gone', name: 'Y', children: [] },
        ],
        favorites: ['t_f', 't_a', 't_f'],
        tabs: {
          t_p: { placement: 'pinned', home },
          t_q: { placement: 'pinned', home: { url: '' } },
          t_f: { placement: 'favorite', home },
          t_x: { placement: 'tab', home },
        },
      }),
      { spaceId: null },
    );
    const { state } = store;
    // A pinned tab without a page to be pinned to is not one; a folder that
    // is not there is not listed; nothing is in two places.
    expect(state.spaces[SPACE_ID]?.pinned).toEqual(['t_p', 'f_docs']);
    expect(state.folders.f_docs).toMatchObject({ name: 'Folder', children: [] });
    expect(Object.keys(state.folders)).toEqual(['f_docs']);
    expect(state.spaces[SPACE_ID]?.tabs).toEqual(['t_a']);
    expect(state.profiles[DEFAULT_PROFILE_ID]?.favorites).toEqual(['t_f']);
  });

  it("keeps the archive and Yozora's own settings, and reads them back", () => {
    const entry = {
      id: 'a_1',
      profileId: DEFAULT_PROFILE_ID,
      spaceId: SPACE_ID,
      url: 'https://example.com/long-read',
      title: 'A long read',
      archivedAt: 5,
    };
    store.update((draft) => {
      draft.archived = [entry];
      draft.settings.tabs.archiveAfterHours = 168;
    });
    const text = serializeKept(store.state);

    const other = new Store(createStartingState());
    restoreKept(other, text, { spaceId: null });
    expect(other.state.archived).toEqual([entry]);
    expect(other.state.settings.tabs.archiveAfterHours).toBe(168);
  });

  it('does not lose what it archived a moment ago when another window writes its own archive', async () => {
    vi.useFakeTimers();
    try {
      const at = (id: string, archivedAt: number) => ({
        id,
        profileId: DEFAULT_PROFILE_ID,
        spaceId: SPACE_ID,
        url: `https://example.com/${id}`,
        title: id,
        archivedAt,
      });
      const kept = keeper();
      await keepState(store, kept, { spaceId: null });
      await vi.advanceTimersByTimeAsync(1000);
      kept.written.length = 0;

      // This window closes a tab onto the archive, and has not written yet.
      store.update((draft) => {
        draft.archived = [at('mine', 20)];
      });
      // Another window, which closed one of its own at the same moment, writes.
      const other = new Store(createStartingState());
      restoreKept(other, serializeKept(store.state), { spaceId: null });
      other.update((draft) => {
        draft.archived = [at('theirs', 10)];
      });
      kept.elsewhere(serializeKept(other.state));

      expect(store.state.archived.map((entry) => entry.id)).toEqual(['mine', 'theirs']);
      // And it is written, for the other window to have too.
      await vi.advanceTimersByTimeAsync(1000);
      expect(JSON.parse(kept.written.at(-1) ?? '{}').archived).toHaveLength(2);

      // What the other window takes off the list afterwards is off here too.
      other.update((draft) => {
        draft.archived = [at('mine', 20)];
      });
      kept.elsewhere(serializeKept(other.state));
      expect(store.state.archived.map((entry) => entry.id)).toEqual(['mine']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps where links from other programs open, and says nothing of it while it is as it begins', () => {
    expect(JSON.parse(serializeKept(store.state)).settings).toEqual({ archiveAfterHours: 24 });
    store.update((draft) => {
      draft.settings.littleWindows = true;
      draft.settings.linkRoutes = [
        { pattern: 'github.com', spaceId: SPACE_ID },
        // To a space that is not kept: it leads nowhere, and is not written.
        { pattern: 'gone.example', spaceId: 's_gone' },
      ];
    });
    const text = serializeKept(store.state);
    expect(JSON.parse(text).settings).toEqual({
      archiveAfterHours: 24,
      littleWindows: true,
      linkRoutes: [{ pattern: 'github.com', spaceId: SPACE_ID }],
    });

    // Another window takes them over, and loses them again when they are switched back.
    const other = new Store(createStartingState());
    restoreKept(other, text, { spaceId: null });
    expect(other.state.settings.littleWindows).toBe(true);
    expect(other.state.settings.linkRoutes).toEqual([{ pattern: 'github.com', spaceId: SPACE_ID }]);
    store.update((draft) => {
      draft.settings.littleWindows = false;
      draft.settings.linkRoutes = [];
    });
    restoreKept(other, serializeKept(store.state));
    expect(other.state.settings.littleWindows).toBe(false);
    expect(other.state.settings.linkRoutes).toEqual([]);
  });

  it('keeps which extensions are pinned, and leaves out what is not an extension', () => {
    const id = 'ncmpilanfjcjfimkboaofipndnpjhnii';
    store.update((draft) => {
      draft.settings.pinnedExtensions = [id];
    });
    const text = serializeKept(store.state);
    expect(JSON.parse(text).settings.pinnedExtensions).toEqual([id]);

    const other = new Store(createStartingState());
    restoreKept(other, text, { spaceId: null });
    expect(other.state.settings.pinnedExtensions).toEqual([id]);

    const odd = JSON.parse(text);
    odd.settings.pinnedExtensions = ['javascript:alert(1)', id, id, 7];
    restoreKept(other, JSON.stringify(odd));
    expect(other.state.settings.pinnedExtensions).toEqual([id]);

    store.update((draft) => {
      draft.settings.pinnedExtensions = [];
    });
    restoreKept(other, serializeKept(store.state));
    expect(other.state.settings.pinnedExtensions).toEqual([]);
  });

  it('takes of a damaged archive what is sound, and of a time that is not offered, never', () => {
    const text = JSON.stringify({
      ...JSON.parse(serializeKept(store.state)),
      settings: { archiveAfterHours: 7 },
      archived: [
        { id: 'bad', url: 'javascript:alert(1)', title: 'x', profileId: 'default', archivedAt: 1 },
        { id: 'ok', url: 'https://example.com/', title: 'x', profileId: 'default', archivedAt: 1 },
        'nonsense',
      ],
    });
    restoreKept(store, text, { spaceId: null });
    expect(store.state.archived.map((entry) => entry.id)).toEqual(['ok']);
    expect(store.state.settings.tabs.archiveAfterHours).toBe(0);
  });

  it('leaves the setting as it is for text that says nothing of it', () => {
    const { settings: _settings, ...older } = JSON.parse(serializeKept(store.state));
    restoreKept(store, JSON.stringify(older), { spaceId: null });
    expect(store.state.settings.tabs.archiveAfterHours).toBe(24);
  });

  it("writes a space's look once it has been still, however many steps it took", async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    // What a first start begins with is written at once.
    await vi.advanceTimersByTimeAsync(0);
    expect(kept.written).toHaveLength(1);
    kept.written.length = 0;

    for (const opacity of [0.4, 0.5, 0.6, 0.7]) {
      updateSpace(store, SPACE_ID, { theme: { ...ocean, opacity } });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(kept.written).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    expect(kept.written).toHaveLength(1);
    expect(JSON.parse(kept.written[0] ?? '').spaces[0].theme.opacity).toBe(0.7);

    // What does not touch anything kept is not written.
    store.update((draft) => {
      draft.system.dark = !draft.system.dark;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toHaveLength(1);
  });

  it("does not put off writing a look because the window's pages are busy", async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    await vi.advanceTimersByTimeAsync(0);
    kept.written.length = 0;

    updateSpace(store, SPACE_ID, { theme: { ...ocean, opacity: 0.4 } });
    // A page loading changes the state many times a second, for seconds.
    for (let step = 0; step < 5; step += 1) {
      await vi.advanceTimersByTimeAsync(100);
      store.update((draft) => {
        draft.system.dark = !draft.system.dark;
      });
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(kept.written).toHaveLength(1);
  });

  it('keeps a look that is being dragged through when another window writes meanwhile', async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    await vi.advanceTimersByTimeAsync(0);
    kept.written.length = 0;

    const dragged = { ...ocean, opacity: 0.4 };
    updateSpace(store, SPACE_ID, { theme: dragged });
    await vi.advanceTimersByTimeAsync(100);
    // Another window writes something else, with the look as it was.
    const other = new Store(createStartingState());
    other.update((draft) => {
      draft.settings.tabs.archiveAfterHours = 168;
    });
    kept.elsewhere(serializeKept(other.state));
    expect(space()?.theme).toEqual(dragged);
    expect(store.state.settings.tabs.archiveAfterHours).toBe(168);

    // And it is written when it has been still, with what the other wrote.
    await vi.advanceTimersByTimeAsync(400);
    expect(kept.written).toHaveLength(1);
    const text = JSON.parse(kept.written[0] ?? '{}');
    expect(text.spaces[0].theme.opacity).toBe(0.4);
    expect(text.settings.archiveAfterHours).toBe(168);
  });

  it('writes any other change to the sidebar at once', async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    await vi.advanceTimersByTimeAsync(0);
    kept.written.length = 0;

    updateSpace(store, SPACE_ID, { name: 'Renamed' });
    await vi.advanceTimersByTimeAsync(0);
    expect(kept.written).toHaveLength(1);
    expect(JSON.parse(kept.written[0] ?? '').spaces[0].name).toBe('Renamed');

    // So that what another window writes a moment later, which has the
    // change, does not undo it.
    const other = new Store(createStartingState());
    restoreKept(other, kept.written[0] ?? '', { spaceId: null });
    other.update((draft) => {
      draft.settings.tabs.archiveAfterHours = 168;
    });
    kept.elsewhere(serializeKept(other.state));
    expect(space()?.name).toBe('Renamed');
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toHaveLength(1);
  });

  it('takes what another window wrote, and does not write it back', async () => {
    const kept = keeper();
    await keepState(store, kept, { spaceId: null });
    await vi.advanceTimersByTimeAsync(0);
    kept.written.length = 0;
    kept.elsewhere(
      JSON.stringify({
        version: 1,
        spaces: [{ id: SPACE_ID, name: 'Renamed', icon: '🌙', theme: ocean }],
      }),
    );
    expect(space()).toMatchObject({ name: 'Renamed', theme: ocean });
    await vi.advanceTimersByTimeAsync(1000);
    expect(kept.written).toEqual([]);
  });

  describe('what another window wrote', () => {
    const home = (url: string) => ({ url, title: null, pageTitle: 'Page', favicon: null });
    /** The sidebar as another window has it, to be written from there. */
    const elsewhere = (change: (other: Store) => void) => {
      const other = new Store(createStartingState());
      restoreKept(other, serializeKept(store.state), { spaceId: null });
      change(other);
      return serializeKept(other.state);
    };
    const pinIn = (other: Store, id: string, url: string) =>
      other.update((draft) => {
        draft.tabs[id] = {
          ...createTabRecord(id, 0),
          placement: 'pinned',
          home: home(url),
          url,
        };
        draft.spaces[SPACE_ID]?.pinned.push(id);
      });

    it('shows a tab pinned in another window, without a page until it is gone to', () => {
      const closed = restoreKept(
        store,
        elsewhere((other) => pinIn(other, 't_p', 'https://docs.example/')),
      );
      expect(closed).toEqual([]);
      expect(store.state.spaces[SPACE_ID]?.pinned).toEqual(['t_p']);
      expect(store.state.tabs.t_p).toMatchObject({
        placement: 'pinned',
        status: 'asleep',
        url: 'https://docs.example/',
        home: { url: 'https://docs.example/' },
      });
    });

    it("leaves this window's ordinary tabs as they are", () => {
      store.update((draft) => {
        draft.tabs.t_mine = createTabRecord('t_mine', 0);
        draft.spaces[SPACE_ID]?.tabs.push('t_mine');
      });
      restoreKept(
        store,
        elsewhere((other) => updateSpace(other, SPACE_ID, { name: 'Renamed' })),
      );
      expect(store.state.spaces[SPACE_ID]).toMatchObject({ name: 'Renamed', tabs: ['t_mine'] });
      expect(store.state.tabs.t_mine).toBeDefined();
    });

    it('makes a tab that was unpinned elsewhere an ordinary tab here, if it has a page here', () => {
      const pinned = elsewhere((other) => pinIn(other, 't_p', 'https://docs.example/'));
      restoreKept(store, pinned);
      // This window goes to it: it has a page here.
      store.update((draft) => {
        const tab = draft.tabs.t_p;
        if (tab) tab.status = 'ready';
      });
      const closed = restoreKept(
        store,
        elsewhere((other) =>
          other.update((draft) => {
            const space = draft.spaces[SPACE_ID];
            if (space) space.pinned = [];
          }),
        ),
      );
      expect(closed).toEqual([]);
      expect(store.state.spaces[SPACE_ID]).toMatchObject({ pinned: [], tabs: ['t_p'] });
      expect(store.state.tabs.t_p).toMatchObject({ placement: 'tab', home: null });
    });

    it('takes away a tab that was unpinned elsewhere and has no page here', () => {
      restoreKept(
        store,
        elsewhere((other) => pinIn(other, 't_p', 'https://docs.example/')),
      );
      const closed = restoreKept(
        store,
        elsewhere((other) =>
          other.update((draft) => {
            const space = draft.spaces[SPACE_ID];
            if (space) space.pinned = [];
          }),
        ),
      );
      // Named, so that a tab of the browser's without a page goes with it.
      expect(closed).toEqual(['t_p']);
      expect(store.state.tabs.t_p).toBeUndefined();
      expect(store.state.spaces[SPACE_ID]?.pinned).toEqual([]);
    });

    it('lets what is pinned in a deleted space go with it, once, and never puts it elsewhere', () => {
      // Two spaces; in the second a pinned tab with a page here, and one without.
      const two = elsewhere((other) =>
        other.update((draft) => {
          draft.spaces.s_work = {
            id: 's_work',
            name: 'Work',
            icon: '🪐',
            profileId: DEFAULT_PROFILE_ID,
            theme: ocean,
            pinned: ['t_awake', 't_asleep'],
            tabs: [],
            ephemeral: false,
          };
          draft.spaceOrder.push('s_work');
          for (const id of ['t_awake', 't_asleep']) {
            draft.tabs[id] = {
              ...createTabRecord(id, 0),
              spaceId: 's_work',
              placement: 'pinned',
              home: home(`https://${id}.example/`),
            };
          }
        }),
      );
      restoreKept(store, two);
      store.update((draft) => {
        const tab = draft.tabs.t_awake;
        if (tab) tab.status = 'ready';
      });

      const one = JSON.stringify({
        ...JSON.parse(two),
        spaces: JSON.parse(two).spaces.filter((space: { id: string }) => space.id !== 's_work'),
      });
      const closed = restoreKept(store, one);
      // Each named once: the browser is asked to close a tab once.
      expect([...closed].sort()).toEqual(['t_asleep', 't_awake']);
      expect(store.state.tabs.t_awake).toBeUndefined();
      expect(store.state.tabs.t_asleep).toBeUndefined();
      expect(store.state.spaces[SPACE_ID]?.tabs).toEqual([]);
    });

    it('does not bring back, as a tab, what was pinned in a space this window deleted', () => {
      // As `removeSpace` once left it: the record of a pinned tab with a
      // page, in a space that is gone, and in no list.
      store.update((draft) => {
        draft.tabs.t_left = {
          ...createTabRecord('t_left', 0),
          spaceId: 's_gone',
          placement: 'pinned',
          status: 'ready',
          home: home('https://left.example/'),
        };
      });
      const closed = restoreKept(
        store,
        elsewhere((other) => updateSpace(other, SPACE_ID, { name: 'Renamed' })),
      );
      expect(closed).toEqual(['t_left']);
      expect(store.state.tabs.t_left).toBeUndefined();
      expect(store.state.spaces[SPACE_ID]?.tabs).toEqual([]);
    });

    it('brings the next tab to the front when the tab in front was moved to another space elsewhere', async () => {
      // Two spaces. The window is on the first, with a pinned tab in front and a tab beside it.
      const two = elsewhere((other) => {
        other.update((draft) => {
          draft.spaces.s_work = {
            id: 's_work',
            name: 'Work',
            icon: '🪐',
            profileId: DEFAULT_PROFILE_ID,
            theme: ocean,
            pinned: [],
            tabs: [],
            ephemeral: false,
          };
          draft.spaceOrder.push('s_work');
        });
        pinIn(other, 't_p', 'https://docs.example/');
      });
      const activated: string[] = [];
      const kept = { ...keeper(two), activate: (id: string) => void activated.push(id) };
      await keepState(store, kept, { spaceId: SPACE_ID });
      store.update((draft) => {
        draft.tabs.t_mine = createTabRecord('t_mine', 0);
        draft.spaces[SPACE_ID]?.tabs.push('t_mine');
        const pinned = draft.tabs.t_p;
        if (pinned) pinned.status = 'ready';
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = 't_p';
      });

      // In another window the pinned tab is moved to the other space.
      const moved = JSON.parse(two);
      moved.spaces[0].pinned = [];
      moved.spaces[1].pinned = ['t_p'];
      kept.elsewhere(JSON.stringify(moved));

      expect(store.state.tabs.t_p?.spaceId).toBe('s_work');
      // The window stays on its space, and shows a tab of that space.
      expect(store.state.windows[WINDOW_ID]).toMatchObject({
        spaceId: SPACE_ID,
        activeTabId: 't_mine',
      });
      expect(activated).toEqual(['t_mine']);
    });

    it('follows a folder being made, filled and renamed elsewhere', () => {
      const text = elsewhere((other) => {
        pinIn(other, 't_p', 'https://docs.example/');
        other.update((draft) => {
          draft.folders.f_docs = {
            id: 'f_docs',
            spaceId: SPACE_ID,
            name: 'Docs',
            children: ['t_p'],
            collapsed: false,
          };
          const space = draft.spaces[SPACE_ID];
          if (space) space.pinned = ['f_docs'];
        });
      });
      restoreKept(store, text);
      expect(store.state.spaces[SPACE_ID]?.pinned).toEqual(['f_docs']);
      expect(store.state.folders.f_docs).toMatchObject({ name: 'Docs', children: ['t_p'] });
      expect(store.state.tabs.t_p?.placement).toBe('pinned');
      // And what this window then has is what was written: it writes nothing back.
      expect(serializeKept(store.state)).toBe(text);
    });

    it('follows the favorites', () => {
      const text = elsewhere((other) =>
        other.update((draft) => {
          draft.tabs.t_f = {
            ...createTabRecord('t_f', 0),
            placement: 'favorite',
            spaceId: null,
            home: home('https://mail.example/'),
          };
          draft.profiles[DEFAULT_PROFILE_ID]?.favorites.push('t_f');
        }),
      );
      restoreKept(store, text);
      expect(store.state.profiles[DEFAULT_PROFILE_ID]?.favorites).toEqual(['t_f']);
      expect(store.state.tabs.t_f).toMatchObject({ placement: 'favorite', spaceId: null });
      expect(serializeKept(store.state)).toBe(text);
    });

    it('closes the tabs of a space that was deleted elsewhere, and has the pages closed', async () => {
      // Two spaces, the window on the second, with a tab there.
      const two = elsewhere((other) =>
        other.update((draft) => {
          draft.spaces.s_work = {
            id: 's_work',
            name: 'Work',
            icon: '🪐',
            profileId: DEFAULT_PROFILE_ID,
            theme: ocean,
            pinned: [],
            tabs: [],
            ephemeral: false,
          };
          draft.spaceOrder.push('s_work');
        }),
      );
      const dropped: string[][] = [];
      const kept = { ...keeper(two), drop: (ids: string[]) => void dropped.push(ids) };
      await keepState(store, kept, { spaceId: 's_work' });
      store.update((draft) => {
        draft.tabs.t_w = { ...createTabRecord('t_w', 0), spaceId: 's_work' };
        draft.spaces.s_work?.tabs.push('t_w');
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = 't_w';
      });

      const one = JSON.stringify({
        ...JSON.parse(two),
        spaces: JSON.parse(two).spaces.filter((space: { id: string }) => space.id !== 's_work'),
      });
      kept.elsewhere(one);
      expect(dropped).toEqual([['t_w']]);
      expect(store.state.spaces.s_work).toBeUndefined();
      expect(store.state.tabs.t_w).toBeUndefined();
      expect(store.state.windows[WINDOW_ID]).toMatchObject({
        spaceId: SPACE_ID,
        activeTabId: null,
      });
    });
  });
});
