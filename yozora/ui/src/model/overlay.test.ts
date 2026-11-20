import { describe, expect, it } from 'vitest';
import { LAYOUT, LITTLE_FIELD } from './layout';
import { overlayBounds, overlaySurfaces, overlayWantsKeyboard } from './overlay';
import { layoutOf } from './selectors';
import { addTab } from './state/fixtures';
import { type BrowserState, DEFAULT_SETTINGS, NO_INDICATORS, type WindowState } from './types';

function stateWith(patch: Partial<WindowState>): BrowserState {
  const window: WindowState = {
    id: 'w',
    kind: 'normal',
    origin: null,
    profileId: 'default',
    spaceId: 's',
    activeTabId: 't',
    tabsRead: true,
    lastActiveBySpace: {},
    sidebar: { width: 240, hidden: false, floating: false },
    width: 1200,
    height: 800,
    focused: true,
    fullscreen: false,
    pageFullscreen: false,
    commandBar: null,
    editing: null,
    find: null,
    peek: null,
    themeEditor: null,
    capture: null,
    quitAsked: false,
    hoveredUrl: '',
    toasts: [],
    notices: [],
    extensionButtons: [],
    extensionPanelGone: 'other',
    indicators: NO_INDICATORS,
    ...patch,
  };
  return {
    system: {
      platform: 'darwin',
      dark: false,
      accentColor: null,
      appVersion: '',
      chromeVersion: '',
      builtAt: null,
    },
    settings: DEFAULT_SETTINGS,
    profiles: {},
    spaces: {},
    spaceOrder: [],
    folders: {},
    tabs: {},
    splits: {},
    windows: { w: window },
    downloads: {},
    downloadOrder: [],
    archived: [],
    whiteboards: [],
  };
}

const find = { tabId: 't', query: '', matches: 0, current: 0, focusRequest: 0, replaced: 0 };
const toast = { id: 'x', message: 'Copied' };

describe('overlay geometry', () => {
  it('is hidden when nothing is showing', () => {
    const state = stateWith({});
    expect(overlayBounds(state, 'w')).toBeNull();
    expect(overlayWantsKeyboard(state, 'w')).toBe(false);
  });

  it('covers the window for the command bar', () => {
    const state = stateWith({ commandBar: { mode: 'new-tab', initialText: '' } });
    expect(overlayBounds(state, 'w')).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    expect(overlayWantsKeyboard(state, 'w')).toBe(true);
  });

  it('has a plain field in the bar of a little window where other windows have the command bar', () => {
    const commandBar = { mode: 'edit-url', initialText: 'example.com' } as const;
    expect(overlaySurfaces(stateWith({ commandBar }), 'w').littleField).toBeNull();
    expect(overlaySurfaces(stateWith({ kind: 'little' }), 'w').littleField).toBeNull();

    const little = stateWith({ kind: 'little', commandBar });
    const field = overlaySurfaces(little, 'w').littleField;
    // In the bar, in the middle of the window, and no wider than it is meant to be.
    expect(field).toEqual({
      x: (1200 - LITTLE_FIELD.maxWidth) / 2,
      y: (LAYOUT.littleBarHeight - LITTLE_FIELD.height) / 2,
      width: LITTLE_FIELD.maxWidth,
      height: LITTLE_FIELD.height,
    });
    // A press outside it puts it away, and it is typed into.
    expect(overlayBounds(little, 'w')).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    expect(overlayWantsKeyboard(little, 'w')).toBe(true);

    // In a window too narrow for that, it moves aside for the button that
    // keeps the page, and stops short of the window's own buttons.
    const keep = LITTLE_FIELD.right + LITTLE_FIELD.keep + LITTLE_FIELD.gap;
    const aside = stateWith({ kind: 'little', commandBar, width: 900 });
    addTab(aside, 't');
    expect(overlaySurfaces(aside, 'w').littleField).toMatchObject({
      x: 900 - keep - LITTLE_FIELD.maxWidth,
      width: LITTLE_FIELD.maxWidth,
    });
    const narrow = stateWith({ kind: 'little', commandBar, width: 520 });
    addTab(narrow, 't');
    expect(overlaySurfaces(narrow, 'w').littleField).toMatchObject({
      x: LITTLE_FIELD.left,
      width: 520 - LITTLE_FIELD.left - keep,
    });

    // Without a page there is no such button, and nothing set aside for one.
    const empty = stateWith({ kind: 'little', commandBar, width: 520, activeTabId: null });
    expect(overlaySurfaces(empty, 'w').littleField).toMatchObject({
      x: LITTLE_FIELD.left,
      width: 520 - LITTLE_FIELD.left - LITTLE_FIELD.right,
    });
  });

  it('stays off the bar of a little window, whose field and button take presses', () => {
    // The find bar is at the top of the page, and room for its shadow would
    // reach into the bar above it.
    const bounds = overlayBounds(stateWith({ kind: 'little', find }), 'w');
    expect(bounds?.y).toBe(LAYOUT.littleBarHeight);
    // In any other window the room for the shadow is taken.
    expect(overlayBounds(stateWith({ find }), 'w')?.y).toBe(0);
  });

  it('has the command bar in a private window, and stays off its tabs and bar', () => {
    const commandBar = { mode: 'new-tab', initialText: '' } as const;
    const typing = overlaySurfaces(stateWith({ kind: 'private', commandBar }), 'w');
    expect(typing).toMatchObject({ commandBar: true, littleField: null });

    const top = LAYOUT.tabStripHeight + LAYOUT.littleBarHeight;
    expect(overlayBounds(stateWith({ kind: 'private', find }), 'w')?.y).toBe(top);
    // It has no sidebar to float in, though the sidebar was last hidden.
    const hidden = stateWith({
      kind: 'private',
      activeTabId: null,
      sidebar: { width: 240, hidden: true, floating: true },
    });
    expect(overlaySurfaces(hidden, 'w').sidebar).toBeNull();
    expect(overlayBounds(hidden, 'w')).toBeNull();
  });

  it('covers the window and takes the keys while it asks whether to quit', () => {
    const state = stateWith({ quitAsked: true });
    expect(overlayBounds(state, 'w')).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    expect(overlayWantsKeyboard(state, 'w')).toBe(true);
    expect(overlaySurfaces(state, 'w').quit).toBe(true);
  });

  it('covers the window while a part of the page is picked out, and says where the page is', () => {
    const state = stateWith({ capture: 't' });
    // The tab has to exist for there to be a page to pick from.
    state.tabs.t = { id: 't', splitId: null } as never;
    expect(overlayBounds(state, 'w')).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    expect(overlayWantsKeyboard(state, 'w')).toBe(true);
    const { capture } = overlaySurfaces(state, 'w');
    expect(capture).toMatchObject({ x: 240 });
    expect((capture?.width ?? 0) + 240).toBeLessThanOrEqual(1200);
  });

  it('has nowhere to pick from when the tab is not the one on screen', () => {
    const state = stateWith({ capture: 'another' });
    state.tabs.t = { id: 't', splitId: null } as never;
    expect(overlaySurfaces(state, 'w').capture).toBeNull();
  });

  it('covers only a corner of the page for the find bar', () => {
    const state = stateWith({ find });
    const bounds = overlayBounds(state, 'w');
    const bar = overlaySurfaces(state, 'w').find;
    expect(bar).not.toBeNull();
    // Top-right of the page, with room for its shadow, nowhere near full size.
    expect(bounds?.width).toBeLessThan(450);
    expect(bounds?.height).toBeLessThan(110);
    expect((bar?.x ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual(1200 - 8);
    expect(bounds?.x).toBeLessThanOrEqual(bar?.x ?? 0);
    expect(overlayWantsKeyboard(state, 'w')).toBe(true);
  });

  it('puts toasts at the bottom of the page and does not ask for the keyboard', () => {
    const state = stateWith({ toasts: [toast] });
    const strip = overlaySurfaces(state, 'w').toasts;
    expect(strip?.y).toBeGreaterThan(600);
    // Centred in the page, which starts after the 240px sidebar.
    const centre = (strip?.x ?? 0) + (strip?.width ?? 0) / 2;
    expect(centre).toBeCloseTo(240 + (1200 - 240 - 8) / 2, 0);
    expect(overlayWantsKeyboard(state, 'w')).toBe(false);
  });

  it('tucks toasts under the find bar so both stay in one corner', () => {
    const state = stateWith({ find, toasts: [toast] });
    const { find: bar, toasts: strip } = overlaySurfaces(state, 'w');
    expect(strip?.y).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
    const bounds = overlayBounds(state, 'w');
    expect(bounds?.height).toBeLessThan(180);
    expect(bounds?.width).toBeLessThan(520);
  });

  it('shows the sidebar floating only when it is hidden and asked for', () => {
    const docked = stateWith({ sidebar: { width: 240, hidden: false, floating: true } });
    expect(overlaySurfaces(docked, 'w').sidebar).toBeNull();

    const hidden = stateWith({ sidebar: { width: 240, hidden: true, floating: false } });
    addTab(hidden, 't');
    expect(overlayBounds(hidden, 'w')).toBeNull();

    const floating = stateWith({ sidebar: { width: 240, hidden: true, floating: true } });
    const panel = overlaySurfaces(floating, 'w').sidebar;
    expect(panel).toMatchObject({ width: 240, height: 800 - 12 });
    const bounds = overlayBounds(floating, 'w');
    // The left part of the window only; the page beside it stays clickable.
    expect(bounds?.x).toBe(0);
    expect(bounds?.width).toBeLessThan(300);
    expect(overlayWantsKeyboard(floating, 'w')).toBe(false);

    const empty = stateWith({ sidebar: { width: 240, hidden: true, floating: false } });
    expect(overlaySurfaces(empty, 'w').sidebar).toMatchObject({ width: 240 });
  });

  it('never extends past the window', () => {
    const state = stateWith({ find, width: 400, height: 300 });
    const bounds = overlayBounds(state, 'w');
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(400);
  });

  it('puts what the browser has to say at the top of the page, in the middle', () => {
    const notice = (id: string) => ({
      id,
      tabId: 't',
      message: 'Reload to apply',
      full: 'Reload to apply',
      accept: 'Reload',
      cancel: '',
      link: '',
      closeable: true,
    });
    const one = stateWith({ notices: [notice('1')] });
    const content = layoutOf(one, 'w')?.content ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(overlaySurfaces(one, 'w').notices).toEqual({
      x: content.x + Math.round((content.width - 560) / 2),
      y: content.y + 12,
      width: 560,
      height: 64,
    });
    expect(overlayWantsKeyboard(one, 'w')).toBe(false);

    // One under the other. Three fit; with more, half of the fourth shows,
    // and the rest are scrolled to.
    const three = stateWith({ notices: ['1', '2', '3'].map(notice) });
    expect(overlaySurfaces(three, 'w').notices?.height).toBe(3 * 64 + 2 * 8);
    const many = stateWith({ notices: ['1', '2', '3', '4', '5'].map(notice) });
    expect(overlaySurfaces(many, 'w').notices?.height).toBe(3 * (64 + 8) + 32);

    // A toast goes under them, not to the foot of the page: the overlay is
    // one rectangle around all it shows, and takes every press inside it.
    const told = overlaySurfaces(
      stateWith({ notices: [notice('1')], toasts: [{ id: 't', message: 'Copied' }] }),
      'w',
    );
    expect(told.toasts?.y).toBe((told.notices?.y ?? 0) + (told.notices?.height ?? 0) + 10);
    expect(told.toasts?.x).toBeGreaterThanOrEqual(told.notices?.x ?? 0);

    // Not over a peek, which shows another page than the one they are about.
    const peeking = stateWith({ notices: [notice('1')], peek: { tabId: 'p', parentId: 't' } });
    expect(overlaySurfaces(peeking, 'w').notices).toBeNull();

    // Under the find bar, which they would otherwise lie across.
    const finding = overlaySurfaces(stateWith({ notices: [notice('1')], find }), 'w');
    expect(finding.notices?.y).toBe((finding.find?.y ?? 0) + (finding.find?.height ?? 0) + 8);

    // And not at all while the command bar has the window.
    const typing = stateWith({
      notices: [notice('1')],
      commandBar: { mode: 'new-tab', initialText: '' },
    });
    expect(overlaySurfaces(typing, 'w').notices).toBeNull();
  });
});
