// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

import type {CaptureItem, Whiteboard} from './whiteboard.js';

/** A capture of part of a page, and the whiteboard it is on. */
export interface Capture {
  board: Whiteboard;
  item: CaptureItem;
}

export function siteOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') : '';
}

/**
 * All captures of pages, newest first by the creation time of their image.
 * Images without a URL were not captured from a page and are skipped.
 */
export function capturesOf(
    boards: readonly Whiteboard[], times: Readonly<Record<string, number>>): Capture[] {
  const found = new Map<string, Capture>();
  for (const board of boards) {
    for (const item of board.items) {
      if (item.kind === 'capture' && item.url) found.set(board.id + '/' + item.image, {board, item});
    }
  }
  return [...found].sort(([a], [b]) => (times[b] ?? 0) - (times[a] ?? 0)).map(([, capture]) => capture);
}

/** The searchable text of a whiteboard. */
export function wordsOn(board: Whiteboard): string {
  return [board.name, ...board.items.flatMap(item => [
    'text' in item ? item.text : '',
    'title' in item ? item.title : '',
    'url' in item ? siteOf(item.url) : '',
  ])].join(' ');
}

/** Returns a predicate that matches text containing every word of the query. */
export function finder(query: string): (text: string) => boolean {
  const plain = (text: string) => text.normalize().toLocaleLowerCase();
  const words = plain(query).split(/\s+/).filter(word => word);
  return text => {
    const all = plain(text);
    return words.every(word => all.includes(word));
  };
}
