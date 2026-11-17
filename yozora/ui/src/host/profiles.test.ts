import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { createSpace, moveSpaceToProfile, removeSpace, settleWindow, stepSpace, switchSpace } =
  await import('./spaces');
const { Profiles } = await import('./profiles');
const { restoreKept, serializeKept } = await import('./kept');
const { moveNode } = await import('@model/tabs/tree');
const { ownSpaces, profileIdOf, profileKeyOf, showsSpace } = await import('@model/profiles');

const WORK = 'Profile 1';

describe('profiles', () => {
  let store: Store;
  const deeds = {
    activate: vi.fn(),
    close: vi.fn(),
    // The browser answers whether a window of the other profile is there.
    elsewhere: vi.fn(async (_profileId: string, _spaceId: string) => true),
    drop: vi.fn(),
    closeWindow: vi.fn(),
    open: vi.fn(),
  };
  const window = () => store.state.windows[WINDOW_ID];
  const settle = () => new Promise((done) => setTimeout(done, 0));

  /** A space of another profile than the window's, which is the first profile's. */
  const workSpace = (id = 's_work') => {
    store.update((draft) => {
      draft.profiles[WORK] = { id: WORK, name: 'Work', favorites: [], ephemeral: false };
      draft.spaces[id] = {
        id,
        name: 'Work',
        icon: '🪐',
        profileId: WORK,
        theme: { colors: [], opacity: 0.5, grain: 0 },
        pinned: [],
        tabs: [],
        ephemeral: false,
      };
      draft.spaceOrder.push(id);
    });
    return id;
  };
  const openTab = (id: string, spaceId: string = SPACE_ID) => {
    store.update((draft) => {
      const space = draft.spaces[spaceId];
      draft.tabs[id] = {
        ...createTabRecord(id, 0),
        url: `https://${id}.example/`,
        spaceId,
        profileId: space?.profileId ?? 'default',
      };
      space?.tabs.push(id);
      const state = draft.windows[WINDOW_ID];
      if (state && state.spaceId === spaceId) state.activeTabId ??= id;
    });
  };
  const pin = (id: string, spaceId: string) => {
    const url = `https://${id}.example/`;
    store.update((draft) => {
      const space = draft.spaces[spaceId];
      draft.tabs[id] = {
        ...createTabRecord(id, 0),
        url,
        spaceId,
        profileId: space?.profileId ?? 'default',
        placement: 'pinned',
        home: { url, title: null, pageTitle: id, favicon: null },
      };
      space?.pinned.push(id);
    });
  };

  beforeEach(() => {
    for (const deed of Object.values(deeds)) deed.mockClear();
    store = new Store(createStartingState());
  });

  it('knows the first profile by the id everything had before, and the others by their folder', () => {
    expect(profileIdOf('Default')).toBe('default');
    expect(profileKeyOf('default')).toBe('Default');
    expect(profileIdOf(WORK)).toBe(WORK);
    expect(profileKeyOf(WORK)).toBe(WORK);
  });

  it('has a window show the spaces of its own profile, and a private window its one space', () => {
    const work = workSpace();
    expect(showsSpace(store.state, WINDOW_ID, SPACE_ID)).toBe(true);
    expect(showsSpace(store.state, WINDOW_ID, work)).toBe(false);
    expect(ownSpaces(store.state, WINDOW_ID).map((space) => space.id)).toEqual([SPACE_ID]);

    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.kind = 'private';
    });
    expect(showsSpace(store.state, WINDOW_ID, work)).toBe(true);
  });

  it('does not go to a space of another profile, and asks for a window of that profile', () => {
    const work = workSpace();
    openTab('t_a');
    switchSpace(store, deeds, work);
    expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 't_a' });
    expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, work);

    // Stepping through the spaces comes by it the same way.
    deeds.elsewhere.mockClear();
    stepSpace(store, deeds, 1);
    expect(window()?.spaceId).toBe(SPACE_ID);
    expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, work);
  });

  it('makes a space for the profile of the window it is made in', () => {
    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.profileId = WORK;
    });
    const id = createSpace(store, 'Work');
    expect(store.state.spaces[id]).toMatchObject({ name: 'Work', profileId: WORK });
  });

  it('keeps a tab within its profile', () => {
    const work = workSpace();
    openTab('t_a');
    store.update((draft) => {
      expect(moveNode(draft, 't_a', { list: 'tabs', spaceId: work })).toBe(false);
      expect(moveNode(draft, 't_a', { list: 'pinned', spaceId: work })).toBe(false);
    });
    expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_a']);
    expect(store.state.spaces[work]?.tabs).toEqual([]);
  });

  describe('giving a space to another profile', () => {
    it('closes the pages the window has for it, keeps what is pinned, and hands over', () => {
      const other = createSpace(store);
      openTab('t_a');
      pin('t_p', SPACE_ID);
      store.update((draft) => {
        draft.profiles[WORK] = { id: WORK, name: 'Work', favorites: [], ephemeral: false };
      });

      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);

      // The window has gone to its other space before anything else.
      expect(window()).toMatchObject({ spaceId: other, activeTabId: null });
      expect(deeds.drop).toHaveBeenCalledWith(expect.arrayContaining(['t_a', 't_p']));
      expect(store.state.spaces[SPACE_ID]).toMatchObject({
        profileId: WORK,
        tabs: [],
        pinned: ['t_p'],
      });
      expect(store.state.tabs.t_a).toBeUndefined();
      expect(store.state.tabs.t_p).toMatchObject({ profileId: WORK, status: 'asleep' });
      // And the space is shown again, by a window of its new profile.
      expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, SPACE_ID);
      expect(deeds.closeWindow).not.toHaveBeenCalled();
    });

    it('closes the window when the space was the last of its profile', async () => {
      openTab('t_a');
      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe(WORK);
      expect(store.state.profiles[WORK]).toBeDefined();
      expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, SPACE_ID);
      // Not before the browser has said that the other window is there.
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      await settle();
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
    });

    it('keeps the window when its profile has got a space before the other window is there', async () => {
      openTab('t_a');
      let answer: (shown: boolean) => void = () => {};
      deeds.elsewhere.mockImplementationOnce(
        () =>
          new Promise<boolean>((done) => {
            answer = done;
          }),
      );
      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);
      // The browser takes its time with the other window; a space is made here.
      const made = createSpace(store);
      answer(true);
      await settle();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      // It goes to the space it can show.
      expect(window()?.spaceId).toBe(made);
    });

    it('has told of the change before it asks for the other window', () => {
      createSpace(store);
      openTab('t_a');
      store.flush();
      // What is kept is written when the store tells of a change: the other
      // window hears of it in the order the browser was told.
      const said: string[] = [];
      store.subscribe((state) => {
        said.push(`written: ${state.spaces[SPACE_ID]?.profileId}`);
      });
      deeds.elsewhere.mockImplementationOnce(async () => {
        said.push('asked');
        return true;
      });
      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);
      expect(said).toEqual([`written: ${WORK}`, 'asked']);
    });

    it('keeps its window, and takes the space back, when no window could be had for it', async () => {
      openTab('t_a');
      pin('t_p', SPACE_ID);
      deeds.elsewhere.mockResolvedValueOnce(false);
      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);
      await settle();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      // The window is not left on a space it cannot show.
      expect(store.state.spaces[SPACE_ID]).toMatchObject({ profileId: 'default', pinned: ['t_p'] });
      expect(store.state.tabs.t_p).toMatchObject({ profileId: 'default', placement: 'pinned' });
      expect(showsSpace(store.state, WINDOW_ID, SPACE_ID)).toBe(true);
      expect(window()?.spaceId).toBe(SPACE_ID);
      // Asked for once: taking it back hands nothing over.
      expect(deeds.elsewhere).toHaveBeenCalledTimes(1);
    });

    it('takes a space of another profile for its own without closing anything', () => {
      const work = workSpace();
      openTab('t_a');
      moveSpaceToProfile(store, deeds, work, 'default');
      expect(store.state.spaces[work]?.profileId).toBe('default');
      expect(deeds.drop).not.toHaveBeenCalled();
      expect(deeds.elsewhere).not.toHaveBeenCalled();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 't_a' });
      // Now it can be gone to.
      switchSpace(store, deeds, work);
      expect(window()?.spaceId).toBe(work);
    });

    it('does nothing for the profile the space has already, or in a private window', () => {
      const before = store.state;
      moveSpaceToProfile(store, deeds, SPACE_ID, 'default');
      expect(store.state).toBe(before);
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.kind = 'private';
      });
      moveSpaceToProfile(store, deeds, SPACE_ID, WORK);
      expect(store.state.spaces[SPACE_ID]?.profileId).toBe('default');
    });
  });

  describe('deleting a space', () => {
    it('goes to the nearest space of the same profile, past one of another', () => {
      const work = workSpace();
      const later = createSpace(store);
      expect(store.state.spaceOrder).toEqual([SPACE_ID, work, later]);
      removeSpace(store, deeds, SPACE_ID);
      expect(window()?.spaceId).toBe(later);
      expect(deeds.elsewhere).not.toHaveBeenCalled();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
    });

    it("hands over and closes the window when it was the last of the window's profile", async () => {
      const work = workSpace();
      openTab('t_a');
      const drop = vi.fn();
      removeSpace(store, { ...deeds, drop }, SPACE_ID);
      expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, work);
      // Nothing goes before the browser has said that the other window is there.
      expect(store.state.spaces[SPACE_ID]).toBeDefined();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      await settle();
      expect(store.state.spaces[SPACE_ID]).toBeUndefined();
      // Its pages are closed before the window is: the browser keeps what a
      // window had open, and would bring them back with it.
      expect(drop).toHaveBeenCalledWith(['t_a']);
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
    });

    it('deletes the space but keeps the window when its profile has got a space in the meantime', async () => {
      workSpace();
      openTab('t_a');
      const drop = vi.fn();
      let answer: (shown: boolean) => void = () => {};
      deeds.elsewhere.mockImplementationOnce(
        () =>
          new Promise<boolean>((done) => {
            answer = done;
          }),
      );
      removeSpace(store, { ...deeds, drop }, SPACE_ID);
      // The browser takes its time with the other window; a space is made here.
      const made = createSpace(store);
      answer(true);
      await settle();
      expect(store.state.spaces[SPACE_ID]).toBeUndefined();
      expect(drop).toHaveBeenCalledWith(['t_a']);
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      expect(window()?.spaceId).toBe(made);
    });

    it('keeps the space, its tabs and the window when no window could be had for the other profile', async () => {
      const work = workSpace();
      openTab('t_a');
      const drop = vi.fn();
      deeds.elsewhere.mockResolvedValueOnce(false);
      removeSpace(store, { ...deeds, drop }, SPACE_ID);
      await settle();
      expect(deeds.elsewhere).toHaveBeenCalledWith(WORK, work);
      expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_a']);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 't_a' });
      expect(drop).not.toHaveBeenCalled();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
    });
  });

  describe('a window that is on a space it cannot show', () => {
    it('goes to the first space of its profile, to the tab that was in front there', () => {
      const work = workSpace();
      openTab('t_a');
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (!state) return;
        state.lastActiveBySpace[SPACE_ID] = 't_a';
        state.spaceId = work;
        state.activeTabId = null;
      });
      expect(settleWindow(store, deeds)).toBe(true);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 't_a' });
      expect(deeds.activate).toHaveBeenCalledWith('t_a');
    });

    it('says so when its profile has no space', () => {
      workSpace();
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.profileId = 'Profile 2';
      });
      expect(settleWindow(store, deeds)).toBe(false);
    });
  });

  describe('what is kept', () => {
    it('says which profile a space belongs to, and leaves it out for the first', () => {
      const work = workSpace();
      const kept = JSON.parse(serializeKept(store.state));
      expect(kept.spaces.map((space: { profile?: string }) => space.profile)).toEqual([
        undefined,
        WORK,
      ]);
      expect(kept.favoritesOf).toBeUndefined();

      const other = new Store(createStartingState());
      restoreKept(other, serializeKept(store.state), { spaceId: null });
      expect(other.state.spaces[work]?.profileId).toBe(WORK);
      expect(other.state.spaces[SPACE_ID]?.profileId).toBe('default');
      expect(other.state.profiles[WORK]).toBeDefined();
      expect(serializeKept(other.state)).toBe(serializeKept(store.state));
    });

    it('keeps the favorites of each profile apart', () => {
      const work = workSpace();
      const favorite = (id: string, profileId: string) =>
        store.update((draft) => {
          const url = `https://${id}.example/`;
          draft.tabs[id] = {
            ...createTabRecord(id, 0),
            url,
            profileId,
            spaceId: null,
            placement: 'favorite',
            home: { url, title: null, pageTitle: id, favicon: null },
          };
          draft.profiles[profileId]?.favorites.push(id);
        });
      favorite('t_mail', 'default');
      favorite('t_jira', WORK);

      const text = serializeKept(store.state);
      expect(JSON.parse(text)).toMatchObject({
        favorites: ['t_mail'],
        favoritesOf: { [WORK]: ['t_jira'] },
      });

      const other = new Store(createStartingState());
      restoreKept(other, text, { spaceId: null });
      expect(other.state.profiles.default?.favorites).toEqual(['t_mail']);
      expect(other.state.profiles[WORK]?.favorites).toEqual(['t_jira']);
      expect(other.state.tabs.t_jira).toMatchObject({ profileId: WORK, placement: 'favorite' });
      expect(other.state.spaces[work]?.profileId).toBe(WORK);
      expect(serializeKept(other.state)).toBe(text);
    });

    it("starts a window on a space of its profile: the one it remembers, or the profile's first", () => {
      const work = workSpace();
      const text = serializeKept(store.state);
      const start = (profileId: string, spaceId: string | null) => {
        const fresh = new Store(createStartingState());
        fresh.update((draft) => {
          const state = draft.windows[WINDOW_ID];
          if (state) state.profileId = profileId;
        });
        restoreKept(fresh, text, { spaceId });
        return fresh.state.windows[WINDOW_ID]?.spaceId;
      };
      expect(start(WORK, null)).toBe(work);
      expect(start(WORK, SPACE_ID)).toBe(work);
      expect(start('default', work)).toBe(SPACE_ID);
      expect(start('default', SPACE_ID)).toBe(SPACE_ID);
    });

    it('closes the pages a window has for a space that another window gave to another profile', () => {
      const second = createSpace(store);
      openTab('t_a');
      openTab('t_b', second);
      pin('t_p', second);
      // As another window has it, where the second space was given away.
      const other = new Store(createStartingState());
      restoreKept(other, serializeKept(store.state), { spaceId: null });
      moveSpaceToProfile(other, { activate: () => {}, close: () => {} }, second, WORK);

      const closed = restoreKept(store, serializeKept(other.state));
      expect(closed.sort()).toEqual(['t_b', 't_p']);
      expect(store.state.spaces[second]).toMatchObject({
        profileId: WORK,
        tabs: [],
        pinned: ['t_p'],
      });
      expect(store.state.tabs.t_b).toBeUndefined();
      expect(store.state.tabs.t_p).toMatchObject({ profileId: WORK, status: 'asleep' });
      // What is its own is as it was.
      expect(store.state.spaces[SPACE_ID]?.tabs).toEqual(['t_a']);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: 't_a' });
    });

    it('leaves a window where it is when its last space was given away, for it to be closed', () => {
      openTab('t_a');
      const other = new Store(createStartingState());
      restoreKept(other, serializeKept(store.state), { spaceId: null });
      other.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.profileId = WORK;
      });
      moveSpaceToProfile(other, { activate: () => {}, close: () => {} }, SPACE_ID, WORK);

      expect(restoreKept(store, serializeKept(other.state))).toEqual(['t_a']);
      expect(window()).toMatchObject({ spaceId: SPACE_ID, activeTabId: null });
      expect(settleWindow(store, deeds)).toBe(false);
    });
  });

  describe('with the browser', () => {
    const browser = (own = 'Default', wanted = { spaceId: '', url: null as string | null }) => {
      const listeners: {
        profiles?: () => void;
        wanted?: (id: string, url: string | null) => void;
      } = {};
      const list = [
        { key: 'Default', name: 'Personal' },
        { key: WORK, name: 'Work' },
      ];
      const handler = {
        getProfiles: vi.fn(async () => ({ profiles: [...list] })),
        createProfile: vi.fn(async (name: string) => {
          list.push({ key: 'Profile 2', name });
          return { key: 'Profile 2' };
        }),
        showSpaceInProfile: vi.fn(async () => ({ shown: true })),
        takeWantedSpace: vi.fn(async () => wanted),
      };
      const page = {
        onProfilesChanged: {
          addListener: (listener: () => void) => {
            listeners.profiles = listener;
            return 1;
          },
        },
        onSpaceWanted: {
          addListener: (listener: (id: string, url: string | null) => void) => {
            listeners.wanted = listener;
            return 1;
          },
        },
      };
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.profileId = profileIdOf(own);
      });
      return {
        handler,
        page,
        listeners,
        list,
        profiles: new Profiles(store, { handler, page }, deeds),
      };
    };

    it('learns the profiles and their names', async () => {
      const { profiles } = browser();
      await profiles.start();
      expect(profiles.list()).toEqual([
        { id: 'default', name: 'Personal' },
        { id: WORK, name: 'Work' },
      ]);
      expect(store.state.profiles[WORK]).toMatchObject({ name: 'Work', favorites: [] });
      expect(window()?.spaceId).toBe(SPACE_ID);
      expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    });

    it('follows a profile being renamed', async () => {
      const { profiles, listeners, list } = browser();
      await profiles.start();
      list[1] = { key: WORK, name: 'Job' };
      listeners.profiles?.();
      await vi.waitFor(() => expect(profiles.nameOf(WORK)).toBe('Job'));
      expect(store.state.profiles[WORK]?.name).toBe('Job');
    });

    it('gives a window of a profile without a space a space of its own, named for the profile', async () => {
      const { profiles } = browser(WORK);
      await profiles.start();
      const space = store.state.spaces[window()?.spaceId ?? ''];
      expect(space).toMatchObject({ name: 'Work', profileId: WORK });
      expect(store.state.spaceOrder).toEqual([SPACE_ID, space?.id]);
    });

    it('goes to the space the window was opened to show once its tabs are read, and opens the address there', async () => {
      const first = workSpace('s_first');
      const second = workSpace('s_second');
      const { profiles } = browser(WORK, { spaceId: second, url: 'https://jira.example/' });
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.spaceId = first;
      });
      let tabsRead = () => {};
      const whenTabsRead = new Promise<void>((done) => {
        tabsRead = done;
      });
      await profiles.start(whenTabsRead);
      await settle();
      // Not before: the tab the browser brings back in front takes the
      // window to its own space at the first reading.
      expect(window()?.spaceId).toBe(first);
      expect(deeds.open).not.toHaveBeenCalled();

      tabsRead();
      await settle();
      expect(window()?.spaceId).toBe(second);
      expect(deeds.open).toHaveBeenCalledWith('https://jira.example/');
    });

    it('keeps a space that is asked for while the window starts until its tabs are read', async () => {
      const first = workSpace('s_first');
      const second = workSpace('s_second');
      const { profiles, listeners } = browser(WORK);
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.spaceId = first;
      });
      let tabsRead = () => {};
      const whenTabsRead = new Promise<void>((done) => {
        tabsRead = done;
      });
      await profiles.start(whenTabsRead);
      listeners.wanted?.(second, null);
      await settle();
      expect(window()?.spaceId).toBe(first);
      tabsRead();
      await settle();
      expect(window()?.spaceId).toBe(second);
    });

    it('shows a space, and opens an address there, when another window asks', async () => {
      const first = workSpace('s_first');
      const second = workSpace('s_second');
      const { profiles, listeners } = browser(WORK);
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.spaceId = first;
      });
      await profiles.start();
      listeners.wanted?.(second, 'https://jira.example/');
      await settle();
      expect(window()?.spaceId).toBe(second);
      expect(deeds.open).toHaveBeenCalledWith('https://jira.example/');
      // Not a space it cannot show: the window stays.
      listeners.wanted?.(SPACE_ID, null);
      await settle();
      expect(window()?.spaceId).toBe(second);
    });

    it('asks the browser for the window of another profile, by the name of its folder', async () => {
      const { profiles, handler } = browser();
      await profiles.start();
      const first = profiles.elsewhere('default', 's_x');
      // Asked at once, not a moment later: what was said to the browser
      // before is heard by it before.
      expect(handler.showSpaceInProfile).toHaveBeenCalledWith('Default', 's_x', null);
      expect(await first).toBe(true);
      expect(await profiles.elsewhere(WORK, 's_y', 'https://jira.example/')).toBe(true);
      expect(handler.showSpaceInProfile).toHaveBeenCalledWith(WORK, 's_y', 'https://jira.example/');
    });

    it('says so when the profile of a space is gone', async () => {
      const { profiles, handler } = browser();
      await profiles.start();
      handler.showSpaceInProfile.mockResolvedValueOnce({ shown: false });
      // And answers that no window shows it, for whoever asked to go by.
      expect(await profiles.elsewhere('Profile 9', 's_x')).toBe(false);
      expect(window()?.toasts).toHaveLength(1);
      expect(window()?.toasts[0]?.message).toMatch(/profile of that space is gone/);
    });

    it('makes a profile and knows it at once', async () => {
      const { profiles } = browser();
      await profiles.start();
      expect(await profiles.create('Side Project')).toBe('Profile 2');
      expect(profiles.nameOf('Profile 2')).toBe('Side Project');
    });

    it('closes a window that has no space left after another window wrote', async () => {
      const { profiles } = browser();
      await profiles.start();
      profiles.settle();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      store.update((draft) => {
        const space = draft.spaces[SPACE_ID];
        if (space) space.profileId = WORK;
      });
      profiles.settle();
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
    });

    it('does not close a window that has not started, whatever another window wrote', () => {
      const { profiles } = browser(WORK);
      // Nothing of the profile "Work" has a space yet, and `start` has not
      // made one: another window's writing comes in between.
      profiles.settle();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
    });

    it('makes its first space again when another window wrote before hearing of it', async () => {
      const { profiles } = browser(WORK);
      await profiles.start();
      const made = window()?.spaceId ?? '';
      expect(store.state.spaces[made]?.profileId).toBe(WORK);
      // Another window wrote what is kept without that space, and it was
      // taken in here.
      store.update((draft) => {
        delete draft.spaces[made];
        draft.spaceOrder = draft.spaceOrder.filter((id) => id !== made);
      });
      profiles.settle();
      expect(deeds.closeWindow).not.toHaveBeenCalled();
      const again = window()?.spaceId ?? '';
      expect(again).not.toBe(made);
      expect(store.state.spaces[again]?.profileId).toBe(WORK);
    });

    it('closes for want of its first space once another window has had it', async () => {
      const { profiles } = browser(WORK);
      await profiles.start();
      const made = window()?.spaceId ?? '';
      // Another window wrote, with the space in it.
      profiles.settle();
      // And then took it away.
      store.update((draft) => {
        delete draft.spaces[made];
        draft.spaceOrder = draft.spaceOrder.filter((id) => id !== made);
      });
      profiles.settle();
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
    });

    it('closes for want of its first space once it has written that space itself', async () => {
      const { profiles } = browser(WORK);
      await profiles.start();
      const made = window()?.spaceId ?? '';
      // What is kept went to the browser, the space with it: the other
      // windows have it now, though none has written since.
      profiles.written();
      // One of them deleted it.
      store.update((draft) => {
        delete draft.spaces[made];
        draft.spaceOrder = draft.spaceOrder.filter((id) => id !== made);
      });
      profiles.settle();
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
      expect(store.state.spaceOrder).toEqual([SPACE_ID]);
    });
  });
});
