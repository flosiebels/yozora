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
  color: string;
  size: number;
}

/** A rectangle, an ellipse or a diamond. */
export interface ShapeItem extends Box {
  kind: 'rect' | 'ellipse' | 'diamond';
  color: string;
  size: number;
  fill: Fill;
}

/** A straight line from one point to another, with an arrowhead at its end or without. */
export interface LineItem extends Base {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
  arrow: boolean;
}

/** Text typed onto the board. Its height is what the text came to when it was last typed. */
export interface TextItem extends Box {
  kind: 'text';
  text: string;
  color: string;
  scale: TextScale;
}

/** A sticky note: a coloured slip with text on it. */
export interface NoteItem extends Box {
  kind: 'note';
  text: string;
  color: string;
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

/** A picture taken of a page, with the page it was taken of. */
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

/** A whiteboard as it appears in a list. */
export interface WhiteboardSummary {
  id: string;
  name: string;
  updatedAt: number;
  count: number;
  /** Its last change could not be written to its file: it is too large, or the disk is full. */
  unsaved?: boolean;
}

/** What keeping a change of a whiteboard answers its page with. */
export interface Saved {
  /** The time the whiteboard now says it was last changed; 0 if there is no such whiteboard. */
  updatedAt: number;
  /**
   * All that the board now holds, when that is not what its page has: things
   * were put on it from elsewhere since the page last knew of it. `null`
   * when it holds just what the page sent.
   */
  items: BoardItem[] | null;
}

/** The board is this large; nothing can be placed outside it. */
export const BOARD = { width: 8000, height: 6000 } as const;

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
/** A line of text is this many times as high as its letters. */
export const LINE_HEIGHT = 1.4;
export const CARD_HEIGHT = 64;

export const MAX_ITEMS = 2000;
export const MAX_TEXT = 20_000;
export const MAX_NAME = 80;
/** Numbers in one line: ten thousand points. */
const MAX_POINTS = 20_000;
const MAX_URL = 4000;
const SMALLEST = 4;

const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** A capture's file: made here, never a path. */
const IMAGE = /^[A-Za-z0-9_-]{1,40}\.png$/;

// ─── Reading what a page or a file holds ─────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A number within the board along one axis, or `null`. */
function within(value: unknown, limit: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(Math.min(Math.max(value, 0), limit));
}

function size(value: unknown, least: number, most: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(Math.min(Math.max(value, least), most));
}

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

function readItem(raw: unknown): BoardItem | null {
  if (!isRecord(raw) || typeof raw['id'] !== 'string' || !ID.test(raw['id'])) return null;
  const { id } = raw;

  if (raw['kind'] === 'stroke') {
    if (!Array.isArray(raw['points']) || raw['points'].length < 2 || raw['points'].length % 2 !== 0) {
      return null;
    }
    const points: number[] = [];
    for (const [index, value] of raw['points'].slice(0, MAX_POINTS).entries()) {
      const point = within(value, index % 2 === 0 ? BOARD.width : BOARD.height);
      if (point === null) return null;
      points.push(point);
    }
    return { id, kind: 'stroke', points, color: color(raw['color']), size: lineSize(raw['size']) };
  }

  if (raw['kind'] === 'line') {
    const x1 = within(raw['x1'], BOARD.width);
    const y1 = within(raw['y1'], BOARD.height);
    const x2 = within(raw['x2'], BOARD.width);
    const y2 = within(raw['y2'], BOARD.height);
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
    };
  }

  const x = within(raw['x'], BOARD.width);
  const y = within(raw['y'], BOARD.height);
  if (x === null || y === null) return null;

  if (raw['kind'] === 'rect' || raw['kind'] === 'ellipse' || raw['kind'] === 'diamond') {
    const width = size(raw['width'], SMALLEST, BOARD.width);
    const height = size(raw['height'], SMALLEST, BOARD.height);
    if (width === null || height === null) return null;
    const fill: Fill = raw['fill'] === 'tint' || raw['fill'] === 'solid' ? raw['fill'] : 'none';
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
    };
  }

  if (raw['kind'] === 'text') {
    if (typeof raw['text'] !== 'string') return null;
    const scale: TextScale = raw['scale'] === 's' || raw['scale'] === 'l' ? raw['scale'] : 'm';
    return {
      id,
      kind: 'text',
      x,
      y,
      width: size(raw['width'], 40, 2400) ?? 260,
      height: size(raw['height'], 10, BOARD.height) ?? Math.round(TEXT_SIZES[scale] * LINE_HEIGHT),
      text: raw['text'].slice(0, MAX_TEXT),
      color: color(raw['color']),
      scale,
    };
  }

  if (raw['kind'] === 'note') {
    if (typeof raw['text'] !== 'string') return null;
    return {
      id,
      kind: 'note',
      x,
      y,
      width: size(raw['width'], 80, 1200) ?? 200,
      height: size(raw['height'], 60, 1200) ?? 160,
      text: raw['text'].slice(0, MAX_TEXT),
      color: color(raw['color'], NOTE_COLOR),
    };
  }

  const url = raw['kind'] === 'capture' && raw['url'] === '' ? '' : boardUrl(raw['url']);
  const title = typeof raw['title'] === 'string' ? raw['title'].slice(0, 300) : '';
  if (url === null) return null;

  if (raw['kind'] === 'link') {
    return { id, kind: 'link', x, y, width: size(raw['width'], 160, 800) ?? 280, url, title };
  }
  if (raw['kind'] === 'capture') {
    if (typeof raw['image'] !== 'string' || !IMAGE.test(raw['image'])) return null;
    const width = size(raw['width'], 20, BOARD.width);
    const height = size(raw['height'], 20, BOARD.height);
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
    if (items.length === MAX_ITEMS) break;
  }
  return items;
}

/**
 * What a board holds when its page's items are kept over a copy that was
 * changed since the page last knew of it: the page's items, and after them
 * what was put on the board meanwhile from elsewhere. That is every item of
 * the kept copy the page has never had (`had`: the names of the items it has
 * had on the board). One it has had and does not send, it took away, and
 * that stays so. `null` when nothing was put on meanwhile, or the board has
 * no room for it: the page's items are then all there is.
 */
export function withAddedSince(
  sent: readonly BoardItem[],
  kept: readonly BoardItem[],
  had: ReadonlySet<string>,
): BoardItem[] | null {
  const mine = new Set(sent.map((item) => item.id));
  const added = kept
    .filter((item) => !mine.has(item.id) && !had.has(item.id))
    .slice(0, Math.max(0, MAX_ITEMS - sent.length));
  return added.length > 0 ? [...sent, ...added] : null;
}

/** A name as typed, made fit to keep; `fallback` when nothing is left of it. */
export function boardName(value: unknown, fallback = text('Untitled Whiteboard')): string {
  const name =
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
  return name || fallback;
}

/** A whiteboard read from its file, or `null` if the file is not one. */
export function readWhiteboard(value: unknown): Whiteboard | null {
  if (!isRecord(value)) return null;
  const { id, profileId, createdAt, updatedAt } = value;
  if (typeof id !== 'string' || !ID.test(id) || typeof profileId !== 'string') return null;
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

export function summaryOf(board: Whiteboard): WhiteboardSummary {
  return { id: board.id, name: board.name, updatedAt: board.updatedAt, count: board.items.length };
}

// ─── Where things are ────────────────────────────────────────────────────────

/** The rectangle an item takes up on the board. */
export function boundsOf(item: BoardItem): Rect {
  if (item.kind === 'stroke') {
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
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(bx - ax),
    height: Math.abs(by - ay),
  };
}

// ─── Moving and resizing ─────────────────────────────────────────────────────

const onBoardX = (value: number) => Math.round(Math.min(Math.max(value, 0), BOARD.width));
const onBoardY = (value: number) => Math.round(Math.min(Math.max(value, 0), BOARD.height));

/** An item moved by a distance, staying on the board. */
export function moved<T extends BoardItem>(item: T, dx: number, dy: number): T {
  if (item.kind === 'stroke') {
    return {
      ...item,
      points: item.points.map((value, index) =>
        index % 2 === 0 ? onBoardX(value + dx) : onBoardY(value + dy),
      ),
    };
  }
  if (item.kind === 'line') {
    return {
      ...item,
      x1: onBoardX(item.x1 + dx),
      y1: onBoardY(item.y1 + dy),
      x2: onBoardX(item.x2 + dx),
      y2: onBoardY(item.y2 + dy),
    };
  }
  return { ...item, x: onBoardX(item.x + dx), y: onBoardY(item.y + dy) };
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
  return {
    dx: Math.round(Math.min(Math.max(dx, -box.x), BOARD.width - box.x - box.width)),
    dy: Math.round(Math.min(Math.max(dy, -box.y), BOARD.height - box.y - box.height)),
  };
}

/**
 * An item fitted from the rectangle it took up into another: what dragging
 * a corner of it comes to. A line drawn by hand and a straight line are
 * stretched; text and a card take the new width and keep their own height.
 */
export function resized<T extends BoardItem>(item: T, from: Rect, to: Rect): T {
  const scaleX = from.width > 0 ? to.width / from.width : 1;
  const scaleY = from.height > 0 ? to.height / from.height : 1;
  const mapX = (value: number) => onBoardX(to.x + (value - from.x) * scaleX);
  const mapY = (value: number) => onBoardY(to.y + (value - from.y) * scaleY);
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
  const width = Math.max(SMALLEST, Math.round(item.width * scaleX));
  if (item.kind === 'link') return { ...item, x, y, width: Math.max(160, width) };
  if (item.kind === 'text') return { ...item, x, y, width: Math.max(40, width) };
  return { ...item, x, y, width, height: Math.max(SMALLEST, Math.round(item.height * scaleY)) };
}

/** Which corner or side of a selection is being dragged. */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/**
 * The rectangle a selection takes when one of its handles is dragged to a
 * point. With `keepShape` the rectangle keeps its proportions, as a picture
 * should. It never turns inside out: a side stops at the one opposite.
 */
export function dragHandle(
  from: Rect,
  handle: Handle,
  x: number,
  y: number,
  keepShape = false,
): Rect {
  let left = from.x;
  let top = from.y;
  let right = from.x + from.width;
  let bottom = from.y + from.height;
  if (handle.includes('w')) left = Math.min(x, right - SMALLEST);
  if (handle.includes('e')) right = Math.max(x, left + SMALLEST);
  if (handle.includes('n')) top = Math.min(y, bottom - SMALLEST);
  if (handle.includes('s')) bottom = Math.max(y, top + SMALLEST);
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
      if (handle.includes('n')) top = bottom - height;
      else bottom = top + height;
    } else {
      const width = (bottom - top) * ratio;
      if (handle.includes('w')) left = right - width;
      else right = left + width;
    }
  }
  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

/** Which handles a single item has: all eight, only the sides, or none. */
export function handlesOf(item: BoardItem): readonly Handle[] {
  if (item.kind === 'line') return [];
  if (item.kind === 'text' || item.kind === 'link') return ['e', 'w'];
  if (item.kind === 'capture') return ['nw', 'ne', 'se', 'sw'];
  return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
}

// ─── Making things ───────────────────────────────────────────────────────────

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
  return items.map((item) => ({ ...moved(item, dx, dy), id: newId() }));
}

/**
 * Where the next thing added from outside the board goes: below what is there
 * already, at the left, so that nothing lands on top of something else.
 */
export function nextFreeSpot(items: readonly BoardItem[]): { x: number; y: number } {
  const box = boundsOfAll(items);
  // An empty board is looked at in its middle, so that is where a first thing goes.
  if (!box) return { x: BOARD.width / 2 - 320, y: BOARD.height / 2 - 240 };
  return { x: Math.max(box.x, 40), y: Math.min(box.y + box.height + 32, BOARD.height - 200) };
}

/** A picture smaller than this on a side was a slip of the pointer, not a choice. */
export const SMALLEST_CAPTURE = 12;

/**
 * The part of a page to take a picture of, from what the overlay sent: whole
 * numbers, a real size, and nothing absurd. `null` if it is not a rectangle.
 */
export function captureRect(
  value: unknown,
): { x: number; y: number; width: number; height: number } | null {
  if (!isRecord(value)) return null;
  const numbers = [value['x'], value['y'], value['width'], value['height']];
  if (!numbers.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5)) {
    return null;
  }
  const [x, y, width, height] = (numbers as number[]).map(Math.round) as [
    number,
    number,
    number,
    number,
  ];
  if (x < 0 || y < 0 || width < SMALLEST_CAPTURE || height < SMALLEST_CAPTURE) return null;
  return { x, y, width, height };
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
  return Math.min(Math.max(fit, ZOOM_LEAST), 1);
}
