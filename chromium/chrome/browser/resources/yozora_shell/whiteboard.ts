// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Whiteboards: boards to draw and think on. Shapes, arrows, lines drawn by
 * hand, text, sticky notes, pages kept as cards, and pictures of parts of
 * pages.
 *
 * A whiteboard is its items and where each sits. The types here are also the
 * file format (`Yozora Whiteboards/<id>.json` in the profile's folder), and
 * everything that arrives from a page or from disk goes through `readItems`
 * first. Everything here is plain reckoning, with no page and no browser:
 * what the board's page does with the pointer is built on it.
 */

import {text} from './language.js';

export interface Rect { x: number; y: number; width: number; height: number; }
export interface Point { x: number; y: number; }
type ProfileId = string;

// ─── What a board holds ──────────────────────────────────────────────────────

/** How a shape is filled: not at all, lightly in its colour, or wholly. */
export type Fill = 'none' | 'tint' | 'solid';
/** How large text is: small, medium, large. */
export type TextScale = 's' | 'm' | 'l';

interface Base {
  id: string;
}

interface Box extends Base {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A line drawn freehand: x and y in turn, in board coordinates. */
export interface StrokeItem extends Base {
  kind: 'stroke';
  points: number[];
  /**
   * The thickness at each point as a fraction of `size`, see whiteboard_ink.ts.
   * Strokes from before Yozora 0.2.4 have a constant thickness.
   */
  widths?: number[];
  color: string;
  size: number;
}

/** A rectangle, an ellipse or a diamond, with optional centred text. */
export interface ShapeItem extends Box {
  kind: 'rect' | 'ellipse' | 'diamond';
  color: string;
  size: number;
  fill: Fill;
  text?: string;
  scale?: TextScale;
  font?: number;
}

/**
 * Attaches an end of an arrow to an item. `x` and `y` are a position within
 * the item's bounds, from 0 to 1.
 */
export interface Hold { id: string; x: number; y: number; }

/**
 * A straight line from one point to another, with or without an arrowhead at
 * its end. The ends of an arrow can be attached to items, which they follow:
 * see `attached` in whiteboard_geometry.ts.
 */
export interface LineItem extends Base {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
  arrow: boolean;
  from?: Hold;
  to?: Hold;
}

/**
 * Text typed onto the board. Its height always follows from the text, its
 * width only if `hug` is set.
 */
export interface TextItem extends Box {
  kind: 'text';
  text: string;
  color: string;
  scale: TextScale;
  /**
   * The maximum line length of a text that is as wide as its longest line.
   * Removed when the user drags a side of the text to set a width.
   */
  hug?: number;
  /** The font size of a text that was scaled. Overrides `scale`. */
  font?: number;
}

/** A sticky note: a coloured slip with text on it. */
export interface NoteItem extends Box {
  kind: 'note';
  text: string;
  color: string;
  scale?: TextScale;
  font?: number;
}

/** A page kept as a card: its title and where it leads. */
export interface LinkItem extends Base {
  kind: 'link';
  x: number;
  y: number;
  width: number;
  url: string;
  title: string;
}

/**
 * A picture. A capture of a page has the page's address and title. For a
 * picture that was pasted or dropped, both are empty.
 */
export interface CaptureItem extends Box {
  kind: 'capture';
  /** The file's name in the whiteboard's own folder. */
  image: string;
  url: string;
  title: string;
}

export type BoardItem =
  | StrokeItem
  | ShapeItem
  | LineItem
  | TextItem
  | NoteItem
  | LinkItem
  | CaptureItem;

export interface Whiteboard {
  id: string;
  profileId: ProfileId;
  name: string;
  items: BoardItem[];
  createdAt: number;
  updatedAt: number;
}

/** The centre of the board. An empty board is opened here. */
export const MIDDLE = { x: 4000, y: 3000 } as const;
/**
 * The maximum distance from the centre along each axis. It limits the numbers
 * in a file and is far larger than any board needs.
 */
export const FARTHEST = 50_000;

/**
 * The colours things on a board can have. The first is the default: `ink`,
 * which is the page's own text colour, dark on a light board and light on a
 * dark one.
 */
export const BOARD_COLORS = [
  'ink',
  '#ff6b6b',
  '#ffb84d',
  '#f5d547',
  '#5ad67d',
  '#5aa9ff',
  '#c58bff',
];
/** The colour a sticky note has until another is chosen. */
export const NOTE_COLOR = '#f5d547';
/** How thick a line can be: fine, medium, bold. */
export const LINE_SIZES = [2, 4, 8] as const;
/** The size of text in each scale, in points of the board. */
export const TEXT_SIZES: Record<TextScale, number> = { s: 14, m: 18, l: 30 };
/** The size of text on sticky notes. */
const NOTE_SIZES: Record<TextScale, number> = { s: 12, m: 15, l: 24 };
/** A line of text is this many times as high as its letters. */
export const LINE_HEIGHT = 1.4;
export const CARD_HEIGHT = 64;
/** The size of a new sticky note. A note that grew with its text shrinks back to this height. */
export const NOTE = { width: 200, height: 160 } as const;
/** The distance between the edge of a sticky note or a shape and its text. */
export const NOTE_PADDING = 12;
const LABEL_PADDING = 8;

/** A board with this many items is full. */
export const MAX_ITEMS = 2000;
export const MAX_TEXT = 20_000;
export const MAX_NAME = 80;
/** The maximum number of points in a stroke. Each point is two numbers in `points`. */
export const MAX_PLACES = 10_000;
const MAX_URL = 4000;
export const MAX_TITLE = 300;
/** The smallest width and height of most items. */
export const SMALLEST = 4;
/** The width of a new card. */
export const CARD_WIDTH = 280;

/** The minimum and maximum width and height of a kind of item. */
const sidesOf = (kind: BoardItem['kind']): [least: number, most: number] =>
  kind === 'link' ? [160, 800] : [kind === 'note' ? 40 : SMALLEST, 2 * FARTHEST];

/** The limits of `font`. */
const FONT_LEAST = 6;
const FONT_MOST = 400;
/** The default width of a text before Yozora 0.2.4. */
const OLD_TEXT_WIDTH = 260;

/** Whether a value is a valid id of a board or an item. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value);
/** A capture's file: made here, never a path. */
const IMAGE = /^[A-Za-z0-9_-]{1,40}\.png$/;

// ─── Reading what a page or a file holds ─────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Rounds to two decimals, the precision of the numbers in a file. */
export const fine = (value: number): number => Math.round(value * 100) / 100;

export const between = (value: number, least: number, most: number): number =>
  Math.min(Math.max(value, least), most);

function size(value: unknown, least: number, most: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return fine(between(value, least, most));
}

/** Reads a width or height, limited to the range for the kind of item; `null` if it is not a number. */
const readSide = (value: unknown, kind: BoardItem['kind']): number | null => size(value, ...sidesOf(kind));

/** A number within the board along one axis, or `null`. */
const within = (value: unknown, middle: number): number | null =>
  size(value, middle - FARTHEST, middle + FARTHEST);

/**
 * Limits the length of a text and removes unpaired surrogates, such as half of
 * an emoji that was cut in two. The browser rejects a file that contains one,
 * so the board could no longer be saved.
 */
export const cut = (words: string, most: number): string =>
  words.slice(0, most).replace(/[\uD800-\uDFFF]/gu, '');

const color = (value: unknown, fallback = BOARD_COLORS[0] as string): string =>
  typeof value === 'string' && BOARD_COLORS.includes(value) ? value : fallback;

const lineSize = (value: unknown): number => size(value, 1, 24) ?? LINE_SIZES[1];

/** An address a card or a capture may lead to: a web page, nothing else. */
export function boardUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_URL) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The host of an address without `www.`, as shown on cards. */
export function siteOf(address: string): string {
  try {
    return new URL(address).host.replace(/^www\./, '');
  } catch {
    return address;
  }
}

/** The address at which the browser serves the picture of a capture. */
export const imageAddress = (boardId: string, { image }: CaptureItem): string =>
  `whiteboard-image/${boardId}/${image}`;

/** Limits a fraction to 0 to 1 and rounds it to three decimals, as two are too coarse on a large item. */
export const shareOf = (value: number): number =>
  Math.round(between(value, 0, 1) * 1000) / 1000;

/** Reads the attachment of an arrow's end; `undefined` if there is no valid one. */
function readHold(raw: unknown): Hold | undefined {
  if (!isRecord(raw) || !isId(raw['id'])) return undefined;
  const { id, x, y } = raw;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x + y)) return undefined;
  return { id, x: shareOf(x), y: shareOf(y) };
}

const readScale = (raw: unknown): TextScale | undefined =>
  raw === 's' || raw === 'm' || raw === 'l' ? raw : undefined;

/** Leaves out the properties that are `null` or `undefined`. */
function known<T extends object>(values: T): { [Key in keyof T]?: Exclude<T[Key], null | undefined> } {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== null && value !== undefined),
  ) as { [Key in keyof T]?: Exclude<T[Key], null | undefined> };
}

function readItem(raw: unknown): BoardItem | null {
  if (!isRecord(raw) || !isId(raw['id'])) return null;
  const { id } = raw;

  if (raw['kind'] === 'stroke') {
    if (!Array.isArray(raw['points']) || raw['points'].length < 2 || raw['points'].length % 2 !== 0) {
      return null;
    }
    const points: number[] = [];
    for (const [index, value] of raw['points'].slice(0, 2 * MAX_PLACES).entries()) {
      const point = within(value, index % 2 === 0 ? MIDDLE.x : MIDDLE.y);
      if (point === null) return null;
      points.push(point);
    }
    // Ignore the widths unless there is one for each point.
    const widths = Array.isArray(raw['widths']) && raw['widths'].length === raw['points'].length / 2
      ? raw['widths'].slice(0, points.length / 2).map((width) => size(width, 0.1, 3) ?? 1)
      : null;
    return {
      id,
      kind: 'stroke',
      points,
      ...known({ widths }),
      color: color(raw['color']),
      size: lineSize(raw['size']),
    };
  }

  if (raw['kind'] === 'line') {
    const x1 = within(raw['x1'], MIDDLE.x);
    const y1 = within(raw['y1'], MIDDLE.y);
    const x2 = within(raw['x2'], MIDDLE.x);
    const y2 = within(raw['y2'], MIDDLE.y);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    return {
      id,
      kind: 'line',
      x1,
      y1,
      x2,
      y2,
      color: color(raw['color']),
      size: lineSize(raw['size']),
      arrow: raw['arrow'] === true,
      ...known({ from: readHold(raw['from']), to: readHold(raw['to']) }),
    };
  }

  const x = within(raw['x'], MIDDLE.x);
  const y = within(raw['y'], MIDDLE.y);
  if (x === null || y === null) return null;
  const font = size(raw['font'], FONT_LEAST, FONT_MOST);

  if (raw['kind'] === 'rect' || raw['kind'] === 'ellipse' || raw['kind'] === 'diamond') {
    const width = readSide(raw['width'], raw['kind']);
    const height = readSide(raw['height'], raw['kind']);
    if (width === null || height === null) return null;
    const fill: Fill = raw['fill'] === 'tint' || raw['fill'] === 'solid' ? raw['fill'] : 'none';
    const label = typeof raw['text'] === 'string' ? cut(raw['text'], MAX_TEXT) : '';
    return {
      id,
      kind: raw['kind'],
      x,
      y,
      width,
      height,
      color: color(raw['color']),
      size: lineSize(raw['size']),
      fill,
      ...(label && known({ text: label, scale: readScale(raw['scale']), font })),
    };
  }

  if (raw['kind'] === 'text') {
    if (typeof raw['text'] !== 'string') return null;
    const scale = readScale(raw['scale']) ?? 'm';
    const width = readSide(raw['width'], 'text') ?? OLD_TEXT_WIDTH;
    // Nobody chose the old default width, so fit such a text to its lines.
    const hug = readSide(raw['hug'], 'text') ?? (width === OLD_TEXT_WIDTH ? width : null);
    return {
      id,
      kind: 'text',
      x,
      y,
      width,
      height: readSide(raw['height'], 'text') ?? Math.round((font ?? TEXT_SIZES[scale]) * LINE_HEIGHT),
      text: cut(raw['text'], MAX_TEXT),
      color: color(raw['color']),
      scale,
      ...known({ hug, font }),
    };
  }

  if (raw['kind'] === 'note') {
    if (typeof raw['text'] !== 'string') return null;
    return {
      id,
      kind: 'note',
      x,
      y,
      width: readSide(raw['width'], 'note') ?? NOTE.width,
      height: readSide(raw['height'], 'note') ?? NOTE.height,
      text: cut(raw['text'], MAX_TEXT),
      color: color(raw['color'], NOTE_COLOR),
      ...known({ scale: readScale(raw['scale']), font }),
    };
  }

  const url = raw['kind'] === 'capture' && raw['url'] === '' ? '' : boardUrl(raw['url']);
  const title = typeof raw['title'] === 'string' ? cut(raw['title'], MAX_TITLE) : '';
  if (url === null) return null;

  if (raw['kind'] === 'link') {
    return { id, kind: 'link', x, y, width: readSide(raw['width'], 'link') ?? CARD_WIDTH, url, title };
  }
  if (raw['kind'] === 'capture') {
    if (typeof raw['image'] !== 'string' || !IMAGE.test(raw['image'])) return null;
    const width = readSide(raw['width'], 'capture');
    const height = readSide(raw['height'], 'capture');
    if (width === null || height === null) return null;
    return { id, kind: 'capture', x, y, width, height, image: raw['image'], url, title };
  }
  return null;
}

/**
 * The items in something a page sent or a file held: what is an item is kept,
 * tidied to what an item may be; what is not is left out. One id, one item.
 */
export function readItems(value: unknown): BoardItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const items: BoardItem[] = [];
  for (const raw of value) {
    const item = readItem(raw);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
    // Undo can exceed MAX_ITEMS if another window has filled the board in the
    // meantime. Do not drop those items.
    if (items.length === 2 * MAX_ITEMS) break;
  }
  return items;
}

/**
 * The items that a newer version of a board has after those of the earlier
 * version, or `null` if any of the earlier items were changed, moved or removed.
 */
export function addedSince(before: readonly BoardItem[], now: readonly BoardItem[]): BoardItem[] | null {
  // Reading rounds and limits values, so compare with what reading `before` gives.
  const known = readItems(before);
  return JSON.stringify(now.slice(0, known.length)) === JSON.stringify(known) ? now.slice(known.length) : null;
}

/** A name as typed, made fit to keep; `fallback` when nothing is left of it. */
export function boardName(value: unknown, fallback = text('Untitled Whiteboard')): string {
  const name =
    typeof value === 'string' ? cut(value.replace(/\s+/g, ' ').trim(), MAX_NAME) : '';
  return name || fallback;
}

/** A whiteboard read from its file, or `null` if the file is not one. */
export function readWhiteboard(value: unknown): Whiteboard | null {
  if (!isRecord(value)) return null;
  const { id, profileId, createdAt, updatedAt } = value;
  if (!isId(id) || typeof profileId !== 'string') return null;
  const time = (stamp: unknown) =>
    typeof stamp === 'number' && Number.isFinite(stamp) ? stamp : 0;
  return {
    id,
    profileId,
    name: boardName(value['name']),
    items: readItems(value['items']),
    createdAt: time(createdAt),
    updatedAt: time(updatedAt),
  };
}

// ─── Where things are ────────────────────────────────────────────────────────

// Items are never modified in place, so their bounds can be cached.
const strokeBounds = new WeakMap<StrokeItem, Rect>();

function boundsOfStroke(item: StrokeItem): Rect {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (let index = 0; index + 1 < item.points.length; index += 2) {
    const x = item.points[index] as number;
    const y = item.points[index + 1] as number;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The rectangle an item takes up on the board. */
export function boundsOf(item: BoardItem): Rect {
  if (item.kind === 'stroke') {
    let box = strokeBounds.get(item);
    if (!box) {
      box = boundsOfStroke(item);
      strokeBounds.set(item, box);
    }
    return box;
  }
  if (item.kind === 'line') {
    return {
      x: Math.min(item.x1, item.x2),
      y: Math.min(item.y1, item.y2),
      width: Math.abs(item.x2 - item.x1),
      height: Math.abs(item.y2 - item.y1),
    };
  }
  const height = item.kind === 'link' ? CARD_HEIGHT : item.height;
  return { x: item.x, y: item.y, width: item.width, height };
}

/** The rectangle around several items; `null` for none. */
export function boundsOfAll(items: readonly BoardItem[]): Rect | null {
  if (items.length === 0) return null;
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const box = boundsOf(item);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

/** A rectangle from two corners, whichever way round they are. */
export function rectFrom(ax: number, ay: number, bx: number, by: number): Rect {
  return {
    x: fine(Math.min(ax, bx)),
    y: fine(Math.min(ay, by)),
    width: fine(Math.abs(bx - ax)),
    height: fine(Math.abs(by - ay)),
  };
}

// ─── Text ────────────────────────────────────────────────────────────────────

/** Whether an item is a stroke or a line and so has no area. */
export const isLine = (item: BoardItem): item is StrokeItem | LineItem =>
  item.kind === 'stroke' || item.kind === 'line';

/** Whether an item is a rectangle, an ellipse or a diamond. */
export const isShape = (item: BoardItem): item is ShapeItem =>
  item.kind === 'rect' || item.kind === 'ellipse' || item.kind === 'diamond';

/** The items that can contain text. */
export type Written = TextItem | NoteItem | ShapeItem;
export const isWritten = (item: BoardItem): item is Written =>
  item.kind === 'text' || item.kind === 'note' || isShape(item);

/** The font size of an item. */
export const fontOf = (item: Written): number =>
  item.font ?? (item.kind === 'note' ? NOTE_SIZES : TEXT_SIZES)[item.scale ?? 'm'];

/**
 * The margins on two opposite sides of a shape's text, added up. They are
 * smaller in an ellipse or a diamond, where only the corners of the text come
 * close to the outline.
 */
export const marginsOf = (item: ShapeItem): number =>
  LABEL_PADDING * (item.kind === 'rect' ? 2 : 1) + item.size;

/**
 * The centred rectangle that a shape has for text of the given height. In an
 * ellipse or a diamond it gets narrower as the text gets taller.
 */
export function roomIn(item: ShapeItem, height: number): Rect {
  const margins = marginsOf(item);
  const share = Math.min((height + margins) / item.height, 1);
  const beside =
    item.kind === 'rect' ? 1 : item.kind === 'ellipse' ? Math.sqrt(1 - share * share) : 1 - share;
  const width = Math.max(item.width * beside - margins, 1);
  return {
    x: item.x + (item.width - width) / 2,
    y: item.y + (item.height - height) / 2,
    width,
    height,
  };
}

// ─── Moving and resizing ─────────────────────────────────────────────────────

/** An item moved by a distance. */
export function moved<T extends BoardItem>(item: T, dx: number, dy: number): T {
  if (item.kind === 'stroke') {
    return {
      ...item,
      points: item.points.map((value, index) => fine(value + (index % 2 === 0 ? dx : dy))),
    };
  }
  if (item.kind === 'line') {
    return {
      ...item,
      x1: fine(item.x1 + dx),
      y1: fine(item.y1 + dy),
      x2: fine(item.x2 + dx),
      y2: fine(item.y2 + dy),
    };
  }
  return { ...item, x: fine(item.x + dx), y: fine(item.y + dy) };
}

/**
 * How far a set of items can be moved without any of them leaving the
 * board: the distance asked for, shortened where an edge is in the way. So
 * that things moved together keep their places among themselves.
 */
export function allowedMove(
  items: readonly BoardItem[],
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  const box = boundsOfAll(items);
  if (!box) return { dx: 0, dy: 0 };
  const along = (by: number, middle: number, start: number, length: number) =>
    fine(between(by, middle - FARTHEST - start, middle + FARTHEST - start - length));
  return {
    dx: along(dx, MIDDLE.x, box.x, box.width),
    dy: along(dy, MIDDLE.y, box.y, box.height),
  };
}

/** Limits a point to the board. */
export const onBoard = ({ x, y }: Point): Point => ({
  x: between(x, MIDDLE.x - FARTHEST, MIDDLE.x + FARTHEST),
  y: between(y, MIDDLE.y - FARTHEST, MIDDLE.y + FARTHEST),
});

/** Moves an item that extends beyond the board back onto it. */
export function broughtIn(item: BoardItem): BoardItem {
  const { dx, dy } = allowedMove([item], 0, 0);
  return dx || dy ? moved(item, dx, dy) : item;
}

/** Limits a width or height in the same way as `readItem`. */
const side = (item: BoardItem, length: number): number => fine(between(length, ...sidesOf(item.kind)));

/**
 * An item fitted from the rectangle it took up into another: what dragging
 * a handle of it comes to. Strokes and lines are stretched; text and a card
 * take the new width and keep their own height.
 */
export function resized<T extends BoardItem>(item: T, from: Rect, to: Rect): T {
  const scaleX = from.width > 0 ? to.width / from.width : 1;
  const scaleY = from.height > 0 ? to.height / from.height : 1;
  const mapX = (value: number) => fine(to.x + (value - from.x) * scaleX);
  const mapY = (value: number) => fine(to.y + (value - from.y) * scaleY);
  if (item.kind === 'stroke') {
    return {
      ...item,
      points: item.points.map((value, index) => (index % 2 === 0 ? mapX(value) : mapY(value))),
    };
  }
  if (item.kind === 'line') {
    return { ...item, x1: mapX(item.x1), y1: mapY(item.y1), x2: mapX(item.x2), y2: mapY(item.y2) };
  }
  const x = mapX(item.x);
  const y = mapY(item.y);
  const width = side(item, item.width * scaleX);
  if (item.kind === 'link') return { ...item, x, y, width };
  if (item.kind === 'text') {
    // The width is now fixed.
    const { hug: _, ...given } = item;
    return { ...given, x, y, width } as T;
  }
  return { ...item, x, y, width, height: side(item, item.height * scaleY) };
}

/**
 * Scales an item together with its font size, for dragging a corner of a text
 * or of several selected items. Proportions and line sizes stay the same.
 */
export function scaled<T extends BoardItem>(item: T, from: Rect, to: Rect): T {
  const by = from.width > 0 ? to.width / from.width : from.height > 0 ? to.height / from.height : 1;
  if (isLine(item)) return resized(item, from, to);
  const x = fine(to.x + (item.x - from.x) * by);
  const y = fine(to.y + (item.y - from.y) * by);
  const width = side(item, item.width * by);
  if (item.kind === 'link') return { ...item, x, y, width };
  const next = { ...item, x, y, width, height: side(item, item.height * by) };
  if (next.kind === 'text' || next.kind === 'note' || (isShape(next) && next.text)) {
    const font = fontOf(next);
    next.font = fine(between(font * by, FONT_LEAST, FONT_MOST));
    // Scale the line length as well, so that the line breaks stay the same.
    if (next.kind === 'text' && next.hug) next.hug = fine((next.hug * next.font) / font);
  }
  return next;
}

/** Which corner or side of a selection is being dragged. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/**
 * The rectangle a selection takes when one of its handles is dragged to a
 * point. With `keepShape` the rectangle keeps its proportions, as a picture
 * should, and with `aboutMiddle` it is resized around its centre. It never
 * turns inside out: a side stops at the one opposite.
 */
export function dragHandle(
  from: Rect,
  handle: Handle,
  x: number,
  y: number,
  keepShape = false,
  aboutMiddle = false,
): Rect {
  let left = from.x;
  let top = from.y;
  let right = from.x + from.width;
  let bottom = from.y + from.height;
  const middleX = (left + right) / 2;
  const middleY = (top + bottom) / 2;
  if (handle.includes('w')) left = Math.min(x, (aboutMiddle ? middleX : right) - SMALLEST);
  if (handle.includes('e')) right = Math.max(x, (aboutMiddle ? middleX : left) + SMALLEST);
  if (handle.includes('n')) top = Math.min(y, (aboutMiddle ? middleY : bottom) - SMALLEST);
  if (handle.includes('s')) bottom = Math.max(y, (aboutMiddle ? middleY : top) + SMALLEST);
  if (aboutMiddle) {
    if (handle.includes('w')) right = 2 * middleX - left;
    if (handle.includes('e')) left = 2 * middleX - right;
    if (handle.includes('n')) bottom = 2 * middleY - top;
    if (handle.includes('s')) top = 2 * middleY - bottom;
  }
  if (keepShape && from.width > 0 && from.height > 0) {
    const ratio = from.width / from.height;
    const sideways = handle === 'e' || handle === 'w';
    // The side that was dragged decides; a corner goes by the larger change.
    const byWidth =
      sideways ||
      (handle.length === 2 &&
        Math.abs(right - left - from.width) / ratio >= Math.abs(bottom - top - from.height));
    if (byWidth) {
      const height = (right - left) / ratio;
      // Dragging a side resizes the other axis evenly in both directions. For a
      // corner, the opposite corner stays in place.
      if (sideways || aboutMiddle) {
        top = middleY - height / 2;
        bottom = middleY + height / 2;
      } else if (handle.includes('n')) {
        top = bottom - height;
      } else {
        bottom = top + height;
      }
    } else {
      const width = (bottom - top) * ratio;
      if (handle.length === 1 || aboutMiddle) {
        left = middleX - width / 2;
        right = middleX + width / 2;
      } else if (handle.includes('w')) {
        left = right - width;
      } else {
        right = left + width;
      }
    }
  }
  return { x: fine(left), y: fine(top), width: fine(right - left), height: fine(bottom - top) };
}

/** The handles of a single selected item. */
export function handlesOf(item: BoardItem): readonly Handle[] {
  if (item.kind === 'line') return [];
  if (item.kind === 'link') return ['e', 'w'];
  // The corners scale the text, the sides set its width.
  if (item.kind === 'text') return ['nw', 'ne', 'e', 'se', 'sw', 'w'];
  if (item.kind === 'capture') return ['nw', 'ne', 'se', 'sw'];
  return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
}

// ─── Making things ───────────────────────────────────────────────────────────

/** Replaces the attachments of a line. */
export function heldBy(line: LineItem, from?: Hold, to?: Hold): LineItem {
  const { from: _, to: __, ...bare } = line;
  return { ...bare, ...known({ from, to }) };
}

/** Gives a copied item its new id. Arrows stay attached only to items that were copied as well. */
function renamed(item: BoardItem, names: ReadonlyMap<string, string>): BoardItem {
  const id = names.get(item.id) as string;
  if (item.kind !== 'line') return { ...item, id };
  const held = (hold?: Hold) => {
    const holder = hold && names.get(hold.id);
    return holder ? { ...hold, id: holder } : undefined;
  };
  return heldBy({ ...item, id }, held(item.from), held(item.to));
}

/**
 * Copies of items a little way off from the originals, each under a new
 * name: what pasting and duplicating make.
 */
export function copiesOf(
  items: readonly BoardItem[],
  newId: () => string,
  offset = 24,
): BoardItem[] {
  const { dx, dy } = allowedMove(items, offset, offset);
  const names = new Map(items.map((item) => [item.id, newId()]));
  return items.map((item) => renamed(moved(item, dx, dy), names));
}

// ─── How far in or out the board is looked at ────────────────────────────────

/** The steps the board is looked at in, from far to near. */
export const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4] as const;
export const ZOOM_LEAST = ZOOMS[0];
export const ZOOM_MOST = ZOOMS[ZOOMS.length - 1] as number;

/** The next step nearer or farther from where the board is looked at now. */
export function zoomStep(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return ZOOMS.find((step) => step > zoom + 1e-6) ?? ZOOM_MOST;
  return [...ZOOMS].reverse().find((step) => step < zoom - 1e-6) ?? ZOOM_LEAST;
}

/** How far in a rectangle can be looked at so that all of it is seen in a view, with a margin. */
export function zoomToFit(box: Rect, viewWidth: number, viewHeight: number, margin = 60): number {
  const fit = Math.min(
    (viewWidth - margin * 2) / Math.max(box.width, 1),
    (viewHeight - margin * 2) / Math.max(box.height, 1),
  );
  return between(fit, ZOOM_LEAST, 1);
}
