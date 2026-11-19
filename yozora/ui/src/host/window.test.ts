import type { Rect, WindowState } from 'chromium:shell-interface';
import { LAYOUT, LITTLE_FIELD, littleFieldRect } from '@model/layout';
import { Store } from '@model/state/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WindowConnection } from './window';

// The page's size, its storage and its colour scheme, as the functions under
// test ask the browser for them.
const page = { width: 1300, height: 860, kept: new Map<string, string>() };
let onResize: () => void = () => {};
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
vi.stubGlobal('addEventListener', (name: string, listener: () => void) => {
  if (name === 'resize') onResize = listener;
});
vi.stubGlobal('localStorage', {
  getItem: (key: string) => page.kept.get(key) ?? null,
  setItem: (key: string, value: string) => void page.kept.set(key, value),
});
Object.defineProperties(globalThis, {
  innerWidth: { get: () => page.width, configurable: true },
  innerHeight: { get: () => page.height, configurable: true },
});

const { createStartingState, createTabRecord, SPACE_ID, WINDOW_ID } = await import('./state');
const { followWindow, rememberedFronts, rememberedSpace, restoreFronts } = await import('./window');

/** A browser that notes where it is told to put the page, and can be made to report its window. */
function chromium(
  initial: WindowState = {
    active: true,
    fullscreen: false,
    pageFullscreen: false,
    privateWindow: false,
    accentColor: '',
    windowId: 7,
    profile: 'Default',
    little: false,
    originSpace: '',
    littleIsEmpty: false,
  },
) {
  const placed: { bounds: Rect; radius: number }[] = [];
  const overlaid: { bounds: Rect | null; keyboard: boolean }[] = [];
  const controls: { visible: boolean; inset: number }[] = [];
  const shown: boolean[] = [];
  const pressDrag: Rect[][] = [];
  let tell: (state: WindowState) => void = () => {};
  let hover: (url: string) => void = () => {};
  const connection = {
    handler: {
      setContentBounds: (bounds: Rect, radius: number, isShown: boolean) => {
        placed.push({ bounds, radius });
        shown.push(isShown);
      },
      getWindowState: () => Promise.resolve({ state: initial }),
      setOverlay: (bounds: Rect | null, keyboard: boolean) =>
        void overlaid.push({ bounds, keyboard }),
      setWindowControls: (visible: boolean, inset: number) =>
        void controls.push({ visible, inset }),
      setPressDragAreas: (areas: Rect[]) => void pressDrag.push(areas),
    },
    page: {
      onWindowStateChanged: {
        addListener: (listener: (state: WindowState) => void) => {
          tell = listener;
          return 0;
        },
      },
      onLinkHovered: {
        addListener: (listener: (url: string) => void) => {
          hover = listener;
          return 0;
        },
      },
    },
  } satisfies WindowConnection;
  return {
    connection,
    placed,
    shown,
    overlaid,
    controls,
    pressDrag,
    tell: (state: WindowState) => tell(state),
    hover: (url: string) => hover(url),
  };
}

const settle = () => new Promise((done) => setTimeout(done, 0));

describe('followWindow', () => {
  let store: Store;
  const sidebar = () => store.state.windows[WINDOW_ID]?.sidebar;

  const openTab = () => {
    store.update((draft) => {
      draft.tabs.t_1 = { ...createTabRecord('t_1', 0), url: 'https://example.com/' };
      draft.spaces[SPACE_ID]?.tabs.push('t_1');
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_1';
    });
  };

  beforeEach(() => {
    page.width = 1300;
    page.height = 860;
    page.kept.clear();
    store = new Store(createStartingState());
  });

  it('shows no page before the shell has drawn the window', async () => {
    openTab();
    const { connection, shown } = chromium();
    let draw: () => void = () => {};
    followWindow(
      store,
      connection,
      new Promise<void>((done) => {
        draw = done;
      }),
    );
    expect(shown).toEqual([false]);
    draw();
    await settle();
    expect(shown).toEqual([false, true]);
  });

  it('tells the browser where the page goes: beside the sidebar, inset from the window', () => {
    const { connection, placed } = chromium();
    followWindow(store, connection);

    const width = LAYOUT.sidebarDefaultWidth;
    expect(placed).toEqual([
      {
        bounds: {
          x: width,
          y: LAYOUT.gap,
          width: 1300 - width - LAYOUT.gap,
          height: 860 - LAYOUT.gap * 2,
        },
        radius: LAYOUT.radius,
      },
    ]);
  });

  it('has no page shown while the window has no tab in front, and one once it has', async () => {
    const { connection, shown } = chromium();
    followWindow(store, connection);
    expect(shown).toEqual([false]);

    store.update((draft) => {
      draft.tabs.t_1 = { ...createTabRecord('t_1', 0), url: 'https://example.com/' };
      draft.spaces[SPACE_ID]?.tabs.push('t_1');
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = 't_1';
    });
    await settle();
    expect(shown).toEqual([false, true]);

    // On a space with no tab in front, again none.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.activeTabId = null;
    });
    await settle();
    expect(shown).toEqual([false, true, false]);
  });

  it('says so again when the sidebar is resized or hidden, and not when nothing moved', async () => {
    const { connection, placed } = chromium();
    followWindow(store, connection);

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.sidebar.width = 300;
    });
    await settle();
    expect(placed.at(-1)?.bounds.x).toBe(300);

    // Something that leaves the page where it is.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.hoveredUrl = 'https://example.com/';
    });
    await settle();
    expect(placed).toHaveLength(2);

    // Hidden, the page has the window to itself, but for the gap around it.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.sidebar.hidden = true;
    });
    await settle();
    expect(placed.at(-1)?.bounds).toEqual({
      x: LAYOUT.gap,
      y: LAYOUT.gap,
      width: 1300 - LAYOUT.gap * 2,
      height: 860 - LAYOUT.gap * 2,
    });
  });

  it('follows the window being resized', async () => {
    const { connection, placed } = chromium();
    followWindow(store, connection);

    page.width = 1000;
    page.height = 700;
    onResize();
    await settle();

    expect(store.state.windows[WINDOW_ID]).toMatchObject({ width: 1000, height: 700 });
    expect(placed.at(-1)?.bounds).toMatchObject({
      width: 1000 - LAYOUT.sidebarDefaultWidth - LAYOUT.gap,
      height: 700 - LAYOUT.gap * 2,
    });
  });

  it('keeps the sidebar as it was left, and never wider or narrower than a sidebar can be', async () => {
    page.kept.set('yozora.window', JSON.stringify({ sidebarWidth: 312, sidebarHidden: true }));
    followWindow(store, chromium().connection);
    expect(sidebar()).toMatchObject({ width: 312, hidden: true });

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.sidebar = { width: 260, hidden: false, floating: false };
    });
    await settle();
    expect(JSON.parse(page.kept.get('yozora.window') ?? '{}')).toEqual({
      sidebarWidth: 260,
      sidebarHidden: false,
      spaceId: SPACE_ID,
      fronts: {},
    });
    // The space the window is on is kept with them, for the next to begin on.
    expect(rememberedSpace()).toBe(SPACE_ID);
    page.kept.set('yozora.window', JSON.stringify({ spaceId: 7 }));
    expect(rememberedSpace()).toBeNull();

    // What was kept by something else, or damaged, does no harm.
    page.kept.set('yozora.window', JSON.stringify({ sidebarWidth: 9000 }));
    store = new Store(createStartingState());
    followWindow(store, chromium().connection);
    expect(sidebar()?.width).toBe(LAYOUT.sidebarMaxWidth);

    page.kept.set('yozora.window', 'not json');
    store = new Store(createStartingState());
    followWindow(store, chromium().connection);
    expect(sidebar()?.width).toBe(LAYOUT.sidebarDefaultWidth);
  });

  it('tells the browser where the overlay is, and whether it is typed into', async () => {
    const { connection, overlaid } = chromium();
    followWindow(store, connection);
    // Nothing is shown over the page to begin with.
    expect(overlaid).toEqual([{ bounds: null, keyboard: false }]);

    // The command bar takes the whole window, so that a press beside it puts
    // it away, and it is typed into.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.commandBar = { mode: 'new-tab', initialText: '' };
    });
    await settle();
    expect(overlaid.at(-1)).toEqual({
      bounds: { x: 0, y: 0, width: 1300, height: 860 },
      keyboard: true,
    });

    // Something that leaves the overlay as it is says nothing.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.hoveredUrl = 'https://example.com/';
    });
    await settle();
    expect(overlaid).toHaveLength(2);

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.commandBar = null;
    });
    await settle();
    expect(overlaid.at(-1)).toEqual({ bounds: null, keyboard: false });
  });

  it('shows the sidebar over the page when it floats in, without taking the keyboard', async () => {
    const { connection, overlaid } = chromium();
    followWindow(store, connection);
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.sidebar = { width: 260, hidden: true, floating: true };
    });
    await settle();
    const last = overlaid.at(-1);
    expect(last?.keyboard).toBe(false);
    // At the window's leading edge, and no wider than it has to be: the page
    // beside it stays the page's.
    expect(last?.bounds).toMatchObject({ x: 0, y: 0, height: 860 });
    expect(last?.bounds?.width).toBeGreaterThanOrEqual(260);
    expect(last?.bounds?.width).toBeLessThan(400);
  });

  it("hides the window's own buttons with the sidebar, and brings them back with it", async () => {
    openTab();
    const { connection, controls } = chromium();
    followWindow(store, connection);
    const docked = { visible: true, inset: 0 };
    const gone = { visible: false, inset: LAYOUT.floatingInset };
    // Floating, the sidebar is set in from the window's edge, and they with it.
    const floating = { visible: true, inset: LAYOUT.floatingInset };
    expect(controls).toEqual([docked]);

    const setSidebar = async (hidden: boolean, floating: boolean) => {
      store.update((draft) => {
        const window = draft.windows[WINDOW_ID];
        if (window) window.sidebar = { ...window.sidebar, hidden, floating };
      });
      await settle();
    };
    await setSidebar(true, false);
    expect(controls).toEqual([docked, gone]);
    // Floating in over the page, the sidebar has them again.
    await setSidebar(true, true);
    await setSidebar(true, false);
    await setSidebar(false, false);
    expect(controls).toEqual([docked, gone, floating, gone, docked]);

    // A page that fills the window leaves no room for them either.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.pageFullscreen = true;
    });
    await settle();
    expect(controls.at(-1)?.visible).toBe(false);
  });

  it("shows the window's own buttons in a little window, though the sidebar was last hidden", async () => {
    // What the last ordinary window chose: no sidebar.
    page.kept.set('yozora.window', JSON.stringify({ sidebarHidden: true }));
    openTab();
    const { connection, controls } = chromium();
    followWindow(store, connection);
    expect(controls).toEqual([{ visible: false, inset: LAYOUT.floatingInset }]);

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'little';
    });
    await settle();
    // In the corner of its bar, not set in as for a floating sidebar.
    expect(controls.at(-1)).toEqual({ visible: true, inset: 0 });

    // Not over a page that fills the window.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.pageFullscreen = true;
    });
    await settle();
    expect(controls.at(-1)?.visible).toBe(false);
  });

  it('says where the field of a little window is, for the window to be moved by it', async () => {
    openTab();
    const { connection, pressDrag } = chromium();
    followWindow(store, connection);
    // An ordinary window has no such field.
    expect(pressDrag).toEqual([[]]);

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'little';
    });
    await settle();
    const width = store.state.windows[WINDOW_ID]?.width ?? 0;
    expect(pressDrag.at(-1)).toEqual([littleFieldRect(width, LITTLE_FIELD.keep)]);

    // A page that fills the window has no bar over it.
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.pageFullscreen = true;
    });
    await settle();
    expect(pressDrag.at(-1)).toEqual([]);
  });

  it('lays a private window out like a little one, under a row for its tabs', async () => {
    page.kept.set('yozora.window', JSON.stringify({ sidebarHidden: true }));
    openTab();
    const { connection, placed, controls, pressDrag } = chromium();
    followWindow(store, connection);
    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.kind = 'private';
    });
    await settle();
    // No sidebar beside the page: the row of tabs and the bar over it.
    const top = LAYOUT.tabStripHeight + LAYOUT.littleBarHeight;
    expect(placed.at(-1)?.bounds).toEqual({
      x: LAYOUT.gap,
      y: top,
      width: page.width - LAYOUT.gap * 2,
      height: page.height - top - LAYOUT.gap,
    });
    // The window's own buttons are at the head of the row, and the field
    // in the bar moves the window when it is dragged.
    expect(controls.at(-1)).toEqual({ visible: true, inset: 0 });
    expect(pressDrag.at(-1)).toEqual([
      littleFieldRect(page.width, LITTLE_FIELD.badge, LAYOUT.tabStripHeight),
    ]);

    store.update((draft) => {
      const window = draft.windows[WINDOW_ID];
      if (window) window.pageFullscreen = true;
    });
    await settle();
    expect(controls.at(-1)?.visible).toBe(false);
    expect(pressDrag.at(-1)).toEqual([]);
  });

  it('keeps which tab was in front in each space, and puts that back for tabs that are there', async () => {
    followWindow(store, chromium().connection);
    store.update((draft) => {
      for (const id of ['t_a', 't_w']) draft.tabs[id] = createTabRecord(id, 0);
      const window = draft.windows[WINDOW_ID];
      if (!window) return;
      window.activeTabId = 't_a';
      window.lastActiveBySpace.s_work = 't_w';
    });
    await settle();
    expect(JSON.parse(page.kept.get('yozora.window') ?? '{}').fronts).toEqual({
      [SPACE_ID]: 't_a',
      s_work: 't_w',
    });

    // The next window: the tab of the space that is there comes back, the
    // one of a space that is gone does not. What was kept is read before
    // the window is followed, as at a start: following it writes the notes
    // anew at once, from a state in which no tab is in front yet.
    const next = new Store(createStartingState());
    const fronts = rememberedFronts();
    followWindow(next, chromium().connection);
    expect(JSON.parse(page.kept.get('yozora.window') ?? '{}').fronts).toEqual({});
    next.update((draft) => {
      draft.tabs.t_a = createTabRecord('t_a', 0);
    });
    restoreFronts(next, fronts);
    expect(next.state.windows[WINDOW_ID]?.lastActiveBySpace).toEqual({ [SPACE_ID]: 't_a' });
  });

  it('knows whether the window is in front and whether it fills the screen', async () => {
    const browser = chromium({
      active: false,
      fullscreen: false,
      pageFullscreen: false,
      privateWindow: false,
      accentColor: '',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    followWindow(store, browser.connection);
    await settle();
    expect(store.state.windows[WINDOW_ID]).toMatchObject({ focused: false, fullscreen: false });

    browser.tell({
      active: true,
      fullscreen: true,
      pageFullscreen: false,
      privateWindow: false,
      accentColor: '',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    expect(store.state.windows[WINDOW_ID]).toMatchObject({ focused: true, fullscreen: true });
  });

  it('says where the link under the pointer leads, and no longer when the pointer has left it', async () => {
    const browser = chromium();
    followWindow(store, browser.connection);
    await settle();
    browser.hover('https://example.org/somewhere');
    expect(store.state.windows[WINDOW_ID]?.hoveredUrl).toBe('https://example.org/somewhere');
    browser.hover('');
    expect(store.state.windows[WINDOW_ID]?.hoveredUrl).toBe('');
    // An address of any length comes from a page; it is not kept whole.
    browser.hover(`https://example.org/${'a'.repeat(5000)}`);
    expect(store.state.windows[WINDOW_ID]?.hoveredUrl).toHaveLength(2001);
  });

  it("takes the system's accent colour for its own, when it is given one", async () => {
    const browser = chromium();
    followWindow(store, browser.connection);
    await settle();
    expect(store.state.system.accentColor).toBeNull();
    browser.tell({
      active: true,
      fullscreen: false,
      pageFullscreen: false,
      privateWindow: false,
      accentColor: '#007aff',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    expect(store.state.system.accentColor).toBe('#007aff');
    // What is not a colour is no colour.
    browser.tell({
      active: true,
      fullscreen: false,
      pageFullscreen: false,
      privateWindow: false,
      accentColor: 'blue',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    expect(store.state.system.accentColor).toBeNull();
  });

  it('gives a page that fills the screen the whole window, and takes the buttons away', async () => {
    const browser = chromium();
    followWindow(store, browser.connection);
    await settle();
    browser.tell({
      active: true,
      fullscreen: true,
      pageFullscreen: true,
      privateWindow: false,
      accentColor: '',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    await settle();
    expect(store.state.windows[WINDOW_ID]?.pageFullscreen).toBe(true);
    // The whole window, square corners.
    expect(browser.placed.at(-1)).toEqual({
      bounds: { x: 0, y: 0, width: 1300, height: 860 },
      radius: 0,
    });
    expect(browser.controls.at(-1)).toMatchObject({ visible: false });

    browser.tell({
      active: true,
      fullscreen: false,
      pageFullscreen: false,
      privateWindow: false,
      accentColor: '',
      windowId: 7,
      profile: 'Default',
      little: false,
      originSpace: '',
      littleIsEmpty: false,
    });
    await settle();
    expect(store.state.windows[WINDOW_ID]?.pageFullscreen).toBe(false);
    expect(browser.placed.at(-1)?.radius).toBeGreaterThan(0);
    expect(browser.controls.at(-1)).toMatchObject({ visible: true });
  });
});
