import type { Suggestion } from '../omnibox';

/** How many rows the command bar shows before the search engine has had its say. */
export const MAX_LOCAL_ROWS = 8;

/**
 * The most rows bookmarks get. They go above history, and a large collection
 * would otherwise leave history no room in a list this short.
 */
export const MAX_BOOKMARK_ROWS = 3;

/** The local results for one piece of typed text, by where they came from. */
export interface LocalRows {
  /**
   * The open tab or visited site the text is the beginning of, if there is
   * one. It takes the first row, and with it what Return does.
   */
  top: Suggestion | null;
  /** Going to, or searching for, exactly what was typed. */
  typed: Suggestion;
  /** Open tabs matching the text, best first. */
  tabs: Suggestion[];
  /** Bookmarks matching the text, best first. */
  bookmarks: Suggestion[];
  /** Visited pages matching the text, best first. */
  history: Suggestion[];
}

/** Names a page for comparison: the fragment and a trailing slash make no difference. */
const pageOf = (url: string) => url.replace(/#.*$/, '').replace(/\/$/, '');

/**
 * Puts the command bar's local rows in order: the best match for a half-typed
 * address, then the typed text itself, then open tabs, then bookmarks, then
 * history.
 *
 * The order is how sure each kind is to be what the user wants. A tab is the
 * page itself, already loaded. A bookmark is a page they chose to keep, which
 * says more than having been somewhere: so bookmarks come before history, but
 * only a few of them (`MAX_BOOKMARK_ROWS`).
 *
 * A page gets one row, and whatever is higher up keeps it: a page that is
 * open is offered as the tab to switch to, not as somewhere to go again, and
 * a page that is bookmarked is offered as the bookmark, not as history too.
 */
export function arrangeRows(
  { top, typed, tabs, bookmarks, history }: LocalRows,
  limit = MAX_LOCAL_ROWS,
): Suggestion[] {
  const rows: Suggestion[] = [];
  if (top) rows.push(top);
  // When the text is already the whole address of the site on top, "open
  // this address" would be the same row twice. A tab on top is different:
  // switching to it and opening the address afresh are two things to offer.
  const repeatsTop =
    top?.kind === 'history' && typed.kind === 'url' && pageOf(typed.url) === pageOf(top.url);
  if (!repeatsTop) rows.push(typed);
  rows.push(...tabs.filter((tab) => tab.tabId !== top?.tabId));

  const shown = new Set(rows.map((row) => pageOf(row.url)));
  /** Adds the rows whose pages are not listed yet, as far as there is room. */
  const fill = (candidates: Suggestion[], room: number) => {
    for (const row of candidates) {
      if (room <= 0 || rows.length >= limit) break;
      const page = pageOf(row.url);
      if (shown.has(page)) continue;
      shown.add(page);
      rows.push(row);
      room -= 1;
    }
  };
  fill(bookmarks, MAX_BOOKMARK_ROWS);
  fill(history, limit);
  return rows.slice(0, limit);
}
