// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * What goes from a whiteboard to the clipboard, and what comes onto one from
 * there or is dropped on it: things from this or another whiteboard, pictures,
 * addresses and text.
 *
 * Any page can put anything on the clipboard, so what is found there goes
 * through `readItems` like a file does.
 */

import type {BoardItem, CaptureItem} from './whiteboard.js';
import {boardUrl, cut, isShape, MAX_TEXT, MAX_TITLE, readItems} from './whiteboard.js';

const TYPE = 'application/x-yozora-board';
const BOARD = /^[A-Za-z0-9_-]{1,40}$/;

/** What an item says in a place that knows only text. */
function wordsOf(item: BoardItem): string {
  if (item.kind === 'text' || item.kind === 'note' || isShape(item)) return item.text ?? '';
  return 'url' in item ? item.url : '';
}

export function put(data: DataTransfer, board: string, items: readonly BoardItem[]) {
  data.setData(TYPE, JSON.stringify({board, items}));
  const words = items.map(wordsOf).filter(Boolean).join('\n');
  if (words) data.setData('text/plain', words);
}

/** What was found, one of these and not more. */
export interface Found {
  /** Things from a whiteboard, and from which. */
  items?: BoardItem[];
  board?: string;
  pictures?: File[];
  address?: string;
  words?: string;
}

/** What a clipboard has that a whiteboard can hold. To be asked for while the event is handled. */
export function find(data: DataTransfer): Found {
  const own = data.getData(TYPE);
  if (own) {
    try {
      const {board, items} = JSON.parse(own) as {board?: unknown, items?: unknown};
      const read = readItems(items);
      if (typeof board === 'string' && BOARD.test(board) && read.length) return {board, items: read};
    } catch {
      // Not from a whiteboard after all.
    }
  }
  // Words with a picture of themselves are words: that is how a spreadsheet
  // copies. A picture copied from a page comes without any, and one copied in
  // the Finder with nothing but its name.
  const words = cut(data.getData('text/plain').replace(/\r\n?/g, '\n'), MAX_TEXT);
  const files = [...data.files];
  const pictures = files.filter(file => file.type.startsWith('image/'));
  const names = new Set(files.flatMap(({name}) => [name, name.replace(/\.\w+$/, '')]).map(name => name.normalize()));
  const said = words.split('\n').map(line => line.trim().normalize()).filter(Boolean);
  if (pictures.length && said.every(line => names.has(line))) return {pictures};
  const link = data.getData('text/uri-list').split(/[\r\n]+/).find(line => line && !line.startsWith('#'));
  const address = /^\S+$/.test(words.trim()) ? boardUrl(words.trim()) : !words.trim() && link ? boardUrl(link) : null;
  return address ? {address} : words.trim() ? {words: words.trimEnd()} : pictures.length ? {pictures} : {};
}

/** An address as a card says it when the title of the page is not known. */
export function titleOf(address: string): string {
  const {host, pathname} = new URL(address);
  let path = pathname;
  try {
    path = decodeURI(pathname);
  } catch {
    // It is shown as it is.
  }
  return cut(host.replace(/^www\./, '') + path.replace(/\/$/, ''), MAX_TITLE);
}

// ─── Pictures ────────────────────────────────────────────────────────────────

/**
 * A picture is kept with no more points than this. Its longer side is not what
 * counts, or a page from top to bottom could not be read any more.
 */
const MOST_POINTS = 9_000_000;
/** And with no longer side, for the sake of what draws it. */
const LONGEST_SIDE = 16_000;
/** Letters of Base64 for a picture the browser would still take: see WriteWhiteboardImage. */
const LONGEST = 40_000_000;

/** A picture as the browser keeps it: a PNG in Base64, and its size. */
export interface Kept { png: string; width: number; height: number; }

async function loaded(address: string): Promise<Kept|null> {
  const image = new Image();
  image.src = address;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const {naturalWidth: width, naturalHeight: height} = image;
  if (!width || !height) return null;
  const most = Math.min(1, Math.sqrt(MOST_POINTS / (width * height)), LONGEST_SIDE / Math.max(width, height));
  // Few pictures are too much for the browser at that size, and none at half of it.
  for (const scale of [most, most / 2]) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png').split(',')[1] ?? '';
    if (png && png.length <= LONGEST) return {png, width, height};
  }
  return null;
}

/** A picture that was pasted or dropped, whatever kind of picture it is. */
export async function pictureIn(file: File): Promise<Kept|null> {
  const address = await new Promise<string>(done => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => done('');
    reader.readAsDataURL(file);
  });
  return address ? loaded(address) : null;
}

/** The picture of an item on another whiteboard. */
export const pictureFrom = (board: string, item: CaptureItem) => loaded('whiteboard-image/' + board + '/' + item.image);
