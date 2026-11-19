import type { MenuItem } from 'chromium:shell-interface';
import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { showAddMenu, showFolderMenu, showSiteMenu, showSpaceMenu, showTabMenu } = await import(
  './menus'
);
const { createSpace } = await import('./spaces');

describe("the menus of what is Yozora's own", () => {
  let store: Store;
  /** The line the user will pick, by its label; `null` to put the menu away. */
  let pick: string | null = null;
  /** The site the browser says blocking is switched for. */
  let site = '';
  let answer = true;
  const shown: MenuItem[][] = [];
  const asked: { title: string; message: string }[] = [];
  const deeds = {
    activate: vi.fn(),
    close: vi.fn(),
    run: vi.fn(),
    unload: vi.fn(),
    reload: vi.fn(),
    duplicate: vi.fn(),
    setMuted: vi.fn(),
    copyText: vi.fn(),
    moved: vi.fn(),
    split: vi.fn(),
    unsplit: vi.fn(),
    blockingSite: vi.fn(async () => site),
    setBlocking: vi.fn(),
    showSiteInfo: vi.fn(),
    handler: {
      showMenu: (items: MenuItem[]) => {
        shown.push(items);
        return Promise.resolve({ chosen: items.find((item) => item.label === pick)?.id ?? null });
      },
      confirm: (title: string, message: string) => {
        asked.push({ title, message });
        return Promise.resolve({ confirmed: answer });
      },
    },
  };
  const settle = () => new Promise((done) => setTimeout(done, 0));

  beforeEach(() => {
    pick = null;
    answer = true;
    shown.length = 0;
    asked.length = 0;
    for (const deed of Object.values(deeds)) {
      if (typeof deed === 'function') deed.mockClear();
    }
    store = new Store(createStartingState());
  });

  it("offers a space's own things, and cannot delete the only space", async () => {
    await showSpaceMenu(store, deeds, SPACE_ID);
    const lines = shown[0] ?? [];
    expect(lines.map((line) => line.label)).toEqual([
      'Rename…',
      'Edit Theme…',
      '',
      'New Space',
      '',
      'Delete Space',
    ]);
    // A dividing line has no id, and so cannot be the one chosen.
    expect(lines.filter((line) => line.label === '').every((line) => line.id === '')).toBe(true);
    expect(lines.at(-1)?.enabled).toBe(false);
    // Put away without choosing: nothing happens.
    expect(store.state.windows[WINDOW_ID]).toMatchObject({ editing: null, themeEditor: null });
  });

  it('shows nothing for a space that is not there', async () => {
    await showSpaceMenu(store, deeds, 's_nowhere');
    expect(shown).toEqual([]);
  });

  it('starts renaming, opens the theme editor, and makes a space', async () => {
    pick = 'Rename…';
    await showSpaceMenu(store, deeds, SPACE_ID);
    expect(store.state.windows[WINDOW_ID]?.editing).toEqual({ type: 'space', id: SPACE_ID });

    pick = 'Edit Theme…';
    await showSpaceMenu(store, deeds, SPACE_ID);
    expect(store.state.windows[WINDOW_ID]?.themeEditor).toBe(SPACE_ID);

    pick = 'New Space';
    await showSpaceMenu(store, deeds, SPACE_ID);
    expect(deeds.run).toHaveBeenCalledWith('space.new');
  });

  it('asks before deleting a space that is empty here too: another window may have tabs in it', async () => {
    const work = createSpace(store);
    pick = 'Delete Space';
    answer = false;
    await showSpaceMenu(store, deeds, work);
    await settle();
    expect(asked).toEqual([
      {
        title: 'Delete “New Space”?',
        message:
          'Any tabs that other windows have open in it will be closed. This cannot be undone.',
      },
    ]);
    expect(store.state.spaces[work]).toBeDefined();

    answer = true;
    await showSpaceMenu(store, deeds, work);
    await settle();
    expect(store.state.spaces[work]).toBeUndefined();
  });

  it('asks before deleting a space with tabs, and keeps it on a no', async () => {
    const work = createSpace(store);
    store.update((draft) => {
      for (const id of ['w1', 'w2']) {
        draft.tabs[id] = { ...createTabRecord(id, 0), spaceId: work };
        draft.spaces[work]?.tabs.push(id);
      }
      const space = draft.spaces[work];
      if (space) space.name = 'Work';
    });

    pick = 'Delete Space';
    answer = false;
    await showSpaceMenu(store, deeds, work);
    await settle();
    expect(asked).toEqual([
      {
        title: 'Delete “Work”?',
        message:
          'Its 2 tabs will be closed, and any that other windows have open in it. This cannot be undone.',
      },
    ]);
    expect(store.state.spaces[work]).toBeDefined();

    answer = true;
    await showSpaceMenu(store, deeds, work);
    await settle();
    expect(store.state.spaces[work]).toBeUndefined();
    expect(deeds.close).toHaveBeenCalledWith(['w1', 'w2']);
  });

  describe("a space's profile", () => {
    const WORK = 'Profile 1';
    const profiles = {
      list: () => [
        { id: 'default', name: 'Personal' },
        { id: WORK, name: 'Work' },
      ],
      create: vi.fn(async () => 'Profile 2' as string | null),
    };
    const withProfiles = { ...deeds, profiles, elsewhere: vi.fn(), drop: vi.fn() };

    beforeEach(() => {
      profiles.create.mockClear();
      withProfiles.elsewhere.mockClear();
      withProfiles.drop.mockClear();
    });

    it('lists the profiles, with a tick at the one the space has, and offers a new one', async () => {
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      const lines = shown[0] ?? [];
      const at = lines.findIndex((line) => line.label === 'Profile');
      expect(lines.slice(at, at + 4)).toMatchObject([
        { label: 'Profile', enabled: false },
        { label: 'Personal', checked: true },
        { label: 'Work', checked: false },
        { label: 'New Profile “Personal”', checked: false },
      ]);
    });

    it('is not offered in a private window', async () => {
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.kind = 'private';
      });
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      expect(shown[0]?.map((line) => line.label)).not.toContain('Profile');
    });

    it('gives the space to the profile that is chosen, after asking about its open tabs', async () => {
      const other = createSpace(store);
      store.update((draft) => {
        draft.tabs.t_a = { ...createTabRecord('t_a', 0), url: 'https://a.example/' };
        draft.spaces[SPACE_ID]?.tabs.push('t_a');
      });
      pick = 'Work';
      answer = false;
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      await settle();
      expect(asked[0]?.title).toBe('Give “Personal” to another profile?');
      expect(asked[0]?.message).toMatch(/^Its 1 open tab will be closed/);
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe('default');

      answer = true;
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      await settle();
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe(WORK);
      expect(withProfiles.drop).toHaveBeenCalledWith(['t_a']);
      expect(withProfiles.elsewhere).toHaveBeenCalledWith(WORK, SPACE_ID);
      expect(store.state.windows[WINDOW_ID]?.spaceId).toBe(other);
    });

    it('does nothing for the profile the space has already, and asks nothing', async () => {
      store.update((draft) => {
        draft.tabs.t_a = { ...createTabRecord('t_a', 0), url: 'https://a.example/' };
        draft.spaces[SPACE_ID]?.tabs.push('t_a');
      });
      pick = 'Personal';
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      await settle();
      expect(asked).toEqual([]);
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe('default');
      expect(store.state.tabs.t_a).toBeDefined();
      expect(withProfiles.drop).not.toHaveBeenCalled();
      expect(withProfiles.elsewhere).not.toHaveBeenCalled();
    });

    it('makes a profile named for the space, and gives the space to it', async () => {
      createSpace(store);
      pick = 'New Profile “Personal”';
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      await settle();
      expect(profiles.create).toHaveBeenCalledWith('Personal');
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe('Profile 2');
    });

    it('says so, and changes nothing, when the browser makes no profile', async () => {
      profiles.create.mockResolvedValueOnce(null);
      pick = 'New Profile “Personal”';
      await showSpaceMenu(store, withProfiles, SPACE_ID);
      await settle();
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe('default');
      expect(store.state.windows[WINDOW_ID]?.toasts[0]?.message).toBe(
        'The browser could not make a profile',
      );
    });

    it("offers a tab the spaces of its own profile to move to, and no other profile's", async () => {
      const mine = createSpace(store);
      store.update((draft) => {
        const space = draft.spaces[mine];
        if (space) space.name = 'Mine';
        draft.spaces.s_work = {
          ...draft.spaces[mine]!,
          id: 's_work',
          name: 'Job',
          profileId: WORK,
        };
        draft.spaceOrder.push('s_work');
        draft.tabs.t_a = { ...createTabRecord('t_a', 0), url: 'https://a.example/' };
        draft.spaces[SPACE_ID]?.tabs.push('t_a');
      });
      await showTabMenu(store, withProfiles, 't_a');
      const labels = (shown[0] ?? []).map((line) => line.label);
      expect(labels.filter((label) => label.startsWith('Move to'))).toEqual([
        expect.stringContaining('Mine'),
      ]);
    });
  });

  it("offers a new tab and a new space behind the sidebar's + button", async () => {
    pick = 'New Space';
    await showAddMenu(deeds);
    expect(shown[0]?.map((line) => line.label)).toEqual(['New Tab', 'New Folder', '', 'New Space']);
    expect(deeds.run).toHaveBeenCalledWith('space.new');
  });

  describe('of a tab', () => {
    const labels = () => (shown.at(-1) ?? []).map((line) => line.label).filter(Boolean);
    const addTab = (id: string, spaceId: string = SPACE_ID) => {
      store.update((draft) => {
        draft.tabs[id] = {
          ...createTabRecord(id, 0),
          url: `https://${id}.example/`,
          title: id,
          spaceId,
        };
        draft.spaces[spaceId]?.tabs.push(id);
        const window = draft.windows[WINDOW_ID];
        if (window && window.spaceId === spaceId) window.activeTabId ??= id;
      });
    };

    it('offers what can be done with an ordinary tab, and what cannot is not there', async () => {
      addTab('a');
      addTab('b');
      addTab('c');
      await showTabMenu(store, deeds, 'b');
      expect(labels()).toEqual([
        'Pin Tab',
        'Add to Favorites',
        'Open in Split View',
        'Reload',
        'Duplicate',
        'Mute',
        'Unload Tab',
        'Copy Link',
        'Close Tab',
        'Close Other Tabs',
        'Close Tabs Below',
      ]);
      // The tab in front is being looked at: it is not offered for unloading.
      await showTabMenu(store, deeds, 'a');
      expect(labels()).not.toContain('Unload Tab');
      // Nothing below the last one.
      await showTabMenu(store, deeds, 'c');
      expect(shown.at(-1)?.find((line) => line.label === 'Close Tabs Below')?.enabled).toBe(false);
    });

    it('offers no pinning in a private window, whose tabs are in a row and not a sidebar', async () => {
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.kind = 'private';
      });
      addTab('a');
      addTab('b');
      await showTabMenu(store, deeds, 'a');
      // Nothing above the first dividing line, and so no such line.
      expect((shown.at(-1) ?? []).map((line) => line.label)).toEqual([
        'Reload',
        'Duplicate',
        'Mute',
        '',
        'Copy Link',
        '',
        'Close Tab',
        'Close Other Tabs',
        'Close Tabs to the Right',
      ]);
      pick = 'Close Tabs to the Right';
      await showTabMenu(store, deeds, 'a');
      expect(deeds.close).toHaveBeenCalledWith(['b']);
    });

    it('puts a tab beside the one in front, and takes two apart again', async () => {
      addTab('a');
      addTab('b');
      addTab('c');
      // Not the tab in front beside itself.
      await showTabMenu(store, deeds, 'a');
      expect(labels()).not.toContain('Open in Split View');
      pick = 'Open in Split View';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.split).toHaveBeenCalledWith('a', 'b');

      // Side by side, as Chromium would have made them.
      store.update((draft) => {
        draft.splits.x_1 = { id: 'x_1', tabIds: ['a', 'b'], sizes: [0.5, 0.5] };
        for (const id of ['a', 'b']) {
          const record = draft.tabs[id];
          if (record) record.splitId = 'x_1';
        }
      });
      // Two pages can be side by side: no third beside them.
      await showTabMenu(store, deeds, 'c');
      expect(labels()).not.toContain('Open in Split View');
      expect(labels()).not.toContain('Separate Split View');
      pick = 'Separate Split View';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.unsplit).toHaveBeenCalledWith('b');
    });

    it('pins, favorites, mutes, unloads, copies and closes', async () => {
      addTab('a');
      addTab('b');
      pick = 'Pin Tab';
      await showTabMenu(store, deeds, 'b');
      expect(store.state.tabs.b?.placement).toBe('pinned');

      // A pinned tab can be renamed, and closing it resets it.
      await showTabMenu(store, deeds, 'b');
      expect(labels()).toEqual(expect.arrayContaining(['Unpin Tab', 'Rename…', 'Close and Reset']));
      expect(labels()).not.toContain('Close Other Tabs');
      pick = 'Rename…';
      await showTabMenu(store, deeds, 'b');
      expect(store.state.windows[WINDOW_ID]?.editing).toEqual({ type: 'tab', id: 'b' });
      pick = 'Close and Reset';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.close).toHaveBeenLastCalledWith(['b']);

      pick = 'Add to Favorites';
      await showTabMenu(store, deeds, 'b');
      expect(store.state.tabs.b?.placement).toBe('favorite');
      await showTabMenu(store, deeds, 'b');
      expect(labels()).toContain('Remove from Favorites');
      expect(labels()).not.toContain('Unpin Tab');

      pick = 'Mute';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.setMuted).toHaveBeenCalledWith('b', true);
      pick = 'Unload Tab';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.unload).toHaveBeenCalledWith('b');
      pick = 'Copy Link';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.copyText).toHaveBeenCalledWith('https://b.example/');
      pick = 'Reload';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.reload).toHaveBeenCalledWith('b');
      pick = 'Duplicate';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.duplicate).toHaveBeenCalledWith('b');
    });

    it('sends a tab to another space, and closes the others or those below', async () => {
      const work = createSpace(store);
      store.update((draft) => {
        const space = draft.spaces[work];
        if (space) space.name = 'Work';
      });
      addTab('a');
      addTab('b');
      addTab('c');

      pick = `Move to ${store.state.spaces[work]?.icon} Work`;
      await showTabMenu(store, deeds, 'a');
      expect(store.state.spaces[work]?.tabs).toEqual(['a']);
      expect(store.state.tabs.a?.spaceId).toBe(work);
      // It was the tab in front: the window has another one now.
      expect(deeds.moved).toHaveBeenCalledWith({ front: 'b' });

      pick = 'Close Tabs Below';
      await showTabMenu(store, deeds, 'b');
      expect(deeds.close).toHaveBeenLastCalledWith(['c']);
      pick = 'Close Other Tabs';
      await showTabMenu(store, deeds, 'c');
      expect(deeds.activate).toHaveBeenLastCalledWith('c');
      expect(deeds.close).toHaveBeenLastCalledWith(['b']);
    });

    it('shows nothing for a tab that is not there', async () => {
      await showTabMenu(store, deeds, 'nowhere');
      expect(shown).toEqual([]);
    });
  });

  it('renames a folder or takes the grouping away, leaving its tabs', async () => {
    store.update((draft) => {
      draft.tabs.p = { ...createTabRecord('p', 0), placement: 'pinned' };
      draft.folders.f_1 = {
        id: 'f_1',
        spaceId: SPACE_ID,
        name: 'Docs',
        children: ['p'],
        collapsed: false,
      };
      draft.spaces[SPACE_ID]?.pinned.push('f_1');
    });
    pick = 'Rename…';
    await showFolderMenu(store, deeds, 'f_1');
    expect(store.state.windows[WINDOW_ID]?.editing).toEqual({ type: 'folder', id: 'f_1' });

    pick = 'Ungroup';
    await showFolderMenu(store, deeds, 'f_1');
    expect(store.state.folders.f_1).toBeUndefined();
    expect(store.state.spaces[SPACE_ID]?.pinned).toEqual(['p']);
  });

  describe('of the site of the page in front', () => {
    const front = (url: string, blocking: boolean) =>
      store.update((draft) => {
        draft.tabs.a = { ...createTabRecord('a', 0), url, blocking };
        const window = draft.windows[WINDOW_ID];
        if (!window) return;
        window.activeTabId = 'a';
        // The blocker is switched on: it has a button.
        window.extensionButtons = [
          {
            id: 'ncmpilanfjcjfimkboaofipndnpjhnii',
            title: 'uBlock Origin',
            icon: '',
            enabled: true,
            hasPanel: true,
            open: false,
          },
        ];
      });

    it('says that the blocker is switched off, and offers no switch', async () => {
      front('https://example.com/', true);
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.extensionButtons = [];
      });
      await showSiteMenu(store, deeds);
      expect(shown[0]?.[0]).toMatchObject({
        label: 'Block Ads and Trackers (uBlock Origin is switched off)',
        enabled: false,
      });
      expect(deeds.blockingSite).not.toHaveBeenCalled();
    });

    it('names the site the browser says blocking is switched for, and switches that site', async () => {
      front('https://www.example.com/story', true);
      site = 'example.com';
      pick = 'Block Ads and Trackers on example.com';
      await showSiteMenu(store, deeds);
      expect(deeds.blockingSite).toHaveBeenCalledWith('a');
      expect(shown[0]?.[0]).toMatchObject({ label: pick, checked: true, enabled: true });
      expect(deeds.setBlocking).toHaveBeenCalledWith('a', 'example.com', false);

      front('https://www.example.com/story', false);
      await showSiteMenu(store, deeds);
      expect(shown[1]?.[0]).toMatchObject({ checked: false });
      expect(deeds.setBlocking).toHaveBeenLastCalledWith('a', 'example.com', true);
    });

    it('offers no switch where the browser has none, and says how blocking stands', async () => {
      front('https://example.com/', true);
      site = '';
      pick = 'Block Ads and Trackers';
      await showSiteMenu(store, deeds);
      expect(shown[0]?.[0]).toMatchObject({ label: pick, checked: true, enabled: false });
      expect(deeds.setBlocking).not.toHaveBeenCalled();

      // A private window says why.
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.kind = 'private';
      });
      await showSiteMenu(store, deeds);
      expect(shown[1]?.[0]?.label).toBe(
        'Block Ads and Trackers (not switched in a private window)',
      );
    });

    it('shows a long name of a site only so far', async () => {
      front('https://example.com/', true);
      site = `${'a'.repeat(100)}.example.com`;
      await showSiteMenu(store, deeds);
      expect(shown[0]?.[0]?.label.length).toBe('Block Ads and Trackers on '.length + 60);
    });

    it("opens the browser's own account of the site", async () => {
      front('https://example.com/', true);
      site = 'example.com';
      pick = 'Connection and Permissions…';
      await showSiteMenu(store, deeds);
      expect(deeds.showSiteInfo).toHaveBeenCalled();
      expect(deeds.setBlocking).not.toHaveBeenCalled();
    });

    it('shows nothing with no page in front', async () => {
      await showSiteMenu(store, deeds);
      front('', true);
      await showSiteMenu(store, deeds);
      expect(shown).toEqual([]);
    });
  });
});
