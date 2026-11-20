import { describe, expect, it } from 'vitest';
import { LAYOUT, LITTLE_FIELD, littleFieldRect } from './layout';
import {
  barFieldOf,
  hasSidebar,
  layoutOf,
  littleFieldOf,
  pageTopMovesWindow,
  sidebarFloating,
  tabTitle,
  topBarOf,
} from './selectors';
import { addTab, addWindow, makeState } from './state/fixtures';

describe('sidebarFloating', () => {
  it('floats a hidden sidebar when there is no active tab', () => {
    const state = makeState();
    const window = addWindow(state, 'w');

    expect(sidebarFloating(state, 'w')).toBe(false);

    window.sidebar.hidden = true;
    expect(sidebarFloating(state, 'w')).toBe(true);

    addTab(state, 't');
    window.activeTabId = 't';
    expect(sidebarFloating(state, 'w')).toBe(false);

    window.sidebar.floating = true;
    expect(sidebarFloating(state, 'w')).toBe(true);
  });

  it('does not float while the tabs are still being read', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    window.sidebar.hidden = true;
    window.tabsRead = false;
    expect(sidebarFloating(state, 'w')).toBe(false);

    window.tabsRead = true;
    expect(sidebarFloating(state, 'w')).toBe(true);
  });

  it('floats when the pointer asks for it, even before the tabs are read', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    window.sidebar.hidden = true;
    window.tabsRead = false;
    window.sidebar.floating = true;
    expect(sidebarFloating(state, 'w')).toBe(true);
  });

  it('does not float in a window that has no sidebar', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    window.sidebar = { ...window.sidebar, hidden: true, floating: true };
    for (const kind of ['little', 'private'] as const) {
      window.kind = kind;
      expect(sidebarFloating(state, 'w')).toBe(false);
    }
  });
});

describe('a window without a sidebar', () => {
  it('is a little one or a private one, with a bar across the top instead', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    expect(hasSidebar(window)).toBe(true);
    expect(topBarOf(window)).toBe(0);
    expect(layoutOf(state, 'w')?.sidebar.width).toBe(240);

    window.kind = 'little';
    expect(hasSidebar(window)).toBe(false);
    expect(topBarOf(window)).toBe(LAYOUT.littleBarHeight);

    // A private window has the same bar, under a row for its tabs.
    window.kind = 'private';
    expect(hasSidebar(window)).toBe(false);
    expect(topBarOf(window)).toBe(LAYOUT.tabStripHeight + LAYOUT.littleBarHeight);
    expect(layoutOf(state, 'w')).toMatchObject({
      sidebar: { width: 0 },
      content: {
        x: LAYOUT.gap,
        y: LAYOUT.tabStripHeight + LAYOUT.littleBarHeight,
        width: 1200 - LAYOUT.gap * 2,
      },
    });
  });

  it('has a field in its bar: typed into where it is in a little window only', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    expect(barFieldOf(state, 'w')).toBeNull();
    expect(littleFieldOf(state, 'w')).toBeNull();

    // Room for the button that keeps the page, once there is a page.
    window.kind = 'little';
    expect(barFieldOf(state, 'w')).toEqual(littleFieldRect(1200, 0));
    addTab(state, 't');
    window.activeTabId = 't';
    window.width = 900;
    expect(barFieldOf(state, 'w')).toEqual(littleFieldRect(900, LITTLE_FIELD.keep));
    expect(littleFieldOf(state, 'w')).toEqual(barFieldOf(state, 'w'));

    // Under the row of tabs, with room for the word that says it is private.
    // It opens the command bar, so it is no field to type into in place.
    window.kind = 'private';
    expect(barFieldOf(state, 'w')).toEqual(
      littleFieldRect(900, LITTLE_FIELD.badge, LAYOUT.tabStripHeight),
    );
    expect(littleFieldOf(state, 'w')).toBeNull();
  });
});

describe('pageTopMovesWindow', () => {
  it('is so, but not under a peek or in a window with a bar across the top', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    expect(pageTopMovesWindow(state, 'w')).toBe(true);

    for (const change of [
      { fullscreen: true },
      { pageFullscreen: true },
      { peek: { tabId: 'p', parentId: 't' } },
      { kind: 'little' as const },
      { kind: 'private' as const },
    ]) {
      const changed = { ...state, windows: { w: { ...window, ...change } } };
      expect(pageTopMovesWindow(changed, 'w')).toBe(false);
    }
  });
});

describe('tabTitle', () => {
  it("is the page's own title, or the name a pinned tab was given", () => {
    const state = makeState();
    expect(tabTitle(addTab(state, 'a', { title: 'News' }))).toBe('News');
    const pinned = addTab(state, 'p', {
      placement: 'pinned',
      title: 'News',
      home: { url: 'https://example.com/', title: 'Morning', pageTitle: 'News', favicon: null },
    });
    expect(tabTitle(pinned)).toBe('Morning');
  });

  it("is the name of one of Yozora's own pages, whatever its tab says", () => {
    const state = makeState();
    const url = 'chrome://yozora-shell/tab.html?page=archive';
    expect(tabTitle(addTab(state, 'a', { url, title: url }))).toBe('Archived Tabs');
  });
});
