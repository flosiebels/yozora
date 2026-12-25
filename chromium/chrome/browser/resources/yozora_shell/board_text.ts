// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Measures text and finds its line breaks. The text is laid out in hidden
 * elements that have the same style (`.wb-set`) as the text on the board.
 */

import type {BoardItem, NoteItem, Rect, ShapeItem, TextItem, Written} from './whiteboard.js';
import {fine, fontOf, isShape, LINE_HEIGHT, marginsOf, NOTE, NOTE_PADDING, roomIn, SMALLEST} from './whiteboard.js';
import {lettersOf} from './whiteboard_svg.js';

/** Only words that are longer than this are broken. A multiple of the font size. */
const LONG_WORD = 20;

let bench: HTMLElement|null = null;

/** Lays out text in a hidden element, in lines of at most `width`. The caller removes the element. */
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
  // An empty line at the end only has a height if there is a character in it.
  el.textContent = !text || text.endsWith('\n') ? text + '\u200b' : text;
  bench.append(el);
  return el;
}

/** The width of the longest line. The element itself is wider if a line was broken. */
function longestLine(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const {left} = el.getBoundingClientRect();
  let width = 0;
  for (const line of range.getClientRects()) width = Math.max(width, line.right - left);
  return width;
}

/** The line length that the longest word needs, up to LONG_WORD. */
function wordOf(el: HTMLElement, font: number): number {
  const {maxWidth} = el.style;
  Object.assign(el.style, {width: 'min-content', maxWidth: 'none', overflowWrap: 'normal'});
  const {width} = el.getBoundingClientRect();
  Object.assign(el.style, {width: '', maxWidth, overflowWrap: ''});
  return Math.min(width, font * LONG_WORD);
}

// ─── Text in shapes ──────────────────────────────────────────────────────────

// Items are never modified in place, so the result can be cached.
const rooms = new WeakMap<ShapeItem, Rect>();

/**
 * Finds the rectangle for a shape's text, which is laid out in `el`. Returns
 * `null` if the text does not fit in lines of at least `least`. In an ellipse or
 * a diamond more lines have less width, which can lead to even more lines, so
 * this is repeated until the number of lines no longer changes.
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

/** The rectangle in which a shape's text is laid out. */
export function roomOf(item: ShapeItem): Rect {
  let room = rooms.get(item);
  if (!room) {
    const font = fontOf(item);
    // In a rectangle the width does not depend on the number of lines.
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

/** The smallest integer from 0 on that is enough: doubles it until it is, and then bisects. */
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

/** Enlarges a shape around its centre if its text does not fit. */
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
    // Make the shape wide enough for the longest word, unless it is so low that
    // this has little effect. Then enlarge it on all sides until the lines fit.
    const line = font * LINE_HEIGHT;
    const low = item.height < 2 * (line + marginsOf(item));
    const x = low ? 0 : leastOf(by => roomIn(wider(by, 0), line).width >= word);
    const around = leastOf(by => roomFound(wider(x + by, by), el, word) !== null);
    shape = wider(x + around, around);
  }
  el.remove();
  return shape;
}

// ─── Fitting items to their text ─────────────────────────────────────────────

const isSlip = (item: BoardItem): item is TextItem | NoteItem => item.kind === 'text' || item.kind === 'note';

const setSlip = (item: TextItem | NoteItem) => set(item.text, fontOf(item),
    item.kind === 'note' ? Math.max(item.width - 2 * NOTE_PADDING, 1) : item.hug ?? item.width);

/**
 * Resizes items to fit their text. Text items get exactly the size of their
 * text. Shapes and notes only grow: shapes around their centre, notes
 * downwards. Items that already fit are returned unchanged.
 */
export function fitted<T extends BoardItem>(items: readonly T[]): T[] {
  // Add all text before measuring any of it, so that the browser runs layout
  // only once.
  const sets = items.map(item => isSlip(item) ? setSlip(item) : null);
  const result = items.map((item: BoardItem, index) => {
    const el = sets[index];
    if (isShape(item)) return roomy(item);
    if (!el || !isSlip(item)) return item;
    const {height} = el.getBoundingClientRect();
    if (item.kind === 'note') return resizedTo(item, item.width, Math.max(Math.ceil(height + 2 * NOTE_PADDING), item.height));
    return resizedTo(item, item.hug ? Math.min(Math.ceil(longestLine(el)), item.hug) : item.width, fine(height));
  });
  for (const el of sets) el?.remove();
  return result as T[];
}

function resizedTo<T extends {width: number, height: number}>(item: T, width: number, height: number): T {
  return item.width === width && item.height === height ? item : {...item, width: Math.max(width, SMALLEST), height};
}

/** `fitted` for a single item. */
export const fit = <T extends BoardItem>(item: T): T => fitted([item])[0]!;

/**
 * The item without the height that its text gave it, so that a note shrinks
 * again when text is deleted. Notes that were made taller by hand stay as they
 * are.
 */
export function ungrown(item: Written): Written {
  if (item.kind !== 'note' || item.height <= NOTE.height) return item;
  const low = {...item, height: NOTE.height};
  return item.height <= fit(low).height ? low : item;
}

/** The minimum width of a text or a note, at which its longest word still fits. */
export function narrowest(item: TextItem | NoteItem): number {
  const el = setSlip(item);
  const word = wordOf(el, fontOf(item));
  el.remove();
  return Math.ceil(item.kind === 'note' ? word + 2 * NOTE_PADDING : word);
}

/**
 * Splits each paragraph of a text into the same lines as on the board. Tabs are
 * replaced by as many spaces as match their width best, because SVG has no tab
 * stops.
 */
export function linesOf(text: string, width: number, font: number, bold = false): string[][] {
  const el = set(text, font, width, bold);
  const paragraphs = text.split('\n');
  // If no line was broken, the paragraphs are the lines.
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
  /** How much wider the current line is with spaces than with its tabs. */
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
