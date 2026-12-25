// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * How large text comes out on the board, and where its lines end. Only the
 * browser knows, so the text is set once more out of sight, by the same rules
 * (`.wb-set`), and looked at there.
 */

import type {BoardItem, NoteItem, Rect, ShapeItem, TextItem} from './whiteboard.js';
import {fine, fontOf, isShape, LINE_HEIGHT, marginsOf, NOTE_PADDING, roomIn} from './whiteboard.js';
import {lettersOf} from './whiteboard_svg.js';

/** A word is not broken, unless it is longer than this many times the size of its letters. */
const LONG_WORD = 20;

let bench: HTMLElement|null = null;

/** Sets text at a size of letters, in lines no longer than `width`. */
function set(text: string, font: number, width: number, bold = false): HTMLElement {
  if (!bench) {
    bench = document.createElement('div');
    bench.className = 'wb-bench';
    bench.setAttribute('aria-hidden', 'true');
    document.body.append(bench);
  }
  const el = document.createElement('div');
  el.className = 'wb-set';
  el.style.fontSize = font + 'px';
  el.style.maxWidth = width + 'px';
  if (bold) el.style.fontWeight = '600';
  // The line after a last line break is there while something is typed, and
  // has to be seen here as well.
  el.textContent = !text || text.endsWith('\n') ? text + '\u200b' : text;
  bench.append(el);
  return el;
}

/** The width of the longest line, which is less than that of the element once a line was broken. */
function longestLine(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const {left} = el.getBoundingClientRect();
  let width = 0;
  for (const line of range.getClientRects()) width = Math.max(width, line.right - left);
  return width;
}

/** How wide lines have to be for no word of a text to be broken. */
function wordOf(el: HTMLElement, font: number): number {
  const {maxWidth} = el.style;
  Object.assign(el.style, {width: 'min-content', maxWidth: 'none', overflowWrap: 'normal'});
  const {width} = el.getBoundingClientRect();
  Object.assign(el.style, {width: '', maxWidth, overflowWrap: ''});
  return Math.min(width, font * LONG_WORD);
}

// ─── Text in shapes ──────────────────────────────────────────────────────────

// An item is never changed, only replaced, so its room is looked for once.
const rooms = new WeakMap<ShapeItem, Rect>();

/**
 * The room for a shape's text, which is set in `el`, with as few lines as
 * there can be and none shorter than `least`; `null` if there is not enough.
 * The more lines there are the shorter they have to be, which may make them
 * more still: this goes on until they are as many as was allowed for.
 */
function roomFound(item: ShapeItem, el: HTMLElement, least: number): Rect|null {
  const line = fontOf(item) * LINE_HEIGHT;
  for (let lines = item.text!.split('\n').length;;) {
    const room = roomIn(item, lines * line);
    if (room.width < least || room.height + marginsOf(item) > item.height) return null;
    el.style.maxWidth = room.width + 'px';
    const needed = Math.round(el.getBoundingClientRect().height / line);
    if (needed <= lines) return room;
    lines = needed;
  }
}

/** The part of a shape its text is set in. */
export function roomOf(item: ShapeItem): Rect {
  let room = rooms.get(item);
  if (!room) {
    const font = fontOf(item);
    // In a rectangle every line has as much room.
    if (item.text && item.kind !== 'rect') {
      const el = set(item.text, font, 0);
      room = roomFound(item, el, font) ?? undefined;
      el.remove();
    }
    room ??= roomIn(item, font * LINE_HEIGHT);
    rooms.set(item, room);
  }
  return room;
}

/** The least whole number that is enough. It is found by trying: first ever more, then ever closer. */
function leastOf(enough: (by: number) => boolean): number {
  let [less, most] = [-1, 0];
  while (!enough(most)) [less, most] = [most, most * 2 + 8];
  while (most - less > 1) {
    const middle = Math.floor((less + most) / 2);
    if (enough(middle)) most = middle;
    else less = middle;
  }
  return most;
}

/** A shape that is made larger around its middle, if there is not enough room in it for its text. */
function roomy(item: ShapeItem): ShapeItem {
  if (!item.text) return item;
  const font = fontOf(item);
  const el = set(item.text, font, 0);
  const word = wordOf(el, font);
  const wider = (x: number, y: number): ShapeItem => x || y ?
    {...item, x: fine(item.x - x), y: fine(item.y - y), width: fine(item.width + 2 * x), height: fine(item.height + 2 * y)} : item;
  let shape: ShapeItem;
  if (item.kind === 'rect') {
    const short = (size: number, needed: number) => Math.max(0, Math.ceil((needed + marginsOf(item) - size) / 2));
    const x = short(item.width, word);
    el.style.maxWidth = item.width + 2 * x - marginsOf(item) + 'px';
    shape = wider(x, short(item.height, el.getBoundingClientRect().height));
  } else {
    // For a long word it gets wider, unless it is so low that little of its
    // width can be used, and for many lines it gets larger on all sides.
    const line = font * LINE_HEIGHT;
    const low = item.height < 2 * (line + marginsOf(item));
    const x = low ? 0 : leastOf(by => roomIn(wider(by, 0), line).width >= word);
    const around = leastOf(by => roomFound(wider(x + by, by), el, word) !== null);
    shape = wider(x + around, around);
  }
  el.remove();
  return shape;
}

// ─── Items as large as their text ────────────────────────────────────────────

const isSlip = (item: BoardItem): item is TextItem | NoteItem => item.kind === 'text' || item.kind === 'note';

const setSlip = (item: TextItem | NoteItem) => set(item.text, fontOf(item),
    item.kind === 'note' ? Math.max(item.width - 2 * NOTE_PADDING, 1) : item.hug ?? item.width);

/**
 * Items as large as their text needs them to be. A text is exactly as large as
 * its words. A shape and a note only get larger, a shape around its middle and
 * a note downwards; with `least` a note gets lower as well, down to that. An
 * item that is right already is given back as it is.
 */
export function fitted<T extends BoardItem>(items: readonly T[], least?: number): T[] {
  const sets = items.map(item => isSlip(item) ? setSlip(item) : null);
  // All are set before the first is looked at: the browser then does the work
  // for all of them at once.
  const result = items.map((item: BoardItem, index) => {
    const el = sets[index];
    if (isShape(item)) return roomy(item);
    if (!el || !isSlip(item)) return item;
    const {height} = el.getBoundingClientRect();
    if (item.kind === 'note') return resizedTo(item, item.width, Math.max(Math.ceil(height + 2 * NOTE_PADDING), least ?? item.height));
    return resizedTo(item, item.hug ? Math.min(Math.ceil(longestLine(el)), item.hug) : item.width, fine(height));
  });
  for (const el of sets) el?.remove();
  return result as T[];
}

function resizedTo<T extends {width: number, height: number}>(item: T, width: number, height: number): T {
  return item.width === width && item.height === height ? item : {...item, width: Math.max(width, 4), height};
}

/** How narrow a text or a note can be made without a word of it being broken. */
export function narrowest(item: TextItem | NoteItem): number {
  const el = setSlip(item);
  const word = wordOf(el, fontOf(item));
  el.remove();
  return Math.ceil(item.kind === 'note' ? word + 2 * NOTE_PADDING : word);
}

/** The height a note has if it grew with its text. */
export function noteHeight(item: NoteItem): number {
  const el = setSlip(item);
  const {height} = el.getBoundingClientRect();
  el.remove();
  return Math.ceil(height + 2 * NOTE_PADDING);
}

/**
 * The lines that each paragraph of a text has at a width, as they are on the
 * board. A tab is as many spaces as come nearest to it: a drawing has none.
 */
export function linesOf(text: string, width: number, font: number, bold = false): string[][] {
  const el = set(text, font, width, bold);
  const paragraphs = text.split('\n');
  // Text in which no line had to be broken needs no closer look.
  const whole = el.getBoundingClientRect().height < (paragraphs.length + 0.5) * font * LINE_HEIGHT;
  if ((whole && !text.includes('\t')) || !(el.firstChild instanceof Text)) {
    el.remove();
    return paragraphs.map(line => [line]);
  }
  const blank = set('\u00a0', font, width, bold);
  const space = blank.getBoundingClientRect().width;
  blank.remove();
  const range = document.createRange();
  const found: string[][] = [];
  let lines: string[] = [];
  let line = '';
  /** How much longer the line is with spaces for its tabs. */
  let longer = 0;
  let top = Number.NEGATIVE_INFINITY;
  let at = 0;
  for (const letter of lettersOf(text)) {
    range.setStart(el.firstChild, at);
    at += letter.length;
    range.setEnd(el.firstChild, at);
    if (letter === '\n' || letter === '\r\n') {
      found.push([...lines, line]);
      [lines, line] = [[], ''];
      top = Number.NEGATIVE_INFINITY;
      continue;
    }
    const rects = range.getClientRects();
    const place = rects[rects.length - 1];
    if (place && place.height > 0 && place.top > top + font * LINE_HEIGHT / 2) {
      if (top > Number.NEGATIVE_INFINITY) {
        lines.push(line.trimEnd());
        line = '';
      }
      top = place.top;
      longer = 0;
    }
    if (letter === '\t' && place) {
      const count = Math.max(1, Math.round((place.width - longer) / space));
      longer += count * space - place.width;
      line += ' '.repeat(count);
    } else {
      line += letter;
    }
  }
  el.remove();
  return [...found, [...lines, line]];
}
