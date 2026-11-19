import { Store } from '@model/state/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What the page's state is made from, as it asks the browser for it.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
Object.defineProperties(globalThis, {
  innerWidth: { get: () => 1300, configurable: true },
  innerHeight: { get: () => 860, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { runOwnAction } = await import('./own-actions');

describe("the shell's own actions", () => {
  let store: Store;
  const copyText = vi.fn();
  const activate = vi.fn();
  const close = vi.fn();
  const closeWindow = vi.fn();
  const unsplit = vi.fn();
  const expandPeek = vi.fn();
  const setAsDefault = vi.fn();
  const openPage = vi.fn();
  const find = vi.fn();
  const reader = vi.fn(async (): Promise<'entered' | 'left' | 'none'> => 'entered');
  const pictureInPicture = vi.fn(async () => true);
  const setMuted = vi.fn();
  const window = () => store.state.windows[WINDOW_ID];
  const run = (id: Parameters<typeof runOwnAction>[1]) =>
    runOwnAction(store, id, {
      copyText,
      activate,
      close,
      closeWindow,
      setMuted,
      unsplit,
      expandPeek,
      newLittle: vi.fn(),
      addToWhiteboard: vi.fn(),
      cannotCapture: vi.fn(),
      keepLittle: vi.fn(),
      setAsDefault,
      openPage,
      find,
      reader,
      pictureInPicture,
    });
  const openTab = (url: string) => {
    store.update((draft) => {
      draft.tabs.t_front = { ...createTabRecord('t_front', 0), url };
      draft.spaces[SPACE_ID]?.tabs.push('t_front');
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = 't_front';
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    copyText.mockClear();
    activate.mockClear();
    close.mockClear();
    closeWindow.mockClear();
    unsplit.mockClear();
    setMuted.mockClear();
    store = new Store(createStartingState());
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('leaves to the browser what is not its own', () => {
    expect(run('page.reload')).toBe(false);
    expect(run('window.new')).toBe(false);
  });

  it('opens the command bar for a new tab, and on the address to change it', () => {
    openTab('https://example.com/page');
    expect(run('tab.new')).toBe(true);
    expect(window()?.commandBar).toEqual({ mode: 'new-tab', initialText: '' });
    expect(run('address.edit')).toBe(true);
    expect(window()?.commandBar).toEqual({ mode: 'edit-url', initialText: 'example.com/page' });
  });

  it('opens the bar for a page to go beside the one in front, and takes two apart', () => {
    // With no tab to put a page beside, it is simply a new tab.
    expect(run('split.new')).toBe(true);
    expect(window()?.commandBar?.mode).toBe('new-tab');
    expect(run('split.close')).toBe(true);
    expect(unsplit).not.toHaveBeenCalled();

    openTab('https://example.com/page');
    run('tab.new');
    expect(run('split.new')).toBe(true);
    expect(window()?.commandBar).toEqual({ mode: 'split', initialText: '' });
    expect(run('split.close')).toBe(true);
    expect(unsplit).toHaveBeenCalledWith(window()?.activeTabId);
  });

  it('hides the sidebar and shows it again', () => {
    expect(run('sidebar.toggle')).toBe(true);
    expect(window()?.sidebar).toMatchObject({ hidden: true, floating: false });
    run('sidebar.toggle');
    expect(window()?.sidebar).toMatchObject({ hidden: false, floating: false });
  });

  it('floats the hidden sidebar in and puts it away, and docks it for good from there', () => {
    // Shown, there is nothing to float in.
    expect(run('sidebar.peek')).toBe(true);
    expect(window()?.sidebar.floating).toBe(false);

    run('sidebar.toggle');
    run('sidebar.peek');
    expect(window()?.sidebar).toMatchObject({ hidden: true, floating: true });
    run('sidebar.peek');
    expect(window()?.sidebar).toMatchObject({ hidden: true, floating: false });

    run('sidebar.peek');
    run('sidebar.toggle');
    expect(window()?.sidebar).toMatchObject({ hidden: false, floating: false });
  });

  it('copies the address of the page in front, and says so for a moment', () => {
    openTab('https://example.com/page?q=1');
    expect(run('address.copy')).toBe(true);
    expect(copyText).toHaveBeenCalledWith('https://example.com/page?q=1');
    expect(window()?.toasts.map((toast) => toast.message)).toEqual(['Copied URL']);

    vi.advanceTimersByTime(3000);
    expect(window()?.toasts).toEqual([]);
  });

  it("opens the theme editor on the window's space, in place of the command bar", () => {
    run('tab.new');
    expect(run('space.editTheme')).toBe(true);
    expect(window()).toMatchObject({ themeEditor: SPACE_ID, commandBar: null });
  });

  it('makes a space, goes to it and asks for its name', () => {
    openTab('https://example.com/');
    expect(run('space.new')).toBe(true);
    const made = store.state.spaceOrder[1] ?? '';
    expect(store.state.spaces[made]).toMatchObject({
      name: 'New Space',
      theme: { colors: [] },
      tabs: [],
    });
    expect(window()).toMatchObject({
      spaceId: made,
      activeTabId: null,
      editing: { type: 'space', id: made },
    });
  });

  it('steps through the spaces and goes to one by its place', () => {
    openTab('https://example.com/');
    run('space.new');
    const [first, second] = store.state.spaceOrder;

    run('space.next');
    expect(window()?.spaceId).toBe(first);
    // Back on the first space, its tab is in front again, in Chromium too.
    expect(window()?.activeTabId).toBe('t_front');
    expect(activate).toHaveBeenLastCalledWith('t_front');

    run('space.previous');
    expect(window()?.spaceId).toBe(second);
    run('space.select1');
    expect(window()?.spaceId).toBe(first);
    run('space.select2');
    expect(window()?.spaceId).toBe(second);
    // A place with no space at it changes nothing.
    expect(run('space.select7')).toBe(true);
    expect(window()?.spaceId).toBe(second);
  });

  it('closes the tab in front, and the window when there is none', () => {
    openTab('https://example.com/');
    expect(run('tab.close')).toBe(true);
    expect(close).toHaveBeenCalledWith(['t_front']);
    expect(closeWindow).not.toHaveBeenCalled();

    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = null;
    });
    run('tab.close');
    expect(closeWindow).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('pins the tab in front and unpins it, and makes it a favorite and not', () => {
    openTab('https://example.com/');
    expect(run('tab.togglePin')).toBe(true);
    expect(store.state.tabs.t_front).toMatchObject({
      placement: 'pinned',
      home: { url: 'https://example.com/', title: null },
    });
    expect(store.state.spaces[SPACE_ID]).toMatchObject({ pinned: ['t_front'], tabs: [] });
    run('tab.togglePin');
    expect(store.state.tabs.t_front).toMatchObject({ placement: 'tab', home: null });
    expect(store.state.spaces[SPACE_ID]).toMatchObject({ pinned: [], tabs: ['t_front'] });

    run('tab.toggleFavorite');
    expect(store.state.tabs.t_front).toMatchObject({ placement: 'favorite', spaceId: null });
    expect(
      store.state.profiles.default?.favorites ?? Object.values(store.state.profiles)[0]?.favorites,
    ).toEqual(['t_front']);
    run('tab.toggleFavorite');
    expect(store.state.tabs.t_front).toMatchObject({ placement: 'tab', spaceId: SPACE_ID });
  });

  it('mutes the tab in front, and clears the space of its ordinary tabs', () => {
    openTab('https://example.com/');
    run('tab.toggleMute');
    expect(setMuted).toHaveBeenCalledWith('t_front', true);

    run('tab.togglePin');
    store.update((draft) => {
      for (const id of ['t_1', 't_2']) {
        draft.tabs[id] = createTabRecord(id, 0);
        draft.spaces[SPACE_ID]?.tabs.push(id);
      }
    });
    expect(run('tab.closeUnpinned')).toBe(true);
    // The pinned tab is left alone.
    expect(close).toHaveBeenCalledWith(['t_1', 't_2']);
  });

  it('makes a folder among the pinned tabs and asks for its name', () => {
    expect(run('folder.new')).toBe(true);
    const [folderId] = store.state.spaces[SPACE_ID]?.pinned ?? [];
    expect(store.state.folders[folderId ?? '']).toMatchObject({ name: 'New Folder', children: [] });
    expect(window()?.editing).toEqual({ type: 'folder', id: folderId });
  });

  it('goes to the next and the previous tab as the sidebar has them, and to one by its place', () => {
    openTab('https://example.com/');
    store.update((draft) => {
      for (const id of ['t_2', 't_3']) {
        draft.tabs[id] = createTabRecord(id, 0);
        draft.spaces[SPACE_ID]?.tabs.push(id);
      }
      // A favorite comes first, a pinned tab next, whatever the browser's own order is.
      draft.tabs.t_fav = { ...createTabRecord('t_fav', 0), placement: 'favorite', spaceId: null };
      Object.values(draft.profiles)[0]?.favorites.push('t_fav');
      draft.tabs.t_pin = { ...createTabRecord('t_pin', 0), placement: 'pinned' };
      draft.spaces[SPACE_ID]?.pinned.push('t_pin');
    });
    // The sidebar: t_fav, t_pin, t_front, t_2, t_3; t_front is in front.
    expect(run('tab.next')).toBe(true);
    expect(activate).toHaveBeenLastCalledWith('t_2');
    run('tab.previous');
    expect(activate).toHaveBeenLastCalledWith('t_pin');
    run('tab.select1');
    expect(activate).toHaveBeenLastCalledWith('t_fav');
    run('tab.select5');
    expect(activate).toHaveBeenLastCalledWith('t_3');
    run('tab.selectLast');
    expect(activate).toHaveBeenLastCalledWith('t_3');
    // No tab at that place: nothing.
    activate.mockClear();
    expect(run('tab.select8')).toBe(true);
    expect(activate).not.toHaveBeenCalled();

    // From the last, the next is the first; with none in front, the first or the last.
    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = 't_3';
    });
    run('tab.next');
    expect(activate).toHaveBeenLastCalledWith('t_fav');
    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.activeTabId = null;
    });
    run('tab.previous');
    expect(activate).toHaveBeenLastCalledWith('t_3');
  });

  it('copies nothing when there is no page', () => {
    expect(run('address.copy')).toBe(true);
    expect(copyText).not.toHaveBeenCalled();
    expect(window()?.toasts).toEqual([]);
  });

  it('pins nothing and hides no sidebar in a window that has none', () => {
    openTab('https://example.com/');
    for (const kind of ['private', 'little'] as const) {
      store.update((draft) => {
        const state = draft.windows[WINDOW_ID];
        if (state) state.kind = kind;
      });
      for (const id of ['tab.togglePin', 'tab.toggleFavorite', 'folder.new'] as const) {
        expect(run(id)).toBe(true);
      }
      expect(store.state.tabs.t_front).toMatchObject({ placement: 'tab', home: null });
      expect(store.state.spaces[SPACE_ID]).toMatchObject({ pinned: [], tabs: ['t_front'] });
      expect(store.state.folders).toEqual({});
      expect(run('sidebar.toggle')).toBe(true);
      expect(window()?.sidebar.hidden).toBe(false);
    }
  });

  it('says why the default browser is not asked for from a private window', () => {
    store.update((draft) => {
      const state = draft.windows[WINDOW_ID];
      if (state) state.kind = 'private';
    });
    expect(run('browser.setAsDefault')).toBe(true);
    expect(setAsDefault).not.toHaveBeenCalled();
    expect(window()?.toasts.at(-1)?.message).toMatch(/ordinary window/);
  });
});
