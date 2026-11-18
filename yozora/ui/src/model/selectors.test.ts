import { describe, expect, it } from 'vitest';
import { pageTopMovesWindow, sidebarFloating, tabTitle } from './selectors';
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
});

describe('pageTopMovesWindow', () => {
  it('is so, but not under a peek or in a little window', () => {
    const state = makeState();
    const window = addWindow(state, 'w');
    expect(pageTopMovesWindow(state, 'w')).toBe(true);

    for (const change of [
      { fullscreen: true },
      { pageFullscreen: true },
      { peek: { tabId: 'p', parentId: 't' } },
      { kind: 'little' as const },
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
