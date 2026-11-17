import { layoutOf, sidebarFloating } from '@model/selectors';
import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 960, configurable: true },
  innerHeight: { get: () => 680, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { becomeLittle, followLittle, keepLittle, LITTLE_SPACE_ID, openFromOutside } = await import(
  './little'
);
const { serializeKept, restoreKept } = await import('./kept');
const { runOwnAction } = await import('./own-actions');

describe('little windows', () => {
  let store: Store;
  const window = () => store.state.windows[WINDOW_ID];
  const told = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  const openTab = (id: string) =>
    store.update((draft) => {
      draft.tabs[id] = {
        ...createTabRecord(id, 0),
        url: `https://${id}.example/`,
        spaceId: LITTLE_SPACE_ID,
      };
      draft.spaces[LITTLE_SPACE_ID]?.tabs.unshift(id);
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = id;
    });

  beforeEach(() => {
    store = new Store(createStartingState());
  });

  it('is on a space of its own, with the looks of the space it was opened from', () => {
    const theme = { colors: ['#3f9b6c'], opacity: 0.6, grain: 0 };
    store.update((draft) => {
      const space = draft.spaces[SPACE_ID];
      if (space) space.theme = theme;
    });
    becomeLittle(store, SPACE_ID);
    expect(window()).toMatchObject({ kind: 'little', origin: SPACE_ID, spaceId: LITTLE_SPACE_ID });
    expect(store.state.spaces[LITTLE_SPACE_ID]).toMatchObject({ ephemeral: true, theme, tabs: [] });
    // The space it came from is as it was, and nothing of this is kept.
    expect(store.state.spaces[SPACE_ID]?.tabs).toEqual([]);
    expect(JSON.parse(serializeKept(store.state)).spaces).toHaveLength(1);
  });

  it('has no origin when the space it was opened from is not there', () => {
    becomeLittle(store, 's_gone');
    expect(window()).toMatchObject({ kind: 'little', origin: null });
  });

  it('has no sidebar, docked or floating, and a bar across the top', () => {
    becomeLittle(store, SPACE_ID);
    const layout = layoutOf(store.state, WINDOW_ID);
    expect(layout?.sidebar.width).toBe(0);
    expect(layout?.content.y).toBeGreaterThan(0);
    expect(sidebarFloating(store.state, WINDOW_ID)).toBe(false);
  });

  it('stays as it is when another window writes the sidebar, and writes nothing of its own', () => {
    becomeLittle(store, SPACE_ID);
    openTab('t_a');
    const other = new Store(createStartingState());
    other.update((draft) => {
      const space = draft.spaces[SPACE_ID];
      if (space) space.name = 'Renamed';
    });
    expect(restoreKept(store, serializeKept(other.state))).toEqual([]);
    expect(window()).toMatchObject({
      kind: 'little',
      spaceId: LITTLE_SPACE_ID,
      activeTabId: 't_a',
    });
    expect(store.state.spaces[LITTLE_SPACE_ID]?.tabs).toEqual(['t_a']);
    expect(serializeKept(store.state)).toBe(serializeKept(other.state));
  });

  describe('keeping its page', () => {
    const deeds = { sendOff: vi.fn((): string | null => 'c1'), keep: vi.fn() };
    beforeEach(() => {
      deeds.sendOff.mockClear();
      deeds.keep.mockClear();
    });

    it('sends the tab to the space the window was opened from', () => {
      becomeLittle(store, SPACE_ID);
      openTab('t_a');
      keepLittle(store, deeds);
      expect(deeds.sendOff).toHaveBeenCalledWith('t_a', SPACE_ID);
      expect(deeds.keep).toHaveBeenCalledWith('c1');
    });

    it('sends it to wherever the other window is when that space has been deleted', () => {
      becomeLittle(store, SPACE_ID);
      openTab('t_a');
      store.update((draft) => {
        delete draft.spaces[SPACE_ID];
      });
      keepLittle(store, deeds);
      expect(deeds.sendOff).toHaveBeenCalledWith('t_a', null);
      expect(deeds.keep).toHaveBeenCalledWith('c1');
    });

    it('does nothing in an ordinary window, or without a page', () => {
      keepLittle(store, deeds);
      becomeLittle(store, SPACE_ID);
      keepLittle(store, deeds);
      expect(deeds.sendOff).not.toHaveBeenCalled();
      // A tab the browser has no page for is not moved.
      openTab('t_a');
      deeds.sendOff.mockReturnValueOnce(null);
      keepLittle(store, deeds);
      expect(deeds.keep).not.toHaveBeenCalled();
    });

    it('keeps at once a second tab its page opens: the window is for one page', async () => {
      becomeLittle(store, SPACE_ID);
      followLittle(store, deeds);
      openTab('t_a');
      await told();
      expect(deeds.sendOff).not.toHaveBeenCalled();
      openTab('t_b');
      await told();
      expect(deeds.sendOff).toHaveBeenCalledTimes(1);
      expect(deeds.sendOff).toHaveBeenCalledWith('t_b', SPACE_ID);
      // Once: not again with every change of the state while it is on its way.
      store.update((draft) => {
        draft.system.dark = !draft.system.dark;
      });
      await told();
      expect(deeds.sendOff).toHaveBeenCalledTimes(1);
    });

    it('closes the window when its page has left and something else kept it open', async () => {
      const close = vi.fn();
      becomeLittle(store, SPACE_ID);
      followLittle(store, { ...deeds, close });
      // Opened with no page yet: nothing has left.
      store.update((draft) => {
        draft.system.dark = !draft.system.dark;
      });
      await told();
      expect(close).not.toHaveBeenCalled();
      openTab('t_a');
      await told();
      expect(close).not.toHaveBeenCalled();
      // Out of the list but still here (pinned, were that to happen): the
      // page has not left, and the window stays.
      store.update((draft) => {
        const space = draft.spaces[LITTLE_SPACE_ID];
        if (space) space.tabs = [];
      });
      await told();
      expect(close).not.toHaveBeenCalled();
      store.update((draft) => {
        const space = draft.spaces[LITTLE_SPACE_ID];
        if (space) space.tabs = ['t_a'];
      });
      await told();
      // Kept with a peek open over it: the peek's page is still a tab of the
      // window to the browser, which therefore leaves the window open.
      store.update((draft) => {
        const space = draft.spaces[LITTLE_SPACE_ID];
        if (space) space.tabs = [];
        delete draft.tabs.t_a;
        const window = draft.windows[WINDOW_ID];
        if (window) window.activeTabId = null;
      });
      await told();
      expect(close).toHaveBeenCalledTimes(1);
      store.update((draft) => {
        draft.system.dark = !draft.system.dark;
      });
      await told();
      expect(close).toHaveBeenCalledTimes(1);
    });
  });

  describe('keys in a little window', () => {
    const deeds = {
      activate: vi.fn(),
      close: vi.fn(),
      copyText: vi.fn(),
      closeWindow: vi.fn(),
      setMuted: vi.fn(),
      unsplit: vi.fn(),
      expandPeek: vi.fn(),
      newLittle: vi.fn(),
      addToWhiteboard: vi.fn(),
      cannotCapture: vi.fn(),
      keepLittle: vi.fn(),
      setAsDefault: vi.fn(),
      openPage: vi.fn(),
      find: vi.fn(),
      reader: vi.fn(),
      pictureInPicture: vi.fn(),
    };
    beforeEach(() => {
      for (const deed of Object.values(deeds)) deed.mockClear();
      becomeLittle(store, SPACE_ID);
      openTab('t_a');
    });

    it('closes the window with its page', () => {
      runOwnAction(store, 'tab.close', deeds);
      expect(deeds.closeWindow).toHaveBeenCalledTimes(1);
      expect(deeds.close).not.toHaveBeenCalled();
    });

    it('neither pins its page nor makes a favorite of it: it has no sidebar for them', () => {
      runOwnAction(store, 'tab.togglePin', deeds);
      runOwnAction(store, 'tab.toggleFavorite', deeds);
      expect(store.state.tabs.t_a?.placement).toBe('tab');
      expect(store.state.spaces[LITTLE_SPACE_ID]?.tabs).toEqual(['t_a']);
    });

    it('stays on its own space, whatever key asks for another', () => {
      runOwnAction(store, 'space.next', deeds);
      runOwnAction(store, 'space.previous', deeds);
      expect(window()?.spaceId).toBe(LITTLE_SPACE_ID);
      expect(window()?.activeTabId).toBe('t_a');
    });

    it('takes a new address for the page it has, and keeps the page with the key for a peek', () => {
      runOwnAction(store, 'tab.new', deeds);
      expect(window()?.commandBar?.mode).toBe('edit-url');
      runOwnAction(store, 'peek.expand', deeds);
      expect(deeds.keepLittle).toHaveBeenCalledTimes(1);
      expect(deeds.expandPeek).not.toHaveBeenCalled();
      runOwnAction(store, 'window.keepLittle', deeds);
      expect(deeds.keepLittle).toHaveBeenCalledTimes(2);
    });

    it('opens another little window, but none from a private window', () => {
      runOwnAction(store, 'window.newLittle', deeds);
      expect(deeds.newLittle).toHaveBeenCalledTimes(1);
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.kind = 'private';
      });
      runOwnAction(store, 'window.newLittle', deeds);
      expect(deeds.newLittle).toHaveBeenCalledTimes(1);
    });
  });
});

describe('a link from another program', () => {
  let store: Store;
  const deeds = {
    open: vi.fn(),
    goToSpace: vi.fn(),
    elsewhere: vi.fn((): Promise<boolean> | undefined => Promise.resolve(true)),
    little: vi.fn(),
  };
  const work = () => {
    store.update((draft) => {
      const personal = draft.spaces[SPACE_ID];
      if (!personal) return;
      draft.spaces.s_work = { ...personal, id: 's_work', name: 'Work' };
      draft.spaces.s_job = { ...personal, id: 's_job', name: 'Job', profileId: 'Profile 1' };
      draft.spaceOrder.push('s_work', 's_job');
      draft.settings.linkRoutes = [
        { pattern: 'github.com', spaceId: 's_work' },
        { pattern: 'jira.example', spaceId: 's_job' },
        { pattern: 'gone.example', spaceId: 's_deleted' },
      ];
    });
  };

  beforeEach(() => {
    for (const deed of Object.values(deeds)) deed.mockClear();
    store = new Store(createStartingState());
  });

  it('opens as a tab where the window is, when nothing else is set', () => {
    openFromOutside(store, deeds, 'https://example.com/page');
    expect(deeds.open).toHaveBeenCalledWith('https://example.com/page');
    expect(deeds.goToSpace).not.toHaveBeenCalled();
    expect(deeds.little).not.toHaveBeenCalled();
  });

  it('opens in a little window when that is switched on', () => {
    store.update((draft) => {
      draft.settings.littleWindows = true;
    });
    openFromOutside(store, deeds, 'https://example.com/page');
    expect(deeds.little).toHaveBeenCalledWith('https://example.com/page', SPACE_ID);
    expect(deeds.open).not.toHaveBeenCalled();
  });

  it('opens in the space its site was given, little windows or not', () => {
    work();
    store.update((draft) => {
      draft.settings.littleWindows = true;
    });
    openFromOutside(store, deeds, 'https://gist.github.com/someone/1');
    expect(deeds.goToSpace).toHaveBeenCalledWith('s_work');
    expect(deeds.open).toHaveBeenCalledWith('https://gist.github.com/someone/1');
    expect(deeds.little).not.toHaveBeenCalled();
  });

  it("has a window of another profile open it when the site's space belongs to that profile", async () => {
    work();
    openFromOutside(store, deeds, 'https://jira.example/browse/YZ-1');
    expect(deeds.elsewhere).toHaveBeenCalledWith('s_job', 'https://jira.example/browse/YZ-1');
    await Promise.resolve();
    expect(deeds.open).not.toHaveBeenCalled();
    expect(deeds.little).not.toHaveBeenCalled();
  });

  it('opens where the window is when no window of that profile can be had', async () => {
    work();
    // The profile was deleted in the browser; the space is still there.
    deeds.elsewhere.mockResolvedValueOnce(false);
    openFromOutside(store, deeds, 'https://jira.example/browse/YZ-1');
    expect(deeds.open).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(deeds.open).toHaveBeenCalledWith('https://jira.example/browse/YZ-1');

    // In a little window when that is switched on, as a link with no space would.
    deeds.open.mockClear();
    store.update((draft) => {
      draft.settings.littleWindows = true;
    });
    deeds.elsewhere.mockResolvedValueOnce(false);
    openFromOutside(store, deeds, 'https://jira.example/browse/YZ-2');
    await Promise.resolve();
    expect(deeds.little).toHaveBeenCalledWith('https://jira.example/browse/YZ-2', SPACE_ID);
    expect(deeds.open).not.toHaveBeenCalled();

    // And when nothing can be asked at all.
    deeds.little.mockClear();
    deeds.elsewhere.mockReturnValueOnce(undefined);
    openFromOutside(store, deeds, 'https://jira.example/browse/YZ-3');
    expect(deeds.little).toHaveBeenCalledWith('https://jira.example/browse/YZ-3', SPACE_ID);
  });

  it('opens where the window is when the space of its site is gone', () => {
    work();
    openFromOutside(store, deeds, 'https://gone.example/');
    expect(deeds.open).toHaveBeenCalledWith('https://gone.example/');
  });

  it('is left alone if it is not a web page, or the window is not an ordinary one', () => {
    openFromOutside(store, deeds, 'file:///etc/passwd');
    openFromOutside(store, deeds, 'javascript:alert(1)');
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'private';
    });
    openFromOutside(store, deeds, 'https://example.com/');
    for (const deed of Object.values(deeds)) expect(deed).not.toHaveBeenCalled();
  });
});
