import { describe, expect, it } from 'vitest';
import type { Suggestion, SuggestionKind } from '../omnibox';
import { arrangeRows, MAX_BOOKMARK_ROWS, MAX_LOCAL_ROWS } from './arrange';

const row = (kind: SuggestionKind, url: string, extra: Partial<Suggestion> = {}): Suggestion => ({
  id: `${kind}-${url}`,
  kind,
  title: url,
  detail: null,
  url,
  favicon: null,
  tabId: null,
  completion: null,
  ...extra,
});
const search = row('search', 'https://duckduckgo.com/?q=gi');
const tab = (url: string, tabId: string) => row('tab', url, { tabId });
const page = (url: string) => row('history', url);
const kept = (url: string) => row('bookmark', url);
const order = (rows: Suggestion[]) => rows.map((entry) => `${entry.kind} ${entry.url}`);

describe('arrangeRows', () => {
  it('lists what was typed, then open tabs, then history', () => {
    const rows = arrangeRows({
      top: null,
      typed: search,
      tabs: [tab('https://github.com/a', 't1')],
      bookmarks: [],
      history: [page('https://github.com/b'), page('https://gitlab.com/')],
    });
    expect(order(rows)).toEqual([
      'search https://duckduckgo.com/?q=gi',
      'tab https://github.com/a',
      'history https://github.com/b',
      'history https://gitlab.com/',
    ]);
  });

  it('puts the best match for a half-typed address above what was typed', () => {
    const site = page('https://github.com/');
    const rows = arrangeRows({
      top: site,
      typed: search,
      tabs: [tab('https://example.com/gi', 't1')],
      bookmarks: [],
      history: [page('https://github.com/b')],
    });
    expect(rows[0]).toBe(site);
    expect(order(rows).slice(1)).toEqual([
      'search https://duckduckgo.com/?q=gi',
      'tab https://example.com/gi',
      'history https://github.com/b',
    ]);
  });

  it('lists a tab that is on top only once', () => {
    const open = tab('https://github.com/', 't1');
    const rows = arrangeRows({
      top: { ...open, completion: 'github.com' },
      typed: search,
      tabs: [open, tab('https://github.com/other', 't2')],
      bookmarks: [],
      history: [],
    });
    expect(order(rows)).toEqual([
      'tab https://github.com/',
      'search https://duckduckgo.com/?q=gi',
      'tab https://github.com/other',
    ]);
  });

  it('does not offer a page from history that already has a row', () => {
    const rows = arrangeRows({
      top: page('https://github.com/'),
      typed: row('url', 'https://example.com/typed'),
      tabs: [tab('https://example.com/open', 't1')],
      bookmarks: [],
      history: [
        page('https://github.com/'),
        page('https://example.com/typed/'),
        page('https://example.com/open#section'),
        page('https://example.com/new'),
        page('https://example.com/new'),
      ],
    });
    expect(order(rows)).toEqual([
      'history https://github.com/',
      'url https://example.com/typed',
      'tab https://example.com/open',
      'history https://example.com/new',
    ]);
  });

  it('drops "open what was typed" when the site on top is exactly that', () => {
    const rows = arrangeRows({
      top: page('https://github.com/'),
      typed: row('url', 'https://github.com'),
      tabs: [],
      bookmarks: [],
      history: [],
    });
    expect(order(rows)).toEqual(['history https://github.com/']);
  });

  it('keeps "open what was typed" beside a tab on the same page', () => {
    const open = tab('https://github.com/', 't1');
    const rows = arrangeRows({
      top: open,
      typed: row('url', 'https://github.com'),
      tabs: [open],
      bookmarks: [],
      history: [],
    });
    expect(order(rows)).toEqual(['tab https://github.com/', 'url https://github.com']);
  });

  it('keeps two tabs on the same page: they are different tabs', () => {
    const rows = arrangeRows({
      top: null,
      typed: search,
      tabs: [tab('https://github.com/', 't1'), tab('https://github.com/', 't2')],
      bookmarks: [],
      history: [],
    });
    expect(rows.map((entry) => entry.tabId)).toEqual([null, 't1', 't2']);
  });

  it('fills up with history only as far as the limit', () => {
    const history = Array.from({ length: 20 }, (_, index) => page(`https://example.com/${index}`));
    const tabs = [tab('https://a.example/', 't1'), tab('https://b.example/', 't2')];

    const rows = arrangeRows({ top: null, typed: search, tabs, bookmarks: [], history });
    expect(rows).toHaveLength(MAX_LOCAL_ROWS);
    expect(rows.filter((entry) => entry.kind === 'history')).toHaveLength(MAX_LOCAL_ROWS - 3);

    expect(
      order(arrangeRows({ top: null, typed: search, tabs, bookmarks: [], history }, 3)),
    ).toEqual([
      'search https://duckduckgo.com/?q=gi',
      'tab https://a.example/',
      'tab https://b.example/',
    ]);
  });

  it('lists bookmarks after open tabs and before history', () => {
    const rows = arrangeRows({
      top: null,
      typed: search,
      tabs: [tab('https://github.com/open', 't1')],
      bookmarks: [kept('https://github.com/kept')],
      history: [page('https://github.com/visited')],
    });
    expect(order(rows)).toEqual([
      'search https://duckduckgo.com/?q=gi',
      'tab https://github.com/open',
      'bookmark https://github.com/kept',
      'history https://github.com/visited',
    ]);
  });

  it('keeps the best match for a half-typed address above bookmarks too', () => {
    const site = page('https://github.com/');
    const rows = arrangeRows({
      top: site,
      typed: search,
      tabs: [],
      bookmarks: [kept('https://gitlab.com/kept')],
      history: [],
    });
    expect(order(rows)).toEqual([
      'history https://github.com/',
      'search https://duckduckgo.com/?q=gi',
      'bookmark https://gitlab.com/kept',
    ]);
  });

  it('shows a bookmarked page as the bookmark, not as history as well', () => {
    const rows = arrangeRows({
      top: null,
      typed: search,
      tabs: [],
      bookmarks: [kept('https://github.com/kept')],
      history: [
        page('https://github.com/kept/'),
        page('https://github.com/kept#readme'),
        page('https://github.com/visited'),
      ],
    });
    expect(order(rows)).toEqual([
      'search https://duckduckgo.com/?q=gi',
      'bookmark https://github.com/kept',
      'history https://github.com/visited',
    ]);
  });

  it('offers a bookmarked page that is open as the tab, and one on top only there', () => {
    const rows = arrangeRows({
      top: page('https://github.com/'),
      typed: search,
      tabs: [tab('https://example.com/open', 't1')],
      bookmarks: [
        kept('https://github.com/'),
        kept('https://example.com/open'),
        kept('https://example.com/other'),
      ],
      history: [],
    });
    expect(order(rows)).toEqual([
      'history https://github.com/',
      'search https://duckduckgo.com/?q=gi',
      'tab https://example.com/open',
      'bookmark https://example.com/other',
    ]);
  });

  it('gives bookmarks only a few rows, so that history keeps its place', () => {
    const bookmarks = Array.from({ length: 10 }, (_, index) =>
      kept(`https://kept.example/${index}`),
    );
    const history = Array.from({ length: 10 }, (_, index) => page(`https://seen.example/${index}`));

    const rows = arrangeRows({ top: null, typed: search, tabs: [], bookmarks, history });
    expect(rows).toHaveLength(MAX_LOCAL_ROWS);
    expect(rows.map((entry) => entry.kind)).toEqual([
      'search',
      ...Array.from({ length: MAX_BOOKMARK_ROWS }, () => 'bookmark'),
      ...Array.from({ length: MAX_LOCAL_ROWS - 1 - MAX_BOOKMARK_ROWS }, () => 'history'),
    ]);
    // The best bookmarks are the ones that made it, in the order they were given.
    expect(order(rows).slice(1, 1 + MAX_BOOKMARK_ROWS)).toEqual([
      'bookmark https://kept.example/0',
      'bookmark https://kept.example/1',
      'bookmark https://kept.example/2',
    ]);
  });

  it('does not let a duplicate bookmark use up one of the rows', () => {
    const rows = arrangeRows({
      top: null,
      typed: search,
      tabs: [tab('https://kept.example/0', 't1')],
      bookmarks: Array.from({ length: 5 }, (_, index) => kept(`https://kept.example/${index}`)),
      history: [],
    });
    expect(order(rows).slice(2)).toEqual([
      'bookmark https://kept.example/1',
      'bookmark https://kept.example/2',
      'bookmark https://kept.example/3',
    ]);
  });

  it('leaves bookmarks out when open tabs have taken every row', () => {
    const tabs = Array.from({ length: 3 }, (_, index) =>
      tab(`https://open.example/${index}`, `t${index}`),
    );
    const rows = arrangeRows(
      { top: null, typed: search, tabs, bookmarks: [kept('https://kept.example/')], history: [] },
      4,
    );
    expect(rows.map((entry) => entry.kind)).toEqual(['search', 'tab', 'tab', 'tab']);
  });
});
