// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Copies items to the clipboard, and reads what is pasted or dropped onto a
 * board: items from this or another whiteboard, pictures, addresses and text.
 *
 * Any page can write to the clipboard, so items from there are validated by
 * `readItems`, like those from a file.
 */

import {pictureAt} from './board_export.js';
import type {BoardItem} from './whiteboard.js';
import {boardUrl, cut, isId, isWritten, MAX_TEXT, MAX_TITLE, readItems, siteOf} from './whiteboard.js';

const TYPE = 'application/x-yozora-board';

/** The plain text for an item, for programs that only read text. */
function wordsOf(item: BoardItem): string {
  if (isWritten(item)) return item.text ?? '';
  return 'url' in item ? item.url : '';
}

export function put(data: DataTransfer, board: string, items: readonly BoardItem[]) {
  data.setData(TYPE, JSON.stringify({board, items}));
  const words = items.map(wordsOf).filter(Boolean).join('\n');
  if (words) data.setData('text/plain', words);
}

/** The data that was found, in exactly one of these forms. */
export interface Found {
  /** Items from a whiteboard, and its id. */
  items?: BoardItem[];
  board?: string;
  pictures?: File[];
  address?: string;
  words?: string;
}

/** Finds data that can be added to a whiteboard. It can only be read during the paste or drop event. */
export function find(data: DataTransfer): Found {
  const own = data.getData(TYPE);
  if (own) {
    try {
      const {board, items} = JSON.parse(own) as {board?: unknown, items?: unknown};
      const read = readItems(items);
      if (isId(board) && read.length) return {board, items: read};
    } catch {
      // Not valid JSON, so not from a whiteboard.
    }
  }
  // A spreadsheet copies cells as text and as a picture. Use the text then. A
  // picture that was copied from a page has no text, and one that was copied in
  // the Finder only has its file name.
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

/** A short form of an address, as the title of a card for a page whose title is not known. */
export function titleOf(address: string): string {
  let path = new URL(address).pathname;
  try {
    path = decodeURI(path);
  } catch {
    // Not valid UTF-8. Show it with its escapes.
  }
  return cut(siteOf(address) + path.replace(/\/$/, ''), MAX_TITLE);
}

// ─── Pictures ────────────────────────────────────────────────────────────────

/**
 * The maximum number of pixels in a stored picture. A limit on the longer side
 * alone would make the text in a screenshot of a whole page unreadable.
 */
const MOST_POINTS = 9_000_000;
/** The maximum length of a side in pixels. GPUs only support textures of up to 16,384. */
const LONGEST_SIDE = 16_000;
/** The maximum length of the Base64 text. The browser rejects larger pictures, see WriteWhiteboardImage. */
const LONGEST = 40_000_000;

/** A picture as the browser stores it: a PNG in Base64, and the size of the original. */
interface Kept { png: string; width: number; height: number; }

/** Converts a pasted or dropped picture to a PNG, or returns `null` if it cannot be read. */
export async function pictureIn(file: File): Promise<Kept|null> {
  const address = await new Promise<string>(done => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => done('');
    reader.readAsDataURL(file);
  });
  const image = address && await pictureAt(address);
  if (!image) return null;
  const {naturalWidth: width, naturalHeight: height} = image;
  if (!width || !height) return null;
  const most = Math.min(1, Math.sqrt(MOST_POINTS / (width * height)), LONGEST_SIDE / Math.max(width, height));
  // Few PNGs are too large for the browser at that size, and none at half of it.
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
